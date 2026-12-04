// dialogs.e2e.mjs: click Invite, Share and Restart in the real app, in a real browser.
//
// WHY. The jar's API answered fine and the pages loaded, yet "Invite somebody", Share and
// Restart did nothing for the owner. Nobody had ever clicked them: every earlier check was
// curl. This starts the built jar on a spare port with a throwaway data folder, signs in as
// an owner, and drives Edge/Chrome through the real bundle in web/, on a desktop and on an
// emulated phone, recording every page error.
//
//     node tests/ui/dialogs.e2e.mjs            exit 1 if any scenario fails
//     JAR=path\to\jriter.jar  JAVA=path\to\java.exe  EDGE=path\to\chrome.exe  to override
//     WEB=path\to\web  to serve another web folder (default: ../../web)
//     TARGET=http://host:port  to drive an already running server instead (read only:
//                              needs COOKIE="jriter=..." for a signed-in session)
//
// Its ports come from the OS (port 0), and it stops at once if its jar or Edge dies or
// another run's server or browser answers, so two runs can share a machine.
//
// Not a *.test.mjs on purpose: it needs a browser and a built jar.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeProfile, closeBrowser, freePort } from "../daw/profile.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const WEB = process.env.WEB || path.join(ROOT, "web");
const JAR = process.env.JAR || path.join(ROOT, "server", "target", "jriter.jar");
const JAVA = process.env.JAVA || ["C:\\Java\\jdk-21\\bin\\java.exe"].find((p) => fs.existsSync(p)) || "java";
const EDGE = process.env.EDGE || [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].find((p) => fs.existsSync(p));
if (!EDGE) { console.log("No Edge or Chrome found; set EDGE."); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the server -------------------------------------------------------------------------
let jar = null, jarGone = null, tmp = null, SITE = process.env.TARGET || "", cookie = process.env.COOKIE || "";
async function startServer() {
  if (SITE) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dialogs-"));
  const port = await freePort();
  SITE = "http://127.0.0.1:" + port;
  jar = spawn(JAVA, ["-jar", JAR], {
    stdio: "ignore",
    env: { ...process.env, JRITER_DATA: path.join(tmp, "data"), JRITER_WEB: WEB, JRITER_PORT: String(port),
           JRITER_FOYER: "", JRITER_HOME: ROOT },
  });
  jar.on("exit", (c) => { jarGone = "exit code " + c; });
  jar.on("error", (e) => { jarGone = e.message; });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    if (jarGone) throw new Error("the jar exited before it answered (" + jarGone + "): port " + port + " taken, or the jar is broken");
    try { if ((await fetch(SITE + "/api/health")).ok && jarGone === null) { up = true; break; } } catch { /* not up yet */ }
    await sleep(500);
  }
  if (!up) throw new Error("the jar on port " + port + " never answered /api/health");
  const post = (u, body, h = {}) => fetch(SITE + u, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
  await post("/api/auth/setup", { code: "x", password: "pw" }); // makes setup-code.txt
  const codeFile = path.join(tmp, "data", "setup-code.txt");
  for (let i = 0; i < 10 && !fs.existsSync(codeFile); i++) await sleep(200);
  if (!fs.existsSync(codeFile)) throw new Error("/api/health on port " + port + " is answered by another server, not our jar");
  const code = fs.readFileSync(codeFile, "utf8").trim();
  const made = await post("/api/auth/setup", { code, password: "pw" });
  if (!made.ok) throw new Error("setup failed " + made.status + " " + await made.text());
  cookie = made.headers.get("set-cookie").split(";")[0];
  await post("/api/songs", { title: "Test song" }, { cookie });
}
function stopServer() {
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch { /* gone */ }
}

// ---- the browser ------------------------------------------------------------------------
const profile = makeProfile("daw-e2e-");
let edge = null, edgeGone = null;
// --remote-debugging-port=0: Edge binds a free port itself and writes it (with the browser's
// socket path) into DevToolsActivePort in our own profile, so whatever we connect to is ours.
// (With a fixed port Chromium writes no such file, and another run could answer.)
function startBrowser() {
  edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  edge.on("exit", (c) => { edgeGone = "exit code " + c; });
  edge.on("error", (e) => { edgeGone = e.message; });
}
let ws, session, nextId = 1;
const waiting = new Map();
const pageErrors = [];
async function connect() {
  for (let i = 0; i < 60; i++) {
    if (edgeGone) throw new Error("Edge exited before its debug port answered (" + edgeGone + ")");
    try {
      const [port, wsPath] = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split(/\r?\n/).map((l) => l.trim());
      if (!port || !wsPath) throw new Error("not written yet");
      const sock = new WebSocket("ws://127.0.0.1:" + port + wsPath);
      await new Promise((ok, bad) => { sock.onopen = ok; sock.onerror = bad; });
      ws = sock;
      break;
    } catch { await sleep(250); }
  }
  if (!ws) throw new Error("Edge did not start (no DevToolsActivePort in its profile)");
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.bad(new Error(d.error.message)) : w.ok(d.result); }
    else if (d.method === "Runtime.exceptionThrown") pageErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") pageErrors.push("console.error: " + d.params.args.map((a) => a.value ?? a.description).join(" "));
  };
}
const send = (method, params = {}, withSession = true) => new Promise((ok, bad) => {
  const id = nextId++;
  waiting.set(id, { ok, bad });
  ws.send(JSON.stringify({ id, method, params, ...(withSession && session ? { sessionId: session } : {}) }));
});
const js = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error("page: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
const touch = (type, pts) => send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
let phone = false;
async function tapAt(x, y) {
  if (phone) { await touch("touchStart", [{ x, y }]); await sleep(60); await touch("touchEnd", []); }
  else {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
  await sleep(150);
}
// Find a visible, enabled button (or role=button / menuitem) by its text or aria-label.
const FIND = (re) => `(() => {
  const re = new RegExp(${JSON.stringify(re)}, "i");
  const all = [...document.querySelectorAll("button, [role=button], [role=menuitem], a")];
  const hit = all.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest("[inert]") &&
    (re.test((e.textContent || "").trim()) || re.test(e.getAttribute("aria-label") || "") || re.test(e.title || "")); });
  const e = hit[0]; if (!e) return null;
  e.scrollIntoView({ block: "center", inline: "center" });
  const r = e.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: (e.textContent || "").trim().slice(0, 40), covered: top && !(e === top || e.contains(top)) ? top.tagName + "." + top.className : "" };
})()`;
async function press(re, ms = 4000) {
  // The page may still be rendering after a hash change on a busy machine: look for a while.
  let r = await js(FIND(re));
  for (const t0 = Date.now(); !r && Date.now() - t0 < ms; r = await js(FIND(re))) await sleep(150);
  if (!r) throw new Error("no visible button matches /" + re + "/. Buttons: " + (await buttons()));
  if (r.covered) throw new Error("button /" + re + "/ is covered by " + r.covered);
  await tapAt(r.x, r.y);
}
const buttons = () => js(`[...document.querySelectorAll("button, [role=button], [role=menuitem]")].filter((e) => e.getBoundingClientRect().width > 0 && !e.closest("[inert]")).map((e) => ((e.textContent || "").trim() || e.getAttribute("aria-label") || e.title || "?").slice(0, 24)).join(" | ")`);
const dialogs = () => js(`[...document.querySelectorAll("[role=dialog]")].map((e) => e.getAttribute("aria-label") || (e.querySelector("h2")?.textContent || "")).join(" / ")`);
const state = () => js(`({ dialogs: document.querySelectorAll("[role=dialog]").length, backdrops: document.querySelectorAll(".backdrop").length, inert: !!document.getElementById("shell")?.inert })`);
async function waitDialog(title, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const d = await dialogs();
    if (new RegExp(title, "i").test(d)) { await sleep(500); return d; } // the sheet slides in for 380 ms
    await sleep(100);
  }
  throw new Error('no dialog "' + title + '" appeared. dialogs now: [' + await dialogs() + "] state " + JSON.stringify(await state()) +
    " buttons: " + await buttons() + " toasts: " + await js(`[...document.querySelectorAll("[role=status], .toast, [aria-live]")].map((e) => e.textContent.trim().slice(0, 80)).filter(Boolean).join(" | ")`));
}
async function closeDialog() {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  const t0 = Date.now();
  while (Date.now() - t0 < 2500) { if (!(await dialogs())) return; await sleep(100); }
  throw new Error("dialog did not close on Escape. state " + JSON.stringify(await state()));
}
async function go(hash) {
  await js(`location.hash = ${JSON.stringify(hash)}`);
  await sleep(700);
}

// ---- scenarios --------------------------------------------------------------------------
const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push([true, name]); } catch (e) { results.push([false, name + ": " + e.message]); }
}
const need = (cond, msg) => { if (!cond) throw new Error(msg); };

