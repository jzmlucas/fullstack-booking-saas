import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { getTenantWhatsappCredentials, numeroConectadoInstancia, obterQrCode, statusInstancia } from "@/lib/whatsapp";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const credentials = await getTenantWhatsappCredentials(auth.user.tenantId);
  if (!credentials) return NextResponse.json({ status: "DESCONECTADO", whatsappPhone: null });

  try {
    const data = await statusInstancia(credentials.instanceName, credentials.instanceToken);
    const state = data?.instance?.state || data?.state || "close";
    const status = state === "open" ? "CONECTADO" : state === "connecting" ? "AGUARDANDO_CONEXAO" : "DESCONECTADO";
    let qrCode = null;
    if (status === "AGUARDANDO_CONEXAO") {
      const qr = await obterQrCode(credentials.instanceName, credentials.instanceToken).catch(() => null);
      qrCode = qr?.base64 || null;
    }

    const whatsappPhone = status === "CONECTADO"
      ? await numeroConectadoInstancia(credentials.instanceName, credentials.instanceToken).catch(() => null)
      : null;
    await pool?.query(
      `UPDATE tenants
          SET whatsapp_status=$2, whatsapp_status_updated_at=NOW(),
              whatsapp_phone=COALESCE($3,whatsapp_phone)
        WHERE id=$1`,
      [auth.user.tenantId, status, whatsappPhone],
    );
    return NextResponse.json({
      status,
      instance: credentials.instanceName,
      qrCode,
      whatsappPhone: whatsappPhone || credentials.whatsappPhone || null,
    });
  } catch (error) {
    console.error("[whatsapp status]", error);
    return NextResponse.json({ status: "ERRO", error: "Não foi possível verificar o WhatsApp agora. Tente novamente em instantes." }, { status: 502 });
  }
}
