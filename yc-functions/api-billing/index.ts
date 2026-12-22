import { planLimits } from '../_shared/plans';
import { applyConfirmedPayment } from '../_shared/payment-application';
import { reconcileUserPayments } from '../_shared/payment-reconciliation';
import { AccountBlockedError } from '../_shared/auth';
import { verifyAuth, ensureUser } from '../_shared/auth';
import { query, queryOne, withTransaction } from '../_shared/db';
import { corsHeaders, handleCors } from '../_shared/cors';
import { getYookassaPayment, isYookassaIp, getClientIp, timingSafeEqual, yookassaAuthHeader } from '../_shared/yookassa';
import { randomUUID } from 'node:crypto';

const YOOKASSA_API = 'https://api.yookassa.ru/v3';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://mykviz.ru';

export async function handler(event: any) {
  const { httpMethod, body, pathParameters } = event;

  if (httpMethod === 'OPTIONS') return handleCors(event);

  if (httpMethod === 'POST' && pathParameters?.action === 'yookassa-webhook') {
    return handleWebhook(event, body);
  }

  if (httpMethod !== 'POST') {
    return { statusCode: 405, headers: corsHeaders(), body: 'Method not allowed' };
  }

  try {
    const user = await verifyAuth(event, { allowBlocked: ['get-entitlement', 'cancel-subscription'].includes(pathParameters?.action) });
    if (!user) return unauthorized();
    await ensureUser(user.id, user.email);

    switch (pathParameters?.action) {
      case 'payment-status': {
        let orderId;
        try { orderId = JSON.parse(body)?.order_id; } catch { return badRequest('Invalid JSON'); }
        if (typeof orderId !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(orderId)) {
          return badRequest('Invalid order');
        }
        const payment = await queryOne(
          `SELECT p.status, EXISTS (
            SELECT 1 FROM public.payment_applications a WHERE a.payment_id = p.id
          ) AS applied FROM public.payments p WHERE p.id = $1 AND p.user_id = $2`,
          [orderId, user.id],
        );
        return payment ? ok(payment) : notFound();
      }
      case 'payment-history':
        return ok(await query(
          `SELECT id,plan_id,status,amount_kopecks,currency,created_at,receipt_url,description
             FROM public.payments WHERE user_id=$1 ORDER BY created_at DESC,id DESC`, [user.id]));
      case 'create-checkout':
        return await createCheckout(body, user);
      case 'get-entitlement':
        return await getEntitlement(user);
      case 'cancel-subscription':
        return await withTransaction(async()=>{ await query("SELECT id FROM public.users WHERE id=$1 FOR UPDATE",[user.id]); return cancelSubscription(user); });
      default:
        return notFound();
    }
  } catch (error) {
    if (error instanceof AccountBlockedError) return { statusCode: 403, headers: corsHeaders(), body: JSON.stringify({ error: error.code }) };
    console.error('Billing error:', error);
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({ error: 'Internal server error' }),
    };
  }
}

async function getEntitlement(user: any) {
  await reconcileUserPayments(user.id);
  const [row] = await query(
    `SELECT public.get_effective_entitlement($1::uuid) AS entitlement,
            (SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'price_kopecks',price_kopecks,
              'currency','RUB','period',CASE WHEN period='yearly' THEN 'year' ELSE 'month' END,
              'features',features) ORDER BY id)
              FROM public.plans WHERE id IN ('pro_monthly','pro_yearly')) AS plans,
            (SELECT jsonb_build_object('id',id,'plan_id',plan_id,'status',status,
              'current_period_start',current_period_start,'current_period_end',current_period_end,
              'cancel_at_period_end',cancel_at_period_end,'canceled_at',canceled_at)
              FROM public.subscriptions WHERE user_id=$1 AND status IN ('active','canceled')
                AND current_period_end>now() ORDER BY current_period_end DESC LIMIT 1) AS subscription`,
    [user.id],
  );

  const entitlement = row?.entitlement || {};
  const rawPlan = String(entitlement.plan || 'free');
  const limits = planLimits(rawPlan);
  const isPro = limits.quizzes === null;
  const features = { hide_branding: isPro, premium_templates: isPro, unlimited_logic: isPro,
    ...entitlement.features, max_quizzes: limits.quizzes, ai_tier: limits.aiTier };

  return ok({
    source: entitlement.source ?? 'system',
    subscription: row?.subscription ?? null,
    plans: (row?.plans ?? []).map((p: {features: Record<string,unknown>}) => ({
      ...p, features: {...p.features, ai_tier: planLimits('pro').aiTier, max_quizzes: planLimits('pro').quizzes},
    })),
    tier: isPro ? 'pro' : 'free',
    plan: isPro ? 'pro' : 'free',
    plan_id: isPro ? (entitlement.plan_id || rawPlan) : 'free',
    status: isPro ? 'active' : 'free',
    quizzes_limit: limits.quizzes,
    ai_questions_limit: limits.dailyAI,
    has_media_upload: isPro || Boolean(features.hide_branding || features.has_media_upload),
    current_period_end: entitlement.valid_until || null,
    cancel_at_period_end: Boolean(entitlement.cancel_at_period_end),
    features,
  });
}

