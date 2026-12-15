// profile.mjs: the throwaway browser profile the DAW e2e scripts give Edge/Chrome.
//
// Each run makes a temp folder for --user-data-dir. Left behind, they pile up (31 of them
// filled 3 GB on HEDDA). makeProfile() sweeps old ones from crashed runs, closeBrowser()
// kills the whole browser tree and deletes the folder, retrying while Windows lets go.
// startJar() and startBrowser() are the one way every browser check starts the jar and Edge: on ports
// the OS hands out, failing fast when either dies (tests/daw/ports.test.mjs bans random ports).
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OURS = /^(daw-studio-|daw-e2e-|daw-measure-)/;

export function sweepProfiles(dir = os.tmpdir(), maxAgeMs = 6 * 3600e3) {
  let n = 0;
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  for (const name of names) {
    if (!OURS.test(name)) continue;
    const p = path.join(dir, name);
    try {
      const st = fs.statSync(p);
      if (!st.isDirectory() || Date.now() - st.mtimeMs < maxAgeMs) continue;
      fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 });
      n++;
    } catch { /* in use by another run: skip it */ }
  }
  return n;
}

export function makeProfile(prefix) {
  sweepProfiles();
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export async function closeBrowser(child, profile) {
  const exited = child.exitCode !== null || child.signalCode !== null;
  if (!exited) {
    // The tree has to die while the parent is alive, or taskkill can't find the children.
    if (process.platform === "win32" && child.pid) {
      try { spawnSync("taskkill", ["/F", "/T", "/PID", String(child.pid)], { stdio: "ignore" }); } catch { /* gone */ }
    }
    try { child.kill(); } catch { /* gone */ }
    await Promise.race([new Promise((r) => child.once("exit", r)), sleep(3000)]);
  }
  // A killed Edge can take several seconds to let go of its files when the machine is busy.
  for (let i = 0; i < 40; i++) {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* still held */ }
    if (!fs.existsSync(profile)) return true;
    await sleep(300);
  }
  console.log("could not delete browser profile: " + profile);
  return false;
}

// A port nobody holds right now: the OS hands one out for port 0.
export const freePort = () => new Promise((ok, bad) => {
  const s = net.createServer(); s.unref(); s.on("error", bad);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); });
});

// startJar: the Spring jar on a port the OS just handed out. Throws (fast) if the jar exits or
// errors before /api/health answers, or if it never answers: a taken port or a broken jar is a
// clear failure, not a run against someone else's server. Returns { site, port, proc }.
export async function startJar({ java, jar, web, root, data, cwd, env = {}, tries = 80 }) {
  const port = await freePort(), site = "http://127.0.0.1:" + port;
  const proc = spawn(java, ["-jar", jar], { cwd, stdio: "ignore", env: { ...process.env,
    JRITER_DATA: data, JRITER_WEB: web, JRITER_PORT: String(port), JRITER_FOYER: "", JRITER_HOME: root, ...env } });
  let gone = null;
  proc.on("exit", (c) => { gone = "exit code " + c; });
  proc.on("error", (e) => { gone = e.message; });
  for (let i = 0; i < tries; i++) {
    if (gone) throw new Error(`the jar exited before it answered (${gone}): port ${port} taken, or the jar is broken`);
    try { if ((await fetch(site + "/api/health")).ok && !gone) return { site, port, proc }; } catch { /* not up yet */ }
    await sleep(500);
  }
  try { proc.kill(); } catch { /* gone */ }
  throw new Error(`the jar on port ${port} never answered /api/health`);
}

// startBrowser: Edge/Chrome headless with --remote-debugging-port=0. It binds a free port itself
// and writes it into DevToolsActivePort in our own profile, so the socket we open is ours (with a
// fixed port Chromium writes no such file, and another run could answer). Returns { proc, ws }.
export async function startBrowser({ edge, profile, args = [] }) {
  const proc = spawn(edge, ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0",
    ...args, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  let gone = null;
  proc.on("exit", (c) => { gone = "exit code " + c; });
  proc.on("error", (e) => { gone = e.message; });
  for (let i = 0; i < 60; i++) {
    if (gone) throw new Error(`the browser exited before its debug port answered (${gone})`);
    try {
      const [p, wsPath] = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split(/\r?\n/).map((l) => l.trim());
      if (p && wsPath) {
        const ws = new WebSocket("ws://127.0.0.1:" + p + wsPath);
        await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
        return { proc, ws };
      }
    } catch { /* not written or not listening yet */ }
    await sleep(250);
  }
  try { proc.kill(); } catch { /* gone */ }
  throw new Error("the browser did not start (no DevToolsActivePort in its profile)");
}
