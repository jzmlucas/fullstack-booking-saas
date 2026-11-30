import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}
function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`PASS: ${message}`);
}

const privateRoutes = [
  ["app/api/painel/appointments/route.ts", ["owner", "reception", "staff"]],
  ["app/api/painel/professionals/route.ts", ["owner", "reception", "staff"]],
  ["app/api/painel/available-slots/route.ts", ["owner", "reception", "staff"]],
  ["app/api/painel/billing/route.ts", ["owner"]],
  ["app/api/painel/settings/route.ts", ["owner"]],
  ["app/api/painel/dashboard/route.ts", ["owner"]],
  ["app/api/painel/services/route.ts", ["owner", "reception", "staff"]],
  ["app/api/painel/customers/route.ts", ["owner", "reception"]],
  ["app/api/painel/billing/subscribe/route.ts", ["owner"]],
  ["app/api/painel/billing/plan/route.ts", ["owner"]],
  ["app/api/painel/security/sessions/route.ts", ["owner", "reception", "staff"]],
  ["app/api/painel/security/password/route.ts", ["owner", "reception", "staff"]],
];

for (const [file] of privateRoutes) {
  const src = read(file);
  assert(src.includes("requireAuth("), `${file}: endpoints privados passam por requireAuth`);
  if (!file.endsWith("/security/sessions/route.ts")) {
    assert(
      src.includes("auth.user.tenantId"),
      `${file}: usa tenantId derivado da sessão, não do cliente`
    );
  }
}

const schemaSql = read("schema.sql");
const tenantMigration = read("db/migrations/001_initial_schema.sql");
assert(schemaSql.includes("professional_services_professional_tenant_fk"), "schema.sql preserva FK tenant-scoped de professional_services");
assert(schemaSql.includes("appointments_professional_tenant_fk"), "schema.sql preserva FK tenant-scoped de appointments");
assert(schemaSql.includes("appointments_customer_tenant_fk"), "schema.sql preserva FK tenant-scoped de customers");
assert(schemaSql.includes("auth_sessions_member_tenant_fk"), "schema.sql preserva FK tenant-scoped de sessões");
assert(schemaSql.includes("professionals_user_tenant_fk"), "schema.sql impede vínculo profissional/usuário cross-tenant");
assert(schemaSql.includes("notifications_appointment_tenant_fk"), "schema.sql impede notificação cross-tenant");
assert(tenantMigration.includes("auth_sessions_member_tenant_fk"), "migration 019 escopa sessão por tenant e membro");

const auth = read("lib/auth.ts");
const security = read("lib/security.ts");
const registration = read("app/api/cadastro/route.ts");
const schemas = read("lib/schemas.ts");
const productionEnv = read("scripts/validate-production-env.mjs");
const email = read("lib/email.ts");
const appointments = read("app/api/painel/appointments/route.ts");
const professionals = read("app/api/painel/professionals/route.ts");
const services = read("app/api/painel/services/route.ts");

assert(security.includes("randomBytes(bytes).toString(\"base64url\")"), "sessões usam token criptograficamente aleatório");
assert(security.includes("createHash(\"sha256\")"), "somente hash SHA-256 do token é persistido");
assert(security.includes("httpOnly: true"), "cookie de sessão é HttpOnly");
assert(security.includes("sameSite: \"strict\""), "cookie de sessão usa SameSite=Strict");
assert(security.includes("secure: isProd"), "cookie de sessão usa Secure em produção");
assert(security.includes("__Host-hdm_session"), "produção usa prefixo __Host-");
assert(auth.includes("s.revoked_at IS NULL"), "sessões revogadas são rejeitadas");
assert(auth.includes("s.expires_at > NOW()"), "sessões expiradas são rejeitadas");
assert(auth.includes("m.is_active = true"), "usuário desativado perde acesso imediatamente");
assert(auth.includes("m.user_id = u.id") && auth.includes("JOIN tenants t ON t.id = m.tenant_id"), "sessão global exige vínculo ativo com a unidade");
assert(auth.includes("t.slug = $2") && auth.includes("x-establishment-slug"), "contexto explícito é resolvido pelo vínculo autorizado no backend");
assert(auth.includes("assertRole(row.role)"), "role da sessão é validada contra enumeração permitida");
assert(security.includes("requiredSecret()"), "assinaturas auxiliares falham sem segredo forte");
assert(productionEnv.includes("RESEND_FROM_EMAIL must be configured"), "produção exige remetente de e-mail verificado");
assert(productionEnv.includes("@resend\\.dev"), "produção rejeita remetente de teste do Resend");
assert(email.includes('process.env.NODE_ENV === "production" && !configured') && email.includes("return configured || DEFAULT_FROM"), "remetente de teste só pode ser usado fora do ambiente de produção");
const demo = read("lib/demo-tenant.ts");
assert(demo.includes('randomBytes(32).toString("hex")'), "tokens de gerenciamento da demo usam aleatoriedade criptográfica");
assert(!read("app/api/painel/bootstrap-demo/route.ts").includes("tok_demo_"), "bootstrap não grava tokens de demo previsíveis");
assert(registration.includes("consumeAuthRateLimit") && registration.indexOf("consumeAuthRateLimit") < registration.indexOf("bcrypt.hash"), "cadastro consome limite atomicamente antes do custo bcrypt");
assert(registration.includes("Não foi possível criar a conta com esses dados."), "cadastro evita respostas específicas para enumeração");
assert(!registration.includes('status: 409 }),') || registration.includes("existingSlug"), "cadastro não expõe conflito de e-mail com status específico");

for (const [file, source] of [
  ["appointments", appointments],
  ["professionals", professionals],
  ["services", services],
]) {
  const dangerous = [
    /WHERE id = \$1(?![^]*tenant_id)/,
    /find\(\([^)]*id === id\)(?![^]*tenant_id)/,
  ];
  for (const re of dangerous) assert(!re.test(source), `${file}: não há lookup simples de ID sem escopo tenant`);
}

assert(appointments.includes("a.tenant_id = $1"), "listagem de agendamentos é tenant-scoped");
assert(appointments.includes("p.user_id = $2"), "staff só acessa seus próprios profissionais na agenda");
assert(professionals.includes("WHERE id = $1 AND tenant_id = $2"), "alteração de profissional é tenant-scoped");
assert(services.includes("WHERE id = $1 AND tenant_id = $2"), "alteração de serviço é tenant-scoped");

for (const file of [
  "app/api/painel/appointments/route.ts",
  "app/api/painel/professionals/route.ts",
  "app/api/painel/services/route.ts",
]) {
  const src = read(file);
  assert(!/\brole\s*:\s*(?:parsed|body|data)\./.test(src), `${file}: role não é aceito diretamente do request`);
  assert(!/\btenantId\s*:\s*(?:parsed|body|data)\./.test(src), `${file}: tenantId não é aceito diretamente do request`);
  assert(!/\bownerId\s*:\s*(?:parsed|body|data)\./.test(src), `${file}: ownerId não é aceito diretamente do request`);
}

assert(schemas.includes(".strict()"), "schemas de entrada rejeitam campos extras");
console.log("\nSecurity audit static regression suite: PASS");
