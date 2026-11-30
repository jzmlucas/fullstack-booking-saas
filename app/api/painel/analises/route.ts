import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { sameOriginRequest, securityHeaders } from "@/lib/security";
import { localAnalysisPreviewAllowed } from "@/lib/ai-analysis-local-preview";
import { GET as listAnalysisReports, POST as generateReport } from "./analysis-handlers";

export const dynamic = "force-dynamic";

const unavailable = () => securityHeaders(NextResponse.json(
  { error: "Análise com IA estará disponível em breve." },
  { status: 503 },
));

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return securityHeaders(NextResponse.json({ error: "Análises com IA não estão disponíveis na demonstração." }, { status: 403 }));
  if (process.env.AI_ANALYSIS_ENABLED === "true") return listAnalysisReports(request);
  if (localAnalysisPreviewAllowed(auth.user.tenantSlug)) return listAnalysisReports(request, true);
  return unavailable();
}

export async function POST(request: NextRequest) {
  const origin = sameOriginRequest(request);
  if (!origin.allowed) return securityHeaders(NextResponse.json({ error: "Origem da solicitação inválida." }, { status: 403 }));
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return securityHeaders(NextResponse.json({ error: "Análises com IA não estão disponíveis na demonstração." }, { status: 403 }));
  if (process.env.AI_ANALYSIS_ENABLED === "true") return generateReport(request);
  return unavailable();
}
