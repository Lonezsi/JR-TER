// Carrying sounds and effects in #/daw: a Browser row drags (a mouse at once, a finger after a hold) onto the
// Roll, an instrument chip (replaces the sound) and a mixer strip (an effect); a tap opens the Add window and
// the keyboard plays in it; a quick touch move scrolls instead; a tap on a sampler chip opens its window;
// a hold on the chip opens the replace menu, whose one-shots load folder by folder.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/drag.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
const { makeProfile, closeBrowser, startJar, startBrowser } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dawdrag-"));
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
  // Each section works in its own song: a song's project syncs through the server, so tracks from one section would merge into the next.
  const newSong = async (title) => { const sj = await (await post("/api/songs", { title }, { cookie })).json(); return sj.song?.id ?? sj.id; };
  const seed = (name, folder, w) => fetch(SITE + "/api/samples", { method: "POST", body: w, headers: { cookie, "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(name + ".wav"), "X-Folder": folder, "X-Duration": "1" } });
  await seed("Kick", "Drums / Kicks", wav()); await seed("Zap", "Synths", wav(0.5, 440));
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
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 120, bars: 2, tracks: [{ name: "A", instrument: "piano", notes: [], steps: [], volume: 0.8 }], patterns: [{ name: "P", tracks: [{ notes: [] }] }] });
  let songId = await newSong("Drag 1");
  const go = async (hash, theme, w, h, mobile) => {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" }); await sleep(1500);
    await js(`localStorage.setItem("jriter.theme", ${JSON.stringify(theme)}); if (!localStorage.getItem("jriter-daw:song:${songId}")) localStorage.setItem("jriter-daw:song:${songId}", ${JSON.stringify(project)}); localStorage.setItem("jriter-daw:keys", "1"); true`);
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" + hash });
    for (let i = 0; i < 40; i++) { if (await js(`!!document.querySelector("[data-daw=play]")`)) break; await sleep(250); }
    await sleep(900);
  };
  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  const has = (sel) => js(`!!document.querySelector(${JSON.stringify(sel)})`);
  const centre = (sel, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(b => ${text ? `b.textContent.includes(${JSON.stringify(text)})` : "true"}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const click = (sel, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(b => ${text ? `b.textContent.includes(${JSON.stringify(text)})` : "true"}); if (!e) return false; e.click(); return true; })()`);
  const mouse = (type, x, y, buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
  const mouseDrag = async (a, b) => {
    await mouse("mouseMoved", a.x, a.y, 0); await mouse("mousePressed", a.x, a.y);
    for (let i = 1; i <= 6; i++) { await mouse("mouseMoved", a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6); await sleep(40); }
    await mouse("mouseReleased", b.x, b.y, 0); await sleep(1500);
  };
  const touch = (type, pts) => send("Input.dispatchTouchEvent", { type, touchPoints: pts });
  const keyEv = (type, k, code, vk) => send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" && k.length === 1 ? { text: k } : {}) });
  const press = async (k, code, vk) => { await keyEv("keyDown", k, code, vk); await sleep(120); await keyEv("keyUp", k, code, vk); await sleep(300); };
  // Open One-shots, Drums, Kicks, Synths (and Effects) as they appear: each shows only after the one before it loaded.
  const openIn = async (scope, want = ["Kick", "Zap"]) => {
    for (let i = 0; i < 30; i++) {
      await js(`(() => { for (const n of ["One-shots", "Drums", "Kicks", "Synths", "Effects"]) { const d = [...document.querySelectorAll(${JSON.stringify(scope + " .tree .dir")})].find(b => b.textContent.includes(n)); if (d && d.getAttribute('aria-expanded') !== 'true') { d.click(); return true; } } return false; })()`);
      await sleep(350);
      if (await js(`(() => { const t = [...document.querySelectorAll(${JSON.stringify(scope + " .tree .snd")})].map(b => (b.querySelector('.name') || b).textContent); return ${JSON.stringify(want)}.every(w => t.some(x => x.includes(w))); })()`)) return true;
    }
    return false;
  };
  const kicks = async () => (await stored()).tracks.filter((t) => t.instrument === "sampler" && t.sample?.name === "Kick").length;

  // ---- desktop, the Browser view: no buttons on rows; a tap opens the Add window, the keyboard plays in it ----
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  ok("the Browser's rows load", await openIn("[data-daw=rail]", ["Kick", "Zap", "Reverb"]));
  ok("the Browser lists the Effects folder", await js(`[...document.querySelectorAll('.tree .dir')].some(b => b.textContent.includes('Effects'))`));
  ok("rows have no Inst or Drum buttons", !(await js(`!!document.querySelector('.tree .line .acts .btn')`)));
  await click("[data-daw=rail] .tree .snd", "Kick"); await sleep(500);
  ok("a tap on a sound opens the Add window with both buttons", await has("[data-daw=add-dialog] [data-daw=add-inst]") && await has("[data-daw=add-dialog] [data-daw=add-layout]"));
  await press("z", "KeyZ", 90);
  ok("the Add window stays open while the keyboard plays", await has("[data-daw=add-dialog]"));
  await js(`document.querySelector('[data-daw=add-dialog] [data-daw=add-layout]').click(); true`); await sleep(1500);
  ok("Add to layout adds a sampler track and opens the Layout", (await kicks()) === 1 && await has("[data-daw=layout]"));

  // ---- desktop, the Roll with the sidebar's Browser beside it: drop onto the Roll, then onto the chip ----
  songId = await newSong("Drag 2");
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  ok("the sidebar's Browser loads beside the Roll", await openIn("[data-daw=browser]"));
  const kickRow = await centre("[data-daw=browser] .tree .snd", "Kick"), roll = await centre(".roll [data-daw=rollmore]");
  if (kickRow && roll) {
    const k0 = await kicks();
    await mouse("mouseMoved", kickRow.x, kickRow.y, 0); await mouse("mousePressed", kickRow.x, kickRow.y);
    for (let i = 1; i <= 6; i++) { await mouse("mouseMoved", kickRow.x + ((roll.x - kickRow.x) * i) / 6, kickRow.y + ((roll.y - kickRow.y) * i) / 6); await sleep(40); }
    await sleep(200);
    ok("while carrying, the places that take it are outlined and the one under the pointer says what a drop does", await js(`(() => { const z = document.querySelectorAll('.zone'); const t = document.querySelector('.zone.over .tag'); return z.length > 0 && !!t && t.textContent.trim().length > 3; })()`));
    await mouse("mouseReleased", roll.x, roll.y, 0); await sleep(1500);
    ok("after the drop no outlines remain", !(await has(".zone")));
    ok("dropping Kick on the Roll adds one sampler instrument", (await kicks()) === k0 + 1, `${k0} -> ${await kicks()}`);
    ok("the drop left nothing carried or marked", !(await has("html[data-carrying]")) && !(await has("[data-drop-ok]")));
  } else ok("found the Kick row and the Roll", false, JSON.stringify({ kickRow, roll }));
  // hold a carried sound over a view tab and it switches there; a quick pass does not
  const activeTab = () => js(`document.querySelector('[aria-label="DAW views"] [aria-checked=true]')?.textContent.trim()`);
  const tabLayout = await centre('[aria-label="DAW views"] [data-spring=song]');
  const kickRow2 = await centre("[data-daw=browser] .tree .snd", "Kick");
  if (tabLayout && kickRow2) {
    const dragTo = async (to, wait) => {
      await mouse("mouseMoved", kickRow2.x, kickRow2.y, 0); await mouse("mousePressed", kickRow2.x, kickRow2.y);
      for (let i = 1; i <= 6; i++) { await mouse("mouseMoved", kickRow2.x + ((to.x - kickRow2.x) * i) / 6, kickRow2.y + ((to.y - kickRow2.y) * i) / 6); await sleep(40); }
      await sleep(wait);
      const tab = await activeTab();
      await mouse("mouseReleased", to.x, to.y, 0); await sleep(600);
      return tab;
    };
    ok("a quick pass over a tab does not switch it", (await dragTo(tabLayout, 150)) === "Roll");
    ok("holding a carried sound over the Layout tab switches to it", (await dragTo(tabLayout, 1000)) === "Layout");
    ok("the switch leaves nothing carried or marked", !(await has("html[data-carrying]")) && !(await has("[data-spring-wait]")));
    await js(`document.querySelector('[aria-label="DAW views"] [data-spring=roll]')?.click(); true`); await sleep(500);
  } else ok("found the Layout tab and the Kick row", false, JSON.stringify({ tabLayout, kickRow2 }));
  await js(`location.reload(); true`); await sleep(2500);
  await openIn("[data-daw=browser]");
  const zapRow = await centre("[data-daw=browser] .tree .snd", "Zap"), chip = await centre(".roll [data-daw=sound]");
  if (zapRow && chip) {
    await mouseDrag(zapRow, chip);
    const t0 = (await stored()).tracks[0];   // the chip is the picked track's; track A is picked after a reload
    ok("dropping Zap on the chip replaces that track's sound, keeping its name", t0.instrument === "sampler" && t0.sample?.name === "Zap" && t0.name === "A", JSON.stringify([t0.name, t0.instrument, t0.sample?.name]));
  } else ok("found the Zap row and the chip", false, JSON.stringify({ zapRow, chip }));
  // a tap on a sampler chip opens its window and the keyboard plays in it; Escape closes
  await click(".roll [data-daw=sound]"); await sleep(500);
  ok("a tap on a sampler chip opens its instrument window", await has("[data-daw=instrument-dialog] [data-daw=instrument]"));
  // one instrument mark: the Roll chip and the window's head wear the same hue disc and glyph; no bolt button
  const rollMark = await js(`(() => { const m = document.querySelector('.roll [data-daw=sound] .imark'); return m ? m.dataset.hue + "/" + m.dataset.glyph : ""; })()`);
  ok("the Roll's chip wears the instrument mark", rollMark === "200/inst-sample", rollMark);
  ok("the instrument window's head shows the same mark", (await js(`(() => { const m = document.querySelector('[data-daw=instrument-sheet] .lead .imark'); return m ? m.dataset.hue + "/" + m.dataset.glyph : ""; })()`)) === rollMark);
  ok("the Roll has no separate Instrument (bolt) button", !(await has("[data-daw=openinstrument]")));
  await press("z", "KeyZ", 90);
  await press("Escape", "Escape", 27);
  await sleep(500); // the sheet fades out first
  ok("Escape closes it", !(await has("[data-daw=instrument-dialog]")));
  // a hold (here the context menu event) opens the replace menu; its one-shots are a tree that loads as it opens
  await js(`document.querySelector('.roll [data-daw=sound]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); true`); await sleep(400);
  ok("the replace menu has Your one-shots", await js(`[...document.querySelectorAll('[role=menu] [role^=menuitem]')].some(b => b.textContent.includes('Your one-shots'))`));
  await js(`[...document.querySelectorAll('[role=menu] [role^=menuitem]')].find(b => b.textContent.includes('Your one-shots')).click(); true`); await sleep(800);
  ok("it opens to the folders, fetched when opened", await js(`document.querySelectorAll('[role=menu]').length === 2 && [...document.querySelectorAll('[role=menu]')[1].querySelectorAll('[role^=menuitem]')].some(b => b.textContent.includes('Drums'))`));
  await js(`[...document.querySelectorAll('[role=menu]')[1].querySelectorAll('[role^=menuitem]')].find(b => b.textContent.includes('Drums')).click(); true`); await sleep(500);
  ok("a folder opens a third level", await js(`document.querySelectorAll('[role=menu]').length === 3`));
  await press("Escape", "Escape", 27);
  ok("Escape closes one level at a time", await js(`document.querySelectorAll('[role=menu]').length === 2`));
  await press("Escape", "Escape", 27); await press("Escape", "Escape", 27);

  // ---- desktop, the Mixer: drop an effect from the sidebar onto a strip ----
  songId = await newSong("Drag 3");
  await go(`#/daw/${songId}?v=mixer`, "dark", 1400, 900, false);
  ok("a mixer strip has an instrument chip", await has("[data-strip=t0] [data-daw=sound]"));
  ok("the strip's chip wears track 1's mark (the same hue as its Roll chip and Layout clips)", await js(`document.querySelector('[data-strip=t0] [data-daw=sound] .imark')?.dataset.hue === "200" && (document.querySelector('[data-strip=t1] [data-daw=sound] .imark')?.dataset.hue ?? "267") === "267"`));
  await openIn("[data-daw=browser]", ["Reverb"]);
  const fx = await centre("[data-daw=browser] .tree .snd", "Reverb"), strip = await centre("[data-strip=t0] .mx-name");
  if (fx && strip) {
    await mouseDrag(fx, strip);
    const t0 = (await stored()).tracks[0];
    ok("dropping Reverb on a strip adds it to that track", Array.isArray(t0.fx) && t0.fx.some((f) => f.type === "reverb"), JSON.stringify(t0.fx));
  } else ok("found an Effects row and a strip", false, JSON.stringify({ fx, strip }));

  // ---- phone: the Browser is in the drawer; a tap plays the one-shot and the row's + shows the Add window on top, a hold-drag drops on the Roll ----
  songId = await newSong("Drag 4");
  await go(`#/daw/${songId}?v=roll`, "dark", 390, 844, true);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await go(`#/daw/${songId}?v=roll`, "dark", 390, 844, true);
  ok("the phone has no Keys switch", !(await has("[data-daw=keys]")));
  const openDrawer = () => js(`(() => { const b = document.querySelector('header.top button[aria-label="Sidebar"]'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); return !!b; })()`);
  ok("the drawer opens", await openDrawer()); await sleep(700);
  await openIn("[data-daw=browser]");
  await click("[data-daw=browser] .tree .snd", "Zap"); await sleep(700);
  ok("a tap in the drawer shows the row's +", await has("[data-daw=browser] .tree .line.sound [data-daw=sound-add]"));
  await js(`(() => { const b = [...document.querySelectorAll('[data-daw=browser] .tree .line.sound')].find(l => l.textContent.includes('Zap'))?.querySelector('[data-daw=sound-add]'); if (b) b.click(); return !!b; })()`); await sleep(700);
  ok("the row's + in the drawer shows the Add window on top", await js(`(() => { const d = document.querySelector('[data-daw=add-dialog]'); if (!d) return false; const r = d.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + 20); return !!e && d.contains(e); })()`));
  await press("Escape", "Escape", 27);
  await openDrawer(); await sleep(700);
  const row = await centre("[data-daw=browser] .tree .snd", "Kick");
  if (row) {
    const k0 = await kicks();
    await touch("touchStart", [row]); await sleep(80);
    for (let i = 1; i <= 4; i++) { await touch("touchMove", [{ x: row.x, y: row.y - i * 14 }]); await sleep(30); }
    await touch("touchEnd", []); await sleep(600);
    ok("a quick touch move scrolls and carries nothing", !(await has("html[data-carrying]")) && (await kicks()) === k0);
    const again = await centre("[data-daw=browser] .tree .snd", "Kick");
    await touch("touchStart", [again]); await sleep(600);
    for (let i = 1; i <= 8; i++) { await touch("touchMove", [{ x: again.x + (330 - again.x) * i / 8, y: again.y + (560 - again.y) * i / 8 }]); await sleep(50); }
    await touch("touchEnd", []); await sleep(1500);
    ok("a hold-drag from the drawer onto the Roll adds the sound", (await kicks()) === k0 + 1, `${k0} -> ${await kicks()}`);
  } else ok("found the Kick row in the drawer", false);

  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e) + "  PAGE ERRORS: " + errors.join(" | ").slice(0, 600)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
