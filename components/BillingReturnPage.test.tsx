import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  orderId: 'order-1' as string | undefined,
  payment: vi.fn(),
  refresh: vi.fn(),
  session: { user: { id: 'user-1' } } as { user: { id: string } } | null,
  state: { lastError: null as string | null, entitlement: { plan: 'free', valid_until: null } },
}));
vi.mock('../services/apiClient', () => ({ api: { paymentStatus: mocks.payment } }));
vi.mock('../store/useAuthStore', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) => selector({session: mocks.session}),
}));
vi.mock('../store/useEntitlementStore', () => ({
  useEntitlementStore: Object.assign(
    (selector:(s: unknown) => unknown) => selector({...mocks.state, refresh: mocks.refresh}),
    { getState: () => mocks.state },
  ),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({children,to}: {children:React.ReactNode;to:string}) => <a href={to}>{children}</a>,
  useSearch: () => ({orderId: mocks.orderId, status: 'success'}),
}));
import BillingReturnPage from './BillingReturnPage';

beforeEach(() => {
  vi.useFakeTimers();
  mocks.orderId = 'order-1';
  mocks.session = {user:{id:'user-1'}};
  mocks.payment.mockReset().mockResolvedValue({status:'succeeded',applied:true});
  mocks.refresh.mockReset();
  mocks.state = {lastError:null, entitlement:{plan:'free',valid_until:null}};
});
afterEach(()=>{cleanup();vi.useRealTimers();});

it('uses the newly refreshed entitlement and stops polling after confirmation',async()=>{
  mocks.refresh.mockImplementation(async()=>{mocks.state.entitlement.plan='pro';});
  render(<BillingReturnPage/>);
  await act(async()=>{await Promise.resolve();});
  expect(screen.getByText('Спасибо! PRO активен')).toBeTruthy();
  await act(async()=>{await vi.advanceTimersByTimeAsync(65_000);});
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});

it('waits a minute for provider confirmation without overlapping requests',async()=>{
  let resolve:()=>void=()=>{};
  mocks.refresh.mockImplementationOnce(()=>new Promise<void>(done=>{resolve=done;})).mockResolvedValue(undefined);
  render(<BillingReturnPage/>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(10_000);});
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  await act(async()=>{resolve();await Promise.resolve();await vi.advanceTimersByTimeAsync(50_000);});
  expect(screen.getByText('Оплата пока не подтверждена')).toBeTruthy();
  const calls=mocks.refresh.mock.calls.length;
  await act(async()=>{await vi.advanceTimersByTimeAsync(10_000);});
  expect(mocks.refresh).toHaveBeenCalledTimes(calls);
});

it('offers sign-in without polling when the session has expired', () => {
  mocks.session = null;
  render(<BillingReturnPage/>);
  expect(screen.getByRole('link',{name:'Войти'})).toBeTruthy();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it('does not use status=success or existing PRO as evidence of a payment', () => {
  mocks.orderId = undefined;
  mocks.state.entitlement.plan = 'pro';
  render(<BillingReturnPage/>);
  expect(screen.getByText('Проверьте историю платежей')).toBeTruthy();
  expect(mocks.payment).not.toHaveBeenCalled();
});

it.each(['canceled','refunded'])('shows terminal %s status despite existing PRO', async status => {
  mocks.state.entitlement.plan = 'pro';
  mocks.payment.mockResolvedValue({status,applied:false});
  render(<BillingReturnPage/>);
  await act(async () => { await vi.advanceTimersByTimeAsync(65000); });
  expect(screen.getByText(status === 'canceled' ? 'Платёж отменён' : 'Оплата возвращена')).toBeTruthy();
  expect(mocks.payment).toHaveBeenCalledOnce();
  expect(mocks.payment.mock.calls[0][0]).toBe('order-1');
});

it('requires an applied payment even with an active grant and stops on unmount', async () => {
  mocks.state.entitlement.plan = 'pro';
  mocks.payment.mockResolvedValue({status:'succeeded',applied:false});
  const page = render(<BillingReturnPage/>);
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  expect(screen.getByText('Подтверждаем оплату…')).toBeTruthy();
  page.unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(65000); });
  expect(mocks.payment).toHaveBeenCalledOnce();
});

it('times out a stalled request and ignores its late completion', async () => {
  let resolve = () => {};
  mocks.refresh.mockImplementation(() => new Promise<void>(done => {resolve=done;}));
  render(<BillingReturnPage/>);
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); resolve(); });
  expect(screen.getByText('Оплата пока не подтверждена')).toBeTruthy();
  expect(mocks.payment).not.toHaveBeenCalled();
});
