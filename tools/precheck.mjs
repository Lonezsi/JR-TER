// Run before pushing to main: node tools/precheck.mjs
//
// The quick checks the gate would fail on (well under a minute):
//   1. hover: changed .css/.svelte/.html files through Foyer's hover_guard --check
//      (every :hover behind @media (hover: hover)); fix with python ../foyer/tools/hover_guard.py FILE
//   2. change files: every jriter/changes/*.json follows the rule tests/test_release.py checks
//   3. units: node --test tests/daw/*.test.mjs
//
// Usage: node tools/precheck.mjs [--no-units] [--changes DIR] [FILE...]
//   FILE...  check these files for hover instead of what changed since origin/main
// Run it on every push to main: git config core.hooksPath tools/hooks   (tools/hooks/pre-push)
// Undo:                         git config --unset core.hooksPath
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const started = Date.now();
const args = process.argv.slice(2);
let units = true, changesDir = join(ROOT, "jriter", "changes");
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--no-units") units = false;
  else if (args[i] === "--changes") changesDir = resolve(args[++i]);
  else files.push(resolve(args[i]));
}

function git(...a) {
  const r = spawnSync("git", a, { cwd: ROOT, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function changedFiles() {
  const base = git("merge-base", "HEAD", "origin/main") || "HEAD";
  const names = [git("diff", "--name-only", base) || "", git("ls-files", "--others", "--exclude-standard") || ""]
    .join("\n").split("\n").map((s) => s.trim()).filter(Boolean);
  return [...new Set(names)].filter((n) => !n.startsWith("web/assets/")).map((n) => join(ROOT, n));
}

function findPython() {
  const tries = [];
  if (process.env.PYTHON) tries.push([process.env.PYTHON]);
  tries.push(["python"], ["py", "-3"]);
  if (process.env.LOCALAPPDATA) tries.push([join(process.env.LOCALAPPDATA, "Programs", "Python", "Python313", "python.exe")]);
  for (const t of tries) {
    const r = spawnSync(t[0], [...t.slice(1), "--version"], { encoding: "utf8" });
    if (r.status === 0 && /Python 3/.test(r.stdout + r.stderr)) return t;
  }
  return null;
}

function findHoverGuard() {
  const where = [process.env.HOVER_GUARD, join(ROOT, "..", "foyer", "tools", "hover_guard.py"), "C:\\foyer\\tools\\hover_guard.py"];
  return where.find((p) => p && existsSync(p)) || null;
}

function hover() {
  const list = (files.length ? files : changedFiles()).filter((f) => /\.(css|svelte|html)$/.test(f) && existsSync(f));
  if (!list.length) return ["ok", "no css/svelte/html changed"];
  const guard = findHoverGuard(), py = findPython();
  if (!guard || !py) return ["skipped", guard ? "no Python 3 found (set PYTHON)" : "hover_guard.py not found (set HOVER_GUARD)"];
  const r = spawnSync(py[0], [...py.slice(1), guard, "--check", ...list], { stdio: "inherit", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  if (r.status === 0) return ["ok", list.length + " file(s)"];
  return ["FAIL", "unguarded :hover above; fix with: python " + guard + " FILE"];
}

// Keep in step with check() in tools/release.py (tests/test_release.py runs it on every change file).
function checkChange(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return "it isn't an object";
  if (!["minor", "patch", "major"].includes(c.bump)) return 'bump must be "minor", "patch" or "major"';
  if (typeof c.title !== "string" || !c.title.trim()) return "title is missing";
  const n = c.notes;
  if (!Array.isArray(n) || n.length < 1 || n.length > 5 || !n.every((s) => typeof s === "string" && s.trim()))
    return "notes must be 1 to 5 non-empty strings";
  if (n.some((s) => s.includes("\\")) || c.title.includes("\\")) return "no backslashes in the text";
  return null;
}

function changes() {
  if (!existsSync(changesDir)) return ["ok", "no change files"];
  const bad = [];
  const names = readdirSync(changesDir).filter((f) => f.endsWith(".json")).sort();
  for (const f of names) {
    let why;
    try { why = checkChange(JSON.parse(readFileSync(join(changesDir, f), "utf8"))); }
    catch (e) { why = "not valid JSON (" + e.message + ")"; }
    if (why) bad.push(f + ": " + why);
  }
  if (!bad.length) return ["ok", names.length + " file(s)"];
  for (const b of bad) console.log(b);
  return ["FAIL", bad.length + " bad change file(s): " + bad.join("; ")];
}

function unitTests() {
  if (!units) return ["skipped", "--no-units"];
  const dir = join(ROOT, "tests", "daw");
  const list = readdirSync(dir).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => join(dir, f));
  const r = spawnSync(process.execPath, ["--test", ...list], { cwd: ROOT, stdio: "inherit" });
  return r.status === 0 ? ["ok", list.length + " file(s)"] : ["FAIL", "node --test tests/daw/*.test.mjs failed"];
}

const results = [["hover", hover()], ["change files", changes()], ["DAW units", unitTests()]];
console.log("\nprecheck:");
for (const [name, [state, detail]] of results) console.log("  " + state.padEnd(8) + name + ": " + detail);
const failed = results.some(([, [s]]) => s === "FAIL");
console.log((failed ? "precheck FAILED" : "precheck passed") + " in " + ((Date.now() - started) / 1000).toFixed(1) + " s");
process.exit(failed ? 1 : 0);
