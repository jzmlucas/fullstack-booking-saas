import { pool } from "./db";

export async function writeAuditLog(params: {
  tenantId: string;
  actorId: string;
  actorType?: "user" | "system";
  action: string;
  entityType: string;
  entityId: string;
  previousState?: unknown;
  newState?: unknown;
}): Promise<void> {
  if (!pool) return;
  await pool.query(
    `INSERT INTO audit_log
       (tenant_id, actor_id, actor_type, action, entity_type, entity_id, previous_state, new_state)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      params.tenantId,
      params.actorId,
      params.actorType || "user",
      params.action,
      params.entityType,
      params.entityId,
      params.previousState == null ? null : JSON.stringify(params.previousState),
      params.newState == null ? null : JSON.stringify(params.newState),
    ]
  );
}
