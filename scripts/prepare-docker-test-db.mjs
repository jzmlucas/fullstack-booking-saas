import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DB_NAME = "folhaagenda_integration_test";
function loadLocalEnv() {
  const file = path.join(ROOT, ".env.local");
  if (!fs.existsSync(file)) throw new Error(".env.local não encontrado; necessário para localizar PostgreSQL Docker.");
  const result = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1,-1);
    result[match[1]] = value;
  }
  return result;
}
const env = loadLocalEnv();
const source = process.env.DATABASE_URL || env.DATABASE_URL;
if (!source) throw new Error("DATABASE_URL ausente em .env.local");
const url = new URL(source);
if (!["postgresql:","postgres:"].includes(url.protocol)) throw new Error("DATABASE_URL não é PostgreSQL");
const originalDb = decodeURIComponent(url.pathname.slice(1));
if (!originalDb || originalDb === DB_NAME) throw new Error("DATABASE_URL original deve apontar para o banco de desenvolvimento, não para o banco de testes.");
const localHosts = new Set(["localhost","127.0.0.1","::1","postgres"]);
if (!localHosts.has(url.hostname)) throw new Error("Recusado: DATABASE_URL não aponta para PostgreSQL Docker local.");
url.hostname = "127.0.0.1";
url.port = "5432";
url.pathname = `/${DB_NAME}`;
url.searchParams.delete("schema");
url.searchParams.set("sslmode", "disable");
const testUrl = url.toString();
const sql = `SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'`;
function spawnNpmSync(args, options) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath) {
    return spawnSync(process.execPath, [npmExecPath, ...args], options);
  }
  return spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    args,
    { ...options, shell: process.platform === "win32" },
  );
}
const args = ["compose","exec","-T","postgres","sh","-c",`psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "${sql}"`];
const check = spawnSync("docker",args,{cwd:ROOT,encoding:"utf8"});
if (check.status !== 0) throw new Error("PostgreSQL Docker não está disponível. Execute docker compose up -d postgres.");
if (!check.stdout.trim()) {
  const create = spawnSync("docker",["compose","exec","-T","postgres","sh","-c",`createdb -U "$POSTGRES_USER" ${DB_NAME}`],{cwd:ROOT,encoding:"utf8"});
  if (create.status !== 0) throw new Error("Não foi possível criar banco de testes: " + create.stderr);
  console.log("Banco isolado criado:", DB_NAME);
} else console.log("Banco isolado existente:", DB_NAME);
const configDir = path.join(ROOT,"test-results","full-suite");
fs.mkdirSync(configDir,{recursive:true});
const output = path.join(configDir,"docker-test-db.json");
fs.writeFileSync(output,JSON.stringify({dbName:DB_NAME,createdAt:new Date().toISOString()},null,2));
console.log("Banco de desenvolvimento preservado:", originalDb);
console.log("Use npm run test:docker:db para executar as migrações e os testes neste banco.");
// Do not print or persist the database URL; it contains a password.
if (process.argv.includes("--run")) {
  const childEnv = {...process.env,...env,DATABASE_URL:testUrl, FOLHAAGENDA_TEST_DB:"true"};
  for (const [command, commandArgs] of [["npm",["run","db:migrate"]],["node",["scripts/run-full-suite.mjs","--database"]]]) {
    const result = command === "npm"
      ? spawnNpmSync(commandArgs,{cwd:ROOT,env:childEnv,stdio:"inherit"})
      : spawnSync(command,commandArgs,{cwd:ROOT,env:childEnv,stdio:"inherit"});
    if (result.status !== 0) process.exit(result.status || 1);
  }
}

if (process.argv.includes("--e2e")) {
  const childEnv = { ...process.env, ...env, DATABASE_URL: testUrl, FOLHAAGENDA_TEST_DB: "true", NODE_ENV: "production" };
  const migration = spawnNpmSync(["run", "db:migrate"], { cwd: ROOT, env: childEnv, stdio: "inherit" });
  if (migration.status !== 0) process.exit(migration.status || 1);
  const fixture = spawnSync("docker", ["compose", "exec", "-T", "postgres", "sh", "-c", `psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ${DB_NAME}`], {
    cwd: ROOT, input: fs.readFileSync(path.join(ROOT, "scripts/fixtures/e2e.sql")), encoding: "utf8", stdio: ["pipe", "inherit", "inherit"],
  });
  if (fixture.status !== 0) process.exit(fixture.status || 1);
  for (const [command, args] of [
    ["npm", ["run", "build"]],
    ["npm", ["run", "test:e2e"]],
  ]) {
    const result = command === "npm"
      ? spawnNpmSync(args,{cwd:ROOT,env:childEnv,stdio:"inherit"})
      : spawnSync(command,args,{cwd:ROOT,env:childEnv,stdio:"inherit"});
    if (result.status !== 0) process.exit(result.status || 1);
  }
}
