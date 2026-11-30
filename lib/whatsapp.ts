import { decryptSecret, encryptSecret } from "./secret-box";
import { pool } from "./db";
import crypto from "node:crypto";
import { individualPhoneFromJid, normalizeIndividualDestination } from "./whatsapp-policy";

const EVO_URL = (process.env.EVOLUTION_API_URL || "http://evolution:8080").replace(/\/$/, "");
const GLOBAL_KEY = process.env.EVOLUTION_API_KEY || "";
const WEBHOOK_SECRET = process.env.EVOLUTION_WEBHOOK_SECRET || "";

function requireConfig() {
  if (!GLOBAL_KEY) throw new Error("EVOLUTION_API_KEY não configurada.");
  if (!WEBHOOK_SECRET) throw new Error("EVOLUTION_WEBHOOK_SECRET não configurada.");
}

function headers(key = GLOBAL_KEY) {
  return { "Content-Type": "application/json", apikey: key };
}

async function evo(path: string, init: RequestInit = {}, key = GLOBAL_KEY) {
  requireConfig();
  const response = await fetch(`${EVO_URL}${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(20_000),
    headers: { ...headers(key), ...(init.headers || {}) },
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = body?.response?.message?.[0] || body?.message || body?.error || `Evolution HTTP ${response.status}`;
    throw new Error(String(msg));
  }
  return body;
}

export function instanceNameForTenant(tenantId: string) {
  return `est_${tenantId.replace(/[^a-zA-Z0-9]/g, "").toLowerCase()}`;
}

export async function criarInstancia(tenantId: string) {
  if (!pool) throw new Error("PostgreSQL obrigatório.");
  requireConfig();
  const instanceName = instanceNameForTenant(tenantId);
  const instanceToken = crypto.randomBytes(32).toString("hex");
  const webhookUrl = process.env.EVOLUTION_WEBHOOK_URL || `${(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "")}/api/whatsapp/webhook`;

  try {
    const data = await evo("/instance/create", {
      method: "POST",
      body: JSON.stringify({
        instanceName,
        token: instanceToken,
        qrcode: true,
        integration: "WHATSAPP-BAILEYS",
        groupsIgnore: true,
        webhook: {
          url: webhookUrl,
          byEvents: false,
          base64: false,
          headers: { "x-evolution-secret": WEBHOOK_SECRET },
          events: ["QRCODE_UPDATED", "MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE"],
        },
      }),
    });
    // Persistimos o token imediatamente após a criação. Isso é importante porque
    // uma falha posterior na configuração do webhook não pode nos deixar com
    // uma instância órfã no Evolution cujo token só existia em memória.
    await pool.query(
      `UPDATE tenants SET whatsapp_instance_name=$2, whatsapp_instance_token_ciphertext=$3,
       whatsapp_status='AGUARDANDO_CONEXAO', whatsapp_last_error=NULL, whatsapp_status_updated_at=NOW()
       WHERE id=$1`,
      [tenantId, instanceName, encryptSecret(instanceToken)]
    );

    await configurarWebhook(instanceName, instanceToken);
    return { instanceName, instanceToken, data };
  } catch (error) {
    // Instance may already exist. Fetch with global key, then configure with stored token if present.
    const existing = await pool.query(
      `SELECT whatsapp_instance_name, whatsapp_instance_token_ciphertext FROM tenants WHERE id=$1`,
      [tenantId]
    );
    const row = existing.rows[0];
    if (row?.whatsapp_instance_name === instanceName && row.whatsapp_instance_token_ciphertext) {
      const token = decryptSecret(row.whatsapp_instance_token_ciphertext);
      await configurarWebhook(instanceName, token);
      return { instanceName, instanceToken: token, data: null };
    }
    throw error;
  }
}

export async function configurarWebhook(instanceName: string, instanceToken?: string) {
  const token = instanceToken || GLOBAL_KEY;
  const url = process.env.EVOLUTION_WEBHOOK_URL || `${(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "")}/api/whatsapp/webhook`;
  const result = await evo(`/webhook/set/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({
      groupsIgnore: true,
      webhook: {
        enabled: true,
        url,
        byEvents: false,
        base64: false,
        events: ["QRCODE_UPDATED", "MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE"],
        headers: { "x-evolution-secret": WEBHOOK_SECRET },
      },
    }),
  }, token);
  if (pool) {
    await pool.query(
      `UPDATE tenants SET whatsapp_webhook_updated_at=NOW()
        WHERE whatsapp_instance_name=$1`,
      [instanceName]
    );
  }
  return result;
}

