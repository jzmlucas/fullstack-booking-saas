import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";

type Props = { params: Promise<{ slug: string }> };

export async function GET(_request: NextRequest, { params }: Props) {
  const { slug } = await params;
  if (!pool) return securityHeaders(NextResponse.json({ error: "Imagem indisponível." }, { status: 503 }));

  const { rows } = await pool.query(
    `SELECT public_logo_webp, public_logo_updated_at
       FROM tenants
      WHERE slug = $1
      LIMIT 1`,
    [slug]
  );
  const row = rows[0];
  if (!row?.public_logo_webp) {
    return securityHeaders(NextResponse.json({ error: "Logo não encontrada." }, { status: 404 }));
  }

  const response = new NextResponse(row.public_logo_webp, {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
      ...(row.public_logo_updated_at ? { ETag: `"${new Date(row.public_logo_updated_at).getTime()}"` } : {}),
    },
  });
  return securityHeaders(response);
}
