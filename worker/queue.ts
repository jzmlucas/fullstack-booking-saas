import { Queue } from "bullmq";
import IORedis from "ioredis";
import { randomUUID } from "node:crypto";

const connection = new IORedis(process.env.REDIS_URL || "redis://redis:6379", {
  maxRetriesPerRequest: null,
});

export const whatsappQueue = new Queue("whatsapp", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: 2000,
  },
});
export const chatbotInboundQueue = new Queue("chatbot-inbound", {
  connection,
  defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: 1000, removeOnFail: 2000 },
});

export { connection as redisConnection };

/** Serialize sends for one WhatsApp instance across all worker processes. */
export async function withWhatsAppInstanceSlot<T>(instanceName: string, spacingMs: number, task: () => Promise<T>): Promise<T> {
  const lockKey = `whatsapp:send-lock:${instanceName}`;
  const token = randomUUID();
  let acquired = false;
  while (!acquired) {
    acquired = (await connection.set(lockKey, token, "PX", 300_000, "NX")) === "OK";
    if (!acquired) await new Promise(resolve => setTimeout(resolve, 250 + Math.floor(Math.random() * 250)));
  }
  const renew = setInterval(() => {
    void connection.eval(
      `if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('PEXPIRE',KEYS[1],300000) else return 0 end`,
      1, lockKey, token
    ).catch(error => console.error("[WhatsApp Queue] send lock renewal failed", error));
  }, 30_000);

  try {
  const waitMs = Number(await connection.eval(
    `local nowParts=redis.call('TIME')
     local now=tonumber(nowParts[1])*1000+math.floor(tonumber(nowParts[2])/1000)
     local nextAt=tonumber(redis.call('GET',KEYS[1]) or '0')
     local slot=math.max(now,nextAt)+tonumber(ARGV[1])
     redis.call('PSETEX',KEYS[1],slot-now+60000,slot)
     return slot-now`,
    1,
    `whatsapp:send-slot:${instanceName}`,
    Math.max(0, Math.floor(spacingMs))
  ));
  if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs));
    return await task();
  } finally {
    clearInterval(renew);
    await connection.eval(
      `if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end`,
      1, lockKey, token
    ).catch(error => console.error("[WhatsApp Queue] send lock release failed", error));
  }
}

export type WhatsAppJob = {
  tenantId: string;
  appointmentId?: string;
  customerId?: string;
  reengagementEventId?: string;
  kind: "confirmation" | "reminder_24h" | "reminder" | "reschedule" | "cancellation" | "response" | "post_service" | "reengagement";
  priority: number;
  responseType?: "confirm" | "reschedule" | "cancellation" | "invalid";
};
