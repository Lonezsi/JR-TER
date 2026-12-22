// The sounds in the sidebar and the instrument window (a tap on a track's chip, the Roll's bolt icon; an old ?v=sampler link opens it): one-shots and folders, Inst, the sampler (cuts, trims, envelope, pitch, stretch), Resample, arranging,
// and the JR!TER synth (its folder of presets, the editor's knobs, presets, the sound picker).
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/browser.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
import { menuPath, pickTrackIn } from "./setup.mjs";
const { makeProfile, closeBrowser, startJar, startBrowser } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dawbrowse-"));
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
  const up = await fetch(SITE + "/api/samples", { method: "POST", body: wav(), headers: { cookie, "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent("Kick.wav"), "X-Folder": "Drums / Kicks", "X-Duration": "1" } });
  ok("seeded a one-shot", up.ok, String(up.status));
  await fetch(SITE + "/api/samples", { method: "POST", body: wav(0.5, 440), headers: { cookie, "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent("Zap.wav"), "X-Folder": "Synths", "X-Duration": "0.5" } });
  await fetch(SITE + "/api/samples", { method: "POST", body: Buffer.from("not a sound"), headers: { cookie, "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent("Broken.wav"), "X-Folder": "Synths", "X-Duration": "1" } });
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
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 120, bars: 2, tracks: [{ name: "A", instrument: "piano" }], patterns: [{ name: "P", tracks: [{ notes: [] }] }] });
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
  // The instrument lives in a window over the Roll; the sounds are in the sidebar. Only one at a time is used.
  // The window opens on the picked track (no more jumping to some other sampler), so pick the one the check is about first.
  const pickTrack = async (label) => {
    const now = await js(`document.querySelector('.roll [data-daw=sound]')?.getAttribute('aria-label') || ""`);
    if (now.startsWith("Instrument of " + label + ":")) return;
    await js(pickTrackIn(label)); await sleep(400);
    if (await js(`!!document.querySelector('[role^=menuitem],[role=option]')`)) { await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(300); }
  };
  const openInst = async (track = null) => { if (!(await js(`!!document.querySelector("[data-daw=instrument-dialog]")`))) { if (track) await pickTrack(track); await js(`document.querySelector(".roll [data-daw=sound]").click(); true`); await sleep(500);
    // A built-in synth's chip opens its menu (it has no window): the ?v=sampler link opens the empty sampler instead.
    if (!(await js(`!!document.querySelector("[data-daw=instrument-dialog]")`))) {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(300);
      await js(`location.hash = "#/daw/${songId}?v=roll"; true`); await sleep(300); await js(`location.hash = "#/daw/${songId}?v=sampler"; true`); await sleep(800);
    } } };
  const tab = async (name) => { await js(`[...document.querySelectorAll('[aria-label="Part of the sampler"] button')].find(b => b.textContent.trim() === ${JSON.stringify(name)})?.click(); true`); await sleep(250); };
  const closeInst = async () => { if (await js(`!!document.querySelector("[data-daw=instrument-dialog]")`)) { await js(`document.querySelector("[data-daw=instrument-sheet] [data-cancel]")?.click(); true`); await sleep(400); } };
  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  const click = (sel, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(b => ${text ? `b.textContent.includes(${JSON.stringify(text)})` : "true"}); if (!e) return false; e.click(); return true; })()`);
  const undo = () => js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`);
  const mouse = (type, x, y, buttons) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
  const rectOf = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const setNum = (sel, v, ev = "input") => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, ${JSON.stringify(String(v))}); i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);

  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  ok("the sidebar has the sounds and no Browser tab is left", await js(`!!document.querySelector('[data-daw=rail] [data-daw=browser]') && ![...document.querySelectorAll('[aria-label="DAW views"] button, [aria-label="DAW views"] [role=radio]')].some((b) => /Browser/.test(b.textContent + (b.ariaLabel || "")))`));
  await openInst("A");
  ok("the empty instrument shows in its window", await js(`!!document.querySelector('[data-daw=instrument] [data-daw=inst-empty]') && !!document.querySelector('[data-daw=inst-pick]') && !!document.querySelector('[data-daw=inst-browser]')`));
  ok("the instrument window is the app's sheet and names the opened track", await js(`(() => { const w = document.querySelector('[data-daw=instrument-sheet]'); const f = w && getComputedStyle(w).backdropFilter; return !!w && w.classList.contains('glass') && !!f && f !== 'none' && w.querySelector('h2')?.textContent.trim() === 'A'; })()`));
  await closeInst();
  await go(`#/daw/${songId}?v=sampler`, "dark", 1400, 900, false);
  ok("an old ?v=sampler link opens the Roll with the instrument window", (await js(`location.hash`)).includes("v=roll") && await js(`!!document.querySelector('[data-daw=instrument-dialog]')`));
  await closeInst();
  // folders
  for (let i = 0; i < 20 && !(await js(`[...document.querySelectorAll('.tree .dir')].some(b => b.textContent.includes('Drums'))`)); i++) await sleep(250);
  ok("One-shots is open and lists the Drums folder", await js(`[...document.querySelectorAll('.tree .dir')].some(b => b.textContent.includes('Drums'))`));
  ok("sound not shown while its folder is closed", !(await js(`!!document.querySelector('[data-daw=rail] .tree .snd')`)));
  await click(".tree .dir", "Drums"); await sleep(200); await click(".tree .dir", "Kicks"); await sleep(300);
  ok("Drums, then Kicks opens to the Kick", await js(`[...document.querySelectorAll('.tree .snd')].some(b => (b.querySelector('.name') || b).textContent.trim() === 'Kick')`));
  // search (the sidebar has its own Browser with its own search: count only the Browser view's)
  await setNum('[data-daw=rail] [data-daw=browser-search]', "zap");
  await sleep(300);
  ok("the filter shows Zap only", await js(`(() => { const s = [...document.querySelectorAll('[data-daw=rail] .tree .snd')].map(b => (b.querySelector('.name') || b).textContent.trim()); return s.length === 1 && s[0] === 'Zap'; })()`));
  await setNum('[data-daw=rail] [data-daw=browser-search]', "");
  await sleep(300);
  // a tap on a row opens the Add window; there are no Inst or Drum buttons on the rows
  ok("the rows have no Inst or Drum buttons", !(await js(`!!document.querySelector('.tree .line .acts .btn')`)));
  await click(".tree .snd", "Kick"); await sleep(500);
  ok("a tap opens the Add window with both buttons", await js(`!!document.querySelector('[data-daw=add-dialog] [data-daw=add-inst]') && !!document.querySelector('[data-daw=add-dialog] [data-daw=add-layout]')`));
  await sleep(900);
  const addInk = await js(`(() => { const c = document.querySelector('[data-daw=add-dialog] [data-daw=add-wave]'); if (!c) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`);
  ok("the Add window draws the sound's waveform", addInk > 500, String(addInk));
  ok("the Add window is glass (blurred behind)", await js(`(() => { const w = document.querySelector('[data-daw=add-sheet]'); const f = getComputedStyle(w).backdropFilter; return !!f && f !== 'none'; })()`));
  { // a sound that cannot be read says so in the wave box, at once the second time
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500);
    await click(".tree .dir", "Synths"); await sleep(300);
    await click(".tree .snd", "Broken"); await sleep(1200);
    const say = `(() => { const e = document.querySelector('[data-daw=add-dialog] [data-daw=wave-bad]'); return !!e && e.textContent.trim() === "Can't read this sound" && e.getBoundingClientRect().height > 0; })()`;
    ok("an unreadable sound says so in the Add window", await js(say));
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500);
    await click(".tree .snd", "Broken"); await sleep(300);
    ok("the second time says it at once", await js(say));
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500);
    await click(".tree .snd", "Kick"); await sleep(1200);
  }
  await js(`document.querySelector('[data-daw=add-dialog] [data-daw=add-inst]').click(); true`);
  await sleep(1200);
  await openInst();
  let st = await stored();
  ok("Inst adds a sampler track", st.tracks.length === 2 && st.tracks[1].instrument === "sampler" && st.tracks[1].sample.src.includes("/api/samples/"), JSON.stringify(st.tracks[1]?.sample?.src));
  ok("the facts say 2 tracks", /2 tracks/.test(await js(`document.querySelector('[data-daw=facts]').textContent`)));
  ok("the instrument shows its name", await js(`document.querySelector('[data-daw=instrument-sheet] h2')?.textContent.trim() === 'Kick'`));
  ok("the length was read from the sound", st.tracks[1].sample.seconds > 0.9, String(st.tracks[1].sample.seconds));
  const ink = await js(`(() => { const c = document.querySelector('[data-daw=wave]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`);
  ok("the waveform is drawn", ink > 500, String(ink));
  await shot("browser-dark-1400");
  // Undo of the add
  await closeInst();
  await click(".tree .snd", "Kick"); await sleep(1200);
  { // trim it in the Add window first: the trim goes with the sound
    const w = await rectOf("[data-daw=add-wave]");
    await mouse("mousePressed", w.x + 3, w.y + w.h / 2, 1);
    for (const f of [0.05, 0.1, 0.2]) await mouse("mouseMoved", w.x + w.w * f, w.y + w.h / 2, 1);
    await mouse("mouseReleased", w.x + w.w * 0.2, w.y + w.h / 2, 0); await sleep(400);
  }
  await js(`document.querySelector('[data-daw=add-dialog] [data-daw=add-inst]').click(); true`); await sleep(700);
  ok("a second Inst makes a third track", (await stored()).tracks.length === 3);
  ok("what was trimmed in the Add window comes with the sound", (await stored()).tracks[2].sample.start > 0.05, String((await stored()).tracks[2].sample.start));
  await undo(); await sleep(600);
  ok("Undo takes it away again", (await stored()).tracks.length === 2);
  await openInst();
  await js(`document.querySelector('[data-daw=instrument]') && true`);
  // chop
  await tab("Trim");
  await click("[data-daw=chop4]"); await sleep(500);
  ok("Chop 4 saves three cuts", (await stored()).tracks[1].sample.slices.length === 3);
  await click("button", "Clear cuts"); await sleep(400);
  ok("Clear cuts empties them", (await stored()).tracks[1].sample.slices.length === 0);
  // trim the start by dragging its edge
  let r = await rectOf("[data-daw=wave]");
  await mouse("mousePressed", r.x + 3, r.y + r.h / 2, 1);
  for (const f of [0.05, 0.1, 0.2]) await mouse("mouseMoved", r.x + r.w * f, r.y + r.h / 2, 1);
  await mouse("mouseReleased", r.x + r.w * 0.2, r.y + r.h / 2, 0); await sleep(600);
  let s1 = (await stored()).tracks[1].sample;
  ok("dragging the left edge trims the start", s1.start > 0.1 && s1.start < 0.3, String(s1.start));
  // trim the end
  r = await rectOf("[data-daw=wave]");
  await mouse("mousePressed", r.x + r.w - 3, r.y + r.h / 2, 1);
  for (const f of [0.95, 0.8, 0.7]) await mouse("mouseMoved", r.x + r.w * f, r.y + r.h / 2, 1);
  await mouse("mouseReleased", r.x + r.w * 0.7, r.y + r.h / 2, 0); await sleep(600);
  s1 = (await stored()).tracks[1].sample;
  ok("dragging the right edge trims the end", s1.end > 0.5 && s1.end < 0.85, String(s1.end));
  // a long press adds a cut
  r = await rectOf("[data-daw=wave]");
  await mouse("mousePressed", r.x + r.w * 0.45, r.y + r.h / 2, 1); await sleep(700);
  await mouse("mouseReleased", r.x + r.w * 0.45, r.y + r.h / 2, 0); await sleep(500);
  ok("a long press adds a cut", (await stored()).tracks[1].sample.slices.length === 1);
  // keys move the start
  await js(`document.querySelector('[data-daw=wave]').focus(); true`);
  const before = (await stored()).tracks[1].sample.start;
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: ".", code: "Period", text: ".", windowsVirtualKeyCode: 190 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: ".", code: "Period", windowsVirtualKeyCode: 190 });
  await sleep(600);
  ok("period nudges the start", (await stored()).tracks[1].sample.start > before);
  // switches
  await tab("Play");
  await js(`document.querySelector('[role=switch][aria-label="One-shot"]').click(); true`); await sleep(500);
  ok("One-shot switch saves", (await stored()).tracks[1].sample.oneshot === false);
  await js(`document.querySelector('[role=switch][aria-label="Cut itself"]').click(); true`); await sleep(500);
  ok("Cut itself saves", (await stored()).tracks[1].sample.cut === true);
  // sliders
  await setNum('input[aria-label="Pitch in semitones"]', 5); await sleep(600);
  ok("Pitch slider saves", (await stored()).tracks[1].sample.pitch === 5);
  ok("Pitch readout follows", /\+5 st/.test(await js(`document.querySelector('[data-daw=instrument]').textContent`)));
  await tab("Envelope");
  await setNum('input[aria-label="Attack"]', 0.25); await sleep(600);
  ok("Attack slider saves", Math.abs((await stored()).tracks[1].sample.env.a - 0.25) < 0.01, JSON.stringify((await stored()).tracks[1].sample.env));
  // drag on the drawn envelope
  r = await rectOf(".adsr");
  const envBefore = JSON.stringify((await stored()).tracks[1].sample.env);
  await mouse("mousePressed", r.x + r.w * 0.2, r.y + r.h * 0.1, 1);
  for (const f of [0.3, 0.45]) await mouse("mouseMoved", r.x + r.w * f, r.y + r.h * 0.4, 1);
  await mouse("mouseReleased", r.x + r.w * 0.45, r.y + r.h * 0.4, 0); await sleep(600);
  ok("dragging the curve changes the envelope", JSON.stringify((await stored()).tracks[1].sample.env) !== envBefore);
  // root and tempo
  await tab("Trim");
  await setNum('input[aria-label="Root key"]', 48); await sleep(500);
  ok("Root saves", (await stored()).tracks[1].sample.root === 48);
  await setNum('input[aria-label="Tempo of the sound in BPM"]', 90); await sleep(500);
  ok("Tempo saves", (await stored()).tracks[1].sample.bpm === 90);
  // stretch + play (the engine must cope)
  await tab("Play");
  await setNum('input[aria-label="Stretch, keeping the pitch"]', 1.5); await sleep(900);
  ok("Stretch saves", (await stored()).tracks[1].sample.stretch === 1.5);
  await js(`document.querySelector('[data-daw=play]').click(); true`); await sleep(1500);
  await js(`document.querySelector('[data-daw=play]').click(); true`);
  // resample
  await click("button", "Resample"); await sleep(3500);
  const rs = (await stored()).tracks[1].sample;
  ok("Resample makes a new one-shot and uses it", /Kick resampled/.test(rs.name) && rs.pitch === 0 && rs.stretch === 1, rs.name + " " + rs.src);
  const list = await (await fetch(SITE + "/api/samples", { headers: { cookie } })).json();
  ok("the resampled sound is in Resampled", (list.samples || []).some((x) => x.folder === "Resampled"), JSON.stringify((list.samples || []).map((x) => x.folder)));
  await undo(); await sleep(600);
  ok("Undo puts the old sound back", (await stored()).tracks[1].sample.name === "Kick");
  await shot("browser-edited-dark-1400");
  // arrange: delete, undo
  await closeInst();
  await click("button[aria-label='Arrange one-shots']"); await sleep(300);
  ok("arrange shows rename and delete", await js(`!!document.querySelector('[aria-label="Delete Zap"]') || !!document.querySelector('[aria-label="Delete the folder Synths"]')`));
  await click("[aria-label='Delete the folder Synths']");
  // the folder's sounds go one by one before its toast (with its own Undo) shows: wait for that toast, not a fixed time
  const delToast = `[...document.querySelectorAll(".toast")].find((t) => /Deleted Synths/.test(t.textContent))`;
  for (let i = 0; i < 40 && !(await js(`!!${delToast}`)); i++) await sleep(250);
  const zaps = async () => ((await (await fetch(SITE + "/api/samples", { headers: { cookie } })).json()).samples || []).filter((x) => x.name === "Zap").length;
  let n1 = await zaps();
  ok("deleting a folder takes its sounds", n1 === 0);
  await js(`${delToast}?.querySelector("button.act")?.click(); true`);
  for (let i = 0; i < 20 && (n1 = await zaps()) !== 1; i++) await sleep(250);
  ok("Undo brings the folder back", n1 === 1);
  await sleep(800);
  // rename a folder (move)
  await click("[aria-label='Rename the folder Synths']"); await sleep(300);
  await js(`(() => { const i = document.querySelector('.rename'); i.value = 'Leads / Synths'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`); await sleep(1800);
  const moved = ((await (await fetch(SITE + "/api/samples", { headers: { cookie } })).json()).samples || []).find((x) => x.name === "Zap");
  ok("renaming a folder moves its sounds", moved && moved.folder === "Leads / Synths", moved && moved.folder);
  await click("button[aria-label='Arrange one-shots']"); await sleep(300);
  // a sound that 404s says so, once per 30 s, instead of staying silent (Zap was restored by Undo, so it is not cached)
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/samples/*", requestStage: "Request" }] });
  ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.method === "Fetch.requestPaused") send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 404, body: "" }).catch(() => {}); });
  await setNum('[data-daw=rail] [data-daw=browser-search]', "Zap"); await sleep(400);
  await click(".tree .snd", "Zap"); await sleep(600);
  await js(`document.querySelector('[data-daw=add-hear]').click(); true`); await sleep(800);
  await js(`document.querySelector('[data-daw=add-hear]').click(); true`); await sleep(800);
  const bads = `[...document.querySelectorAll(".toast")].filter((t) => /Could not play Zap/.test(t.textContent)).length`;
  ok("a sound that 404s toasts Could not play NAME", (await js(bads)) >= 1, await js(`[...document.querySelectorAll(".toast")].map(t => t.textContent).join("|")`));
  ok("a second try inside 30 s adds no second toast", (await js(bads)) === 1, String(await js(bads)));
  await send("Fetch.disable");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500);
  await setNum('[data-daw=rail] [data-daw=browser-search]', ""); await sleep(300);
  // place on the layout
  await openInst("Kick");
  await click("[data-daw=place]"); await sleep(1200);
  ok("Place on the Layout opens the Layout", (await js(`location.hash`)).includes("v=song"));
  ok("the Layout paints with that audio", await js(`!!/^Pattern: Audio: Kick/.test(document.querySelector('.layout [data-daw=patpick]')?.getAttribute('aria-label') || '')`));
  // reload keeps everything
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  await openInst("Kick");
  ok("after reload the instrument is still there", await js(`document.querySelector('[data-daw=instrument-sheet] h2')?.textContent.trim() === 'Kick'`));
  // looks
  for (const [theme, w, h, mobile] of [["dark", 1400, 900, false], ["light", 1400, 900, false], ["dark", 390, 844, true], ["light", 390, 844, true]]) {
    await go(`#/daw/${songId}?v=roll`, theme, w, h, mobile);
    const tag = `${theme}-${w}`;
    await openInst("Kick");
    ok(`${tag}: the instrument window is shown`, await js(`!!document.querySelector('[data-daw=wave]')`));
    const ov = await overlaps(); ok(`${tag}: no overlapping controls`, !ov.length, ov.join("; "));
    ok(`${tag}: page fits the width`, await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
    await shot("browser-" + tag);
  }
  // ---- the JR!TER synth ----------------------------------------------------------------------
  const tracksNow = async () => (await stored()).tracks;
  const lastSynth = async () => { const t = (await tracksNow()).filter((x) => x.instrument === "jsynth"); return t[t.length - 1]; };
  const addPreset = async (name) => {
    if (!(await js(`[...document.querySelectorAll('.tree .snd')].some(b => (b.querySelector('.name') || b).textContent.trim() === ${JSON.stringify(name)})`))) { await click(".tree .dir", "JR!TER synth"); await sleep(300); }
    await click(".tree .snd", name); await sleep(400);
    await js(`document.querySelector('[data-daw=add-dialog] [data-daw=add-inst]').click(); true`);
    await sleep(800);
  };
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  ok("the sidebar has a JR!TER synth folder", await js(`[...document.querySelectorAll('.tree .dir')].some(b => b.textContent.includes('JR!TER synth'))`));
  await click(".tree .dir", "JR!TER synth"); await sleep(300);
  ok("it lists the six presets", await js(`document.querySelectorAll('[data-daw=preset-row]').length === 6`));
  await setNum('[data-daw=browser-search]', "wobb"); await sleep(300);
  ok("the filter finds a preset by name", await js(`document.querySelectorAll('[data-daw=preset-row]').length === 1`));
  await setNum('[data-daw=browser-search]', ""); await sleep(300);
  await click(".tree .snd", "Velvet pad"); await sleep(400);
  await js(`document.querySelector('[data-daw=add-sheet] [data-cancel]').click(); true`); await sleep(300);
  const nBefore = (await tracksNow()).length;
  await addPreset("Velvet pad");
  await openInst();
  let js1 = await lastSynth();
  ok("Inst adds a jsynth track with its settings in the song", (await tracksNow()).length === nBefore + 1 && js1 && js1.synth.name === "Velvet pad" && js1.synth.osc.length === 3, JSON.stringify(js1?.synth?.name));
  ok("the editor shows, not the sampler's", await js(`!!document.querySelector('[data-daw=jsynth]') && !document.querySelector('[data-daw=instrument]')`));
  ok("it has a knob for every setting", await js(`document.querySelectorAll('[data-daw=jsynth] [data-param]').length >= 30`));
  await shot("jsynth-dark-1400");
  await setNum('[data-daw=jsynth] input[aria-label="Cutoff"]', 0.5); await sleep(500);
  js1 = await lastSynth();
  ok("the Cutoff knob saves (log scale: 0.5 = 632 Hz)", Math.abs(js1.synth.filter.cutoff - 632) < 40, String(js1.synth.filter.cutoff));
  ok("its readout follows", /Hz/.test(await js(`document.querySelector('[data-param="filter.cutoff"] output').textContent`)));
  await setNum('[data-daw=jsynth] input[aria-label="Resonance"]', 5); await sleep(400);
  ok("Resonance saves", Math.abs((await lastSynth()).synth.filter.res - 5) < 0.01);
  await js(`document.querySelector('[data-param="mono"] [role=switch]').click(); true`); await sleep(400);
  ok("the Mono switch saves", (await lastSynth()).synth.mono === true);
  await js(`document.querySelector('[data-param="lfo.to"] button').click(); true`); await sleep(300);
  await js(`[...document.querySelectorAll('[role=menu] [role^=menuitem]')].find(b => b.textContent.trim() === 'cutoff').click(); true`); await sleep(400);
  ok("a pick (LFO goes to) saves", (await lastSynth()).synth.lfo.to === "cutoff");
  await js(`[...document.querySelectorAll('[data-daw=jsynth] button')].find(b => b.textContent.includes('Load a preset')).click(); true`); await sleep(300);
  await js(`[...document.querySelectorAll('[role=menu] [role^=menuitem]')].find(b => b.textContent.trim() === 'Rubber bass').click(); true`); await sleep(500);
  js1 = await lastSynth();
  ok("loading a preset replaces the whole sound", js1.synth.name === "Rubber bass" && js1.synth.glide > 0 && js1.synth.filter.res === 3, JSON.stringify(js1.synth.filter));
  await undo(); await sleep(500);
  ok("Undo brings the edited sound back", (await lastSynth()).synth.name === "Velvet pad" && (await lastSynth()).synth.mono === true);
  await js(`document.querySelector('[data-daw=jsynth-hear]').click(); true`); await sleep(400);
  await js(`document.querySelector('[data-daw=play]').click(); true`); await sleep(1200);
  await js(`document.querySelector('[data-daw=play]').click(); true`);
  // the sound picker (the Roll's) offers the presets too
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  // the picked track is a JR!TER synth now: a tap opens its window, a hold (or right click) the replace menu
  for (let i = 0; i < 40 && !(await js(`!!document.querySelector('[data-daw=sound]')`)); i++) await sleep(250);
  await js(`document.querySelector('[data-daw=sound]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 200 })); true`); await sleep(400);
  ok("the sound picker lists the presets", await js(`['Velvet pad', 'Glass pluck', 'Rubber bass', 'Neon lead', 'Wobble', 'Air'].every(n => [...document.querySelectorAll('[role=menu] [role^=menuitem]')].some(b => b.textContent.trim() === n))`));
  await js(`[...document.querySelectorAll('[role=menu] [role^=menuitem]')].find(b => b.textContent.trim() === 'Glass pluck').click(); true`); await sleep(600);
  ok("picking one gives the picked track the synth, notes kept", (await tracksNow()).some((t) => t.instrument === "jsynth" && t.synth.name === "Glass pluck"));
  await js(`document.querySelector('[data-daw=play]').click(); true`); await sleep(1000);
  await js(`document.querySelector('[data-daw=play]').click(); true`);
  for (const [theme, w, h, mobile] of [["dark", 1400, 900, false], ["light", 1400, 900, false], ["dark", 390, 844, true], ["light", 390, 844, true]]) {
    await go(`#/daw/${songId}?v=roll`, theme, w, h, mobile);
    await addPreset("Neon lead");
    await openInst();
    const tag = `jsynth-${theme}-${w}`;
    ok(`${tag}: the editor shows`, await js(`!!document.querySelector('[data-daw=jsynth]')`));
    const ov = await overlaps(); ok(`${tag}: no overlapping controls`, !ov.length, ov.join("; "));
    ok(`${tag}: page fits the width`, await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
    ok(`${tag}: no cut-off labels`, await js(`[...document.querySelectorAll('[data-daw=jsynth] .knob > span, [data-daw=jsynth] .knob output')].every(e => e.scrollWidth <= e.clientWidth + 1)`));
    await shot(tag);
  }
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 600));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
