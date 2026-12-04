// The friends' door: a friend opens the owner's song in #/shared/SHARE/daw/ID, gets the owner's
// project, sees only that song's sounds, and an edit saves back to the owner. Old /daw.html links
// land in #/daw (only checked when the jar has the redirect: 4.66.0 on).
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/guest.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
const { makeProfile, closeBrowser } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const { textToSong, songToText } = await import(pathToFileURL(path.join(ROOT, "web/daw/midi.js")).href);
const { defaultSong } = await import(pathToFileURL(path.join(ROOT, "web/daw/project.js")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dawguest-"));
const port = 7950 + Math.floor(Math.random() * 40), SITE = "http://127.0.0.1:" + port;
const jar = spawn(JAVA, ["-jar", JAR], { stdio: "ignore", env: { ...process.env, JRITER_DATA: path.join(tmp, "data"), JRITER_WEB: WEB, JRITER_PORT: String(port), JRITER_FOYER: "", JRITER_HOME: ROOT } });
const results = [], errors = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
function wav(secs = 1, hz = 220, sr = 22050) {
  const n = Math.round(secs * sr), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / sr) * 12000), 44 + i * 2);
  return b;
}
let edge, profile;
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(SITE + "/api/health")).ok) break; } catch {} await sleep(500); }
  const post = (u, body, h = {}) => fetch(SITE + u, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
  await post("/api/auth/setup", { code: "x", password: "pw" });
  const code = fs.readFileSync(path.join(tmp, "data", "setup-code.txt"), "utf8").trim();
  const made = await post("/api/auth/setup", { code, password: "pw" });
  const cookie = made.headers.get("set-cookie").split(";")[0];
  const sj = await (await post("/api/songs", { title: "Their song" }, { cookie })).json();
  const songId = sj.song?.id ?? sj.id;
  // The owner's song: a take, and a DAW project at 111 BPM kept on the server.
  const up = await fetch(SITE + `/api/songs/${songId}/versions`, { method: "POST", body: wav(), headers: { cookie, "Content-Type": "application/octet-stream", "X-Filename": "Take1.wav" } });
  ok("the owner's take is added", up.ok, String(up.status));
  const seed = defaultSong(); seed.bpm = 111;
  const put = await fetch(SITE + `/api/songs/${songId}/daw`, { method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ text: songToText(seed), base: 0 }) });
  ok("the owner's project is kept on the server", put.ok, String(put.status));
  // A share link, opened by a friend with just a name: that makes their account.
  const link = await (await post("/api/shares", { song: songId }, { cookie })).json();
  const took = await post(`/api/shares/invitation/${link.token}`, { name: "Friend" });
  const friend = (took.headers.get("set-cookie") || "").split(";")[0];
  const share = (await took.json()).share;
  ok("the friend has the share", !!friend && !!share, `${took.status} ${share}`);

  profile = makeProfile("daw-e2e-");
  const dbg = 9300 + Math.floor(Math.random() * 500);
  edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--autoplay-policy=no-user-gesture-required", "--remote-debugging-port=" + dbg, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  let ws; for (let i = 0; i < 60; i++) { try { const v = await (await fetch(`http://127.0.0.1:${dbg}/json/version`)).json(); ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; }); break; } catch { ws = null; await sleep(250); } }
  let id = 1, session; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.bad(new Error(d.error.message)) : w.ok(d.result); }
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const send = (method, params = {}, s = true) => new Promise((a, b) => { const i = id++; wait.set(i, { ok: a, bad: b }); ws.send(JSON.stringify({ id: i, method, params, ...(s && session ? { sessionId: session } : {}) })); });
  const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const { targetId } = await send("Target.createTarget", { url: "about:blank" }, false);
  ({ sessionId: session } = await send("Target.attachToTarget", { targetId, flatten: true }, false));
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  const eq = friend.indexOf("=");
  await send("Network.setCookie", { name: friend.slice(0, eq), value: friend.slice(eq + 1), url: SITE });
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  const shot = async (name) => { const { data } = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(data, "base64")); };
  const until = async (expr, tries = 40) => { for (let i = 0; i < tries; i++) { if (await js(expr)) return true; await sleep(250); } return false; };

  await send("Page.navigate", { url: SITE + `/#/shared/${share}/daw/${songId}?v=sampler` });
  ok("the friend's DAW opens", await until(`!!document.querySelector("[data-daw=play]")`));
  ok("it shows the owner's project (111 BPM)", await until(`document.querySelector("[data-daw=bpm]")?.value === "111"`), String(await js(`document.querySelector("[data-daw=bpm]")?.value`)));
  ok("the way up is the shared song page", await js(`document.querySelector(".uplink")?.getAttribute("href") === "#/shared/${share}/edit/${songId}"`), String(await js(`document.querySelector(".uplink")?.getAttribute("href")`)));
  ok("the way up names the song", await until(`/Their song/.test(document.querySelector(".uplink")?.textContent || "")`), String(await js(`document.querySelector(".uplink")?.textContent.trim()`)));
  ok("the Browser says it is a friend's song", await until(`!!document.querySelector("[data-daw=guest-note]")`));
  ok("the Browser has no One-shots, renders or add buttons", await js(`![...document.querySelectorAll("[data-daw=browser] .dir")].some(b => /One-shots|Renders waiting/.test(b.textContent)) && !document.querySelector("[aria-label='Add sound files']")`));
  ok("the Browser lists This song and its take", await until(`[...document.querySelectorAll("[data-daw=browser]")].some(e => /This song/.test(e.textContent) && /Take1/.test(e.textContent))`),
    String(await js(`document.querySelector("[data-daw=browser]")?.innerText.replace(/\\s+/g, " ").slice(0, 200)`)));
  ok("no From the song for a friend", !(await js(`!!document.querySelector("[data-daw=fromsong]")`)));
  await shot("guest-sampler");
  // A view change keeps the friend's door.
  await js(`[...document.querySelectorAll(".views button")].find(b => /Mixer/.test(b.textContent))?.click(); true`); await sleep(600);
  ok("picking a view stays in the friend's door", (await js(`location.hash`)).startsWith(`#/shared/${share}/daw/${songId}`), await js(`location.hash`));
  // An edit by the friend reaches the owner's project.
  await js(`(() => { const f = document.querySelector("[data-daw=bpm]"); f.value = "123"; f.dispatchEvent(new Event("input", { bubbles: true })); f.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
  let bpm = 0; for (let i = 0; i < 30 && bpm !== 123; i++) { await sleep(300); const d = await (await fetch(SITE + `/api/songs/${songId}/daw`, { headers: { cookie } })).json(); bpm = textToSong(d.text).bpm; }
  ok("the friend's edit saves to the owner's project (123 BPM)", bpm === 123, String(bpm));
  // Old links.
  const old = await fetch(SITE + `/daw.html?song=${songId}&share=${share}&view=mixer`, { redirect: "manual" });
  if (old.status === 303 && old.headers.get("location") !== "/login") ok("an old /daw.html link goes to the friend's door", old.headers.get("location") === `/#/shared/${share}/daw/${songId}?v=mixer`, String(old.headers.get("location")));
  else results.push(`SKIP an old /daw.html link: this jar answers ${old.status} ${old.headers.get("location")} (built before 4.66.0)`);
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } catch {}
  console.log(results.join("\n"));
  console.log(results.filter((r) => r.startsWith("PASS")).length + "/" + results.length);
  process.exit(results.length && results.every((r) => r.startsWith("PASS") || r.startsWith("SKIP")) ? 0 : 1);
}
