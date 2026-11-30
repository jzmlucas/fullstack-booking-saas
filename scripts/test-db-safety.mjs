import pg from "pg";
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL obrigatório para testes de integração.");
const parsed = new URL(url);
const db = decodeURIComponent(parsed.pathname.slice(1));
if (db !== "folhaagenda_integration_test" && !db.endsWith("_test")) throw new Error("Banco recusado: nome deve terminar em _test.");
if (!["localhost","127.0.0.1","::1","postgres"].includes(parsed.hostname)) throw new Error("Banco remoto recusado.");
const client = new pg.Client({connectionString:url,connectionTimeoutMillis:5000});
try {
  await client.connect();
  const {rows:[row]} = await client.query("SELECT current_database() AS name, inet_server_addr()::text AS host, (SELECT count(*) FROM information_schema.tables WHERE table_schema='public')::int AS tables");
  if (row.name !== db) throw new Error("Banco conectado não corresponde ao nome esperado.");
  console.log(`PASS: PostgreSQL de teste conectado (${row.name}); ${row.tables} tabelas públicas.`);
  if (row.tables === 0) throw new Error("Banco sem schema. Execute npm run db:migrate no banco de testes.");
} finally {await client.end();}
