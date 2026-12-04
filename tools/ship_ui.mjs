// ship_ui.mjs: the one checked way to ship ui/ to live-4.3.0.
//
//     node tools/ship_ui.mjs            dry run: build, check, prepare the live commit, push nothing
//     node tools/ship_ui.mjs --push     the same, then push it to origin/live-4.3.0
//     --keep                            leave the Temp build and live worktree for a look
//
// WHY. Invite and Share broke three times: the bundle was patched by hand and lost at the next
// build, and nothing clicked them before shipping. This builds ui/ from source into a Temp
// folder, adds main's DAW engine (web/daw/), plugins and release pages beside it, runs tools/look3_check.mjs and
// tests/ui/dialogs.e2e.mjs against it, and only when both pass prepares the live-4.3.0 commit
// in a detached worktree (web/assets and web/daw replaced, so a file main deleted goes from
// live too, the classic web/daw.html included; main's new devlog entries added).
// --push only pushes a checkout that is clean and already on origin/main.
// JAR and JAVA can be overridden by setting them in the environment.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIVE = "live-4.3.0";

// Put main's devlog entries that live lacks on top of live's devlog. Raw text is spliced, never
// re-serialized: the file mixes \u escapes with plain UTF-8 and uses CRLF and its own layout.
export function mergeDevlog(live, main) {
  const liveTop = JSON.parse(live)[0].version;
  const at = main.indexOf(`"version": "${liveTop}"`);
  if (at < 0) throw new Error(`live's top version ${liveTop} is not in main's devlog`);
  const brace = main.lastIndexOf("{", at);
  if (brace === main.indexOf("{")) return live;
  const out = main.slice(0, brace) + live.slice(live.indexOf("{"));
  const mainVersions = JSON.parse(main).map((e) => e.version);
  const want = [...mainVersions.slice(0, mainVersions.indexOf(liveTop)), ...JSON.parse(live).map((e) => e.version)];
  const got = JSON.parse(out).map((e) => e.version);
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error("devlog merge came out wrong: " + got.slice(0, 5).join(", "));
  return out;
}

function run(cmd, args, opts = {}) {
  console.log(`    $ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" && (cmd === "npm" || cmd === "npx"), ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (exit ${r.status})`);
}
const git = (args, cwd = ROOT) => spawnSync("git", args, { cwd, encoding: "utf8" });
const step = (s) => console.log("==> " + s);

async function main() {
  const argv = process.argv.slice(2).map((a) => a.toLowerCase().replace(/^-+/, ""));
  const push = argv.includes("push"), keep = argv.includes("keep");
  const base = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Temp") : os.tmpdir();
  const TMP = path.join(base, "jr-ship-" + Date.now());
  const OUT = path.join(TMP, "web"), WT = path.join(TMP, "live");
  fs.mkdirSync(TMP, { recursive: true });
  let worktree = false;
  try {
    step("build ui/ into " + OUT);
    const ui = path.join(ROOT, "ui");
    run("npm", ["ci"], { cwd: ui });
    run("npx", ["vite", "build"], { cwd: ui, env: { ...process.env, JRITER_OUT: OUT } });

    step("add main's DAW engine, plugins and release pages");
    for (const name of fs.readdirSync(path.join(ROOT, "web"))) {
      if (name === "daw" || name.startsWith("plugins") || name.startsWith("release"))
        fs.cpSync(path.join(ROOT, "web", name), path.join(OUT, name), { recursive: true });
    }

    step("look3_check");
    run(process.execPath, [path.join(ROOT, "tools", "look3_check.mjs"), OUT]);

    step("dialogs.e2e (Invite, Share, Restart in a real browser)");
    run(process.execPath, [path.join(ROOT, "tests", "ui", "dialogs.e2e.mjs")], {
      env: { ...process.env, WEB: OUT,
        JAR: process.env.JAR || "C:\\JR-TER\\server\\run\\jriter.jar",
        JAVA: process.env.JAVA || "C:\\Java\\jdk-21\\bin\\java.exe" } });

    step(`prepare the ${LIVE} commit in ${WT}`);
    run("git", ["fetch", "-q", "origin"], { cwd: ROOT });
    run("git", ["worktree", "add", "-q", "--detach", WT, "origin/" + LIVE], { cwd: ROOT });
    worktree = true;
    run("git", ["rm", "-r", "-q", "web/assets"], { cwd: WT });
    // The DAW lives in the app since 4.66.0: live keeps exactly main's web/daw, and no daw.html,
    // nor the fx.js and look.css the build made for it (gone in 4.67.1).
    run("git", ["rm", "-r", "-q", "--ignore-unmatch", "web/daw", "web/daw.html", "web/fx.js", "web/look.css"], { cwd: WT });
    fs.cpSync(OUT, path.join(WT, "web"), { recursive: true, force: true });
    const dl = path.join(WT, "jriter", "devlog.json");
    const mainLog = fs.readFileSync(path.join(ROOT, "jriter", "devlog.json"), "utf8");
    fs.writeFileSync(dl, mergeDevlog(fs.readFileSync(dl, "utf8"), mainLog), "utf8");
    run("git", ["add", "-A", "web", "jriter/devlog.json"], { cwd: WT });

    if (git(["diff", "--cached", "--quiet"], WT).status === 0) {
      console.log(`\n${LIVE} already has this build: nothing to commit or push.`);
      return 0;
    }
    const top = JSON.parse(mainLog)[0];
    const sha = git(["rev-parse", "--short", "HEAD"]).stdout.trim();
    run("git", ["commit", "-q", "-m", `${top.version} (from main ${sha}): ${top.title}`,
      "-m", "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"], { cwd: WT });
    run("git", ["show", "--stat", "--format=%s", "HEAD"], { cwd: WT });

    if (!push) { console.log("\ndry run: built, both checks passed, commit prepared, not pushed (--push to push)."); return 0; }
    if (git(["merge-base", "--is-ancestor", "HEAD", "origin/main"]).status !== 0)
      throw new Error("HEAD is not on origin/main: push the source to main first");
    if (git(["status", "--porcelain", "ui", "web", "jriter/devlog.json"]).stdout.trim())
      throw new Error("ui/, web/ or the devlog has uncommitted changes");
    step("push to origin/" + LIVE);
    run("git", ["push", "origin", "HEAD:" + LIVE], { cwd: WT });
    console.log(`\npushed. Next, on the host: back up web/ and jriter/devlog.json into C:\\JR-TER\\backup-<name>, then git -C C:\\JR-TER pull --ff-only`);
    return 0;
  } finally {
    if (keep) console.log("kept " + TMP);
    else {
      if (worktree) git(["worktree", "remove", "--force", WT]);
      fs.rmSync(TMP, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code), (e) => { console.error("\nSTOPPED: " + e.message); process.exit(1); });
}
