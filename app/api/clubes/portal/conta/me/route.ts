import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { clubCustomerIdentity } from "@/lib/club-customer-account";
import { securityHeaders } from "@/lib/security";

export async function GET(req: NextRequest) {
  const account = await clubCustomerIdentity(req, { allowPasswordChange: true });
  if (!account) return securityHeaders(NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } }));
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço indisponível." }, { status: 503 }));
  const prefs = await pool.query(`SELECT consent_messages FROM club_customer_accounts WHERE id=$1`, [account.id]);
  if (account.mustChangePassword) return securityHeaders(NextResponse.json({ authenticated: true, mustChangePassword: true,
    name: account.name, whatsapp: account.whatsapp, cpfMasked: `***.***.***-${account.cpf.slice(-2)}`,
    subscriptions: [] }, { headers: { "Cache-Control": "no-store" } }));
  const result = await pool.query(`SELECT t.name AS establishment,t.slug,s.id,s.status,p.name AS plan_name,p.price_cents,
    s.period_end FROM club_customer_tenant_links l
    JOIN tenants t ON t.id=l.tenant_id
    JOIN club_subscriptions s ON s.tenant_id=l.tenant_id AND s.customer_id=l.customer_id
    JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
    WHERE l.account_id=$1 ORDER BY s.created_at DESC LIMIT 100`, [account.id]);
  return securityHeaders(NextResponse.json({ authenticated: true, name: account.name,
    whatsapp: account.whatsapp, cpfMasked: `***.***.***-${account.cpf.slice(-2)}`, consentMessages: prefs.rows[0]?.consent_messages === true,
    mustChangePassword: account.mustChangePassword,
    subscriptions: result.rows }, { headers: { "Cache-Control": "no-store" } }));
}
