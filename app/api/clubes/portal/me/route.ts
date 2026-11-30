import { NextRequest,NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { CLUB_PORTAL_COOKIE, clubPortalIdentity } from '@/lib/club-portal';
import { clubCustomerIdentity } from '@/lib/club-customer-account';
export async function GET(req:NextRequest) {
 if(!pool) return securityHeaders(NextResponse.json({error:'Serviço indisponível'},{status:503}));
 const requestedSlug=req.nextUrl.searchParams.get('slug')||'';
 const requestedTenant=requestedSlug ? await pool.query('SELECT id,slug,name FROM tenants WHERE slug=$1',[requestedSlug]) : null;
 if(requestedSlug && !requestedTenant?.rowCount) return securityHeaders(NextResponse.json({error:'Estabelecimento não encontrado'},{status:404}));
 const account=await clubCustomerIdentity(req,{allowPasswordChange:true});
 const identity=await clubPortalIdentity(req,requestedTenant?.rows[0]?.id);
 if(!identity && !account) {
  const response=securityHeaders(NextResponse.json({authenticated:false,subscriptions:[]},{headers:{'Cache-Control':'no-store'}}));
  response.cookies.delete(CLUB_PORTAL_COOKIE);
  return response;
 }
 if(account && account.mustChangePassword) return securityHeaders(NextResponse.json({authenticated:true,accountType:'customer',mustChangePassword:true,name:account.name,whatsapp:account.whatsapp,cpfMasked:`***.***.***-${account.cpf.slice(-2)}`,subscriptions:[]},{headers:{'Cache-Control':'no-store'}}));
 if(account && !requestedTenant?.rows[0]) return securityHeaders(NextResponse.json({authenticated:true,accountType:'customer',mustChangePassword:false,name:account.name,whatsapp:account.whatsapp,cpfMasked:`***.***.***-${account.cpf.slice(-2)}`,consentMessages:(await pool.query(`SELECT consent_messages FROM club_customer_accounts WHERE id=$1`,[account.id])).rows[0]?.consent_messages===true,subscriptions:[]},{headers:{'Cache-Control':'no-store'}}));
 const tenant=requestedTenant?.rowCount ? requestedTenant : await pool.query('SELECT slug,name FROM tenants WHERE id=$1',[identity!.tenantId]);
 if(!identity) return securityHeaders(NextResponse.json({authenticated:true,accountType:'customer',mustChangePassword:false,name:account!.name,whatsapp:account!.whatsapp,
  cpfMasked:`***.***.***-${account!.cpf.slice(-2)}`,
  consentMessages:(await pool.query(`SELECT consent_messages FROM club_customer_accounts WHERE id=$1`,[account!.id])).rows[0]?.consent_messages===true,
  establishment:tenant.rows[0]?.name,slug:tenant.rows[0]?.slug,subscriptions:[]},{headers:{'Cache-Control':'no-store'}}));
 await pool.query(`UPDATE club_subscriptions SET status='canceled',cancel_at_period_end=false,updated_at=now()
  WHERE tenant_id=$1 AND customer_id=$2 AND status='cancel_at_period_end' AND period_end<=now()`,[identity.tenantId,identity.customerId]);
 const {rows}=await pool.query(`SELECT s.id,s.plan_id,s.status,s.created_at,s.period_start,s.period_end,s.last_payment_at,s.cancel_at_period_end,s.billing_type,s.payment_provider,
 p.name AS plan_name,p.description AS plan_description,p.price_cents,p.cycle_months,
 pp.name AS pending_plan_name,pp.price_cents AS pending_price_cents,pp.cycle_months AS pending_cycle_months,
 COALESCE((SELECT MIN(pay.due_date)::text FROM club_payments pay
   JOIN club_billing_cycles cy ON cy.tenant_id=pay.tenant_id AND cy.id=pay.billing_cycle_id
   WHERE cy.tenant_id=s.tenant_id AND cy.subscription_id=s.id AND pay.status IN ('pending','overdue')),
   CASE WHEN s.period_end>NOW() AND s.status IN ('active','grace','cancel_at_period_end')
     THEN (s.period_end AT TIME ZONE COALESCE(t.timezone,'America/Sao_Paulo'))::date::text ELSE NULL END) AS next_payment_date,
 COALESCE((SELECT SUM(l.delta)::int FROM club_credit_ledger l
   JOIN club_credit_allocations a ON a.tenant_id=l.tenant_id AND a.id=l.allocation_id
   WHERE a.tenant_id=s.tenant_id AND a.subscription_id=s.id AND (a.expires_at IS NULL OR a.expires_at>NOW())),0) AS credit_balance
 FROM club_subscriptions s JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
 LEFT JOIN club_plans pp ON pp.tenant_id=s.tenant_id AND pp.id=s.pending_plan_id
 JOIN tenants t ON t.id=s.tenant_id
 WHERE s.tenant_id=$1 AND s.customer_id=$2 ORDER BY s.created_at DESC LIMIT 50`,[identity.tenantId,identity.customerId]);
 const benefits=await pool.query(`SELECT s.id AS subscription_id,b.id,b.benefit_type,b.credits,b.discount_basis_points,
   COALESCE(sv.name,'Todos os serviços') AS service_name,
   COALESCE((SELECT SUM(l.delta)::int FROM club_credit_allocations a
     JOIN club_credit_ledger l ON l.tenant_id=a.tenant_id AND l.allocation_id=a.id
     WHERE a.tenant_id=s.tenant_id AND a.subscription_id=s.id AND a.benefit_id=b.id
       AND (a.expires_at IS NULL OR a.expires_at>NOW())),0) AS remaining
   FROM club_subscriptions s JOIN club_plan_benefits b ON b.tenant_id=s.tenant_id AND b.plan_id=s.plan_id
   LEFT JOIN services sv ON sv.tenant_id=b.tenant_id AND sv.id=b.service_id
   WHERE s.tenant_id=$1 AND s.customer_id=$2 ORDER BY b.id LIMIT 200`,[identity.tenantId,identity.customerId]);
 const bySubscription=new Map<string,typeof benefits.rows>();
 for(const benefit of benefits.rows){const current=bySubscription.get(benefit.subscription_id)||[];current.push(benefit);bySubscription.set(benefit.subscription_id,current)}
 const legacyCustomer=account?null:await pool.query(`SELECT name,phone,consent_messages FROM customers WHERE tenant_id=$1 AND id=$2`,[identity!.tenantId,identity!.customerId]);
 return securityHeaders(NextResponse.json({authenticated:true,accountType:account?'customer':'legacy',mustChangePassword:account?.mustChangePassword===true,
  name:account?.name || legacyCustomer?.rows[0]?.name,whatsapp:account?.whatsapp || legacyCustomer?.rows[0]?.phone,cpfMasked:account?`***.***.***-${account.cpf.slice(-2)}`:undefined,
  consentMessages:account?(await pool.query(`SELECT consent_messages FROM club_customer_accounts WHERE id=$1`,[account.id])).rows[0]?.consent_messages===true:legacyCustomer?.rows[0]?.consent_messages===true,
  establishment:tenant.rows[0]?.name,slug:tenant.rows[0]?.slug,subscriptions:rows.map(row=>({...row,benefits:bySubscription.get(row.id)||[]}))},{headers:{'Cache-Control':'no-store'}}));
}
