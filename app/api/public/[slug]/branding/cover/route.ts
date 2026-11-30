import { NextResponse } from "next/server";
import { slugSchema } from "@/lib/api-validation";
import { pool } from "@/lib/db";
import { findTenantBySlug } from "@/lib/server-data";
import { securityHeaders } from "@/lib/security";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const parsed = slugSchema.safeParse((await params).slug);
  if (!parsed.success || !pool) return new NextResponse("Not found", { status: 404 });
  const tenant = await findTenantBySlug(parsed.data);
  if (!tenant) return new NextResponse("Not found", { status: 404 });
  const { rows } = await pool.query(`SELECT public_cover_webp FROM tenants WHERE id=$1`, [tenant.id]);
  if (!rows[0]?.public_cover_webp) return new NextResponse("Not found", { status: 404 });
  return securityHeaders(new NextResponse(new Uint8Array(rows[0].public_cover_webp), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } }));
}