export async function obterQrCode(instanceName: string, instanceToken: string) {
  return evo(`/instance/connect/${encodeURIComponent(instanceName)}`, { method: "GET" }, instanceToken);
}

export async function obterPairingCode(instanceName: string, instanceToken: string, phone: string) {
  return evo(`/instance/connect/${encodeURIComponent(instanceName)}?number=${encodeURIComponent(phone)}`, { method: "GET" }, instanceToken);
}

export async function statusInstancia(instanceName: string, instanceToken: string) {
  return evo(`/instance/connectionState/${encodeURIComponent(instanceName)}`, { method: "GET" }, instanceToken);
}

/** Read the account owner reported by Evolution after the WhatsApp session connects. */
export async function numeroConectadoInstancia(instanceName: string, instanceToken: string): Promise<string | null> {
  const data = await evo(`/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`, { method: "GET" }, instanceToken);
  const instances: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { instances?: unknown }).instances)
      ? (data as { instances: unknown[] }).instances
      : data && typeof data === "object"
        ? [data]
        : [];
  const selected = instances.find((item) => item && typeof item === "object" &&
    ((item as { name?: unknown }).name === instanceName || (item as { instanceName?: unknown }).instanceName === instanceName))
    || (instances.length === 1 ? instances[0] : null);
  if (!selected || typeof selected !== "object") return null;
  const record = selected as { ownerJid?: unknown; wuid?: unknown; instance?: { ownerJid?: unknown; wuid?: unknown } };
  return individualPhoneFromJid(record.ownerJid)
    || individualPhoneFromJid(record.wuid)
    || individualPhoneFromJid(record.instance?.ownerJid)
    || individualPhoneFromJid(record.instance?.wuid);
}

export async function desconectar(instanceName: string, instanceToken: string) {
  return evo(`/instance/logout/${encodeURIComponent(instanceName)}`, { method: "DELETE" }, instanceToken);
}

export async function excluirInstancia(instanceName: string) {
  return evo(`/instance/delete/${encodeURIComponent(instanceName)}`, { method: "DELETE" }, GLOBAL_KEY);
}

export async function enviarMensagem(instanceName: string, instanceToken: string, number: string, text: string) {
  // The provider API can address group JIDs as well as phone numbers. Keep
  // outbound delivery restricted to normalized individual Brazilian numbers.
  const individualNumber = normalizeIndividualDestination(number);
  return evo(`/message/sendText/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({ number: individualNumber, text }),
  }, instanceToken);
}

export async function getTenantWhatsappCredentials(tenantId: string) {
  if (!pool) return null;
  const { rows } = await pool.query(
    `SELECT whatsapp_instance_name, whatsapp_instance_token_ciphertext, whatsapp_status, whatsapp_phone FROM tenants WHERE id=$1`,
    [tenantId]
  );
  const row = rows[0];
  if (!row?.whatsapp_instance_name || !row.whatsapp_instance_token_ciphertext) return null;
  return {
    instanceName: row.whatsapp_instance_name as string,
    instanceToken: decryptSecret(row.whatsapp_instance_token_ciphertext as string),
    status: row.whatsapp_status as string,
    whatsappPhone: row.whatsapp_phone as string | null,
  };
}
