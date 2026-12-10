// Keyboard playing in #/daw: the Keys switch, a held key sounds on the picked track, octave and
// velocity keys, Rec puts played notes in the pattern snapped to the grid, Ctrl+Z still undoes, typing
// in a field plays nothing, and a phone shows none of it.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/keys.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
import { menuPath, pickTrackIn } from "./setup.mjs";
const { makeProfile, closeBrowser, startJar, startBrowser } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dawnext-"));
let jar, SITE;
const results = [], errors = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
let edge, profile;
try {
  ({ site: SITE, proc: jar } = await startJar({ java: JAVA, jar: JAR, web: WEB, root: ROOT, data: path.join(tmp, "data") }));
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
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 120, bars: 2, tracks: [{ name: "A", instrument: "piano", notes: [], steps: [], volume: 0.8 }, { name: "B", instrument: "bass", notes: [], steps: [], volume: 0.8 }], patterns: [{ name: "P", tracks: [{ notes: [] }, { notes: [] }] }] });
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
  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  const notes = async () => { const s = await stored(); return s.patterns[s.pattern || 0].tracks[0].notes; };
  const keyEv = (type, k, code, vk, modifiers = 0) => send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(type === "keyDown" && k.length === 1 && !modifiers ? { text: k } : {}) });
  const key = async (k, code, vk, modifiers = 0) => { await keyEv("keyDown", k, code, vk, modifiers); await keyEv("keyUp", k, code, vk, modifiers); await sleep(300); };
  const has = (sel) => js(`!!document.querySelector(${JSON.stringify(sel)})`);
  const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\s+/g, " ").trim() || ""`);
  const meter = () => js(`parseFloat(document.querySelector('[data-strip=t0] .meter i')?.style.height || "0")`);

  // desktop: the switch is off at first, and on shows the key map
  await go(`#/daw/${songId}?v=mixer`, "dark", 1400, 900, false);
  ok("desktop: the Keys switch is beside the tempo", await has("[data-daw=keys]"));
  ok("the key map is hidden until Keys is on", !(await has("[data-daw=keymap]")));
  await js(`document.querySelector('[data-daw=keys]').click(); true`); await sleep(400);
  ok("Keys on shows the key map with two rows, octave and velocity, and only one Record button", await has("[data-daw=keymap]") && (await js(`document.querySelectorAll('[data-daw=keymap] .kb').length`)) === 2 && await has("[data-daw=recbtn]") && (await js(`document.querySelectorAll('[aria-label=Record]').length`)) === 1 && /Octave C3/.test(await text("[data-daw=octave]")));
  await shot("keys-map");

  // a held key sounds through the picked track's strip (A, empty: silent without the key)
  await js(`document.activeElement && document.activeElement.blur(); document.querySelector('[data-daw=play]').click(); true`); await sleep(1200);
  const quiet = await meter();
  await keyEv("keyDown", "z", "KeyZ", 90); await sleep(400);
  const loud = await meter();
  ok("holding Z lights its key", await has("[data-daw=keymap] [data-key=KeyZ][data-held]"));
  ok("holding Z sounds on track A's meter", loud > quiet + 5, `quiet ${quiet}% loud ${loud}%`);
  await keyEv("keyUp", "z", "KeyZ", 90); await sleep(300);
  ok("letting go of Z turns its key off", !(await has("[data-daw=keymap] [data-held]")));
  await js(`document.querySelector('[data-daw=play]').click(); true`); await sleep(300);

  // octave and velocity
  await key(".", "Period", 190);
  ok(". raises the octave", /Octave C4/.test(await text("[data-daw=octave]")), await text("[data-daw=octave]"));
  await key(",", "Comma", 188);
  ok(", lowers it again", /Octave C3/.test(await text("[data-daw=octave]")));
  await key("]", "BracketRight", 221);
  ok("] raises the velocity", /Velocity 110/.test(await text("[data-daw=velocity]")), await text("[data-daw=velocity]"));
  await key("[", "BracketLeft", 219);
  ok("[ lowers it again", /Velocity 100/.test(await text("[data-daw=velocity]")));

  // typing in a field plays nothing
  await js(`document.querySelector('[data-daw=bpm]').focus(); true`);
  await keyEv("keyDown", "z", "KeyZ", 90); await sleep(200);
  ok("typing z in the tempo field plays nothing", !(await has("[data-daw=keymap] [data-held]")));
  await keyEv("keyUp", "z", "KeyZ", 90);
  await js(`document.activeElement && document.activeElement.blur(); true`);

  // Rec on the Roll: Q held while playing becomes a note at pitch 60, on the grid
  await go(`#/daw/${songId}?v=roll`, "light", 1400, 900, false);
  ok("the switch is remembered", await has("[data-daw=keymap]"));
  const n0 = (await notes()).length;
  await js(`document.querySelector('[data-daw=recbtn]').click(); true`); await sleep(700);
  ok("Rec starts playing", await js(`document.querySelector('[data-daw=play]').ariaLabel === "Stop"`) && await js(`document.querySelector('[data-daw=recbtn]').ariaPressed === "true"`));
  await keyEv("keyDown", "q", "KeyQ", 81); await sleep(450);
  await keyEv("keyUp", "q", "KeyQ", 81); await sleep(300);
  await js(`document.querySelector('[data-daw=play]').click(); true`); await sleep(600);
  const ns = await notes(), got = ns[n0];
  ok("Rec put the played note in the pattern", ns.length === n0 + 1 && got.pitch === 60 && got.velocity === 100, JSON.stringify(ns));
  ok("on the grid, at least a step long", got && Math.abs(got.start / 0.25 - Math.round(got.start / 0.25)) < 1e-6 && got.length >= 0.25 && Math.abs(got.length / 0.25 - Math.round(got.length / 0.25)) < 1e-6, JSON.stringify(got));
  ok("Stop turns Rec off", await js(`document.querySelector('[data-daw=recbtn]').ariaPressed === "false"`));
  await js(`document.activeElement && document.activeElement.blur(); true`);
  await key("z", "KeyZ", 90, 2);
  ok("Ctrl+Z still undoes (the note is gone)", (await notes()).length === n0, JSON.stringify(await notes()));
  ok("Ctrl+Z played no note", !(await has("[data-daw=keymap] [data-held]")));
  // the Roll's own letters still work once Keys is off
  await js(`document.querySelector('[data-daw=keys]').click(); true`); await sleep(300);
  ok("Keys off hides the key map", !(await has("[data-daw=keymap]")));
  await shot("keys-roll");

  // Rec in the transport: from Song mode with Keys off, one press switches to Pattern, turns Keys on and records
  await js(`const k = "jriter-daw:song:${songId}", s = JSON.parse(localStorage.getItem(k)); s.mode = "song"; localStorage.setItem(k, JSON.stringify(s)); true`);
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  ok("the transport has a Rec button, Keys off", await has("[data-daw=recbtn]") && !(await has("[data-daw=keymap]")));
  const n1 = (await notes()).length;
  await js(`document.querySelector('[data-daw=recbtn]').click(); true`); await sleep(800);
  ok("Rec turns Keys on", await has("[data-daw=keymap]"));
  ok("Rec from Song mode switches Play to Pattern", (await stored()).mode === "pattern", String((await stored()).mode));
  ok("transport Rec is pressed and playing", await js(`document.querySelector('[data-daw=recbtn]').ariaPressed === "true" && document.querySelector('[data-daw=play]').ariaLabel === "Stop"`));
  await keyEv("keyDown", "q", "KeyQ", 81); await sleep(450);
  ok("a held key shows in the key map while recording", await has("[data-daw=keymap] [data-key=KeyQ][data-held]"));
  await keyEv("keyUp", "q", "KeyQ", 81); await sleep(300);
  await js(`document.querySelector('[data-daw=play]').click(); true`); await sleep(600);
  ok("the note landed after release", (await notes()).length === n1 + 1, JSON.stringify(await notes()));
  ok("Stop turns transport Rec off", await js(`document.querySelector('[data-daw=recbtn]').ariaPressed === "false"`));

  // Space always plays and pauses: from the Roll canvas, a focused button, an open sheet; not in a text field
  const playing = () => js(`document.querySelector('[data-daw=play]').ariaLabel === "Stop"`);
  const spaceKey = async () => { await keyEv("keyDown", " ", "Space", 32); await keyEv("keyUp", " ", "Space", 32); await sleep(400); };
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  await js(`document.querySelector('canvas[tabindex="0"], [tabindex="0"]')?.focus(); true`);
  await spaceKey();
  ok("Space plays with the Roll focused", await playing());
  await spaceKey();
  ok("Space pauses again", !(await playing()));
  await js(`document.querySelector('[data-daw=bpm]').blur(); document.querySelector('[data-daw=rollmore]').focus(); true`);
  await spaceKey();
  ok("Space plays with a button focused (it does not press it)", await playing() && !(await has(".sheet")));
  await spaceKey();
  await js(menuPath("[data-daw=rollmore]", "Chords")); await sleep(600);
  const sheetUp = await has(".sheet");
  await spaceKey();
  ok("Space plays over an open sheet", sheetUp && await playing());
  await spaceKey();
  await key("Escape", "Escape", 27); await sleep(300);
  const nm = await js(`(() => { const i = document.querySelector('[data-daw=browser-search]'); if (!i) return false; i.focus(); return true; })()`);
  await spaceKey();
  ok("Space in a text field types and does not play", nm && !(await playing()));
  await js(`document.activeElement && document.activeElement.blur(); true`);

  // phone: none of it
  await go(`#/daw/${songId}?v=roll`, "dark", 390, 844, true);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await go(`#/daw/${songId}?v=roll`, "dark", 390, 844, true);
  ok("phone: no Keys switch and no key map", !(await has("[data-daw=keys]")) && !(await has("[data-daw=keymap]")));
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
