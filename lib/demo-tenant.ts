import { pool } from "./db";
import { randomBytes, randomUUID } from "crypto";
import { clientIpFromHeaders } from "./security";

/** Limites anti-abuso */
export const DEMO_LIMITS = {
  /** Duração da demo em ms (1 hora) */
  TTL_MS: 60 * 60 * 1000,
  /** Máximo de demos ativas no sistema inteiro */
  MAX_ACTIVE_GLOBAL: 40,
  /** Máximo de demos criadas pelo mesmo IP em 1 hora */
  MAX_PER_IP_PER_HOUR: 3,
  /** Máximo de demos ainda ativas pelo mesmo IP */
  MAX_ACTIVE_PER_IP: 2,
};

export type DemoCreateResult =
  | {
      ok: true;
      tenantId: string;
      slug: string;
      memberId: string;
      name: string;
      email: string;
      expiresAt: string;
    }
  | { ok: false; error: string; code: "RATE_LIMIT" | "CAPACITY" | "NO_DB" | "ERROR" };

function shortId(): string {
  return randomBytes(4).toString("hex"); // 8 chars
}

function clientIp(headers: Headers): string {
  return clientIpFromHeaders(headers);
}

export { clientIp };

/** Apaga tenants de demo expirados (e dados em cascata via FK). */
export async function cleanupExpiredDemos(): Promise<number> {
  if (!pool) return 0;
  const { rowCount, rows: deleted } = await pool.query(
    `DELETE FROM tenants
      WHERE is_demo = true
        AND (
          demo_expires_at IS NOT NULL AND demo_expires_at < NOW()
          OR created_at < NOW() - INTERVAL '2 hours'
        ) RETURNING account_id`
  );
  for (const row of deleted) {
    const { rows: accounts } = await pool.query(`DELETE FROM accounts WHERE id=$1 AND document IS NULL AND NOT EXISTS(SELECT 1 FROM tenants WHERE account_id=$1) RETURNING owner_user_id`, [row.account_id]);
    for (const account of accounts) {
      await pool.query(`DELETE FROM account_users WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM tenant_members WHERE user_id=$1)`, [account.owner_user_id]);
    }
  }
  // Limpa log antigo (> 24h)
  await pool.query(`DELETE FROM demo_creation_log WHERE created_at < NOW() - INTERVAL '24 hours'`).catch(() => {});
  return rowCount ?? 0;
}

async function ensureDemoColumns(): Promise<void> {
  if (!pool) return;
  await pool.query(`
    ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE tenants ADD COLUMN IF NOT EXISTS demo_expires_at TIMESTAMPTZ;
    ALTER TABLE tenants ADD COLUMN IF NOT EXISTS demo_created_ip VARCHAR(64);
  `).catch(() => {});
  await pool.query(`
    CREATE TABLE IF NOT EXISTS demo_creation_log (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      ip VARCHAR(64) NOT NULL,
      tenant_id UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `).catch(() => {});
}

