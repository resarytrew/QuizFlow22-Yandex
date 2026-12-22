import { activeEnvironment } from './cloud-config.cjs';
import { closePool, query } from '../_shared/db';
import { getYookassaPayment } from '../_shared/yookassa';
import { applyConfirmedPayment } from '../_shared/payment-application';

// Defaults to provider checks only. No checkout, capture or refund calls exist here.
async function main() {
  if (process.argv.includes('--from-yandex')) {
    Object.assign(process.env, activeEnvironment(true).env);
  }
  for (const key of ['PG_HOST','PG_DATABASE','PG_USER','PG_PASSWORD','YOOKASSA_SHOP_ID','YOOKASSA_SECRET_KEY']) {
    if (!process.env[key]) throw new Error('Missing configuration: '+key);
  }
  const apply = process.argv.includes('--apply');
  const payments = await query<{id:string;created_at:Date;amount_kopecks:number;currency:string}>(
    `SELECT p.* FROM public.payments p
     WHERE p.provider='yookassa' AND p.provider_payment_id IS NOT NULL
       AND p.status IN ('pending','succeeded')
       AND NOT EXISTS (SELECT 1 FROM public.payment_applications a WHERE a.payment_id=p.id)
     ORDER BY p.created_at`,
  );
  let confirmed=0,applied=0,errors=0;
  for (const local of payments as Array<typeof payments[number] & {provider_payment_id:string;user_id:string;plan_id:string}>) {
    try {
      const provider = await getYookassaPayment(local.provider_payment_id);
      if (provider.status !== 'succeeded' || !provider.paid) continue;
      if (provider.id !== local.provider_payment_id || provider.amount.currency !== local.currency
          || !/^\d+\.\d{2}$/.test(provider.amount.value)
          || Math.round(Number(provider.amount.value)*100)!==local.amount_kopecks
          || (provider.metadata?.user_id && provider.metadata.user_id!==local.user_id)
          || (provider.metadata?.plan_id && provider.metadata.plan_id!==local.plan_id)
          || (provider.refunded_amount && Number(provider.refunded_amount.value)!==0)) throw new Error('payment_mismatch_or_refunded');
      confirmed++;
      const result = apply ? await applyConfirmedPayment(local.id,provider,'recovery') : null;
      if (result?.applied) applied++;
      console.log(JSON.stringify({payment_id:local.id,created_at:local.created_at,amount_kopecks:local.amount_kopecks,mode:apply?'apply':'dry-run',result:result || 'confirmed_unapplied'}));
    } catch (error) {
      errors++;
      console.error(JSON.stringify({payment_id:local.id,error:error instanceof Error && error.message==='payment_mismatch_or_refunded' ? error.message : 'recovery_check_failed'}));
    }
  }
  console.log(JSON.stringify({checked:payments.length,confirmed,applied,errors,mode:apply?'apply':'dry-run'}));
  if (errors) process.exitCode=1;
}
main().catch(() => { console.error('Billing recovery failed'); process.exitCode = 1; }).finally(closePool);
