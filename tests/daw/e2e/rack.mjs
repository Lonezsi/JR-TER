// The drum grid in the Roll (#/daw?v=roll, the switch at its top right; ?v=rack still opens it): a 16th grid over the notes (song format 12): cells by mouse, keys and touch, velocity and pitch lanes,
// the piano roll / drum grid switch (remembered per track), a jumbled cell left alone, patterns, swing, the playing step. The seed is a version 11 file (steps), so it also checks they open as notes.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/rack.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
import { menuPath, menuChecked, pickTrackIn } from "./setup.mjs";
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
  const kick = (i) => (i % 4 === 0 ? { velocity: 100, pitch: 36 } : null), none = () => null;
  const mk = (n, key, f) => ({ name: n, instrument: "drums", key, notes: [], steps: Array.from({ length: 16 }, (_, i) => f(i)), volume: 0.8 });
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 128, bars: 1, tracks: [mk("Kick", 36, kick), mk("Snare", 38, none)],
    patterns: [{ name: "One", tracks: [{ notes: [{ pitch: 36, start: 3.75, length: 0.25, velocity: 100 }, { pitch: 38, start: 3.75, length: 0.5, velocity: 100 }], steps: Array.from({ length: 16 }, (_, i) => kick(i)) }, { notes: [], steps: Array.from({ length: 16 }, none) }] }, { name: "Two", tracks: [{ notes: [], steps: Array.from({ length: 16 }, none) }, { notes: [], steps: Array.from({ length: 16 }, none) }] }] });
  const go = async (hash, theme, w, h, mobile) => {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" }); await sleep(1500);
    await js(`localStorage.setItem("jriter.theme", ${JSON.stringify(theme)}); localStorage.setItem("jriter-daw:song:${songId}", ${JSON.stringify(project)}); true`);
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" + hash });
    for (let i = 0; i < 40; i++) { if (await js(`!!document.querySelector("[data-daw=rack]")`)) break; await sleep(250); }
    await sleep(900);
  };
  const shot = async (name) => { const { data } = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(data, "base64")); };
  const overlaps = () => js(`(() => { const bs = [...document.querySelectorAll(".rack button")].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    const hits = []; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { if (bs[i].contains(bs[j]) || bs[j].contains(bs[i])) continue; const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((bs[i].ariaLabel||bs[i].textContent.trim()).slice(0,20) + " x " + (bs[j].ariaLabel||bs[j].textContent.trim()).slice(0,20)); } return hits; })()`);
  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  // The Drumroll's cells as the saved notes make them: a cell is on when ONE note of a sixteenth starts exactly on it.
  const stepsOf = async (t) => {
    const s = await stored(), ns = s.patterns[s.pattern || 0].tracks[t].notes, cells = Array(16).fill(null), cnt = {};
    for (const n of ns) { const k = Math.floor(n.start / 0.25 + 1e-6); cnt[k] = (cnt[k] || 0) + 1; }
    for (const n of ns) { const k = Math.round(n.start / 0.25); if (k < 16 && cnt[k] === 1 && Math.abs(n.length - 0.25) < 1e-6 && Math.abs(n.start - k * 0.25) < 1e-6) cells[k] = n; }
    return cells;
  };
  const notesAt = async (t, beat) => { const s = await stored(); return s.patterns[s.pattern || 0].tracks[t].notes.filter((n) => Math.abs(n.start - beat) < 1e-6).length; };
  const lit = async (t) => (await stepsOf(t)).map((s, i) => s ? i : -1).filter((i) => i >= 0);
  const xy = (t, i) => js(`(() => { const r = document.querySelector('.rack [data-t="${t}"][data-i="${i}"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const mouse = (type, x, y, button = "left", buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button, buttons, clickCount: 1 });
  const click = async (x, y, button = "left") => { await mouse("mouseMoved", x, y, "none", 0); await mouse("mousePressed", x, y, button, button === "left" ? 1 : 2); await mouse("mouseReleased", x, y, button, 0); await sleep(600); };
  const key = async (k, code, vk, modifiers = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }); await sleep(600); };
  const q = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.click(); true`);
  const lastUndo = () => js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").at(-1)?.click(); true`);
  const tap = async (x, y) => { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(600); };
  // A finger: down, two moves, up. dy > 0 moves it up.
  const touchDragX = async (p, dx) => { const pt = (x) => [{ x, y: p.y }]; await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(p.x) }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(p.x + dx / 2) }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(p.x + dx) }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(700); };
  const touchDrag = async (p, dy) => { const pt = (y) => [{ x: p.x, y }]; await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(p.y) }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(p.y - dy / 2) }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(p.y - dy) }); await sleep(60); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(700); };
  const center = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const pickTrack = async (label) => { await js(pickTrackIn(label)); await sleep(400); };
  const dragX = async (p, dx) => { await mouse("mouseMoved", p.x, p.y, "none", 0); await mouse("mousePressed", p.x, p.y); await mouse("mouseMoved", p.x + dx / 2, p.y, "left", 1); await mouse("mouseMoved", p.x + dx, p.y, "left", 1); await mouse("mouseReleased", p.x + dx, p.y, "left", 0); await sleep(700); };
  const drag = async (p, dy) => { await mouse("mouseMoved", p.x, p.y, "none", 0); await mouse("mousePressed", p.x, p.y); await mouse("mouseMoved", p.x, p.y - dy / 2, "left", 1); await mouse("mouseMoved", p.x, p.y - dy, "left", 1); await mouse("mouseReleased", p.x, p.y - dy, "left", 0); await sleep(700); };

  for (const [theme, w, h, mobile] of [["dark", 1400, 900, false], ["light", 1400, 900, false], ["dark", 390, 844, true], ["light", 390, 844, true]]) {
    await go(`#/daw/${songId}?v=roll`, theme, w, h, mobile);
    const tag = `${theme}-${w}`;
    ok(`${tag}: rack shows 2 rows of 16 steps`, await js(`document.querySelectorAll('.rack [data-daw=step]').length === 32`));
    ok(`${tag}: kick steps lit from the project`, await js(`document.querySelectorAll('.rack [data-t="0"][aria-pressed=true]').length === 4`));
    ok(`${tag}: the old steps are notes and the 2 notes in one cell show the jumbled mark`, await js(`(() => { const c = document.querySelector('.rack [data-t="0"][data-i="15"]'); return c.classList.contains("jumble") && c.getAttribute("aria-pressed") === "false" && !!c.querySelector("svg"); })()`));
    const ov = await overlaps(); ok(`${tag}: no overlapping controls`, !ov.length, ov.join("; "));
    ok(`${tag}: every channel has its sound picker beside its name`, await js(`(() => { const rows = [...document.querySelectorAll(".rack .row")]; return rows.length > 0 && rows.every((r) => { const b = r.querySelector("[data-daw=sound]"), n = r.querySelector("[data-daw=chname]"); if (!b || !n) return false; const a = b.getBoundingClientRect(), m = n.getBoundingClientRect(); return a.width >= 24 && a.left >= m.right - 1 && a.right <= innerWidth; }); })()`));
    ok(`${tag}: each round instrument chip has its mark in the middle`, await js(`document.querySelectorAll('.page.daw [data-daw=sound].round').length > 0 && [...document.querySelectorAll('.page.daw [data-daw=sound].round')].every((b) => { const r = b.getBoundingClientRect(), m = b.querySelector('.imark').getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - (m.left + m.right) / 2) <= 1.5 && Math.abs((r.top + r.bottom) / 2 - (m.top + m.bottom) / 2) <= 1.5; })`));
    ok(`${tag}: no Drumroll tab, the switch is on and sits top right of the Roll`, await js(`(() => { if ([...document.querySelectorAll('nav.views [role=radio]')].some((b) => /Drumroll/.test(b.textContent))) return false; const b = document.querySelector('[data-daw=rollmore]'), bar = document.querySelector('.roll .rbar'); if (!b || !bar) return false; const r = (b.closest('.tray') || b).getBoundingClientRect(), a = bar.getBoundingClientRect(); return r.right >= a.right - 2 && r.top < a.top + 48; })()`) && await js(menuChecked("[data-daw=rollmore]", "Drum grid")));
    ok(`${tag}: page fits the width`, await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
    await shot("rack-" + tag);
  }
  await go(`#/daw/${songId}?v=rack`, "dark", 1400, 900, false);
  ok("an old ?v=rack link opens the Roll on the drum grid", await js(`!!document.querySelector('[data-daw-view=roll] [data-daw=rack]')`));
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  let p = await xy(1, 4); await click(p.x, p.y);
  ok("tap lights a step and saves it", (await lit(1)).join() === "4", (await lit(1)).join());
  await click(p.x, p.y);
  ok("tap again turns it off", (await lit(1)).length === 0);
  p = await xy(0, 15); await click(p.x, p.y);
  ok("tapping a jumbled cell changes nothing", (await notesAt(0, 3.75)) === 2);
  ok("...and offers the Roll", await js(`document.body.innerText.includes("fit one step")`));
  await click(p.x, p.y, "right");
  ok("right click leaves a jumbled cell alone", (await notesAt(0, 3.75)) === 2);
  p = await xy(0, 0); await click(p.x, p.y, "right");
  ok("right click clears a lit step", !(await lit(0)).includes(0));
  await drag(await xy(0, 4), 30);
  let s4 = (await stepsOf(0))[4];
  ok("drag up raises velocity and saves", s4 && s4.velocity > 100 && (await lit(0)).includes(4), JSON.stringify(s4));
  // no velocity row any more: the fill inside the step is the velocity, and a drag on the step sets it
  ok("there is no velocity lane or Velocity/Pitch switch", await js(`!document.querySelector("[data-daw=vlane]") && !document.querySelector('.rack [role=radio]')`));
  const fillOf = (i) => js(`parseFloat(document.querySelector('.rack [data-t="0"][data-i="${i}"] .fill')?.style.height || "0")`);
  const f4 = await fillOf(4);
  await drag(await xy(0, 4), -60);
  s4 = (await stepsOf(0))[4];
  ok("dragging a step down lowers its velocity and its fill", s4 && s4.velocity < 100 && (await fillOf(4)) < f4, JSON.stringify([s4, f4, await fillOf(4)]));
  await dragX(await xy(0, 4), 40);
  s4 = (await stepsOf(0))[4];
  ok("dragging a step sideways changes its note", s4 && s4.pitch > 36, JSON.stringify(s4));
  ok("a step tuned off the channel key shows its note name", await js(`!!document.querySelector('.rack [data-t="0"][data-i="4"] span')`));
  await shot("rack-pitch");
  await js(`document.querySelector('.rack [data-t="0"][data-i="8"]').focus(); true`);
  const pBefore = (await stepsOf(0))[8].pitch, vBefore = (await stepsOf(0))[8].velocity;
  await key("ArrowDown", "ArrowDown", 40);
  ok("Down on a step lowers its velocity", (await stepsOf(0))[8].velocity === Math.max(1, vBefore - 8), String((await stepsOf(0))[8].velocity));
  await key("ArrowUp", "ArrowUp", 38, 8);
  ok("Shift+Up on a step raises its note", (await stepsOf(0))[8].pitch === pBefore + 1, String((await stepsOf(0))[8].pitch));
  await key("ArrowRight", "ArrowRight", 39);
  ok("Right on a step moves focus", await js(`document.activeElement?.dataset.i === "9"`));
  // channel keys: copy kick's row, paste onto Snare
  await q('.rack .row:nth-child(1) [data-daw=chname]'); await sleep(300);
  await js(`document.querySelector('.rack .row:nth-child(1) [data-daw=chname]').focus(); true`);
  await key("c", "KeyC", 67, 2);
  await q('.rack .row:nth-child(2) [data-daw=chname]'); await sleep(300);
  await js(`document.querySelector('.rack .row:nth-child(2) [data-daw=chname]').focus(); true`);
  await key("v", "KeyV", 86, 2);
  ok("Ctrl+C, Ctrl+V copies a channel's steps", (await lit(1)).join() === (await lit(0)).join(), (await lit(1)).join() + " vs " + (await lit(0)).join());
  const base = await lit(1);
  await key("ArrowRight", "ArrowRight", 39);
  ok("Right shifts steps round the bar", (await lit(1)).join() === base.map((i) => (i + 1) % 16).sort((a, b) => a - b).join(), (await lit(1)).join());
  await key("Delete", "Delete", 46);
  ok("Delete clears the channel", (await lit(1)).length === 0);
  await lastUndo(); await sleep(600);
  ok("Undo brings the steps back", (await lit(1)).length === base.length, (await lit(1)).join());
  await js(menuPath("[data-daw=rackadd]", "Drum kit")); await sleep(600);
  ok("Drums adds Kick, Snare, Hat", (await stored()).tracks.length === 5 && (await stored()).tracks[4].name === "Hat");
  await js(menuPath("[data-daw=rackadd]", "Channel")); await sleep(600);
  ok("Channel adds a track", (await stored()).tracks.length === 6);
  await js(menuPath("[data-daw=patpick]", "New pattern")); await sleep(600);
  let sg = await stored(); ok("New makes a third pattern and switches to it", sg.patterns.length === 3 && sg.pattern === 1, JSON.stringify([sg.patterns.length, sg.pattern]));
  await js(menuPath("[data-daw=patpick]", "One")); await sleep(600);
  sg = await stored(); ok("Picking a pattern switches to it", sg.pattern === 0);
  await js(menuPath("[data-daw=patpick]", "Name and colour")); await sleep(300);
  await js(`(() => { const i = document.querySelector('[data-daw=patedit] input'); i.value = "Verse"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); })(); true`); await sleep(700);
  sg = await stored(); ok("Rename keeps the name", sg.patterns[0].name === "Verse");
  await js(menuPath("[data-daw=patpick]", "Delete pattern")); await sleep(600);
  sg = await stored(); ok("Delete removes the pattern", sg.patterns.length === 2);
  await lastUndo(); await sleep(700);
  sg = await stored(); ok("Undo brings the pattern back", sg.patterns.length === 3);
  await js(`(() => { const r = document.querySelector('.rack input[type=range]'); r.value = 40; r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true })); })(); true`); await sleep(700);
  sg = await stored(); ok("Swing saves", Math.abs((sg.swing || 0) - 0.4) < 0.01, String(sg.swing));
  await q('[data-daw=play]'); await sleep(900);
  ok("Play highlights the step that is playing", await js(`!!document.querySelector('.rack .step.now')`));
  await q('[data-daw=play]'); await sleep(400);
  ok("Stopped: no step highlighted", await js(`!document.querySelector('.rack .step.now')`));
  // the switch: piano roll and drum grid, remembered per track
  await pickTrack("1. Kick");
  await js(menuPath("[data-daw=rollmore]", "Piano roll")); await sleep(400);
  ok("More > Piano roll shows the piano roll for that track and saves it", await js(`!document.querySelector('[data-daw=rack]') && !!document.querySelector('[data-daw=roll-canvas]')`) && (await stored()).tracks[0].roll === "piano");
  await pickTrack("2. Snare");
  ok("another track keeps its own choice (the grid)", await js(`!!document.querySelector('[data-daw=rack]')`));
  ok("the grid lists only the drum tracks, not the one set to the piano roll", await js(`!document.querySelector('.rack [data-t="0"]') && !!document.querySelector('.rack [data-t="1"]')`));
  await send("Page.reload"); for (let i = 0; i < 40; i++) { if (await js(`!!document.querySelector("[data-daw=rollmore]")`)) break; await sleep(250); } await sleep(900);
  ok("after a reload track 1 is still on the piano roll", await js(`!document.querySelector('[data-daw=rack]') && !!document.querySelector('[data-daw=roll-canvas]')`));
  await js(menuPath("[data-daw=rollmore]", "Drum grid")); await sleep(400);
  ok("the switch back gives the drum grid again", await js(`!!document.querySelector('[data-daw=rack]')`) && (await stored()).tracks[0].roll === "drums");
  await js(menuPath("[data-daw=rackadd]", "Your one-shot")); await sleep(900);
  ok("Sample points to the sounds in the sidebar", await js(`document.body.innerText.includes("Tap a sound in the Browser")`));
  await go(`#/daw/${songId}?v=roll`, "dark", 390, 844, true);
  const before = (await lit(1)).length; p = await xy(1, 2); await tap(p.x, p.y);
  ok("touch: a tap lights a step", (await lit(1)).length === before + 1, (await lit(1)).join());
  await shot("rack-touch");
  // a finger sets velocity and pitch too
  p = await xy(0, 0); await touchDrag(p, -40);
  let tv = (await stepsOf(0))[0];
  ok("touch: dragging a lit cell down lowers its velocity", tv && tv.velocity < 100, JSON.stringify(tv));
  p = await xy(0, 0); await touchDragX(p, 40);
  tv = (await stepsOf(0))[0];
  ok("touch: a sideways drag changes the note", tv && tv.pitch > 36, JSON.stringify(tv));
  await js(menuPath("[data-daw=rollmore]", "Piano roll")); await sleep(400);
  ok("touch: the switch flips to the piano roll", await js(`!document.querySelector('[data-daw=rack]') && !!document.querySelector('[data-daw=roll-canvas]')`));
  ok("touch: the switch is on screen and tidy on a phone", await js(`(() => { const r = document.querySelector('[data-daw=rollmore]').getBoundingClientRect(); return r.right <= innerWidth + 1 && r.width >= 28 && document.documentElement.scrollWidth <= innerWidth + 1; })()`));
  await shot("rack-touch-piano");
  await js(menuPath("[data-daw=rollmore]", "Drum grid")); await sleep(400);
  ok("touch: and back to the drum grid", await js(`!!document.querySelector('[data-daw=rack]')`));
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
