import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";

const MAX_BYTES = 200_000;
function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request, {type:"user",value:auth.user.id},{type:"tenant",value:auth.user.tenantId}));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},{status:503}));
  const form = await request.formData();
  const id = String(form.get("professionalId") || "");
  const file = form.get("file");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(file instanceof File)) return securityHeaders(NextResponse.json({error:"Profissional ou imagem inválidos."},{status:400}));
  if (file.size <= 0 || file.size > MAX_BYTES) return securityHeaders(NextResponse.json({error:"A imagem deve ter no máximo 200 KB."},{status:400}));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWebp(bytes)) return securityHeaders(NextResponse.json({error:"Envie a imagem convertida para WebP."},{status:415}));
  const {rows} = await pool.query(
    `UPDATE professionals
        SET avatar_webp=$3, avatar_size_bytes=$4, avatar_url=NULL, avatar_updated_at=NOW()
      WHERE id=$1 AND tenant_id=$2 AND is_active=true
      RETURNING id, avatar_updated_at`,
    [id, auth.user.tenantId, Buffer.from(bytes), bytes.byteLength]
  );
  if (!rows[0]) return securityHeaders(NextResponse.json({error:"Profissional não encontrado."},{status:404}));
  const version = rows[0].avatar_updated_at ? new Date(rows[0].avatar_updated_at).getTime() : Date.now();
  return securityHeaders(NextResponse.json({success:true, avatarUrl:`/api/painel/professionals/media?professionalId=${encodeURIComponent(id)}&v=${version}`}));
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!pool) return securityHeaders(NextResponse.json({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},{status:503}));
  const id = new URL(request.url).searchParams.get("professionalId") || "";
  const {rowCount} = await pool.query(`UPDATE professionals SET avatar_webp=NULL, avatar_size_bytes=NULL, avatar_updated_at=NOW() WHERE id=$1 AND tenant_id=$2`, [id,auth.user.tenantId]);
  return securityHeaders(NextResponse.json({success:true,removed:(rowCount ?? 0)>0}));
}

export async function GET(request: NextRequest) {
  const id = new URL(request.url).searchParams.get("professionalId") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found",{status:404});
  if (!pool) return new NextResponse("Not found",{status:404});
  const {rows}=await pool.query(`SELECT avatar_webp FROM professionals WHERE id=$1 AND is_active=true LIMIT 1`,[id]);
  if (!rows[0]?.avatar_webp) return new NextResponse("Not found",{status:404});
  return new NextResponse(rows[0].avatar_webp,{headers:{"Content-Type":"image/webp","Cache-Control":"public, max-age=31536000, immutable","X-Content-Type-Options":"nosniff"}});
}
