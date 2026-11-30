import pg from "pg";
if (!process.env.DATABASE_URL)
  throw new Error("Exporte DATABASE_URL antes de executar o preflight.");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
let failures = 0;
try {
  const checks = [
    [
      "Documentos duplicados",
      `SELECT regexp_replace(billing_cpf_cnpj,'[^0-9]','','g') AS value,count(*)::int AS count FROM tenants WHERE NULLIF(billing_cpf_cnpj,'') IS NOT NULL GROUP BY 1 HAVING count(*)>1`,
    ],
    [
      "Documentos com formato inválido",
      `SELECT slug FROM tenants WHERE NULLIF(billing_cpf_cnpj,'') IS NOT NULL AND regexp_replace(billing_cpf_cnpj,'[^0-9]','','g') !~ '^(\\d{11}|\\d{14})$'`,
    ],
    [
      "Slugs em conflito com rotas da conta ou legadas",
      `SELECT slug FROM tenants WHERE slug IN ('estabelecimentos','conta','login','agenda','metricas','servicos','profissionais','clientes','whatsapp','plano','onboarding','configuracoes')`,
    ],
    [
      "Assinaturas duplicadas",
      `SELECT asaas_subscription_id AS value,count(*)::int AS count FROM tenants WHERE asaas_subscription_id IS NOT NULL GROUP BY 1 HAVING count(*)>1`,
    ],
    [
      "Checkouts duplicados",
      `SELECT asaas_checkout_id AS value,count(*)::int AS count FROM tenants WHERE asaas_checkout_id IS NOT NULL GROUP BY 1 HAVING count(*)>1`,
    ],
  ];
  for (const [name, sql] of checks) {
    const { rows } = await pool.query(sql);
    console.log(
      `${rows.length ? "FAIL" : "PASS"}: ${name} (${rows.length} conflitos)`,
    );
    if (rows.length) failures++;
  }
  const { rows } = await pool.query(
    `SELECT t.slug FROM tenants t WHERE NOT EXISTS(SELECT 1 FROM tenant_members m WHERE m.tenant_id=t.id AND m.role='owner')`,
  );
  console.log(
    `${rows.length ? "WARN" : "PASS"}: estabelecimentos sem proprietário (${rows.length})`,
  );
  if (failures) process.exitCode = 1;
} finally {
  await pool.end();
}