async function createCheckout(body: string, user: any) {
  let request;
  try { request = JSON.parse(body); } catch { return badRequest('Invalid JSON'); }
  const { plan, payment_method = 'any', expected_price_kopecks } = request ?? {};
  if (!['sbp','any'].includes(payment_method)) return badRequest('Invalid payment method');
  if (!plan || !['monthly', 'yearly'].includes(plan)) {
    return badRequest('plan must be monthly or yearly');
  }

  const planRow = await queryOne(
    `SELECT * FROM public.plans WHERE id = $1`,
    [`pro_${plan}`],
  );
  if (!planRow) return badRequest('Plan not found');

  if (expected_price_kopecks !== undefined && expected_price_kopecks !== planRow.price_kopecks) {
    return {statusCode:409, headers:{...corsHeaders(),'Content-Type':'application/json'},
      body:JSON.stringify({error:'price_changed'})};
  }
  const amount = (planRow.price_kopecks / 100).toFixed(2);
  const description = plan === 'monthly' ? 'PRO подписка QuizFlow (месяц)' : 'PRO подписка QuizFlow (год)';

  const orderId = randomUUID();
  const idempotenceKey = randomUUID();
  const auth = yookassaAuthHeader();
  if (!auth) return providerUnavailable();

  const paymentBody = {
    amount: { value: amount, currency: 'RUB' },
    capture: true,
    ...(payment_method === 'sbp' ? {payment_method_data:{type:'sbp'}} : {}),
    confirmation: { type: 'redirect', return_url: new URL(`/#/billing/return?orderId=${orderId}`, FRONTEND_URL).href },
    description,
    metadata: { user_id: user.id, plan_id: `pro_${plan}` },
  };

  let res: Response;
  try {
    res = await fetch(`${YOOKASSA_API}/payments`, {
      signal: AbortSignal.timeout(10000),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth,
        'Idempotence-Key': idempotenceKey,
      },
      body: JSON.stringify(paymentBody),
    });
  } catch (err) {
    console.error('[billing] yookassa network error:', (err as Error).message);
    return serverError('Payment provider unavailable');
  }

  if (!res.ok) {
    console.error('[billing] yookassa error:', res.status);
    return serverError('Payment creation failed');
  }

  const payment = await res.json() as { id: string; confirmation?: { confirmation_url?: string } };

  if (!payment.id || !payment.confirmation?.confirmation_url) return serverError('Incomplete payment response');

  await query(
    `INSERT INTO public.payments (user_id, plan_id, amount_kopecks, status, provider_payment_id, description, currency, id, idempotence_key)
     VALUES ($1, $2, $3, 'pending', $4, $5, 'RUB', $6, $7)`,
    [user.id, planRow.id, planRow.price_kopecks, payment.id, description, orderId, idempotenceKey],
  );

  return ok({
    confirmation_url: payment.confirmation?.confirmation_url,
    payment_id: payment.id,
    amount: planRow.price_kopecks,
    currency: 'RUB',
  });
}

async function cancelSubscription(user: any) {
  const sub = await queryOne(
    `SELECT * FROM public.subscriptions
     WHERE user_id = $1 AND status IN ('active', 'past_due')
     ORDER BY current_period_end DESC LIMIT 1`,
    [user.id],
  );

  if (!sub) return badRequest('No active subscription');

  if (sub.provider_subscription_id) {
    const auth = yookassaAuthHeader();
    if (!auth) return providerUnavailable();
    try {
      const cancellation = await fetch(`${YOOKASSA_API}/subscriptions/${encodeURIComponent(sub.provider_subscription_id)}/cancel`, {
        signal: AbortSignal.timeout(10000),
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: auth,
          'Idempotence-Key': randomUUID(),
        },
      });
      if (!cancellation.ok) return serverError('Subscription cancellation failed');
    } catch {
      return serverError('Payment provider unavailable');
    }
  }

  await query(
    `UPDATE public.subscriptions
     SET status = 'canceled', canceled_at = now(), cancel_at_period_end = true, updated_at = now()
     WHERE id = $1`,
    [sub.id],
  );

  await query('SELECT public.refresh_effective_entitlement($1)', [user.id]);
  return ok({
    ok: true,
    current_period_end: sub.current_period_end,
    cancel_at_period_end: true,
  });
}

