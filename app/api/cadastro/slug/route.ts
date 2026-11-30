import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { isValidSlug } from "@/lib/utils";
import { securityHeaders } from "@/lib/security";
import { slugSchema } from "@/lib/api-validation";

export async function GET(request: NextRequest) {
  if (!pool) return securityHeaders(NextResponse.json({ available: false, error: "Serviço indisponível." }, { status: 503 }));
  const raw = request.nextUrl.searchParams.get("slug")?.trim().toLowerCase() || "";
  const parsed = slugSchema.safeParse(raw);
  if (!parsed.success) return securityHeaders(NextResponse.json({ available: false, error: "Digite um endereço válido." }, { status: 200 }));
  const check = isValidSlug(parsed.data);
  if (!check.valid) return securityHeaders(NextResponse.json({ available: false, error: check.error }, { status: 200 }));
  try {
    const { rows } = await pool.query(
      `SELECT EXISTS (SELECT 1 FROM tenants WHERE LOWER(slug)=LOWER($1)) AS current_in_use,
              EXISTS (SELECT 1 FROM tenant_slug_history WHERE LOWER(slug)=LOWER($1)) AS historical_in_use`,
      [parsed.data]
    );
    const available = !rows[0]?.current_in_use && !rows[0]?.historical_in_use;
    return securityHeaders(NextResponse.json({ available, slug: parsed.data, message: available ? "Disponível" : "Já está em uso." }));
  } catch (error) {
    console.error("[cadastro slug availability]", error);
    return securityHeaders(NextResponse.json({ available: false, error: "Não foi possível verificar agora." }, { status: 503 }));
  }
}
