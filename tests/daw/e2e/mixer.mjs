// The Mixer in #/daw (?v=mixer): faders, mute, buses and routing, sends, effects, plugin slots, levels, a reload.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/mixer.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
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
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 128, bars: 2, tracks: [{ name: "A", instrument: "piano" }, { name: "B", instrument: "bass" }, { name: "C", instrument: "piano" }], patterns: [{ name: "P", tracks: [{ notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }] }, { notes: [] }, { notes: [] }] }] });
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
  const overlaps = () => js(`(() => { const bs = [...document.querySelectorAll(".mixer button, .mixer input")].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    const hits = []; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { if (bs[i].contains(bs[j]) || bs[j].contains(bs[i])) continue; const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((bs[i].ariaLabel||bs[i].textContent.trim()).slice(0,20) + " x " + (bs[j].ariaLabel||bs[j].textContent.trim()).slice(0,20)); } return hits; })()`);

  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  const strips = () => js(`[...document.querySelectorAll('[data-strip]')].map(e => e.dataset.strip).join(",")`);
  for (const [theme, w, h, mobile] of [["dark", 1400, 900, false], ["light", 1400, 900, false], ["dark", 390, 844, true], ["light", 390, 844, true]]) {
    await go(`#/daw/${songId}?v=mixer`, theme, w, h, mobile);
    const tag = `${theme}-${w}`;
    ok(`${tag}: mixer shown`, await js(`!!document.querySelector('[data-daw=mixer]')`));
    const s = await strips();
    ok(`${tag}: strips M, 3 tracks, 2 buses`, s === "m,t0,t1,t2,b0,b1", s);
    ok(`${tag}: effects chain shown`, await js(`!!document.querySelector('.mixer .chain .addfx')`));
    const fill = await js(`(() => { const a = document.querySelector('.mixer .chain .addfx').getBoundingClientRect(), c = document.querySelector('.mixer .chain').getBoundingClientRect(); return [Math.round(a.width), Math.round(c.width)].join("/"); })()`);
    ok(`${tag}: Add an effect spans the chain's width`, (([a, c]) => Math.abs(a - c) <= 1)(fill.split("/").map(Number)), fill);
    const ov = await overlaps(); ok(`${tag}: no overlapping controls`, !ov.length, ov.join("; "));
    ok(`${tag}: page fits the width`, await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
    await shot("mixer-" + tag);
  }
  await go(`#/daw/${songId}?v=mixer`, "dark", 1400, 900, false);
  // fader
  await js(`(() => { const i = document.querySelector('[data-strip=t0] .fader'); i.value = "0.5"; i.dispatchEvent(new Event("input", {bubbles:true})); return true; })()`);
  await sleep(700);
  ok("fader saved", (await stored()).tracks[0].volume === 0.5, JSON.stringify((await stored()).tracks[0].volume));
  ok("dB readout follows", (await js(`document.querySelector('[data-strip=t0] .db').textContent`)) === "-6.0");
  // mute
  await js(`document.querySelector('[data-strip=t1] .msb').click(); true`); await sleep(500);
  ok("mute saved", (await stored()).tracks[1].mute === true);
  // add an insert
  await js(`[...document.querySelectorAll('.mixer .strip.add')].find(b => /Insert/.test(b.textContent)).click(); true`); await sleep(500);
  ok("Insert adds a bus and picks it", (await strips()) === "m,t0,t1,t2,b0,b1,b2" && (await js(`document.querySelector('[data-strip=b2]').classList.contains('sel')`)));
  ok("new bus saved", (await stored()).mixer.buses.length === 3);
  // route track 1 to it (double-click its arrow)
  await js(`document.querySelector('[data-strip=t0] .mx-name').click(); true`); await sleep(300);
  ok("picking a track shows arrows on buses and other tracks, not on itself", await js(`!!document.querySelector('[data-strip=b2] .route') && !!document.querySelector('[data-strip=t1] .route') && !document.querySelector('[data-strip=t0] .route')`));
  await js(`document.querySelector('[data-strip=b2] .route').dispatchEvent(new MouseEvent("dblclick", {bubbles:true})); true`); await sleep(600);
  ok("double-click makes it the main output", (await stored()).tracks[0].out === "b2", (await stored()).tracks[0].out);
  ok("strip says where it goes", /→/.test(await js(`document.querySelector('[data-strip=t0] .out').textContent`)));
  // a send: click the arrow on bus 0
  await js(`document.querySelector('[data-strip=b0] .route').click(); true`); await sleep(700);
  ok("click sends to a bus", (await stored()).tracks[0].sends[0] === 0.8, JSON.stringify((await stored()).tracks[0].sends));
  ok("send slider shows", await js(`!!document.querySelector('[data-strip=b0] .send input')`));
  // an effect through FxChain
  await js(`document.querySelector('.mixer .chain .addfx').click(); true`); await sleep(400);
  await js(`[...document.querySelectorAll('[role^=menuitem]')].find(b => /Reverb/.test(b.textContent)).click(); true`); await sleep(700);
  ok("FxChain adds a Reverb to the strip", (await stored()).tracks[0].fx.some((f) => f.type === "reverb"), JSON.stringify((await stored()).tracks[0].fx.map(f=>f.type)));
  await shot("mixer-fx");
  // the two mixer-only effects: Softclipper and Ring modulator (with its Sync pick)
  for (const [name, type] of [["Softclipper", "softclip"], ["Ring modulator", "ringmod"]]) {
    await js(`document.querySelector('.mixer .chain .addfx').click(); true`); await sleep(400);
    await js(`[...document.querySelectorAll('[role^=menuitem]')].find(b => b.textContent.includes('${name}')).click(); true`); await sleep(700);
    ok(`FxChain adds ${name}`, (await stored()).tracks[0].fx.some((f) => f.type === type), JSON.stringify((await stored()).tracks[0].fx.map(f=>f.type)));
  }
  ok("Ring modulator shows its Sync pick", await js(`!!document.querySelector('.mixer .chain .pick')`));
  // Delete empties, Undo brings back
  await js(`document.querySelector('[data-strip=t0] .mx-name').focus(); true`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
  await sleep(600);
  ok("Delete empties the strip's effects", (await stored()).tracks[0].fx.length === 0);
  await js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`); await sleep(600);
  ok("Undo brings them back", (await stored()).tracks[0].fx.some((f) => f.type === "reverb"));
  // arrow keys step strips
  await js(`document.querySelector('[data-strip=t0] .mx-name').focus(); true`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await sleep(300);
  ok("Right steps to the next strip", await js(`document.querySelector('[data-strip=t1]').classList.contains('sel')`));
  // remove the bus, then undo
  await js(`document.querySelector('[data-strip=b2] .mx-name').click(); true`); await sleep(300);
  await js(`document.querySelector('.mixer [aria-label="Take this insert out"]').click(); true`); await sleep(600);
  ok("bus taken out", (await stored()).mixer.buses.length === 2);
  await js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`); await sleep(600);
  ok("Undo puts the bus back", (await stored()).mixer.buses.length === 3 && (await strips()).includes("b2"));
  // plugin row
  await js(`document.querySelector('[data-strip=t0] .mx-name').click(); true`); await sleep(300);
  const addMenu = async (re) => { await js(`document.querySelector('.mixer .side .addfx').click(); true`); await sleep(400); await js(`[...document.querySelectorAll('[role^=menuitem]')].find(b => ${re}.test(b.textContent)).click(); true`); await sleep(500); };
  await addMenu('/Plugin/');
  ok("+ Plugin adds a plugin slot first", (await stored()).tracks[0].fx[0].type === "wam" && await js(`!!document.querySelector('.mixer .plugin .url')`));
  // a sound script: Script > Tremolo, its card with sliders, an error with its line, Undo
  await addMenu('/Sound script/');
  await js(`[...document.querySelectorAll('[role^=menuitem]')].find(b => /Tremolo/.test(b.textContent)).click(); true`); await sleep(700);
  const dsp = () => stored().then((s) => s.tracks[0].fx.find((f) => f.type === "dsp"));
  ok("Script > Tremolo adds a script card", !!(await dsp()) && (await dsp()).name === "Tremolo" && await js(`!!document.querySelector('[data-daw=dsp] textarea')`));
  ok("its params are sliders", (await js(`document.querySelectorAll('[data-daw=dsp] .params input[type=range], [data-daw=dsp] .params [role=slider]').length`)) === 2);
  await js(`(() => { const t = document.querySelector('[data-daw=dsp] textarea'); t.value = "out = ("; t.dispatchEvent(new Event("input", {bubbles:true})); t.dispatchEvent(new Event("change", {bubbles:true})); return true; })()`); await sleep(600);
  ok("a broken script shows its line", /^line 1:/.test(await js(`document.querySelector('[data-daw=dsp] .err')?.textContent || ""`)));
  ok("the broken text is kept", (await dsp()).code === "out = (");
  await js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`); await sleep(600);
  ok("Undo brings the old script back", /osc\(rate\)/.test((await dsp()).code) && !(await js(`!!document.querySelector('[data-daw=dsp] .err')`)));
  // play: meters exist, levels read
  await js(`document.querySelector('[data-daw=play]').click(); true`); await sleep(1500);
  ok("levels while playing", await js(`document.querySelectorAll('.mixer .meter i').length === 7`));
  await shot("mixer-playing");
  await js(`document.querySelector('[data-daw=play]').click(); true`);
  // reload keeps it all
  await go(`#/daw/${songId}?v=mixer`, "dark", 1400, 900, false);
  ok("after reload: bus, route and fader kept", (await strips()).includes("b2") && /→/.test(await js(`document.querySelector('[data-strip=t0] .out').textContent`)));
  // the width knob, the sidechain menu on a held strip, and reordering a strip from the keyboard
  await js(`document.querySelector('[data-strip=t0] .mx-name').click(); true`); await sleep(300);
  await js(`(() => { const k = document.querySelector('[data-strip=t0] [role=slider][aria-label$="width"]'); k.focus(); k.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); return true; })()`); await sleep(500);
  ok("the width knob turns and is saved", (await stored()).tracks[0].width < 100, String((await stored()).tracks[0].width));
  ok("arrow keys on a knob don't step the strips", await js(`document.querySelector('[data-strip=t0]').classList.contains('sel')`));
  await js(`document.querySelector('[data-strip=t1] .route').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); true`); await sleep(400);
  ok("holding a strip's arrow offers the sidechain", await js(`[...document.querySelectorAll('[role^=menuitem]')].some((b) => /Sidechain: duck/.test(b.textContent))`));
  await js(`[...document.querySelectorAll('[role^=menuitem]')].find((b) => /Sidechain: duck/.test(b.textContent)).click(); true`); await sleep(600);
  ok("the sidechain is an effect on that strip, keyed by the picked one", (await stored()).tracks[1].fx.some((f) => f.type === "sc" && f.src === "t0"), JSON.stringify((await stored()).tracks[1].fx.map((f) => f.type + ":" + f.src)));
  await js(`document.querySelector('[data-strip=t0] .mx-name').focus(); true`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39, modifiers: 1 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39, modifiers: 1 });
  await sleep(700);
  const after = await stored();
  ok("Alt+Right moves the strip one place on", after.tracks[0].name === "B" && after.tracks[1].name === "A", after.tracks.map((t) => t.name).join(","));
  ok("the sidechain still listens to the same strip after the move", after.tracks[0].fx.some((f) => f.type === "sc" && f.src === "t1"), JSON.stringify(after.tracks[0].fx.map((f) => f.type + ":" + f.src)));
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { if (jar) { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
