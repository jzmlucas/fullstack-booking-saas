import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { requireAccount, listEstablishments } from "@/lib/account-auth";
import { parseJson } from "@/lib/api-validation";
import { isValidSlug } from "@/lib/utils";
import { getAccessState } from "@/lib/billing-access";
import {
  enforceRateLimit,
  rateLimitDimensions,
  RATE_LIMITS,
  rateLimitResponse,
} from "@/lib/rate-limit";
const Schema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: z.string().trim().min(3).max(30),
    plan: z.enum(["essencial", "profissional", "equipe"]),
    phone: z.string().trim().max(30).optional(),
  })
  .strict();
export async function GET(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("errorResponse" in auth) return auth.errorResponse;
  const units = await listEstablishments(auth.user.user_id);
  return NextResponse.json({
    account: {
      name: auth.user.name,
      email: auth.user.email,
      documentMasked: auth.user.document
        ? `***${auth.user.document.slice(-4)}`
        : null,
      limit:
        auth.user.establishment_limit +
        auth.user.additional_establishment_slots,
      canCreate: !!auth.user.account_id && !auth.user.is_demo,
      trialUsed: !!auth.user.trial_used_at,
    },
    establishments: units.map((t) => ({
      ...t,
      access: getAccessState(t, new Date(), t.timezone),
    })),
  });
}
export async function POST(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!auth.user.account_id || auth.user.is_demo)
    return NextResponse.json(
      { error: "Somente o responsável pode adicionar estabelecimentos." },
      { status: 403 },
    );
  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.panelSensitive,
    rateLimitDimensions(request, { type: "user", value: auth.user.user_id }),
  );
  if (!rate.allowed) return rateLimitResponse(rate);
  const parsed = await parseJson(request, Schema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const data = parsed.data;
  const slug = data.slug.toLowerCase();
  const check = isValidSlug(slug);
  if (!check.valid)
    return NextResponse.json({ error: check.error }, { status: 422 });
  if (!pool)
    return NextResponse.json(
      { error: "Serviço indisponível." },
      { status: 503 },
    );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const {
      rows: [account],
    } = await client.query(
      `SELECT * FROM accounts WHERE id=$1 AND owner_user_id=$2 FOR UPDATE`,
      [auth.user.account_id, auth.user.user_id],
    );
    if (!account?.document) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          error:
            "Configure o CPF/CNPJ da conta antes de adicionar uma unidade.",
        },
        { status: 422 },
      );
    }
    const {
      rows: [count],
    } = await client.query(
      `SELECT count(*)::integer AS count FROM tenants WHERE account_id=$1`,
      [account.id],
    );
    if (
      count.count >=
      account.establishment_limit + account.additional_establishment_slots
    ) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          error: "Limite de estabelecimentos atingido.",
          code: "ESTABLISHMENT_LIMIT",
        },
        { status: 409 },
      );
    }
    // Serializes slug allocation with signup and checks historical slugs too.
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, [
      `register-slug:${slug}`,
    ]);
    const {
      rows: [existing],
    } = await client.query(
      `SELECT 1 FROM tenants WHERE slug=$1 UNION ALL SELECT 1 FROM tenant_slug_history WHERE slug=$1 LIMIT 1`,
      [slug],
    );
    if (existing) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Este link já está em uso." },
        { status: 409 },
      );
    }
    const {
      rows: [tenant],
    } = await client.query(
      `INSERT INTO tenants(account_id,name,slug,description,plan,contact_phone,primary_color,theme_preset)
    VALUES($1,$2,$3,$4,$5,$6,'#0DB88D','default-green') RETURNING id,slug`,
      [
        account.id,
        data.name,
        slug,
        `Agendamentos online para ${data.name}`,
        data.plan,
        data.phone || null,
      ],
    );
    await client.query(
      `INSERT INTO tenant_members(tenant_id,user_id,name,email,password_hash,role,is_active,email_verified,email_verified_at)
    SELECT $1,id,name,email,password_hash,'owner',true,email_verified,email_verified_at FROM account_users WHERE id=$2`,
      [tenant.id, auth.user.user_id],
    );
    await client.query(
      `INSERT INTO tenant_business_hours(tenant_id,day_of_week,is_open,open_time,close_time)
    SELECT $1,d,d BETWEEN 1 AND 5,'09:00'::time,'18:00'::time FROM generate_series(0,6) d`,
      [tenant.id],
    );
    await client.query("COMMIT");
    return NextResponse.json(
      { success: true, tenant, redirectUrl: `/painel/${tenant.slug}/plano` },
      { status: 201 },
    );
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505")
      return NextResponse.json(
        { error: "Este link já está em uso." },
        { status: 409 },
      );
    if (error.constraint === "account_establishment_limit")
      return NextResponse.json(
        { error: "Limite de estabelecimentos atingido." },
        { status: 409 },
      );
    console.error("[create establishment]", error.code);
    return NextResponse.json(
      { error: "Não foi possível criar o estabelecimento." },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAccount(request);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!auth.user.account_id || auth.user.is_demo)
    return NextResponse.json({ error: "Somente o responsável pode remover estabelecimentos." }, { status: 403 });
  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.panelSensitive,
    rateLimitDimensions(request, { type: "user", value: auth.user.user_id }),
  );
  if (!rate.allowed) return rateLimitResponse(rate);
  const parsed = await parseJson(request, z.object({ tenantId: z.string().uuid() }).strict());
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!pool) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [account] } = await client.query(
      `SELECT id FROM accounts WHERE id=$1 AND owner_user_id=$2 FOR UPDATE`,
      [auth.user.account_id, auth.user.user_id],
    );
    if (!account) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Somente o responsável pode remover estabelecimentos." }, { status: 403 });
    }
    const { rows: [tenant] } = await client.query(
      `SELECT t.id,t.name FROM tenants t JOIN tenant_members m ON m.tenant_id=t.id
       WHERE t.id=$1 AND t.account_id=$2 AND m.user_id=$3 AND m.role='owner' AND m.is_active=true
       FOR UPDATE OF t`,
      [parsed.data.tenantId, account.id, auth.user.user_id],
    );
    if (!tenant) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Estabelecimento não encontrado nesta conta." }, { status: 404 });
    }
    const { rows: [count] } = await client.query(`SELECT count(*)::int AS count FROM tenants WHERE account_id=$1`, [account.id]);
    if (count.count <= 1) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "A conta precisa manter pelo menos um estabelecimento.", code: "LAST_ESTABLISHMENT" }, { status: 409 });
    }

    const { rows: [obligations] } = await client.query(
      `SELECT
        EXISTS (SELECT 1 FROM club_subscriptions s WHERE s.tenant_id=$1 AND s.status NOT IN ('canceled','expired')) AS club_subscription,
        EXISTS (SELECT 1 FROM club_billing_cycles c WHERE c.tenant_id=$1 AND c.status IN ('pending','overdue')) AS club_cycle,
        EXISTS (SELECT 1 FROM club_payments p WHERE p.tenant_id=$1 AND p.status IN ('pending','overdue')) AS club_payment,
        EXISTS (SELECT 1 FROM tenants t WHERE t.id=$1 AND (
          t.pending_plan_payment_id IS NOT NULL OR t.asaas_subscription_id IS NOT NULL OR
          t.subscription_status IN ('active','past_due')
        )) AS establishment_billing`,
      [tenant.id],
    );
    if (obligations.club_subscription || obligations.club_cycle || obligations.club_payment || obligations.establishment_billing) {
      await client.query("ROLLBACK");
      return NextResponse.json({
        error: "Resolva ou encerre todas as assinaturas e cobranças pendentes antes de remover este estabelecimento.",
        code: "FINANCIAL_OBLIGATIONS",
      }, { status: 409 });
    }

    await client.query(`DELETE FROM tenants WHERE id=$1 AND account_id=$2`, [tenant.id, account.id]);
    await client.query("COMMIT");
    return NextResponse.json({ success: true, deletedName: tenant.name });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[delete establishment]", error.code || "unknown");
    return NextResponse.json({ error: "Não foi possível remover o estabelecimento. Nenhum dado foi alterado." }, { status: 500 });
  } finally {
    client.release();
  }
}
