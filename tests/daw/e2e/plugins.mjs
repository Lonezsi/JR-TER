// Plugins from another site in #/daw (?v=mixer): a Web Audio Module on a second origin is blocked until the
// person allows its site, loads after that (the server puts the site into this account's page policy, the page
// reloads), opens its own window, and is blocked again once the site is forgotten. The second origin is
// http://localhost:Q (the page is on 127.0.0.1), serving web/daw/vendor/wam/test-wam2.js and its sdk.js.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/plugins.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, JAR, JAVA, EDGE } from "./setup.mjs";
const { makeProfile, closeBrowser, freePort } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-wam-"));
const WAMDIR = path.join(ROOT, "web/daw/vendor/wam");

// The other site: only these two files, with CORS (a module from another origin needs it).
const asked = [];
const other = http.createServer((req, res) => {
  const name = req.url.split("?")[0].slice(1);
  asked.push(name);
  if (!["test-wam2.js", "sdk.js"].includes(name)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": "text/javascript", "access-control-allow-origin": "*" });
  res.end(fs.readFileSync(path.join(WAMDIR, name)));
});
await new Promise((r) => other.listen(0, "127.0.0.1", r));
const Q = other.address().port, PLUGIN = `http://localhost:${Q}/test-wam2.js`, ORIGIN = `http://localhost:${Q}`;

const port = await freePort(), SITE = "http://127.0.0.1:" + port;
const jar = spawn(JAVA, ["-jar", JAR], { stdio: "ignore", env: { ...process.env, JRITER_DATA: path.join(tmp, "data"), JRITER_WEB: WEB, JRITER_PORT: String(port), JRITER_FOYER: "", JRITER_HOME: ROOT } });
const results = [], errors = [], logged = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
let edge, profile;
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(SITE + "/api/health")).ok) break; } catch {} await sleep(500); }
  const post = (u, body, h = {}) => fetch(SITE + u, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
  await post("/api/auth/setup", { code: "x", password: "pw" });
  const code = fs.readFileSync(path.join(tmp, "data", "setup-code.txt"), "utf8").trim();
  const made = await post("/api/auth/setup", { code, password: "pw" });
  const cookie = made.headers.get("set-cookie").split(";")[0];
  const sj = await (await post("/api/songs", { title: "Plugin song" }, { cookie })).json();
  const songId = sj.song?.id ?? sj.id;

  // The policy before and after, as the server says it (this account's app page).
  const policy = async () => (await fetch(SITE + "/", { headers: { cookie } })).headers.get("content-security-policy") || "";
  ok("before: the page's policy does not name the other site", !(await policy()).includes(ORIGIN));
  ok("a site that is not a plain origin is refused", (await post("/api/daw/plugin-sites", { site: ORIGIN + "/test-wam2.js" }, { cookie })).status === 400
    && (await post("/api/daw/plugin-sites", { site: "http://evil.example" }, { cookie })).status === 400);

  profile = makeProfile("daw-e2e-");
  const dbg = await freePort();
  edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--autoplay-policy=no-user-gesture-required", "--remote-debugging-port=" + dbg, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  let ws; for (let i = 0; i < 60; i++) { try { const v = await (await fetch(`http://127.0.0.1:${dbg}/json/version`)).json(); ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; }); break; } catch { ws = null; await sleep(250); } }
  let id = 1, session; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.bad(new Error(d.error.message)) : w.ok(d.result); }
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === "Log.entryAdded" && d.params.entry.level === "error") logged.push(d.params.entry.text + " " + (d.params.entry.url || "")); };
  const send = (method, params = {}, s = true) => new Promise((a, b) => { const i = id++; wait.set(i, { ok: a, bad: b }); ws.send(JSON.stringify({ id: i, method, params, ...(s && session ? { sessionId: session } : {}) })); });
  const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const { targetId } = await send("Target.createTarget", { url: "about:blank" }, false);
  ({ sessionId: session } = await send("Target.attachToTarget", { targetId, flatten: true }, false));
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable"); await send("Log.enable");
  const eq = cookie.indexOf("=");
  await send("Network.setCookie", { name: cookie.slice(0, eq), value: cookie.slice(eq + 1), url: SITE });
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 120, bars: 2, tracks: [{ name: "A", instrument: "piano", fx: [{ type: "wam", on: true, url: PLUGIN, name: "", state: null }] }],
    patterns: [{ name: "P", tracks: [{ notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }] }] }] });
  await send("Page.navigate", { url: SITE + "/" }); await sleep(1500);
  await js(`localStorage.setItem("jriter.theme", "dark"); localStorage.setItem("jriter-daw:song:${songId}", ${JSON.stringify(project)}); true`);
  await send("Page.navigate", { url: "about:blank" }); await sleep(200);
  await send("Page.navigate", { url: SITE + `/#/daw/${songId}?v=mixer` });
  const st = () => js(`document.querySelector('.mixer .plugin .pst')?.dataset.st || ""`);
  const until = async (want, ms = 15000) => { for (let t = 0; t < ms; t += 250) { if ((await st()) === want) return true; await sleep(250); } return false; };

  ok("blocked at first: the plugin shows as not allowed", await until("blocked"), await st());
  await sleep(1500);
  ok("blocked means blocked: the other site was never asked", asked.length === 0, asked.join(","));
  ok("an Allow button names the site", await js(`[...document.querySelectorAll('.mixer .plugin button')].some(b => b.textContent.includes("Allow localhost:${Q}"))`));

  await js(`[...document.querySelectorAll('.mixer .plugin button')].find(b => b.textContent.includes("Allow")).click(); true`);
  await sleep(2500); // the page loads again
  ok("the server kept the site", JSON.stringify(await (await fetch(SITE + "/api/daw/plugin-sites", { headers: { cookie } })).json()) === JSON.stringify({ sites: [ORIGIN] }));
  const scripts = async () => { const p = await policy(); return p.slice(p.indexOf("script-src"), p.indexOf(";", p.indexOf("script-src"))); };
  const s = await scripts();
  ok("and this account's page policy now names it, with blob: for the worklet, and still nothing unsafe", s.includes(ORIGIN) && s.includes("blob:") && !s.includes("unsafe") && !/https:/.test(s), s.slice(0, 80));
  ok("after the reload the plugin loads from the other site", await until("on"), (await st()) + " | " + logged.join(" ; ").slice(0, 300));
  ok("the other site served the plugin and its SDK", asked.includes("test-wam2.js") && asked.includes("sdk.js"), asked.join(","));

  await js(`document.querySelector('.mixer [aria-label="Open the plugin"]').click(); true`);
  let gui = false; for (let i = 0; i < 40 && !gui; i++) { gui = await js(`!!document.querySelector('#test-wam2-gui')`); if (!gui) await sleep(250); }
  ok("the plugin's own window opens", gui);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(500);

  await js(`document.querySelector('.mixer [aria-label^="Stop trusting"]').click(); true`);
  await sleep(2500);
  ok("forgotten: the server's list is empty and the page policy no longer names the site",
    JSON.stringify(await (await fetch(SITE + "/api/daw/plugin-sites", { headers: { cookie } })).json()) === JSON.stringify({ sites: [] }) && !(await policy()).includes(ORIGIN));
  ok("and the plugin is blocked again", await until("blocked"), await st());
  ok("no page errors", !errors.filter((e) => !/Content Security Policy|Failed to fetch/.test(e)).length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { other.close(); jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
