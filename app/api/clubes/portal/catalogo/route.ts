import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { getClubPaymentReadiness } from '@/lib/club-payment-readiness';

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get('slug')?.trim().toLowerCase() || '';
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return securityHeaders(NextResponse.json({ error: 'Informe o estabelecimento.' }, { status: 400 }));
  if (!pool) return securityHeaders(NextResponse.json({ error: 'Serviço indisponível' }, { status: 503 }));
  const { rows } = await pool.query(`SELECT t.id AS tenant_id, t.name AS tenant_name,
    t.address_postal_code,t.address_street,t.address_number,t.address_complement,t.address_neighborhood,t.address_city,t.address_state,t.address_latitude,t.address_longitude,
    p.id, p.name, p.slug, p.description, p.price_cents, p.cycle_months, p.max_members,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('name',COALESCE(s.name,'Todos os serviços'),'credits',b.credits,'type',b.benefit_type,'discountBasisPoints',b.discount_basis_points)
      ORDER BY s.name NULLS FIRST) FROM club_plan_benefits b
      LEFT JOIN services s ON s.tenant_id=b.tenant_id AND s.id=b.service_id
      WHERE b.tenant_id=p.tenant_id AND b.plan_id=p.id),'[]'::jsonb) AS benefits
    FROM tenants t LEFT JOIN club_plans p ON p.tenant_id=t.id AND p.status='published'
    WHERE t.slug=$1 ORDER BY p.price_cents,p.name`, [slug]);
  if (!rows.length) return securityHeaders(NextResponse.json({ error: 'Estabelecimento não encontrado' }, { status: 404 }));
  const payments = await getClubPaymentReadiness(pool, rows[0].tenant_id);
  const first = rows[0];
  return securityHeaders(NextResponse.json({ establishment: first.tenant_name, paymentsEnabled: payments.enabled, address: { postalCode: first.address_postal_code, street: first.address_street, number: first.address_number, complement: first.address_complement, neighborhood: first.address_neighborhood, city: first.address_city, state: first.address_state, latitude: first.address_latitude, longitude: first.address_longitude }, plans: rows.filter(row => row.id).map(({ tenant_name, tenant_id, address_postal_code, address_street, address_number, address_complement, address_neighborhood, address_city, address_state, address_latitude, address_longitude, ...plan }) => plan) }, { headers: { 'Cache-Control': 'no-store' } }));
}
