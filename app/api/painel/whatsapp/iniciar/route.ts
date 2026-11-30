import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  criarInstancia,
  obterPairingCode,
  obterQrCode,
  getTenantWhatsappCredentials,
} from "@/lib/whatsapp";
import { parseJson, phoneSchema } from "@/lib/api-validation";
import { z } from "zod";
import { normalizeWhatsAppPhone } from "@/lib/utils";

const Schema = z.object({
  phone: phoneSchema.optional(),
}).strict();

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const parsed = await parseJson(request, Schema);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    let credentials: { instanceName: string; instanceToken: string } | null =
      await getTenantWhatsappCredentials(auth.user.tenantId);
    let created: Awaited<ReturnType<typeof criarInstancia>> | null = null;

    if (!credentials) {
      created = await criarInstancia(auth.user.tenantId);
      credentials = {
        instanceName: created.instanceName,
        instanceToken: created.instanceToken,
      };
    }

    if (!credentials?.instanceName || !credentials.instanceToken) {
      throw new Error("Credenciais da instância WhatsApp indisponíveis.");
    }

    let phone: string | undefined;
    if (parsed.data.phone) {
      try {
        phone = normalizeWhatsAppPhone(parsed.data.phone);
      } catch {
        return NextResponse.json({ error: "Informe um número brasileiro válido com DDD, com ou sem +55." }, { status: 400 });
      }
    }

    const connection = phone
      ? await obterPairingCode(
          credentials.instanceName,
          credentials.instanceToken,
          phone
        )
      : await obterQrCode(
          credentials.instanceName,
          credentials.instanceToken
        );

    return NextResponse.json({
      success: true,
      instance: credentials.instanceName,
      qrCode: connection?.base64 ?? created?.data?.qrcode?.base64 ?? null,
      pairingCode: connection?.pairingCode ?? null,
      status: "AGUARDANDO_CONEXAO",
    });
  } catch (error: unknown) {
    console.error("[whatsapp connect]", error);
    return NextResponse.json({ error: "Não foi possível conectar o WhatsApp agora. Tente novamente em instantes." }, { status: 502 });
  }
}
