import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const files = ["folhaagenda-hero-calendar.png", "folhaagenda-tempo.png", "folhaagenda-clubes.png"];
for (const file of files) {
  const buffer = fs.readFileSync(path.join("public/images", file));
  assert.equal(buffer.subarray(1, 4).toString(), "PNG", `${file}: invalid PNG`);
  assert.equal(buffer[25], 6, `${file}: PNG must retain RGBA alpha channel`);
}
const hero = fs.readFileSync("components/features/marketing/hero-section/HeroSection.tsx", "utf8");
assert.match(hero, /src="\/images\/folhaagenda-hero-calendar\.png"/);
console.log("Landing illustration transparency and hero references: PASS");
