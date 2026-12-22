import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handler } from '../api-billing';
import { getYookassaPayment } from '../_shared/yookassa';

const mocks = vi.hoisted(() => ({
  one: vi.fn(), query: vi.fn(), verify: vi.fn(), provider: vi.fn(),
}));
vi.mock('../_shared/db', () => ({
  queryOne: mocks.one, query: mocks.query, withTransaction: (fn:() => unknown) => fn(),
}));
vi.mock('../_shared/auth', () => ({
  verifyAuth: mocks.verify, ensureUser: vi.fn(), AccountBlockedError: class extends Error {},
}));
vi.mock('../_shared/payment-reconciliation', () => ({reconcileUserPayments: vi.fn()}));

const order = '00000000-0000-4000-8000-000000000001';
const request = (action:string, body = '{}') => handler({httpMethod:'POST',pathParameters:{action},body});
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch',mocks.provider);
  vi.stubEnv('YOOKASSA_SHOP_ID', 'test-shop');
  vi.stubEnv('YOOKASSA_SECRET_KEY', 'test-only');
  mocks.verify.mockResolvedValue({id:'owner'});
  mocks.query.mockResolvedValue([]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  [undefined, undefined], ['test-shop', undefined], [undefined, 'test-only'], [' ', 'test-only'], ['test-shop', ' '],
])('does not send checkout, lookup or cancellation without both credentials (%#)', async (shop, secret) => {
  vi.stubEnv('YOOKASSA_SHOP_ID', shop);
  vi.stubEnv('YOOKASSA_SECRET_KEY', secret);
  mocks.one.mockResolvedValueOnce({id:'pro_monthly',price_kopecks:39900})
    .mockResolvedValueOnce({id:'subscription',provider_subscription_id:'remote'});
  mocks.provider.mockResolvedValue(new Response(null,{status:401}));
  const checkout = await request('create-checkout', JSON.stringify({plan:'monthly'}));
  const cancel = await request('cancel-subscription');
  await expect(getYookassaPayment('payment')).rejects.toThrow();
  expect(mocks.provider).not.toHaveBeenCalled();
  expect([checkout.statusCode, cancel.statusCode]).toEqual([503, 503]);
  expect(mocks.query.mock.calls.some(([sql]) => /INSERT|UPDATE public/.test(sql))).toBe(false);
});

it('exposes a grant and its actual expiry without inventing a subscription', async () => {
  mocks.query.mockResolvedValueOnce([{
    entitlement:{plan:'pro',source:'promo',valid_until:'2027-03-01',features:{ai_tier:'premium'}},
    plans:[{id:'pro_yearly',features:{ai_tier:'premium'}}],
  }]);
  const response = await request('get-entitlement');
  expect(JSON.parse(response.body)).toMatchObject({
    subscription:null, tier:'pro', source:'promo', quizzes_limit:null, ai_questions_limit:200,
    features:{ai_tier:'advanced'},current_period_end:'2027-03-01',
    plans:[{id:'pro_yearly',features:{ai_tier:'advanced'}}],
  });
  expect(response.headers['Cache-Control']).toBe('no-store');
});

it('checks order ownership and reports payment application independently', async () => {
  const body = JSON.stringify({order_id:order});
  mocks.one.mockResolvedValueOnce(null).mockResolvedValueOnce({status:'succeeded',applied:false});
  expect((await request('payment-status',body)).statusCode).toBe(404);
  expect(mocks.one).toHaveBeenCalledWith(expect.stringContaining('user_id = $2'), [order,'owner']);
  expect(JSON.parse((await request('payment-status',body)).body)).toEqual({status:'succeeded',applied:false});
  mocks.verify.mockResolvedValueOnce(null);
  expect((await request('payment-status',body)).statusCode).toBe(401);
});

it.each(['not json','{}','null','{"order_id":"invalid"}'])('rejects malformed payment status request %s', async body => {
  expect((await request('payment-status',body)).statusCode).toBe(400);
  expect(mocks.one).not.toHaveBeenCalled();
});

it.each([false,true])('keeps the subscription unchanged if provider cancellation fails, offline = %s', async offline => {
  mocks.one.mockResolvedValue({id:'sub', provider_subscription_id:'provider'});
  if (offline) mocks.provider.mockRejectedValue(new Error('offline'));
  else mocks.provider.mockResolvedValue(new Response(null,{status:503}));
  expect((await request('cancel-subscription')).statusCode).toBe(500);
  expect(mocks.query.mock.calls.some(([sql]) => sql.includes('UPDATE public.subscriptions'))).toBe(false);
});

it('preserves access through the paid period on a confirmed cancellation', async () => {
  mocks.one.mockResolvedValue({id:'sub', current_period_end:'2027-02-01',provider_subscription_id:'provider'});
  mocks.provider.mockResolvedValue(new Response(null,{status:204}));
  const result = await request('cancel-subscription');
  expect(JSON.parse(result.body)).toMatchObject({current_period_end:'2027-02-01',cancel_at_period_end:true});
  expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('refresh_effective_entitlement'),['owner']);
});

it('rejects outdated prices before contacting the provider', async () => {
  mocks.one.mockResolvedValue({id:'pro_yearly',price_kopecks:349000});
  const result = await request('create-checkout', JSON.stringify({plan:'yearly', expected_price_kopecks:39900}));
  expect(result.statusCode).toBe(409);
  expect(mocks.provider).not.toHaveBeenCalled();
});