export async function createEphemeralDemo(ip: string): Promise<DemoCreateResult> {
  if (!pool) return { ok: false, error: "A demonstração está indisponível no momento. Tente novamente mais tarde.", code: "NO_DB" };

  await ensureDemoColumns();
  await cleanupExpiredDemos();

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serializa a decisão de capacidade para impedir que requisições simultâneas
    // ultrapassem os limites por IP ou globais.
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`demo-ip:${ip}`]);
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended('demo-global', 0))`);

    const { rows: ipHour } = await client.query(
      `SELECT COUNT(*)::int AS c FROM demo_creation_log WHERE ip = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
      [ip]
    );
    if ((ipHour[0]?.c ?? 0) >= DEMO_LIMITS.MAX_PER_IP_PER_HOUR) {
      await client.query("ROLLBACK");
      return { ok: false, code: "RATE_LIMIT", error: `Limite de ${DEMO_LIMITS.MAX_PER_IP_PER_HOUR} demos por hora neste IP. Aguarde ou use a demo que já abriu.` };
    }

    const { rows: ipActive } = await client.query(
      `SELECT COUNT(*)::int AS c FROM tenants WHERE is_demo = true AND demo_created_ip = $1 AND (demo_expires_at IS NULL OR demo_expires_at > NOW())`,
      [ip]
    );
    if ((ipActive[0]?.c ?? 0) >= DEMO_LIMITS.MAX_ACTIVE_PER_IP) {
      await client.query("ROLLBACK");
      return { ok: false, code: "RATE_LIMIT", error: `Você já tem ${DEMO_LIMITS.MAX_ACTIVE_PER_IP} demos ativas. Espere expirar (1h) ou continue na que já abriu.` };
    }

    const { rows: globalActive } = await client.query(
      `SELECT COUNT(*)::int AS c FROM tenants WHERE is_demo = true AND (demo_expires_at IS NULL OR demo_expires_at > NOW())`
    );
    if ((globalActive[0]?.c ?? 0) >= DEMO_LIMITS.MAX_ACTIVE_GLOBAL) {
      await client.query("ROLLBACK");
      return { ok: false, code: "CAPACITY", error: "Capacidade de demos esgotada no momento. Tente de novo em alguns minutos." };
    }

    const id = shortId();
    const tenantId = randomUUID();
    const memberId = randomUUID();
    const slug = `demo-${id}`;
    const expiresAt = new Date(Date.now() + DEMO_LIMITS.TTL_MS);
    const profRicardo = randomUUID();
    const profLeo = randomUUID();
    const srvCorte = randomUUID();
    const srvBarba = randomUUID();
    const srvCombo = randomUUID();
    const email = `demo-${id}@folhaagenda.local`;

    await client.query(
      `INSERT INTO tenants (id, slug, name, description, timezone, plan, subscription_status, slot_step_minutes, min_lead_hours, max_lead_days, primary_color, theme_preset, logo_url, is_demo, demo_expires_at, demo_created_ip)
       VALUES ($1, $2, $3, $4, 'America/Sao_Paulo', 'profissional', 'trialing', 30, 0, 14, '#71e587', 'default-green', 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=300&q=80', true, $5, $6)`,
      [tenantId, slug, `Demo Barbearia (${id})`, "Ambiente de demonstração temporário — expira em 1 hora.", expiresAt.toISOString(), ip]
    );

    await client.query(`INSERT INTO tenant_members (id, tenant_id, name, email, password_hash, role, is_active, password_changed_at) VALUES ($1, $2, 'Dono da Demo', $3, '$2b$12$T5P.Xn8lnk20b8NNWSldn.2uaKd9rsd7HS6Lqy0kSBStoTHGmRaq6', 'owner', true, NOW())`, [memberId, tenantId, email]);
    await client.query(`INSERT INTO professionals (id, tenant_id, name, bio, is_active, has_custom_schedule) VALUES ($1, $3, 'Ricardo Barbeiro', 'Especialista em degrade e tesoura.', true, false), ($2, $3, 'Leonardo Costa', 'Barba terapia com toalha quente.', true, false)`, [profRicardo, profLeo, tenantId]);
    await client.query(`INSERT INTO services (id, tenant_id, name, description, duration_minutes, price_cents, is_active, version) VALUES ($1, $4, 'Corte Tradicional', 'Corte completo na tesoura ou máquina.', 30, 4500, true, 1), ($2, $4, 'Barba Terapia com Toalha Quente', 'Desenho da barba com toalha e hidratação.', 30, 3500, true, 1), ($3, $4, 'Combo Cabelo + Barba Completo', 'Pacote corte de cabelo e barba.', 60, 7000, true, 1)`, [srvCorte, srvBarba, srvCombo, tenantId]);
    await client.query(`INSERT INTO professional_services (tenant_id, professional_id, service_id) SELECT $1, p.id, s.id FROM professionals p CROSS JOIN services s WHERE p.tenant_id = $1 AND s.tenant_id = $1`, [tenantId]);
    await client.query(`INSERT INTO tenant_business_hours (tenant_id, day_of_week, is_open, open_time, close_time, break_start_time, break_end_time) SELECT $1, d, d <> 0, '09:00'::time, CASE WHEN d = 6 THEN '18:00'::time ELSE '19:00'::time END, '12:00'::time, '13:00'::time FROM generate_series(0, 6) AS d`, [tenantId]);

    const cust1 = randomUUID(), cust2 = randomUUID(), cust3 = randomUUID();
    await client.query(`INSERT INTO customers (id, tenant_id, name, phone, email, consent_messages) VALUES ($1, $4, 'Marcos Oliveira', '+5511987654321', 'marcos@email.com', false), ($2, $4, 'Ana Souza', '+5511976543210', 'ana@email.com', false), ($3, $4, 'Pedro Santos', '+5511965432109', 'pedro@email.com', false)`, [cust1, cust2, cust3, tenantId]);
    await client.query(`INSERT INTO appointments (tenant_id, professional_id, service_id, customer_id, start_at, end_at, service_name, duration_minutes, price_cents, service_version, status, cancel_token, notes) SELECT $1, $2, $3, $4, (base + TIME '10:00') AT TIME ZONE 'America/Sao_Paulo', (base + TIME '10:30') AT TIME ZONE 'America/Sao_Paulo', 'Corte Tradicional', 30, 4500, 1, 'confirmed', $5, 'demo-session' FROM (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date AS base) x`, [tenantId, profRicardo, srvCorte, cust1, randomBytes(32).toString("hex")]);
    await client.query(`INSERT INTO appointments (tenant_id, professional_id, service_id, customer_id, start_at, end_at, service_name, duration_minutes, price_cents, service_version, status, cancel_token, notes) SELECT $1, $2, $3, $4, (base + TIME '14:00') AT TIME ZONE 'America/Sao_Paulo', (base + TIME '15:00') AT TIME ZONE 'America/Sao_Paulo', 'Combo Cabelo + Barba Completo', 60, 7000, 1, 'confirmed', $5, 'demo-session' FROM (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date AS base) x`, [tenantId, profLeo, srvCombo, cust2, randomBytes(32).toString("hex")]);
    await client.query(`INSERT INTO appointments (tenant_id, professional_id, service_id, customer_id, start_at, end_at, service_name, duration_minutes, price_cents, service_version, status, cancel_token, notes) SELECT $1, $2, $3, $4, (base + TIME '16:00') AT TIME ZONE 'America/Sao_Paulo', (base + TIME '16:30') AT TIME ZONE 'America/Sao_Paulo', 'Barba Terapia com Toalha Quente', 30, 3500, 1, 'confirmed', $5, 'demo-session' FROM (SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date AS base) x`, [tenantId, profRicardo, srvBarba, cust3, randomBytes(32).toString("hex")]);
    await client.query(`INSERT INTO demo_creation_log (ip, tenant_id) VALUES ($1, $2)`, [ip, tenantId]);
    await client.query("COMMIT");

    return { ok: true, tenantId, slug, memberId, name: "Dono da Demo", email, expiresAt: expiresAt.toISOString() };
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[createEphemeralDemo]", err);
    return { ok: false, code: "ERROR", error: "Erro ao criar demo temporária." };
  } finally {
    client.release();
  }
}
