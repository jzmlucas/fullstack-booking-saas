type ConsentSource = "public_booking" | "public_manage_link" | "customer_portal" | "business_panel";

/** Record a consent choice in the same transaction that persists the preference. */
export async function recordCustomerMessageConsent(
  client: { query: (sql: string, values?: unknown[]) => Promise<unknown> },
  input: {
    tenantId: string;
    customerId: string;
    actorId?: string;
    actorType?: "user" | "system";
    consented: boolean;
    previous: boolean | null;
    source: ConsentSource;
    noticeVersion: string;
    context?: Record<string, string>;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO audit_log
       (tenant_id, actor_id, actor_type, action, entity_type, entity_id, previous_state, new_state)
     VALUES ($1, $2, $3, 'message_consent_choice', 'customer_message_consent', $4, $5, $6)`,
    [
      input.tenantId,
      input.actorId || input.source,
      input.actorType || "system",
      input.customerId,
      input.previous === null ? null : JSON.stringify({ consent_messages: input.previous }),
      JSON.stringify({
        consent_messages: input.consented,
        source: input.source,
        notice_version: input.noticeVersion,
        ...input.context,
      }),
    ],
  );
}
