// The Roll in #/daw (?v=roll): draw, move, delete, select, velocity, the scale, keys, and a tap on a phone.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/roll.mjs (env in setup.mjs).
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
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 128, bars: 2, tracks: [{ name: "A", instrument: "piano", notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }], steps: [], volume: 0.8 }, { name: "B", instrument: "bass", notes: [], steps: [], volume: 0.8 }], patterns: [{ name: "P", tracks: [{ notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }] }, { notes: [] }, { notes: [] }] }] });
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
  const overlaps = () => js(`(() => { const bs = [...document.querySelectorAll(".roll button")].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    const hits = []; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { if (bs[i].contains(bs[j]) || bs[j].contains(bs[i])) continue; const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((bs[i].ariaLabel||bs[i].textContent.trim()).slice(0,20) + " x " + (bs[j].ariaLabel||bs[j].textContent.trim()).slice(0,20)); } return hits; })()`);
  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  const notes = async () => { const s = await stored(); return s.patterns[s.pattern || 0].tracks[0].notes; };
  const geo = () => js(`(() => { const r = document.querySelector('[data-daw=roll-canvas]').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, row: matchMedia("(pointer: coarse)").matches ? 24 : 14, vel: matchMedia("(pointer: coarse)").matches ? 56 : 64 }; })()`);
  const mouse = (type, x, y, button = "left", buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount: 1 });
  const click = async (x, y, button = "left") => { await mouse("mouseMoved", x, y, "none", 0); await mouse("mousePressed", x, y, button, button === "left" ? 1 : 2); await mouse("mouseReleased", x, y, button, 0); await sleep(500); };
  const key = async (k, code, vk, modifiers = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }); await sleep(500); };
  const cellXY = (g, beat, pitch) => ({ x: g.l + 44 + beat * 64, y: g.t + 18 + (96 - pitch) * g.row + g.row / 2 });
  const tap = async (x, y) => { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(500); };
  const radio = (title) => js(`[...document.querySelectorAll('.roll [role=radio]')].find(b => b.title.startsWith(${JSON.stringify(title)})).click(); true`);

  for (const [theme, w, h, mobile] of [["dark", 1400, 900, false], ["light", 1400, 900, false], ["dark", 390, 844, true], ["light", 390, 844, true]]) {
    await go(`#/daw/${songId}?v=roll`, theme, w, h, mobile);
    const tag = `${theme}-${w}`, g = await geo();
    ok(`${tag}: roll shown with a canvas`, await js(`!!document.querySelector('[data-daw=roll]')`) && g.w > 200 && g.h > 200, JSON.stringify(g));
    const ov = await overlaps(); ok(`${tag}: no overlapping controls`, !ov.length, ov.join("; "));
    ok(`${tag}: the track's sound picker is on the bar`, await js(`(() => { const b = document.querySelector(".roll [data-daw=sound]"); const r = b && b.getBoundingClientRect(); return !!r && r.width > 20 && r.right <= innerWidth + 1; })()`));
    ok(`${tag}: More sits top right of the Roll's bar`, await js(`(() => { const b = document.querySelector('[data-daw=rollmore]'), bar = document.querySelector('.roll .rbar'); if (!b || !bar) return false; const r = b.getBoundingClientRect(), a = bar.getBoundingClientRect(); return r.right >= a.right - 2 && r.top < a.top + 48; })()`));
    ok(`${tag}: page fits the width`, await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
    await shot("roll-" + tag);
  }
  // mouse, desktop
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  let g = await geo(); const n0 = (await notes()).length;
  let p = cellXY(g, 2.3, 90); await click(p.x, p.y);
  let ns = await notes();
  ok("Draw: a click adds a snapped note", ns.length === n0 + 1 && ns.at(-1).pitch === 90 && ns.at(-1).start === 2.25, JSON.stringify(ns.at(-1)));
  p = cellXY(g, 2.3, 90); let q = cellXY(g, 4.3, 92);
  await mouse("mouseMoved", p.x, p.y, "none", 0); await mouse("mousePressed", p.x, p.y); await mouse("mouseMoved", (p.x + q.x) / 2, (p.y + q.y) / 2, "left", 1); await mouse("mouseMoved", q.x, q.y, "left", 1); await mouse("mouseReleased", q.x, q.y, "left", 0); await sleep(600);
  ns = await notes();
  ok("drag moves the note in time and pitch", ns.at(-1).start === 4.25 && ns.at(-1).pitch === 92, JSON.stringify(ns.at(-1)));
  q = cellXY(g, 4.35, 92); await click(q.x, q.y, "right");
  ok("right click deletes it", (await notes()).length === n0);
  // two notes, Select box, Delete, Undo
  p = cellXY(g, 1.1, 90); await click(p.x, p.y); p = cellXY(g, 3.1, 90); await click(p.x, p.y);
  ok("two more notes", (await notes()).length === n0 + 2);
  await radio("Select");
  const a = cellXY(g, 0.5, 91), b = cellXY(g, 3.9, 89);
  await mouse("mouseMoved", a.x, a.y, "none", 0); await mouse("mousePressed", a.x, a.y); await mouse("mouseMoved", b.x, b.y, "left", 1); await mouse("mouseReleased", b.x, b.y, "left", 0); await sleep(500);
  ok("Select box picks them and shows the picked row", await js(`/2 notes/.test(document.querySelector('[data-daw=picked]')?.textContent || "")`));
  await shot("roll-picked");
  await key("Delete", "Delete", 46);
  ok("Delete removes the picked notes", (await notes()).length === n0);
  await js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`); await sleep(600);
  ok("Undo brings them back", (await notes()).length === n0 + 2);
  // velocity lane
  const gx = cellXY(g, 1.0, 90).x, ly = g.t + (g.h - g.vel) + 10;
  await mouse("mouseMoved", gx, ly, "none", 0); await mouse("mousePressed", gx, ly); await mouse("mouseReleased", gx, ly, "left", 0); await sleep(600);
  ns = await notes(); const v1 = ns.find((n) => n.start === 1 && n.pitch === 90) || ns.find((n) => n.pitch === 90 && n.start < 1.5);
  ok("velocity lane sets the loudness", v1 && v1.velocity >= 110, JSON.stringify(v1));
  // scale highlight
  await js(menuPath("[data-daw=rollmore]", "Highlight", "Major")); await sleep(500);
  ok("scale highlight is kept", JSON.parse(await js(`localStorage.getItem("jriter-daw-highlight")`)).type === "major");
  ok("root note appears in the Roll's More", await js(`(async () => { document.querySelector("[data-daw=rollmore]").click(); await new Promise((r) => setTimeout(r, 350)); const on = [...document.querySelectorAll("[role=menu] [role^=menuitem]")].some((e) => e.textContent.trim().startsWith("Root note")); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await new Promise((r) => setTimeout(r, 300)); return on; })()`));
  await shot("roll-scale");
  // keys: P/B/D/E, Ctrl+A then arrow up
  await js(`document.querySelector('[data-daw=roll-canvas]').focus(); true`);
  await key("p", "KeyP", 80);
  ok("P picks Draw", await js(`document.querySelector('.roll [role=radiogroup][aria-label=Tool] [role=radio][aria-checked=true]').title.startsWith("Draw")`));
  await key("a", "KeyA", 65, 2); await key("ArrowUp", "ArrowUp", 38);
  ns = await notes(); ok("Ctrl+A, Up moves the notes a semitone", ns.some((n) => n.pitch === 91), JSON.stringify(ns.map((n) => n.pitch)));
  // the sound picker: swap track A's sound, notes stay; the toast's Undo and Ctrl+Z bring it back
  const track0 = async () => (await stored()).tracks[0];
  const pickSound = async (label) => {
    await js(`document.querySelector(".roll [data-daw=sound]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); true`); await sleep(500);
    const items = await js(`[...document.querySelectorAll("[role=menu] [role^=menuitem]")].map((b) => b.textContent.trim())`);
    await js(`[...document.querySelectorAll("[role=menu] [role^=menuitem]")].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click(); true`); await sleep(700);
    return items;
  };
  const before = JSON.stringify(await notes());
  const items = await pickSound("Pluck");
  ok("sound picker lists the synth, the song's sounds and the Browser", ["Piano", "Bass", "Pluck", "Drums"].every((x) => items.includes(x)) && items.some((x) => x.startsWith("Pick from the Browser")), items.join(", "));
  let t0s = await track0();
  ok("picking Pluck swaps track A's sound and keeps its notes", t0s.instrument === "pluck" && JSON.stringify(await notes()) === before && t0s.volume === 0.8, t0s.instrument);
  ok("the picker shows the new sound", await js(`document.querySelector(".roll [data-daw=sound]").textContent.trim() === "Pluck"`));
  await js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`); await sleep(600);
  ok("the toast's Undo brings Piano back", (await track0()).instrument === "piano");
  await pickSound("Pad");
  await js(`document.activeElement && document.activeElement.blur(); true`);
  await key("z", "KeyZ", 90, 2);
  ok("Ctrl+Z brings Piano back too", (await track0()).instrument === "piano", (await track0()).instrument);
  await shot("roll-sound");
  // the instrument dropdown: the song's instruments, New instrument, Duplicate, Swap
  const nTracks = async () => (await stored()).tracks.length;
  const t0n = await nTracks();
  await js(`document.querySelector(".roll [data-daw=soundmenu]").click(); true`); await sleep(500);
  const list = await js(`[...document.querySelectorAll("[role=menu] [role^=menuitem]")].map((b) => b.textContent.trim())`);
  ok("the arrow lists the song's instruments, then New instrument, Duplicate and Swap", list.length >= t0n + 3 && list.some((x) => x.startsWith("New instrument")) && list.some((x) => x.startsWith("Duplicate")) && list.some((x) => x.startsWith("Swap this sound")), JSON.stringify(list));
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(300);
  await js(menuPath(".roll [data-daw=soundmenu]", "New instrument", "Piano")); await sleep(600);
  ok("New instrument > Piano adds a track even though a Piano exists", (await nTracks()) === t0n + 1, String(await nTracks()));
  await js(menuPath(".roll [data-daw=soundmenu]", "Duplicate")); await sleep(600);
  const st2 = await stored();
  ok("Duplicate adds a copy with the same notes", st2.tracks.length === t0n + 2 && st2.tracks.at(-1).instrument === st2.tracks.at(-2).instrument && JSON.stringify(st2.tracks.at(-1).notes) === JSON.stringify(st2.tracks.at(-2).notes));
  await js(menuPath(".roll [data-daw=soundmenu]", "A")); await sleep(500);
  ok("picking an instrument in the list makes it the Roll's track", await js(`document.querySelector(".roll [data-daw=sound]").getAttribute("aria-label").startsWith("Instrument of A:")`));
  // the switch: the drum grid for this track, and back
  await js(menuPath("[data-daw=rollmore]", "Drum grid")); await sleep(400);
  ok("More > Drum grid shows the drum grid and saves it on the track", await js(`!!document.querySelector('[data-daw=rack] [data-t="0"]')`) && (await stored()).tracks[0].roll === "drums");
  await js(menuPath("[data-daw=rollmore]", "Piano roll")); await sleep(400);
  ok("pressing it again gives the piano roll back", await js(`!document.querySelector('[data-daw=rack]') && !!document.querySelector('[data-daw=roll-canvas]')`) && (await stored()).tracks[0].roll === "piano");
  // touch, phone
  await go(`#/daw/${songId}?v=roll`, "dark", 390, 844, true);
  g = await geo(); const t0 = (await notes()).length;
  for (let i = 0; i < 10; i++) { await sleep(250); const g2 = await geo(); if (JSON.stringify(g2) === JSON.stringify(g)) break; g = g2; } // the phone layout settles after the reload
  p = cellXY(g, 1.3, 90); await tap(p.x, p.y);
  ns = await notes(); ok("touch: a tap adds a note", ns.length === t0 + 1 && ns.at(-1).pitch === 90, JSON.stringify(ns.at(-1)) + " row=" + g.row);
  // a finger held still for longer than a tap (a slow tap, or a busy phone) still adds the note: there is no long press
  { const t1 = ns.length, q = cellXY(g, 2.3, 87); await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: q.x, y: q.y }] }); await sleep(600); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(500);
    const n2 = await notes(); ok("touch: a slow tap (600 ms, still) adds a note too", n2.length === t1 + 1 && n2.at(-1).pitch === 87, JSON.stringify(n2.at(-1))); }
  await shot("roll-touch");
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
