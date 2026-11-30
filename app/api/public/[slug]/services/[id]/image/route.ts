import { NextResponse } from "next/server";
import { slugSchema } from "@/lib/api-validation";
import { pool } from "@/lib/db";
import { findTenantBySlug } from "@/lib/server-data";
import { securityHeaders } from "@/lib/security";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug: rawSlug, id } = await params;
  const slug = slugSchema.safeParse(rawSlug);
  if (!slug.success || !/^[0-9a-f-]{36}$/i.test(id) || !pool) return new NextResponse("Not found", { status: 404 });
  const tenant = await findTenantBySlug(slug.data);
  if (!tenant) return new NextResponse("Not found", { status: 404 });
  const { rows } = await pool.query(`SELECT image_webp FROM services WHERE tenant_id=$1 AND id=$2 AND is_active=true`, [tenant.id, id]);
  if (!rows[0]?.image_webp) return new NextResponse("Not found", { status: 404 });
  return securityHeaders(new NextResponse(new Uint8Array(rows[0].image_webp), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } }));
}
