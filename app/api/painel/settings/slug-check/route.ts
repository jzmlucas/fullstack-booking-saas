import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { slugSchema } from "@/lib/api-validation";
import { isValidSlug } from "@/lib/utils";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!pool) return NextResponse.json({ status: "error", error: "Serviço indisponível." }, { status: 503 });
  const parsed = slugSchema.safeParse(request.nextUrl.searchParams.get("slug") || "");
  if (!parsed.success) return NextResponse.json({ status: "invalid", error: "Use letras minúsculas, números e hífen." });
  const valid = isValidSlug(parsed.data);
  if (!valid.valid) return NextResponse.json({ status: "invalid", error: valid.error });
  try {
    const { rows } = await pool.query(
      `SELECT EXISTS (SELECT 1 FROM tenants WHERE LOWER(slug)=LOWER($1) AND id <> $2) AS in_use,
              EXISTS (SELECT 1 FROM tenant_slug_history WHERE LOWER(slug)=LOWER($1)) AS historical`,
      [parsed.data, auth.user.tenantId]
    );
    const available = !rows[0]?.in_use && !rows[0]?.historical;
    return NextResponse.json({ status: available ? "available" : "taken", error: available ? "" : "Este endereço já está em uso." });
  } catch {
    return NextResponse.json({ status: "error", error: "Não foi possível verificar o endereço. Tente novamente." }, { status: 503 });
  }
}
