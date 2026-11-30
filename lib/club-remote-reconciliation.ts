import type { Pool } from 'pg';
import { merchantAsaasFetch } from './club-merchant-asaas';

/** Read-only provider comparison. Never mutates financial state. */
export async function compareClubPaymentsWithAsaas(pool: Pool, tenantId: string, opts: { limit?: number } = {}) {
  const limit = Math.max(1, Math.min(50, opts.limit ?? 20));
  const { rows } = await pool.query(`SELECT p.id::text AS id,p.provider_payment_id,p.amount_cents::text AS amount_cents,
      p.status,p.billing_cycle_id::text AS billing_cycle_id
    FROM club_payments p WHERE p.tenant_id=$1 AND p.provider='asaas'
      AND p.provider_payment_id IS NOT NULL ORDER BY p.created_at DESC,p.id DESC LIMIT $2`, [tenantId, limit]);
  type Payment = {id:string;value:number;status:string;subscription?:string;deleted?:boolean};
  const items: Array<{localPaymentId:string;providerPaymentId:string;localStatus:string;providerStatus?:string;localAmountCents:string;providerAmountCents?:number;findings:string[]}> = [];
  for (const row of rows) {
    const findings: string[] = [];
    let remote: Payment | undefined;
    try {
      // The ID is obtained from a tenant-scoped DB query, not user input.
      if (!/^pay_[a-zA-Z0-9]+$/.test(row.provider_payment_id)) throw new Error('invalid_provider_id');
      remote = await merchantAsaasFetch<Payment>(pool, tenantId, 'GET', `/payments/${row.provider_payment_id}`);
      if (remote.id !== row.provider_payment_id) findings.push('provider_id_mismatch');
      if (!Number.isFinite(remote.value) || remote.value < 0) findings.push('invalid_provider_amount');
      else if (Math.round(remote.value * 100) !== Number(row.amount_cents)) findings.push('amount_mismatch');
      const confirmed = ['RECEIVED','CONFIRMED','RECEIVED_IN_CASH'].includes(remote.status);
      if (row.status === 'confirmed' && !confirmed) findings.push('local_confirmed_provider_not_confirmed');
      if (row.status !== 'confirmed' && confirmed) findings.push('provider_confirmed_local_not_confirmed');
      if (remote.deleted) findings.push('provider_payment_deleted');
    } catch {
      findings.push('provider_lookup_failed');
    }
    items.push({localPaymentId:row.id,providerPaymentId:row.provider_payment_id,
      localStatus:row.status,providerStatus:remote?.status,localAmountCents:row.amount_cents,
      providerAmountCents:remote && Number.isFinite(remote.value) ? Math.round(remote.value*100) : undefined,findings});
  }
  return {checkedAt:new Date().toISOString(),checked:items.length,limit,
    mismatched:items.filter(x=>x.findings.length>0).length,items,
    note:'Amostra dos pagamentos mais recentes. Consulta somente leitura; nenhuma divergência é corrigida automaticamente.'};
}