async function handleWebhook(event: any, body: string) {
  const clientIp = getClientIp(event);

  // Layer 1: Shared secret verification
  const webhookSecret = process.env.BILLING_WEBHOOK_SECRET;
  if (webhookSecret) {
    // API Gateway supplies a relative URL; URL(input) alone throws before
    // validation and turns every notification into a gateway 502.
    const url = new URL(event.url || '/', 'https://billing.internal');
    const gotKey = event.queryStringParameters?.key || url.searchParams.get('key') || '';
    if (!timingSafeEqual(gotKey, webhookSecret)) {
      console.warn('[webhook] secret mismatch from', clientIp);
      return { statusCode: 403, headers: corsHeaders(), body: JSON.stringify({ error: 'forbidden' }) };
    }
  }

  // Layer 2: IP allow-list (best-effort)
  if (!isYookassaIp(clientIp)) {
    console.warn('[webhook] IP not in allow-list:', clientIp);
    // Soft-fail for now — IP check is best-effort behind CDN/proxy
  }

  // Layer 3: Body size cap (32 KB)
  if (typeof body !== 'string') return badRequest('Invalid JSON');
  if (Buffer.byteLength(body) > 32 * 1024) {
    return { statusCode: 413, headers: corsHeaders(), body: JSON.stringify({ error: 'payload_too_large' }) };
  }

  // Layer 4: JSON shape validation
  let payload: any;
  try { payload = JSON.parse(body); } catch { return badRequest('Invalid JSON'); }
  if (payload?.type !== 'notification' || typeof payload.event !== 'string' || !payload.event) {
    return badRequest('not_a_notification');
  }
  if (typeof payload.object?.id !== 'string' || !payload.object.id.trim()) {
    return badRequest('missing_object_id');
  }

  if (!yookassaAuthHeader()) return providerUnavailable();
  const externalId = payload.object.id;

  // Layer 5: Idempotency check via webhook_events table
  const existing = await queryOne(
    `SELECT id FROM public.webhook_events WHERE provider = 'yookassa' AND external_id = $1 AND processed_at IS NOT NULL AND event_type = $2`,
    [externalId, payload.event],
  );
  if (existing) {
    return ok({ ok: true, dedup: true });
  }

  // Insert event for dedup
  await query(
    `INSERT INTO public.webhook_events (provider, event_type, external_id, payload)
     VALUES ('yookassa', $1, $2, $3)
     ON CONFLICT (provider, external_id) DO NOTHING`,
    [payload.event, externalId, JSON.stringify(payload)],
  );

  // Layer 6: Re-fetch payment from YooKassa (source of truth)
  let payment;
  try {
    payment = await getYookassaPayment(externalId);
  } catch (err) {
    console.error('[webhook] failed to re-fetch payment:', (err as Error).message);
    await query("UPDATE public.webhook_events SET error='provider_unavailable' WHERE provider='yookassa' AND external_id=$1",[externalId]);
    return { statusCode: 500, headers: corsHeaders(), body: JSON.stringify({ error: 'payment_fetch_failed' }) };
  }


  try {
    switch (payload.event) {
      case 'payment.succeeded': {
        const local = await queryOne('SELECT id FROM public.payments WHERE provider_payment_id=$1',[externalId]);
        if (!local) throw new Error('payment_not_found');
        await applyConfirmedPayment(local.id,payment,'webhook');
        break;
      }
      case 'payment.waiting_for_capture':
        return ok({ok:true});
      case 'payment.canceled':
        if (payment.status === 'canceled') await query("UPDATE public.payments SET status='canceled' WHERE provider_payment_id=$1 AND status='pending'",[externalId]);
        break;
      default:
        console.log('[webhook] unknown event:', payload.event);
    }

    // Mark as processed
    await query(
      `UPDATE public.webhook_events SET processed_at = now(),error=NULL,event_type=$2 WHERE provider = 'yookassa' AND external_id = $1`,
      [externalId,payload.event],
    );
  } catch (err) {
    console.error('[webhook] processing error:', err);
    await query(
      `UPDATE public.webhook_events SET error = $1 WHERE provider = 'yookassa' AND external_id = $2`,
      [err instanceof Error ? err.message : 'unknown', externalId],
    );
    return { statusCode: 500, headers: corsHeaders(), body: JSON.stringify({ error: 'processing_failed' }) };
  }

  return ok({ ok: true });
}

function ok(data: any, status = 200) {
  return {
    statusCode: status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json', 'Cache-Control':'no-store' },
    body: JSON.stringify(data),
  };
}

function unauthorized() {
  return { statusCode: 401, headers: corsHeaders(), body: JSON.stringify({ error: 'Unauthorized' }) };
}

function badRequest(message: string) {
  return { statusCode: 400, headers: corsHeaders(), body: JSON.stringify({ error: message }) };
}

function notFound() {
  return { statusCode: 404, headers: corsHeaders(), body: JSON.stringify({ error: 'Not found' }) };
}

function providerUnavailable() {
  return ok({ error: 'payment_provider_unavailable' }, 503);
}

function serverError(message: string) {
  return { statusCode: 500, headers: corsHeaders(), body: JSON.stringify({ error: message }) };
}
