import { pool } from "./db";
// Documents are claimed once; changing them would allow trial reuse and transfer billing ownership.
export async function claimAccountDocument(
  accountId: string,
  userId: string,
  document: string,
) {
  if (!pool) throw new Error("PostgreSQL obrigatório.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const {
      rows: [a],
    } = await client.query(
      `SELECT document FROM accounts WHERE id=$1 AND owner_user_id=$2 FOR UPDATE`,
      [accountId, userId],
    );
    if (!a) throw new Error("ACCOUNT_FORBIDDEN");
    if (a.document && a.document !== document)
      throw new Error("DOCUMENT_IMMUTABLE");
    await client.query(`UPDATE accounts SET document=$2 WHERE id=$1`, [
      accountId,
      document,
    ]);
    await client.query(
      `UPDATE tenants SET billing_cpf_cnpj=$2,updated_at=now() WHERE account_id=$1`,
      [accountId, document],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
