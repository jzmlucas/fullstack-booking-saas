import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { verifyClubMpSignature } from "@/lib/club-mercadopago-webhook-signature";
import { reconcileAnalysisPix } from "@/lib/ai-analysis-mp";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  const rate = await enforceRateLimit(request, RATE_LIMITS.webhook);
  if (!rate.allowed) return rateLimitResponse(rate);
  const secret = process.env.CLUB_MP_WEBHOOK_SECRET;
  if (!secret || !pool) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > 65536) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let body: { type?: unknown; data?: { id?: unknown } };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const queryId = request.nextUrl.searchParams.get("data.id") || request.nextUrl.searchParams.get("id");
  const bodyId = body?.data?.id;
  const id = queryId || (typeof bodyId === "string" || typeof bodyId === "number" ? String(bodyId) : null);
  if (!verifyClubMpSignature({ signature: request.headers.get("x-signature"), requestId: request.headers.get("x-request-id"), dataId: id, secret })) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (queryId && bodyId != null && String(bodyId) !== queryId) return NextResponse.json({ error: "Conflicting ID" }, { status: 400 });
  if (body.type !== "payment") return NextResponse.json({ result: "ignored" });
  try { await reconcileAnalysisPix(pool, id!); return NextResponse.json({ success: true }); }
  catch (error) { console.error("[ai-analysis-mp-webhook]", error instanceof Error ? error.name : "unknown"); return NextResponse.json({ error: "Retry later" }, { status: 503 }); }
}
