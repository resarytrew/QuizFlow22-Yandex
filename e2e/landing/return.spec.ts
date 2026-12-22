import { expect, test } from '@playwright/test';
import { isolateBrowser } from '../isolateBrowser';

for (const prefix of ['/#/', '/']) {
  test('legacy payment redirect preserves the order and verifies its status with the API ' + prefix, async ({page, baseURL}) => {
    await isolateBrowser(page, baseURL);
    const user = { id: '22222222-2222-4222-8222-222222222222', email: 'owner@example.invalid',
      emailVerified: true, role: 'user', authLevel: 'normal' };
    const orderId = '11111111-1111-4111-8111-111111111111';
    const requested: unknown[] = [];
    const unexpected: string[] = [];
    await page.route('**/api/**', route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/auth/me')) return route.fulfill({ json: {user} });
      if (path.endsWith('/billing/get-entitlement')) return route.fulfill({ json: { plan:'pro', tier:'pro' } });
      if (path.endsWith('/quizzes')) return route.fulfill({ json: [] });
      if (path.endsWith('/billing/payment-status')) {
        requested.push(request.postDataJSON());
        return route.fulfill({ json: { status:'canceled', applied:false } });
      }
      unexpected.push(path);
      return route.abort();
    });
    await page.goto(prefix+'?status=success&orderId=' + orderId + '&planId=pro&unrelated=test');
    await expect(page.getByRole('heading', {name:'Платёж отменён'})).toBeVisible();
    const [path, query] = new URL(page.url()).hash.split('?');
    expect(path).toBe('#/billing/return');
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({ status:'success',orderId,planId:'pro' });
    expect(requested).toEqual([{order_id: orderId}]);
    expect(unexpected).toEqual([]);
    await expect(page.getByText('Спасибо! PRO активен')).toHaveCount(0);
  });
}

test('document query parameters never become part of a payment order after redirect or reload', async ({page, baseURL}) => {
  await isolateBrowser(page, baseURL);
  const user = {id:'22222222-2222-4222-8222-222222222222',email:'owner@example.invalid',
    emailVerified:true,role:'user',authLevel:'normal'};
  const orderId = '33333333-3333-4333-8333-333333333333';
  const requested: unknown[] = [];
  await page.route('**/auth/me',route => route.fulfill({json:{user}}));
  await page.route('**/billing/get-entitlement',route => route.fulfill({json:{tier:'free'}}));
  await page.route('**/quizzes?*',route => route.fulfill({json:{items:[],next_cursor:null}}));
  await page.route('**/billing/payment-status',route => {
    requested.push(route.request().postDataJSON());
    return route.fulfill({json:{status:'canceled',applied:false}});
  });
  const campaign = '?utm_source=mail&status=success&orderId=other';
  await page.goto('/'+campaign+'#/billing/return?orderId='+orderId);
  const heading = page.getByRole('heading',{name:'Платёж отменён'});
  await expect(heading).toBeVisible();
  expect(requested).toEqual([{order_id:orderId}]);
  await page.reload();
  await expect(heading).toBeVisible();
  expect(requested).toEqual([{order_id:orderId},{order_id:orderId}]);
  expect(new URL(page.url()).search).toBe(campaign);
  const returnUrl = page.url();
  await page.getByRole('link', {name:'На главную'}).click();
  await expect(page).toHaveURL(url => url.hash === '#/' && url.search === campaign);
  await expect(heading).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(returnUrl);
  await expect(heading).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(url => url.hash === '#/' && url.search === campaign);
  await expect(heading).toHaveCount(0);
  expect(requested).toEqual(Array(3).fill({order_id:orderId}));
});
