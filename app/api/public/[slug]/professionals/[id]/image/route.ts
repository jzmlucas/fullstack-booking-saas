import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  if (!pool) return new NextResponse("Not found", { status: 404 });
  const { rows } = await pool.query(
    `SELECT p.avatar_webp
       FROM professionals p
       JOIN tenants t ON t.id = p.tenant_id
      WHERE t.slug = $1 AND p.id = $2 AND p.is_active = true
      LIMIT 1`,
    [slug, id]
  );
  if (!rows[0]?.avatar_webp) return new NextResponse("Not found", { status: 404 });
  const response = new NextResponse(new Uint8Array(rows[0].avatar_webp), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
  return securityHeaders(response);
}
