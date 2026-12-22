import { readFileSync } from 'node:fs';
import { expect, test } from './fixture';

// Real local router + PostgreSQL. Only the provider's HTTP responses are simulated.
test('checkout respects consent, cancellation and one full paid year after a tagged return and reload', async ({
  context, page, isMobile, baseURL,
}) => {
  if (baseURL !== 'http://127.0.0.1:4178') throw new Error('Local test router required');
  const fixtures = JSON.parse(readFileSync('.cache/admin-e2e.json', 'utf8'));
  const account = isMobile ? fixtures.buyerMobile : fixtures.buyerDesktop;
  await context.addCookies([{name:'qf_session', value:account.token, url:baseURL}]);
  const billing = async (action:string) => {
    const response = await page.request.post('/api/billing/' + action, {
      headers: {Origin:baseURL}, data:{}, maxRedirects:0,
    });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const orders: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/billing/payment-status')) orders.push(request.postDataJSON().order_id);
  });
  for (const [i, status] of ['canceled', 'succeeded'].entries()) {
    await page.goto('/#/billing');
    await page.getByRole('button', {name:'Оформить подписку'}).nth(i).click();
    const dialog = page.getByRole('dialog');
    const consent = dialog.getByRole('checkbox');
    const pay = dialog.getByRole('button', {name:i ? /Другие способы оплаты/ : /Оплатить через СБП/});
    await expect(pay).toBeDisabled();
    await consent.first().check();
    await expect(pay).toBeDisabled();
    await consent.last().check();
    await expect(pay).toBeEnabled();
    expect(await billing('payment-history')).toHaveLength(i);
    await pay.click();
    const heading = page.getByRole('heading', {name:i ? 'Спасибо! PRO активен' : 'Платёж отменён'});
    await expect(heading).toBeVisible();
    const url = new URL(page.url());
    expect(url.searchParams.get('utm_source')).toBe('simulator');
    const id = new URLSearchParams(url.hash.split('?')[1]).get('orderId');
    expect(id).toMatch(/^[\da-f-]{36}$/i);
    await page.reload();
    await expect(heading).toBeVisible();
    expect(orders.slice(2 * i)).toEqual([id,id]);
    const history = await billing('payment-history');
    expect(history).toHaveLength(i + 1);
    expect(history[0]).toMatchObject({id, status, amount_kopecks:i ? 349000 : 39900});
    const access = await billing('get-entitlement');
    if (i === 0) {
      expect(access).toMatchObject({tier:'free', subscription:null});
    } else {
      expect(access).toMatchObject({tier:'pro', subscription:{plan_id:'pro_yearly',cancel_at_period_end:true}});
      const {current_period_start, current_period_end} = access.subscription;
      expect(Date.parse(current_period_end) - Date.parse(current_period_start)).toBe(365 * 86_400_000);
    }
  }
});
