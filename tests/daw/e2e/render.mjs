// The Render tab in #/daw (?v=render), on a phone: the tab is there and the Browser tab is not, Render keeps a version of the song,
// the result shows (length, peak, waveform), Normalize brings the peak to -1 dB, the page fits the width.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/render.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
import { menuPath } from "./setup.mjs";
const { makeProfile, closeBrowser, startJar, startBrowser } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dawrender-"));
let jar, SITE;
fs.mkdirSync(path.join(tmp, "jriter"), { recursive: true });
fs.copyFileSync(path.join(ROOT, "jriter/devlog.json"), path.join(tmp, "jriter/devlog.json"));
const results = [], errors = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
let edge, profile;
function wav(seconds = 1, hz = 220) {
  const sr = 44100, n = Math.floor(sr * seconds), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / sr) * 12000 * Math.exp(-i / (sr * 0.4))), 44 + i * 2);
  return b;
}
try {
  ({ site: SITE, proc: jar } = await startJar({ java: JAVA, jar: JAR, web: WEB, root: ROOT, data: path.join(tmp, "data"), cwd: tmp }));
  const post = (u, body, h = {}) => fetch(SITE + u, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
  await post("/api/auth/setup", { code: "x", password: "pw" });
  const code = fs.readFileSync(path.join(tmp, "data", "setup-code.txt"), "utf8").trim();
  const made = await post("/api/auth/setup", { code, password: "pw" });
  const cookie = made.headers.get("set-cookie").split(";")[0];
  const sj = await (await post("/api/songs", { title: "Check song" }, { cookie })).json();
  const songId = sj.song?.id ?? sj.id;
  profile = makeProfile("daw-e2e-");
  let ws; ({ proc: edge, ws } = await startBrowser({ edge: EDGE, profile, args: ["--autoplay-policy=no-user-gesture-required"] }));
  let id = 1, session; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.bad(new Error(d.error.message)) : w.ok(d.result); }
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const send = (method, params = {}, s = true) => new Promise((a, b) => { const i = id++; wait.set(i, { ok: a, bad: b }); ws.send(JSON.stringify({ id: i, method, params, ...(s && session ? { sessionId: session } : {}) })); });
  const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const { targetId } = await send("Target.createTarget", { url: "about:blank" }, false);
  ({ sessionId: session } = await send("Target.attachToTarget", { targetId, flatten: true }, false));
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  const eq = cookie.indexOf("=");
  await send("Network.setCookie", { name: cookie.slice(0, eq), value: cookie.slice(eq + 1), url: SITE });
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 120, bars: 2, tracks: [{ name: "A", instrument: "piano" }], patterns: [{ name: "P", tracks: [{ notes: [{ pitch: 60, start: 0, length: 2, velocity: 100 }, { pitch: 64, start: 2, length: 2, velocity: 100 }] }] }] });
  const go = async (hash, theme, w, h, mobile) => {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" }); await sleep(1500);
    await js(`localStorage.setItem("jriter.theme", ${JSON.stringify(theme)}); if (!localStorage.getItem("jriter-daw:song:${songId}")) localStorage.setItem("jriter-daw:song:${songId}", ${JSON.stringify(project)}); true`);
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" + hash });
    for (let i = 0; i < 40; i++) { if (await js(`!!document.querySelector("[data-daw=play]")`)) break; await sleep(250); }
    await sleep(900);
  };
  const shot = async (name) => { const { data } = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(data, "base64")); };
  const overlaps = () => js(`(() => { const bs = [...document.querySelectorAll("[data-daw=instrument] button, [data-daw=instrument] input, [data-daw=jsynth] button, [data-daw=jsynth] input")].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && e.type !== "hidden"; });
    const hits = []; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { if (bs[i].contains(bs[j]) || bs[j].contains(bs[i])) continue; const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((bs[i].ariaLabel||bs[i].textContent.trim()).slice(0,20) + " x " + (bs[j].ariaLabel||bs[j].textContent.trim()).slice(0,20)); } return hits; })()`);
  // The instrument lives in a dialog over the Roll; the sounds are in the sidebar. Only one at a time is used.
  const openInst = async () => { if (!(await js(`!!document.querySelector("[data-daw=instrument], [data-daw=jsynth]")`))) { await js(`document.querySelector(".roll [data-daw=sound]").click(); true`); await sleep(500); } };
  const closeInst = async () => { if (await js(`!!document.querySelector("[data-daw=instrument], [data-daw=jsynth]")`)) { await js(`[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Close").pop()?.click(); true`); await sleep(400); } };
  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  const click = (sel, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(b => ${text ? `b.textContent.includes(${JSON.stringify(text)})` : "true"}); if (!e) return false; e.click(); return true; })()`);
  const undo = () => js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`);
  const versions = async () => ((await (await fetch(SITE + `/api/songs/${songId}/versions`, { headers: { cookie } })).json()).versions || []);
  const until = async (expr, n = 60) => { for (let i = 0; i < n; i++) { if (await js(expr)) return true; await sleep(300); } return false; };
  await go(`#/daw/${songId}?v=render`, "dark", 390, 844, true);
  ok("the Render tab shows", await js(`!!document.querySelector("[data-daw=render]") && !!document.querySelector("[data-daw=render-go]")`));
  ok("there is no Browser tab", await js(`![...document.querySelectorAll('[aria-label="DAW views"] *')].some((e) => /Browser/.test(e.textContent + (e.ariaLabel || "")))`));
  ok("the page fits the width", await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
  const had = (await versions()).length;
  await click("[data-daw=render-go]");
  ok("a render shows its result", await until(`!!document.querySelector("[data-daw=render-result] svg")`));
  await sleep(1500);
  const vs = await versions();
  ok("Render keeps a new version of the song", vs.length > had, `${had} -> ${vs.length}`);
  const meta = await js(`document.querySelector("[data-daw=render-result] .meta").innerText`);
  ok("the result says its length and peak", /\d:\d\d/.test(meta) && /dB/.test(meta), meta.replace(/\s+/g, " "));
  await shot("render-dark-390");
  // Normalize: the peak lands on -1 dB; Where: a file only keeps nothing in the library
  await js(`document.querySelector('[aria-label="Normalize"][aria-pressed]').click(); true`); await sleep(300);
  await click("[data-daw=render-go]"); await sleep(500);
  ok("Normalize brings the peak to -1.0 dB", await until(`/-1\\.0 dB/.test(document.querySelector("[data-daw=render-result] .meta")?.innerText || "")`));
  const saved = JSON.parse(await js(`localStorage.getItem("jriter-daw:render")`));
  ok("the settings are remembered", saved.normalize === true, JSON.stringify(saved));
  // on a phone the tail is one button with a menu of lengths (Render.svelte tailMenu)
  await js(menuPath("[data-daw=tail]", "3 s")); await sleep(300);
  ok("the tail menu sets the tail and the button shows it", /3s/.test(await js(`document.querySelector("[data-daw=tail]").textContent`)) && JSON.parse(await js(`localStorage.getItem("jriter-daw:render")`)).tail === 3, await js(`localStorage.getItem("jriter-daw:render")`));
  ok("no overlapping controls on the phone", !(await js(`(() => { const bs = [...document.querySelectorAll("[data-daw=render] button, [data-daw=render] [role=switch]")].filter((e) => e.getBoundingClientRect().width); for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect(); if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) return true; } return false; })()`)));
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 600));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