// Press a button that opens a dialog; a click that lands mid-transition is lost, so try once more.
async function pressOpen(re, title) {
  await press(re);
  try { return await waitDialog(title); } catch { await press(re); return await waitDialog(title); }
}
async function openInvite() { await go("#/settings/people"); await pressOpen("invite somebody", "invite somebody"); }
async function openShare() {
  await go("#/song/1");
  // On a busy machine (two runs at once) the song page can still be empty after a hash
  // change: give it longer, and go there once more before calling it missing.
  if (!(await js(FIND("^share$")))) {
    for (const t0 = Date.now(); !(await js(FIND("^share$"))) && Date.now() - t0 < 4000;) await sleep(200);
    if (!(await js(FIND("^share$")))) { await go("#/"); await go("#/song/1"); }
  }
  // Exactly "Share": the sidebar has a "Shared with me" button too.
  await pressOpen("^share$", "share ");
}
async function openRestart() {
  for (const sec of ["", "/about", "/updates", "/library", "/account"]) {
    await go("#/settings" + sec);
    if (await js(FIND("^restart")) ) { await pressOpen("^restart", "restart"); return; }
  }
  throw new Error("no Restart button in settings. Buttons: " + await buttons());
}

async function suite(label) {
  await scenario(label + ": Invite somebody opens, and its Make a link works", async () => {
    await openInvite();
    await press("^make a (code|link)$");
    await waitDialog("send them this");
    const link = await js(`document.querySelector("[role=dialog] .code .text")?.textContent || ""`);
    need(/\/login\?invite=/.test(link), "the invite dialog shows no link: " + link);
    await closeDialog();
  });
  await scenario(label + ": Share opens, and Share it gives a link", async () => {
    await openShare();
    await press("^share it$");
    await waitDialog("send this link");
    const link = await js(`[...document.querySelectorAll("[role=dialog] input")].map((e) => e.value).find((v) => /join/.test(v)) || ""`);
    const seen = link || await js(`[...document.querySelectorAll("[role=dialog]")].map((e) => e.getAttribute("aria-label") + ": " + e.innerText.replace(/\\s+/g, " ").slice(0, 160)).join(" || ")`);
    await closeDialog();
    need(/\/#\/join\/[\w-]+/.test(link), "the share dialog shows no join link: " + seen);
  });
  await scenario(label + ": Restart asks first", async () => { await openRestart(); await closeDialog(); });
  await scenario(label + ": opening and cancelling in a row, with no reload", async () => {
    for (let i = 0; i < 2; i++) {
      await openInvite(); await closeDialog();
      await openShare(); await closeDialog();
      await openRestart(); await closeDialog();
    }
    const s = await state();
    need(s.dialogs === 0 && !s.inert, "something is left behind: " + JSON.stringify(s));
  });
}

try {
  startBrowser();
  await startServer();
  await connect();
  const t = await send("Target.createTarget", { url: "about:blank" }, false);
  session = (await send("Target.attachToTarget", { targetId: t.targetId, flatten: true }, false)).sessionId;
  await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable"); await send("Network.enable");
  const [cname, ...cval] = cookie.split("=");
  await send("Network.setCookie", { name: cname, value: cval.join("="), url: SITE, path: "/" });

  for (const mode of [{ label: "desktop", w: 1280, h: 800, mobile: false }, { label: "phone", w: 390, h: 844, mobile: true }]) {
    phone = mode.mobile;
    await send("Emulation.setDeviceMetricsOverride", { width: mode.w, height: mode.h, deviceScaleFactor: mode.mobile ? 3 : 1, mobile: mode.mobile });
    await send("Emulation.setTouchEmulationEnabled", { enabled: mode.mobile, maxTouchPoints: 5 });
    await send("Page.navigate", { url: SITE + "/" });
    await sleep(2500);
    // the "what's new" popup, if this build shows one on first load, is part of the real first minute
    const first = await dialogs();
    if (first) { console.log(mode.label + ": first load shows a dialog:", first); await closeDialog(); }
    await suite(mode.label);
  }
  await scenario("no page errors the whole time", async () => { need(!pageErrors.length, [...new Set(pageErrors)].join(" | ")); });
} catch (e) {
  results.push([false, "harness: " + e.message]);
}

for (const [ok, name] of results) console.log((ok ? "  ok   " : "  FAIL ") + name);
const bad = results.filter((r) => !r[0]).length;
console.log(bad ? bad + " failed" : "all " + results.length + " passed");
try { ws?.close(); } catch { /* already gone */ }
if (edge) await closeBrowser(edge, profile); else fs.rmSync(profile, { recursive: true, force: true });
stopServer();
process.exit(bad ? 1 : 0);
