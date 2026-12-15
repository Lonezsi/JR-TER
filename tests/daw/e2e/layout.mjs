// The Layout in #/daw (?v=song): clips, the loop, the song position, the playhead, automation lanes, and no overlap on a phone.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/layout.mjs (env in setup.mjs).
// Deletes its browser profile and its data folder when done, after a crash too.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";

import { menuPath, pickTrackIn } from "./setup.mjs";
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { makeProfile, closeBrowser, startJar, startBrowser } = await imp("tests/daw/profile.mjs");
const { defaultSong } = await imp("web/daw/project.js");
const { songToText } = await imp("web/daw/midi.js");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const song = defaultSong();
song.patterns = [{ name: "Verse", tracks: [] }, { name: "Chorus", tracks: [] }];
song.clips = [{ pattern: 0, lane: 0, start: 0, length: 4, offset: 0 }, { pattern: 1, lane: 1, start: 4, length: 4, offset: 0 }];
song.loop = { from: 1, to: 3 };
song.automation = [{ target: "master.volume", points: [{ beat: 0, value: 0.2 }, { beat: 8, value: 0.9 }] }];
const SEED = songToText(song);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-layout-"));
const profile = makeProfile("daw-e2e-");
let SITE, jar, edge, ws, crashed = false;
const results = [];
try {
  ({ site: SITE, proc: jar } = await startJar({ java: JAVA, jar: JAR, web: WEB, root: ROOT, data: path.join(tmp, "data") }));
  const post = (u, body, h = {}) => fetch(SITE + u, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
  await post("/api/auth/setup", { code: "x", password: "pw" });
  const code = fs.readFileSync(path.join(tmp, "data", "setup-code.txt"), "utf8").trim();
  const made = await post("/api/auth/setup", { code, password: "pw" });
  const cookie = made.headers.get("set-cookie").split(";")[0];

  ({ proc: edge, ws } = await startBrowser({ edge: EDGE, profile, args: ["--autoplay-policy=no-user-gesture-required"] }));
  let session, nextId = 1;
  const waiting = new Map(), errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.bad(new Error(d.error.message)) : w.ok(d.result); }
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error: " + d.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}, withS = true) => new Promise((ok, bad) => { const id = nextId++; waiting.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params, ...(withS && session ? { sessionId: session } : {}) })); });
  const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const mouse = (type, x, y, button = "left", extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1, ...extra });
  async function click(x, y, button = "left") { await mouse("mouseMoved", x, y, "none"); await mouse("mousePressed", x, y, button); await mouse("mouseReleased", x, y, button); await sleep(250); }
  async function dragFrom(x, y, dx, dy = 0) {
    await mouse("mouseMoved", x, y, "none"); await mouse("mousePressed", x, y);
    for (let k = 1; k <= 8; k++) await mouse("mouseMoved", x + (dx * k) / 8, y + (dy * k) / 8, "left", { buttons: 1 });
    await mouse("mouseReleased", x + dx, y + dy); await sleep(300);
  }
  const check = (ok, name, info = "") => { results.push([!!ok, name + (info ? "  [" + info + "]" : "")]); };

  const t = await send("Target.createTarget", { url: "about:blank" }, false);
  session = (await send("Target.attachToTarget", { targetId: t.targetId, flatten: true }, false)).sessionId;
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  const [cn, ...cv] = cookie.split("=");
  await send("Network.setCookie", { name: cn, value: cv.join("="), url: SITE, path: "/" });
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: SITE + "/" }); await sleep(2500);
  await js(`localStorage.setItem("jriter-daw", ${JSON.stringify(SEED)}); localStorage.setItem("jriter.theme", "dark"); true`);
  async function open() { await send("Page.navigate", { url: "about:blank" }); await sleep(300); await send("Page.navigate", { url: SITE + "/#/daw?v=song" }); await sleep(2500); }
  await open();

  const rectOf = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const clipCount = () => js(`document.querySelectorAll("[data-daw-clip]").length`);
  const shot = async (name) => { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(s.data, "base64")); };

  check(await js(`!!document.querySelector("[data-daw=layout]")`), "the Layout shows on #/daw?v=song");
  check((await clipCount()) === 2, "two seeded clips", String(await clipCount()));
  const grid = await rectOf(".grid"), loop = await rectOf("[data-daw=loop]");
  check(loop && Math.round(loop.x - grid.x) === 36 && Math.round(loop.w) === 72, "loop at bar 2 to 4", JSON.stringify(loop && { left: loop.x - grid.x, w: loop.w }));
  await shot("desktop-dark");

  // place a clip: lane 3, bar 7
  const lanes = await rectOf(".lanes");
  const before = await js(`localStorage.getItem("jriter-daw:p:" + localStorage.getItem("jriter-daw:open"))`);
  await click(lanes.x + 6.5 * 36, lanes.y + 2.5 * 40);
  check((await clipCount()) === 3, "a click on an empty spot places a clip", String(await clipCount()));
  await sleep(500);
  check((await js(`localStorage.getItem("jriter-daw:p:" + localStorage.getItem("jriter-daw:open"))`)) !== before, "the project is saved after placing");
  check(await js(`[...document.querySelectorAll("[data-daw-clip]")].some((e) => /bar 7, 4 bars/.test(e.getAttribute("aria-label")))`), "placed clip at bar 7");

  // drag clip 0 one bar right
  let c0 = await rectOf('[data-daw-clip="0"]');
  await dragFrom(c0.x + c0.w / 2, c0.y + c0.h / 2, 36);
  check(/bar 2,/.test(await js(`document.querySelector('[data-daw-clip="0"]').getAttribute("aria-label")`)), "dragging a clip one bar moves it", await js(`document.querySelector('[data-daw-clip="0"]').getAttribute("aria-label")`));

  // resize clip 1 by its end
  let c1 = await rectOf('[data-daw-clip="1"]');
  await dragFrom(c1.x + c1.w - 3, c1.y + c1.h / 2, 72);
  check(/8 bars|6 bars/.test(await js(`document.querySelector('[data-daw-clip="1"]').getAttribute("aria-label")`)), "dragging a clip's end repeats it", await js(`document.querySelector('[data-daw-clip="1"]').getAttribute("aria-label")`));

  // right click deletes, Undo brings it back
  c0 = await rectOf('[data-daw-clip="0"]');
  await click(c0.x + c0.w / 2, c0.y + c0.h / 2, "right");
  check((await clipCount()) === 2, "right click deletes a clip", String(await clipCount()));
  const undo = await js(`(() => { const b = [...document.querySelectorAll("button")].find((e) => e.textContent.trim() === "Undo"); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  check(undo, "an Undo toast appears");
  if (undo) { await click(undo.x, undo.y); await sleep(300); check((await clipCount()) === 3, "Undo puts the clip back", String(await clipCount())); }

  // keyboard: focus a clip, arrow right moves it one snap step (a bar at this zoom)
  await js(`document.querySelector('[data-daw-clip="2"]').focus(); true`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await sleep(250);
  check(/bar 8,/.test(await js(`document.querySelector('[data-daw-clip="2"]').getAttribute("aria-label")`)) && (await js(`document.activeElement?.dataset?.dawClip`)) === "2", "ArrowRight moves the focused clip and keeps focus", await js(`document.querySelector('[data-daw-clip="2"]').getAttribute("aria-label")`));

  // draw a loop on the ruler from bar 9 to 13
  const ruler = await rectOf("[data-daw=ruler]");
  await dragFrom(ruler.x + 8 * 36 + 2, ruler.y + 13, 4 * 36);
  check(/bar 9 to 13/.test(await js(`document.querySelector("[data-daw=loop]")?.getAttribute("aria-label") || ""`)), "dragging on the ruler draws the loop", await js(`document.querySelector("[data-daw=loop]")?.getAttribute("aria-label") || ""`));
  // a click on the ruler puts the position there
  await click(ruler.x + 4 * 36 + 5, ruler.y + 13);
  check((await js(`document.querySelector("[data-daw=pos]").textContent`)) === "5:1", "a ruler click sets the song position", await js(`document.querySelector("[data-daw=pos]").textContent`));
  // Delete clears the loop (keyboard), with Undo
  await js(`document.querySelector("[data-daw=loop]").focus(); true`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
  await sleep(250);
  check(!(await js(`!!document.querySelector("[data-daw=loop]")`)), "Delete on the loop clears it");

  // automation lanes: the seeded one shows its two points; a click adds one, a drag moves one, right click deletes
  const ptCount = () => js(`document.querySelectorAll(".al-pt").length`);
  const saved = () => js(`(() => { try { return JSON.parse(localStorage.getItem("jriter-daw:p:" + localStorage.getItem("jriter-daw:open"))).automation; } catch { return null; } })()`);
  check((await js(`document.querySelectorAll("[data-daw=autolane]").length`)) === 1 && (await ptCount()) === 2, "the seeded automation lane shows with two points", String(await ptCount()));
  let al = await rectOf("[data-daw=autolane]");
  const polyOk = await js(`(document.querySelector("[data-daw=autolane] polyline")?.getAttribute("points") || "").split(" ").length === 4`);
  check(polyOk, "the lane draws a line through its points");
  await click(al.x + 12 * 36, al.y + 20);
  await sleep(400);
  check((await ptCount()) === 3, "a click on the lane adds a point", String(await ptCount()));
  const s1 = await saved();
  check(s1 && s1[0].points.length === 3 && Math.abs(s1[0].points[2].beat - 48) < 0.01 && s1[0].points[2].value > 0.6, "the new point is saved at bar 13, near the top", JSON.stringify(s1 && s1[0].points[2]));
  const p1 = await rectOf('[data-al-pt="0-1"]');
  await dragFrom(p1.x + p1.w / 2, p1.y + p1.h / 2, 36, 30);
  await sleep(400);
  const s2 = await saved();
  check(s2 && Math.abs(s2[0].points[1].beat - 12) < 0.01 && s2[0].points[1].value < 0.9, "dragging a point moves it a bar right and down", JSON.stringify(s2 && s2[0].points[1]));
  await js(`document.querySelector('[data-al-pt="0-1"]').focus(); true`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
  await sleep(300);
  const s3 = await saved();
  check(s3 && s3[0].points[1].value > s2[0].points[1].value && (await js(`document.activeElement?.dataset?.alPt`)) === "0-1", "ArrowUp raises the focused point and keeps focus", JSON.stringify(s3 && s3[0].points[1]));
  await shot("desktop-dark-automation");
  const p0 = await rectOf('[data-al-pt="0-0"]');
  await click(p0.x + p0.w / 2, p0.y + p0.h / 2, "right");
  await sleep(300);
  check((await ptCount()) === 2, "right click deletes a point", String(await ptCount()));
  const undo2 = await js(`(() => { const b = [...document.querySelectorAll("button")].filter((e) => e.textContent.trim() === "Undo").pop(); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (undo2) { await click(undo2.x, undo2.y); await sleep(300); }
  check((await ptCount()) === 3, "Undo puts the point back", String(await ptCount()));
  // the Automate button lists the knobs; the one that has a lane is greyed out; picking another adds a lane
  await js(menuPath("[data-daw=layoutmore]", "Automate"));
  const strips = await js(`[...[...document.querySelectorAll("[role=menu]")].pop().querySelectorAll("[role^=menuitem]")].map((b) => b.textContent.trim())`);
  check(strips.includes("Master") && strips.includes("Piano"), "More > Automate lists the strips", strips.join(", "));
  await js(`(async () => { [...document.querySelectorAll("[role=menu] [role^=menuitem]")].reverse().find((e) => e.textContent.trim() === "Master").click(); await new Promise((r) => setTimeout(r, 400)); return true; })()`);
  const menuItems = await js(`[...[...document.querySelectorAll("[role=menu]")].pop().querySelectorAll("[role^=menuitem]")].map((b) => b.textContent.trim() + (b.disabled ? " (off)" : ""))`);
  check(menuItems.includes("Volume (off)"), "a strip lists its knobs, the automated one off", menuItems.slice(0, 6).join(", "));
  for (let i = 0; i < 3; i++) { await js(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`); await sleep(150); }
  await js(menuPath("[data-daw=layoutmore]", "Automate", "Piano", "Volume"));
  await sleep(300);
  check((await js(`document.querySelectorAll("[data-daw=autolane]").length`)) === 2 && (await js(`document.querySelectorAll("[data-daw=autolane]")[1].dataset.target`)) === "t0.volume", "picking a knob adds its lane");
  const rm = await js(`(() => { const b = document.querySelector('[aria-label="Remove the lane Piano: Volume"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (rm) await click(rm.x, rm.y);
  await sleep(300);
  check((await js(`document.querySelectorAll("[data-daw=autolane]").length`)) === 1, "a lane's close button removes it");

  // Song mode + Play: the playhead moves
  await js(`[...document.querySelectorAll("button")].find((e) => e.textContent.trim() === "Song")?.click(); true`);
  await sleep(200);
  await js(`document.querySelector("[data-daw=play]").click(); true`);
  await sleep(800);
  const h1 = await js(`(() => { const h = document.querySelector("[data-daw=head]"); return h && !h.hidden ? h.style.transform : null; })()`);
  await sleep(1200);
  const h2 = await js(`(() => { const h = document.querySelector("[data-daw=head]"); return h && !h.hidden ? h.style.transform : null; })()`);
  check(h1 && h2 && h1 !== h2, "the playhead shows and moves while the song plays", `${h1} -> ${h2}`);
  await shot("desktop-dark-playing");
  await js(`document.querySelector("[data-daw=play]").click(); true`);
  await sleep(300);
  check(await js(`document.querySelector("[data-daw=head]").hidden`), "the playhead hides on stop");

  // reload: what was done is still there
  await open();
  check((await clipCount()) === 3, "after a reload the clips are kept", String(await clipCount()));
  check((await ptCount()) === 3, "after a reload the automation points are kept", String(await ptCount()));
  // 9/9 polish: on a wide window the transport is one row.
  const deskRows = await js(`[...document.querySelectorAll(".transport > button, .transport > output, .transport .bpm, .transport .acts")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }).sort((a, b) => a - b).reduce((n, c, i, a) => n + (i === 0 || c - a[i - 1] > 12 ? 1 : 0), 0)`);
  check(deskRows === 1, "on a wide window the transport is one row", String(deskRows));

  await js(`localStorage.setItem("jriter.theme", "light"); true`); await open(); await shot("desktop-light");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await open(); await shot("phone-light");
  await js(`localStorage.setItem("jriter.theme", "dark"); true`); await open(); await shot("phone-dark");
  // nothing overlaps in the tools row on a phone
  const overlap = await js(`(() => { const bs = [...document.querySelectorAll(".layout .tools button, .al-head button")].map((b) => b.getBoundingClientRect()).filter((r) => r.width); for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const a = bs[i], b = bs[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) return true; } return false; })()`);
  check(!overlap, "no tool buttons overlap on a phone");
  // At 375 px: no sideways scroll, the transport on one row (tempo and loop wait behind a button), Undo, Redo and More
  // in the app's top bar, each button tray on one row.
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  await open();
  check(await js(`document.documentElement.scrollWidth <= innerWidth`), "no sideways scroll at 375 px", String(await js(`document.documentElement.scrollWidth`)));
  const phoneRows = await js(`[...document.querySelectorAll(".transport > *")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }).sort((a, b) => a - b).reduce((n, c, i, a) => n + (i === 0 || c - a[i - 1] > 12 ? 1 : 0), 0)`);
  check(phoneRows === 1, "at 375 px the transport is one row", String(phoneRows));
  check(await js(`!!document.querySelector(".transport .tmore") && !document.querySelector(".transport [data-daw=bpm]")`), "at 375 px tempo and loop wait behind the Tempo and loop button");
  await js(`document.querySelector(".transport .tmore").click(); true`); await sleep(300);
  check(await js(`!!document.querySelector(".tpop [data-daw=bpm]") && !!document.querySelector('.tpop [aria-label=Loop]')`), "the Tempo and loop button shows the tempo and the loop");
  await js(`document.querySelector(".transport .tmore").click(); true`); await sleep(300);
  check((await js(`[...document.querySelectorAll(".pagetop [data-daw=undo], .pagetop [data-daw=redo], .pagetop [data-daw=more]")].filter((e) => e.offsetParent).length`)) === 3, "at 375 px Undo, Redo and More are in the app's top bar");
  check((await js(`[...document.querySelectorAll(".pagetop .acts button")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }).sort((a, b) => a - b).reduce((n, c, i, a) => n + (i === 0 || c - a[i - 1] > 12 ? 1 : 0), 0)`)) === 1, "at 375 px Undo, Redo and More share one row");
  check(await js(`!document.querySelector(".transport [data-daw=bounce], .transport [data-daw=new], .transport [data-daw=projects]")`), "the transport has no Render, New or Projects button (they are Ctrl+R and More)");
  check((await js(`[...document.querySelectorAll(".layout .ltop button")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }).sort((a, b) => a - b).reduce((n, c, i, a) => n + (i === 0 || c - a[i - 1] > 12 ? 1 : 0), 0)`)) === 1, "at 375 px the Layout's clip tools share one row");
  // Phone design pass: on a touch screen every button, box and switch in the DAW is at least 40 px each way
  // (sliders, the note grid, clip handles, automation points and checkboxes have their own touch rules; a switch inside a label is pressed through the whole label).
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const SMALL = `[...document.querySelectorAll('.daw button, .daw input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=file]), .daw select, .daw [role=switch], .daw a.btn')].filter((e) => e.offsetParent && !e.matches('.al-pt') && getComputedStyle(e).pointerEvents !== 'none').map((e) => { const r = (e.closest('label') || e).getBoundingClientRect(); return [e.dataset.daw || e.getAttribute('aria-label') || e.title || e.className, Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => w < 40 || h < 40).map((a) => a.join(' ')).join('; ')`;
  for (const v of ["song", "roll", "mixer", "render"]) {
    await send("Page.navigate", { url: "about:blank" }); await sleep(300); await send("Page.navigate", { url: SITE + "/#/daw?v=" + v }); await sleep(2500);
    await js(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`); await sleep(300);
    const small = await js(SMALL);
    check(small === "", `on a touch phone the ${v} view has no target under 40 px`, small.slice(0, 600));
  }
  check(await js(`matchMedia("(pointer: coarse)").matches`), "touch emulation makes the pointer coarse");
  await open();
  const touchRows = await js(`[...document.querySelectorAll(".transport > *")].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }).sort((a, b) => a - b).reduce((n, c, i, a) => n + (i === 0 || c - a[i - 1] > 12 ? 1 : 0), 0)`);
  check(touchRows === 1, "with 40 px targets the transport is still one row at 375 px", String(touchRows) + " " + await js(`[...document.querySelectorAll(".transport > *")].filter((e) => e.offsetParent).map((e) => e.className.split(" ")[0] + "@" + Math.round(e.getBoundingClientRect().left) + "," + Math.round(e.getBoundingClientRect().top) + "/" + Math.round(e.getBoundingClientRect().width)).join(" ")`));
  check(await js(`document.documentElement.scrollWidth <= innerWidth`), "with 40 px targets nothing scrolls sideways at 375 px");
  // One view bar: at 375 px with touch on, every view (Roll, drum grid, Layout, Mixer) starts with exactly one top bar
  // (.vbar; the Roll's .rbar, also over the drum grid, whose own .rbar is its pattern row; the Layout's .ltop)
  // at the same height in its pane, its trays on the first row at the right, nothing sideways, no buttons on top of each other.
  const VBAR = `(() => { const pane = document.querySelector(".pane"), bars = pane ? [...pane.querySelectorAll(".vbar, .roll > .rbar, .ltop")].filter((e) => e.offsetParent) : [];
    if (!pane || bars.length !== 1) return { n: bars.length }; const b = bars[0], pr = pane.getBoundingClientRect(), br = b.getBoundingClientRect();
    const end = b.querySelector(":scope > .vend"), er = end && end.getBoundingClientRect();
    const wide = [...pane.querySelectorAll("*")].filter((e) => e.offsetParent && !e.closest(".rows, .scroll, .strips, .stage, .views") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && e.clientWidth > 0).map((e) => e.className || e.tagName).slice(0, 4);
    const bs = [...b.querySelectorAll("button")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()); let over = false;
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const p = bs[i], q = bs[j]; if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) over = true; }
    return { n: 1, top: Math.round(br.top - pr.top), end: er ? { top: Math.round(er.top - br.top), right: Math.round(br.right - er.right) } : null, wide, over, page: document.documentElement.scrollWidth <= innerWidth };
  })()`;
  let barTop = null;
  for (const v of ["roll", "rack", "song", "mixer"]) {
    await send("Page.navigate", { url: "about:blank" }); await sleep(300); await send("Page.navigate", { url: SITE + "/#/daw?v=" + (v === "rack" ? "roll" : v) }); await sleep(2500);
    await js(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`); await sleep(300);
    if (v === "rack") { await js(menuPath("[data-daw=rollmore]", "Drum grid")); await sleep(600); }
    if (v === "rack") check(await js(`!!document.querySelector("[data-daw=rack]")`), "the drum grid shows after the switch");
    const r = await js(VBAR);
    // The Mixer has no top bar since 4.97: its strips start at the top, with the Insert tile after the last one.
    if (v === "mixer") {
      check(r.n === 0, "at 375 px the mixer has no top bar", String(r.n));
      check(await js(`document.documentElement.scrollWidth <= innerWidth && !!document.querySelector(".mixer .strip.add")`), "at 375 px the mixer has its Insert tile and nothing scrolls sideways");
      await shot("phone-vbar-" + v);
      continue;
    }
    check(r.n === 1, `at 375 px the ${v} view has exactly one view bar`, String(r.n));
    if (barTop === null) barTop = r.top;
    check(r.n === 1 && Math.abs(r.top - barTop) <= 1, `at 375 px the ${v} view bar sits where the Roll's does`, `${r.top} vs ${barTop}`);
    if (r.end) check(r.end.top <= 2 && r.end.right <= 2, `at 375 px the ${v} bar's trays are on its first row at the right`, JSON.stringify(r.end));
    check(r.page && r.wide && !r.wide.length, `at 375 px nothing in the ${v} view scrolls sideways`, JSON.stringify(r.wide));
    check(!r.over, `at 375 px no ${v} bar buttons overlap`);
    await shot("phone-vbar-" + v);
  }
  // A sideways drag in the Layout (the loop on the ruler, a clip) is the Layout's, never the sidebar's: with a short
  // song nothing scrolls, and the drawer used to take the swipe.
  {
    await send("Page.navigate", { url: "about:blank" }); await sleep(300); await send("Page.navigate", { url: SITE + "/#/daw?v=song" }); await sleep(2500);
    const ruler = await js(`(() => { const r = document.querySelector("[data-daw=ruler]"); if (!r) return null; const b = r.getBoundingClientRect(); return { x: b.left, y: b.top + b.height / 2, w: b.width }; })()`);
    check(!!ruler, "the Layout's ruler is there for the swipe check");
    if (ruler) {
      const x0 = Math.max(10, ruler.x + 20), pt = (x) => [{ x, y: ruler.y }];
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(x0) }); await sleep(60);
      for (const dx of [20, 50, 90, 130]) { await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x0 + dx) }); await sleep(40); }
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(700);
      check(await js(`!document.querySelector(".drawer.open")`), "a sideways drag on the Layout's ruler leaves the sidebar shut");
    }
  }
  check(errors.length === 0, "no page errors", errors.join(" | ").slice(0, 400));

  for (const [ok, n] of results) console.log((ok ? "PASS " : "FAIL ") + n);
} catch (e) { crashed = true; console.log("ERROR " + (e.stack || e)); }
finally { await cleanup(); }
process.exit(!crashed && results.length && results.every(([ok]) => ok) ? 0 : 1);

async function cleanup() {
  try { ws?.close(); } catch {}
  if (edge) await closeBrowser(edge, profile).catch(() => {}); else fs.rmSync(profile, { recursive: true, force: true });
  if (jar && jar.exitCode === null) {
    try { spawnSync("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } catch {}
    try { jar.kill(); } catch {}
    await Promise.race([new Promise((r) => jar.once("exit", r)), sleep(5000)]);
  }
  // The jar's data folder (songs, accounts, setup code) goes too; Windows may hold files a moment after the kill.
  for (let i = 0; i < 10 && fs.existsSync(tmp); i++) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    if (fs.existsSync(tmp)) await sleep(300);
  }
  if (fs.existsSync(tmp)) console.log("could not delete test data: " + tmp);
}
