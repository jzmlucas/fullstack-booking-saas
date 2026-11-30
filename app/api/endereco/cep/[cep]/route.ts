import { NextRequest, NextResponse } from "next/server";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { enforceRateLimit, RATE_LIMITS, rateLimitResponse } from "@/lib/rate-limit";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ cep: string }> }) {
  const { cep: rawCep } = await params;
  const cep = rawCep.replace(/\D/g, "");
  if (!/^\d{8}$/.test(cep)) return securityHeaders(NextResponse.json({ error: "Informe um CEP válido com 8 dígitos." }, { status: 400 }));
  const rate = await enforceRateLimit(_request, RATE_LIMITS.publicRead, [{ type: "ip", value: clientIpFrom(_request) }]);
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));
  try {
    const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(5000), cache: "force-cache", next: { revalidate: 86400 } });
    if (!response.ok) throw new Error("CEP lookup unavailable");
    const data = await response.json();
    if (data.erro) return securityHeaders(NextResponse.json({ error: "CEP não encontrado. Confira o número ou preencha o endereço manualmente." }, { status: 404 }));
    return securityHeaders(NextResponse.json({ postalCode: cep, street: data.logradouro || "", complement: data.complemento || "", neighborhood: data.bairro || "", city: data.localidade || "", state: data.uf || "" }, { headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } }));
  } catch {
    return securityHeaders(NextResponse.json({ error: "Não foi possível consultar o CEP agora. Você pode preencher o endereço manualmente." }, { status: 503 }));
  }
}
