import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const blockedFiles = [".env", ".env.local", ".env.production", ".env.development", ".env.test"];
const excludedDirectories = new Set([
  "node_modules",
  ".next",
  ".git",
  ".idea",
  ".ipython",
  "coverage",
  "playwright-report",
  "test-results",
]);
const suspiciousPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /(?:sk_live_|sk-[A-Za-z0-9]{20,}|rk_live_|whsec_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AIzaSy[A-Za-z0-9_-]{30,})/,
  /(?:sk_test_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|\$aact_[A-Za-z0-9]{15,})/,
];

// Scan files that Git would include, plus unignored untracked files. Local
// ignored configuration such as .env.local is not distributed and must never
// make the developer's local security check fail just because it exists.
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { cwd: root },
)
  .toString("utf8")
  .split("\0")
  .filter(Boolean)
  .filter((rel) => !rel.split(/[\\/]/).some((part) => excludedDirectories.has(part)))
  .map((rel) => ({ rel, full: path.join(root, rel) }))
  .filter(({ full }) => {
    try {
      return fs.lstatSync(full).isFile();
    } catch {
      return false;
    }
  });

for (const { rel, full: file } of files) {
  if (rel === "scripts/scan-secrets.mjs") continue;
  if (blockedFiles.includes(rel)) {
    throw new Error(`Secret file must not be distributed: ${rel}`);
  }
  if (path.basename(file) === "audit.json") continue;
  const stat = fs.statSync(file);
  if (stat.size > 2_000_000) continue;
  const content = fs.readFileSync(file, "utf8");
  for (const pattern of suspiciousPatterns) {
    if (pattern.test(content)) {
      throw new Error(`Possible credential detected in ${rel}`);
    }
  }
}

console.log("Secret artifact scan: PASS");
