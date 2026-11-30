import fs from "node:fs";
import path from "node:path";

const roots = ["app", "components", "lib", "proxy.ts", "next.config.ts"];
const extensions = new Set([".ts", ".tsx", ".js"]);
const findings = [];

function filesFrom(entry) {
  const full = path.resolve(entry);
  if (!fs.existsSync(full)) return [];
  const stat = fs.statSync(full);
  if (stat.isFile()) return [full];
  const out = [];
  for (const item of fs.readdirSync(full, { withFileTypes: true })) {
    if (["node_modules", ".next", ".git", "out"].includes(item.name)) continue;
    const child = path.join(full, item.name);
    if (item.isDirectory()) out.push(...filesFrom(child));
    else if (extensions.has(path.extname(child))) out.push(child);
  }
  return out;
}

for (const file of roots.flatMap(filesFrom)) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = raw.replace(/\/\/.*$/, "");
    if (/\beval\s*\(/.test(line)) findings.push(`${file}:${index + 1}: eval() is forbidden`);
    if (/(?<![.\w])(?:exec|execFile|spawn|spawnSync|execSync)\s*\(/.test(line)) findings.push(`${file}:${index + 1}: shell/process execution requires security review`);
    if (/from\s+["'](?:node:)?child_process["']/.test(line)) findings.push(`${file}:${index + 1}: child_process is forbidden in application code`);
  });
}

if (findings.length) {
  console.error(findings.join("\n"));
  process.exit(1);
}
console.log("Application static lint/security checks: PASS");
