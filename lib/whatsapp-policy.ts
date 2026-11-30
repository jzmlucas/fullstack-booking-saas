import { normalizeWhatsAppPhone } from "./utils";

/** Return a normalized phone number only for an individual user JID. */
export function individualPhoneFromJid(remoteJid: unknown): string | null {
  if (typeof remoteJid !== "string") return null;
  const match = remoteJid.match(/^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/i);
  if (!match) return null;
  try {
    return normalizeWhatsAppPhone(match[1]);
  } catch {
    return null;
  }
}

/** Resolve the customer's number from Evolution's primary or alternate JID. */
export function individualPhoneFromMessageKey(key: unknown): string | null {
  if (!key || typeof key !== "object") return null;
  const messageKey = key as { remoteJid?: unknown; remoteJidAlt?: unknown };
  return individualPhoneFromJid(messageKey.remoteJid)
    || individualPhoneFromJid(messageKey.remoteJidAlt);
}

export function individualLidFromMessageKey(key: unknown): string | null {
  if (!key || typeof key !== "object") return null;
  const messageKey = key as { remoteJid?: unknown; remoteJidAlt?: unknown };
  for (const value of [messageKey.remoteJid, messageKey.remoteJidAlt]) {
    if (typeof value === "string" && /^\d{8,20}@lid$/i.test(value)) return value.toLowerCase();
  }
  return null;
}

/** Evolution may send an empty participant for direct chats; only a populated participant denotes a group. */
export function isNonIndividualMessageKey(key: unknown): boolean {
  if (!key || typeof key !== "object") return true;
  const value = key as { remoteJid?: unknown; remoteJidAlt?: unknown; participant?: unknown };
  if (value.participant != null && (typeof value.participant !== "string" || value.participant.trim() !== "")) return true;
  for (const jid of [value.remoteJid, value.remoteJidAlt]) {
    if (jid == null || jid === "") continue;
    if (typeof jid !== "string" || (!individualPhoneFromJid(jid) && !/^\d{8,20}@lid$/i.test(jid))) return true;
  }
  return !individualPhoneFromMessageKey(value) && !individualLidFromMessageKey(value);
}

/** A quoted outbound reminder is a tenant-scoped, unguessable conversation reference. */
export function quotedWhatsAppMessageId(message: unknown): string | null {
  if (!message || typeof message !== "object") return null;
  const value = message as Record<string, unknown>;
  const content = (value.ephemeralMessage as { message?: unknown } | undefined)?.message ?? message;
  if (!content || typeof content !== "object") return null;
  const record = content as Record<string, unknown>;
  for (const part of [record.extendedTextMessage, record.imageMessage, record.videoMessage, record.documentMessage]) {
    if (!part || typeof part !== "object") continue;
    const context = (part as { contextInfo?: unknown }).contextInfo;
    const id = context && typeof context === "object" ? (context as { stanzaId?: unknown }).stanzaId : null;
    if (typeof id === "string" && id.length > 0 && id.length <= 120) return id;
  }
  return null;
}

/** Extract plain text and the common button/list reply values Evolution sends. */
export function inboundWhatsAppText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const value = message as Record<string, unknown>;
  // Baileys/Evolution may forward encrypted protocol stanzas (for example
  // verified_name + enc/pkmsg). They are not user-authored chat messages.
  if (value.protocolMessage || value.senderKeyDistributionMessage || value.messageContextInfo || value.enc) return "";
  const extended = value.extendedTextMessage as Record<string, unknown> | undefined;
  const buttons = value.buttonsResponseMessage as Record<string, unknown> | undefined;
  const list = value.listResponseMessage as Record<string, unknown> | undefined;
  const listReply = list?.singleSelectReply as Record<string, unknown> | undefined;
  const templateButton = value.templateButtonReplyMessage as Record<string, unknown> | undefined;
  const interactive = value.interactiveResponseMessage as Record<string, unknown> | undefined;
  const nativeFlow = interactive?.nativeFlowResponseMessage as Record<string, unknown> | undefined;
  let nativeFlowReply: unknown;
  if (typeof nativeFlow?.paramsJson === "string") {
    try {
      const params = JSON.parse(nativeFlow.paramsJson) as Record<string, unknown>;
      nativeFlowReply = params.id ?? params.selectedId ?? params.row_id ?? params.title;
    } catch {
      nativeFlowReply = nativeFlow.paramsJson;
    }
  }

  for (const candidate of [
    value.conversation,
    extended?.text,
    buttons?.selectedDisplayText,
    buttons?.selectedButtonId,
    listReply?.selectedRowId,
    templateButton?.selectedDisplayText,
    templateButton?.selectedId,
    nativeFlowReply,
  ]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return "";
}

/** Accept the numbered options and their plain-language equivalents. */
export function reminderResponseOption(text: string): "1" | "2" | "3" | null {
  const normalized = text.trim().toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/^(1|1\s*[-.)]\s*confirmar|confirmar)$/.test(normalized)) return "1";
  if (/^(2|2\s*[-.)]\s*reagendar|reagendar)$/.test(normalized)) return "2";
  if (/^(3|3\s*[-.)]\s*cancelar|cancelar)$/.test(normalized)) return "3";
  return null;
}

/** Outbound Evolution calls accept phone numbers only, never JIDs or groups. */
export function normalizeIndividualDestination(destination: unknown): string {
  if (typeof destination !== "string" || !/^\+?[\d\s().-]+$/.test(destination)) {
    throw new Error("WhatsApp aceita somente números individuais, não grupos ou JIDs.");
  }
  return normalizeWhatsAppPhone(destination);
}
