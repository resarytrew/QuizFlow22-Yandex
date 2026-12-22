import { useEffect, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { api } from '../services/apiClient';
import { useEntitlementStore } from '../store/useEntitlementStore';
import { useAuthStore } from '../store/useAuthStore';

type Status = 'pending' | 'success' | 'timeout' | 'canceled' | 'refunded' | 'unknown' | 'login';

const titles: Record<Status, string> = {
  pending: 'Подтверждаем оплату…',
  success: 'Спасибо! PRO активен',
  timeout: 'Оплата пока не подтверждена',
  canceled: 'Платёж отменён',
  refunded: 'Оплата возвращена',
  unknown: 'Проверьте историю платежей',
  login: 'Войдите, чтобы проверить оплату',
};

export default function BillingReturnPage() {
  const userId = useAuthStore(s => s.session?.user.id);
  const { orderId } = useSearch({ from: '/billing/return' });
  return <PaymentCheck key={`${userId}/${orderId}`} userId={userId} orderId={orderId} />;
}

function PaymentCheck({ userId, orderId }: { userId?: string; orderId?: string }) {
  const refresh = useEntitlementStore(s => s.refresh);
  const validUntil = useEntitlementStore(s => s.entitlement.valid_until);
  const [status, setStatus] = useState<Status>(!userId ? 'login' : !orderId ? 'unknown' : 'pending');

  useEffect(() => {
    if (!userId || !orderId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let next: ReturnType<typeof setTimeout>;
    const stop = () => {
      controller.abort();
      clearTimeout(next);
      clearTimeout(deadline);
    };
    const done = (result: Status) => {
      if (signal.aborted) return;
      stop();
      setStatus(result);
    };
    const deadline = setTimeout(() => done('timeout'), 60_000);

    async function tick(account: string, order: string) {
      try {
        // Refresh reconciles missed webhooks. An existing PRO grant alone
        // says nothing about the payment that initiated this redirect.
        await refresh(account);
        if (signal.aborted) return;
        const payment = await api.paymentStatus(order, signal);
        if (signal.aborted) return;
        if (payment.status === 'canceled' || payment.status === 'refunded') return done(payment.status);
        const state = useEntitlementStore.getState();
        if (payment.status === 'succeeded' && payment.applied &&
            !state.lastError && state.entitlement.plan === 'pro') return done('success');
      } catch (error) {
        if (signal.aborted) return;
        const code = (error as { status?: number }).status;
        if (code === 401) return done('login');
        if (code === 400 || code === 403 || code === 404) return done('unknown');
      }
      next = setTimeout(() => void tick(account, order), 2000);
    }
    void tick(userId, orderId);
    return stop;
  }, [userId, orderId, refresh]);

  return (
    <main className="min-h-screen bg-stone-50 flex items-center justify-center px-4">
      <section aria-live="polite" className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-stone-200 p-8 text-center">
        {status === 'pending' && (
          <div aria-hidden="true" className="mx-auto w-14 h-14 border-4 border-t-amber-700 border-stone-200 rounded-full motion-safe:animate-spin mb-4" />
        )}
        <h1 className="text-xl font-bold text-stone-900 mb-3">{titles[status]}</h1>
        <p className="text-sm text-stone-700 mb-6">
          {status === 'pending' && 'Это может занять до минуты. Не закрывайте страницу.'}
          {status === 'success' && (validUntil
            ? `Доступ PRO действует до ${new Date(validUntil).toLocaleDateString('ru-RU')}.`
            : 'Платёж подтверждён.')}
          {status === 'login' && 'Используйте аккаунт, с которого вы начали оплату. После входа откройте историю платежей. Повторно платить не нужно.'}
          {status === 'canceled' && 'Этот платёж не активировал подписку.'}
          {status === 'refunded' && 'Актуальный срок доступа указан в разделе оплаты.'}
          {(status === 'timeout' || status === 'unknown') && 'Проверить оплату по этой ссылке не удалось. Если деньги списаны, а PRO не появился, обратитесь в поддержку. Повторно платить не нужно.'}
        </p>
        {status !== 'pending' && (
          <div className="flex flex-wrap gap-3 justify-center">
            {status === 'login'
              ? <Link className="rounded-xl bg-stone-900 text-white px-5 py-3" to="/" search={{ authModal: 'open' }}>Войти</Link>
              : <Link className="rounded-xl bg-stone-900 text-white px-5 py-3" to="/billing">История платежей</Link>}
            <Link className="rounded-xl border border-stone-300 px-5 py-3" to="/">На главную</Link>
          </div>
        )}
      </section>
    </main>
  );
}
