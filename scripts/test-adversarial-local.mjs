import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const forbiddenFiles = ['.env', '.env.local'];
const forbiddenPatterns = [
  /child_process|from ['"]node:child_process['"]|require\(['"]child_process['"]\)/,
  /(?<![.\w])(?:exec|spawn|execFile|execSync|spawnSync)\s*\(/,
];

for (const file of forbiddenFiles) {
  const artifactScan = process.env.SECURITY_ARTIFACT_SCAN === "true";

if (artifactScan) {
  for (const file of forbiddenFiles) {
    if (fs.existsSync(path.join(root, file))) {
      throw new Error(`Secret file present: ${file}`);
    }
  }
}
}

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) files.push(full);
  }
}
for (const entry of ['app', 'components', 'lib']) {
  const dir = path.join(root, entry);
  if (fs.existsSync(dir)) walk(dir);
}
const proxyFile = path.join(root, 'proxy.ts');
if (fs.existsSync(proxyFile)) files.push(proxyFile);
for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  for (const pattern of forbiddenPatterns) {
    if (pattern.test(content)) throw new Error(`Dangerous sink ${pattern} in ${path.relative(root, file)}`);
  }
}

console.log('Adversarial local static regression: PASS');
