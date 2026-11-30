import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { sameOriginRequest, securityHeaders } from "@/lib/security";

export async function POST(request: NextRequest) {
  if (!sameOriginRequest(request).allowed) return securityHeaders(NextResponse.json({ error: "Origem inválida." }, { status: 403 }));
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return securityHeaders(NextResponse.json({ error: "Análises com IA não estão disponíveis na demonstração." }, { status: 403 }));
  if (!pool) return securityHeaders(NextResponse.json({ error: "Banco indisponível." }, { status: 503 }));
  let id: string;
  try { const body = await request.json() as { id?: string }; id = body.id || ""; }
  catch { return securityHeaders(NextResponse.json({ error: "JSON inválido." }, { status: 400 })); }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return securityHeaders(NextResponse.json({ error: "Compra inválida." }, { status: 400 }));
  const changed = await pool.query(`UPDATE ai_analysis_purchases SET generation_attempts=0,next_attempt_at=NOW() WHERE id=$1 AND tenant_id=$2 AND provider='mercadopago' AND status='paid' AND generation_attempts>=3 RETURNING id`, [id, auth.user.tenantId]);
  if (!changed.rowCount) return securityHeaders(NextResponse.json({ error: "Esta análise não pode ser reiniciada." }, { status: 409 }));
  return securityHeaders(NextResponse.json({ status: "queued" }));
}
