import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
const read = (p) => fs.readFileSync(path.join(ROOT,p), "utf8");
const assert = (c,m) => { if(!c) throw new Error(`FAIL: ${m}`); console.log(`PASS: ${m}`); };
const proxy = read("proxy.ts");
const security = read("lib/security.ts");
const schemas = read("lib/schemas.ts");
assert(proxy.includes("x-nonce"), "CSP nonce é propagado para Server Components");
assert(proxy.includes("nonce-${nonce}"), "produção usa CSP nonce em script-src");
assert(!proxy.includes("script-src 'self' 'unsafe-inline'\""), "produção não usa unsafe-inline em script-src");
assert(security.includes('request.headers.get("referer")'), "CSRF possui fallback seguro por Referer");
assert(security.includes("CSRF_ALLOWED_ORIGINS"), "CSRF aceita uma allowlist explícita de origens adicionais");
assert(security.includes("isEquivalentPublicHost"), "CSRF trata www e domínio raiz como aliases explícitos");
assert(security.includes("TRUST_PROXY_HEADERS"), "CSRF considera headers de proxy somente quando explicitamente confiáveis");
assert(security.includes("forwardedOrigin"), "CSRF normaliza a origem pública atrás de proxy");
assert(proxy.includes("if (isMutation && !isWebhook)"), "CSRF é aplicado a operações mutáveis");
assert(proxy.includes("sameOriginRequest(request)"), "CSRF valida a origem da requisição");
assert(security.includes('sameSite: "strict"'), "cookies usam SameSite=Strict");
assert(security.includes("__Host-hdm_session"), "sessão de produção usa prefixo __Host-");
for (const name of ["tenant_id: uuidSchema.optional()","professional_id: uuidSchema.optional()","role: z.","ownerId: z.","permissions: z.","isAdmin: z."]) {
  assert(!schemas.includes(name), `schema não aceita campo privilegiado ${name}`);
}
const all = fs.readdirSync(path.join(ROOT,"app/api"), {recursive:true}).filter(x=>String(x).endsWith("route.ts"));
let dangerous=0;
for (const rel of all) {
  const src=read(path.join("app/api",rel));
  if (/child_process|exec\(|spawn\(|execFile\(/.test(src)) { console.log(`WARN: command API pattern in ${rel}`); dangerous++; }
}
assert(dangerous===0,"nenhum endpoint usa execução de comandos do sistema");
const artifactScan = process.env.SECURITY_ARTIFACT_SCAN === "true";

if (artifactScan) {
  assert(!fs.existsSync(path.join(ROOT, ".env")), ".env não está no artefato");
  assert(!fs.existsSync(path.join(ROOT, ".env.local")), ".env.local não está no artefato");
}
assert(read("app/page.tsx").includes("nonce={nonce}"), "JSON-LD possui nonce");
console.log("\nWeb security regression suite: PASS");
