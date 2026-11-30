import assert from "node:assert/strict";
import fs from "node:fs";

const backup = fs.readFileSync("scripts/backup-postgres.sh", "utf8");
const restore = fs.readFileSync("scripts/restore-postgres.sh", "utf8");
const compose = fs.readFileSync("docker-compose.backup.yml", "utf8");

assert.ok(backup.indexOf("umask 077") < backup.indexOf("mkdir -p"), "backup directory is created under a restrictive umask");
assert.match(backup, /pg_restore --list/, "dump is validated before it is reported as complete");
assert.match(backup, /sha256sum/, "backup checksum is recorded");
assert.match(backup, /chmod 600/, "backup and checksum are owner-readable only");
assert.match(restore, /pg_restore --list/, "restore validates the dump before confirmation");
assert.match(restore, /sha256sum --check/, "restore verifies a checksum when present");
assert.match(compose, /pg_restore --list/, "Docker backup validates its dump");
assert.match(compose, /sha256sum/, "Docker backup records a checksum");
assert.ok(compose.indexOf("until pg_isready") < compose.indexOf("pg_dump"), "Docker backup waits for PostgreSQL DNS/readiness before dumping");
assert.match(compose, /attempt=\$\$\(\(attempt\+1\)\)/, "Docker backup readiness wait is bounded");

console.log("Backup and restore safeguards: PASS");
