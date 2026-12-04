// e2e.mjs: drive the real DAW, #/daw in the app, in a headless browser and report what worked.
//
// WHY. Screenshots can show a layout but never tap it. Each check in tests/daw/e2e/ starts the
// Spring jar on a throwaway data folder, opens Edge headless over CDP and clicks, drags, types
// and taps (real touch events on a phone-sized window) at the real views, and records every
// page error, because the DAW used to fail silently on a phone.
//
//     cd ui && npm run build        first: the checks serve the build in web-next/
//     node tests/daw/e2e.mjs        every check in tests/daw/e2e/, exit 1 if any fails
//     node tests/daw/e2e.mjs roll   only the ones whose name has "roll"
//     WEB, OUT, JAR, JAVA, EDGE     see tests/daw/e2e/setup.mjs
//
// Not a *.test.mjs on purpose: it needs a browser and a jar, so `node --test tests/daw/*.test.mjs`
// stays fast and runs anywhere.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "e2e");
const only = process.argv.slice(2);
const checks = fs.readdirSync(DIR).filter((f) => f.endsWith(".mjs") && f !== "setup.mjs")
  .filter((f) => !only.length || only.some((o) => f.includes(o))).sort();
const outcome = [];
for (const f of checks) {
  console.log(`\n==== ${f}`);
  const r = spawnSync(process.execPath, [path.join(DIR, f)], { stdio: "inherit", timeout: 10 * 60 * 1000 });
  outcome.push([f, r.status === 0]);
}
console.log("\n" + outcome.map(([f, good]) => `${good ? "PASS" : "FAIL"} ${f}`).join("\n"));
const bad = outcome.filter(([, good]) => !good).length;
console.log(`${outcome.length - bad}/${outcome.length} checks passed`);
process.exit(bad || !outcome.length ? 1 : 0);
