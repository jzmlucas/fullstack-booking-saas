import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enqueueWhatsApp } from "@/lib/whatsapp-jobs";
import { normalizeIndividualDestination } from "@/lib/whatsapp-policy";

const mutation = z.object({
  contact: z.string().min(10).max(20),
  action: z.enum(["take", "resume", "reply"]),
  text: z.string().trim().min(1).max(2000).optional(),
}).strict();

async function authorized(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  return "errorResponse" in auth ? { error: auth.errorResponse } as const
    : auth.user.isDemo ? { error: NextResponse.json({ error: "O atendente com IA não está disponível na demonstração." }, { status: 403 }) } as const
    : { tenantId: auth.user.tenantId } as const;
}

export async function GET(request: NextRequest) {
  const auth = await authorized(request);
  if ("error" in auth) return auth.error;
  if (!pool) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });
  const contact = request.nextUrl.searchParams.get("contact");
  if (contact) {
    let phone: string;
    try { phone = normalizeIndividualDestination(contact); } catch { return NextResponse.json({ error: "Contato inválido." }, { status: 400 }); }
    const { rows } = await pool.query(`SELECT direction,content,status,created_at,sent_at FROM whatsapp_messages
      WHERE tenant_id=$1 AND recipient=$2 AND message_type='TEXT' ORDER BY created_at DESC LIMIT 100`, [auth.tenantId, phone]);
    return NextResponse.json({ messages: rows.reverse() });
  }
  const { rows } = await pool.query(`SELECT c.contact,c.status,c.last_interaction_at,
      (SELECT content FROM whatsapp_messages m WHERE m.tenant_id=c.tenant_id AND m.recipient=c.contact
       ORDER BY created_at DESC LIMIT 1) AS last_message
    FROM chatbot_conversations c WHERE c.tenant_id=$1 ORDER BY c.last_interaction_at DESC LIMIT 100`, [auth.tenantId]);
  return NextResponse.json({ conversations: rows });
}

export async function POST(request: NextRequest) {
  const auth = await authorized(request);
  if ("error" in auth) return auth.error;
  if (!pool) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });
  const parsed = mutation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  let phone: string;
  try { phone = normalizeIndividualDestination(parsed.data.contact); } catch { return NextResponse.json({ error: "Contato inválido." }, { status: 400 }); }
  if (parsed.data.action === "reply" && !parsed.data.text) return NextResponse.json({ error: "Escreva a mensagem." }, { status: 400 });
  const status = parsed.data.action === "resume" ? "bot" : "human";
  await pool.query(`INSERT INTO chatbot_conversations(tenant_id,contact,status,last_interaction_at)
    VALUES($1,$2,$3,NOW()) ON CONFLICT(tenant_id,contact) DO UPDATE
    SET status=$3,pending_action=NULL,last_interaction_at=NOW()`, [auth.tenantId, phone, status]);
  if (parsed.data.action === "reply") {
    await enqueueWhatsApp("chatbot", { tenantId: auth.tenantId, kind: "chatbot", recipient: phone,
      text: parsed.data.text, priority: 4, manual: true }, { priority: 4 });
  }
  return NextResponse.json({ success: true, status });
}
