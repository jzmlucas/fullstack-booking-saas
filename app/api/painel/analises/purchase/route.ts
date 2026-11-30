import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { sameOriginRequest, securityHeaders } from "@/lib/security";
import { purchaseAnalysis } from "./purchase-handler";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return securityHeaders(NextResponse.json({ error: "Análises com IA não estão disponíveis na demonstração." }, { status: 403 }));
  if (!pool) return securityHeaders(NextResponse.json({ error: "Banco indisponível." }, { status: 503 }));
  const id = request.nextUrl.searchParams.get("id");
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) return securityHeaders(NextResponse.json({ error: "Compra inválida." }, { status: 400 }));
  const found = await pool.query<{ id: string; status: string; pix_code: string | null; pix_qr_base64: string | null; generation_attempts: number; report_id: string | null; report_status: string | null }>(`SELECT p.id,p.status,p.pix_code,p.pix_qr_base64,p.generation_attempts,r.id AS report_id,r.status AS report_status FROM ai_analysis_purchases p LEFT JOIN LATERAL (SELECT id,status FROM ai_analysis_reports WHERE tenant_id=p.tenant_id AND purchase_id=p.id ORDER BY created_at DESC LIMIT 1) r ON true WHERE p.tenant_id=$2 AND p.provider='mercadopago' AND ($1::uuid IS NULL OR p.id=$1) AND ($1::uuid IS NOT NULL OR p.status IN ('pending','paid','reserved')) ORDER BY p.created_at DESC LIMIT 1`, [id || null, auth.user.tenantId]);
  const order = found.rows[0];
  if (!order) return securityHeaders(NextResponse.json(id ? { error: "Compra não encontrada." } : { purchase: null }, { status: id ? 404 : 200 }));
  return securityHeaders(NextResponse.json({ id: order.id, status: order.status, qrCode: order.pix_code, qrCodeBase64: order.pix_qr_base64, generationAttempts: order.generation_attempts, reportId: order.report_status === "complete" ? order.report_id : null, reportStatus: order.report_status }));
}

export async function POST(request: NextRequest) {
  if (!sameOriginRequest(request).allowed) return securityHeaders(NextResponse.json({ error: "Origem inválida." }, { status: 403 }));
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return securityHeaders(NextResponse.json({ error: "Análises com IA não estão disponíveis na demonstração." }, { status: 403 }));
  if (process.env.AI_ANALYSIS_ENABLED !== "true" || process.env.AI_ANALYSIS_PURCHASES_ENABLED !== "true") return securityHeaders(NextResponse.json({ error: "Compra de análises ainda não disponível." }, { status: 503 }));
  if (!process.env.CLUB_MP_CLIENT_ID || !process.env.CLUB_MP_CLIENT_SECRET || !process.env.CLUB_MP_WEBHOOK_SECRET || !process.env.GEMINI_API_KEY) return securityHeaders(NextResponse.json({ error: "Cobrança indisponível." }, { status: 503 }));
  return purchaseAnalysis(request);
}
