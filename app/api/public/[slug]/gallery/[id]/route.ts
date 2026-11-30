import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { slugSchema } from "@/lib/api-validation";
import { securityHeaders } from "@/lib/security";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!slugSchema.safeParse(slug).success || !/^[0-9a-f-]{36}$/i.test(id) || !pool) return new NextResponse("Imagem não encontrada.", { status: 404 });
  let rows;
  try { ({ rows } = await pool.query(
    `SELECT g.image_webp, g.updated_at FROM tenant_gallery_images g
      JOIN tenants t ON t.id=g.tenant_id WHERE t.slug=$1 AND g.id=$2 LIMIT 1`,
    [slug, id]
  )); } catch (error) {
    if ((error as { code?: string })?.code === "42P01") return securityHeaders(NextResponse.json({ error: "A galeria ainda não foi habilitada no banco. Aplique a migration 063_tenant_gallery.sql.", code: "GALLERY_SCHEMA_MISSING" }, { status: 503 }));
    throw error;
  }
  if (!rows[0]) return new NextResponse("Imagem não encontrada.", { status: 404 });
  return securityHeaders(new NextResponse(new Uint8Array(rows[0].image_webp), { headers: {
    "Content-Type": "image/webp",
    "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
    "X-Content-Type-Options": "nosniff",
    ETag: `"${new Date(rows[0].updated_at).getTime()}"`,
  } }));
}
