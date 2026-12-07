// The Chords and the Script dialogs on the Roll in #/daw (old ?v=chords, ?v=script links open them): chips, the
// three parts, the progression, To MIDI, Run, Undo; a new empty project opens on the Roll with the Chords open.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/chords.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
const { makeProfile, closeBrowser } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dawchords-"));
const port = 7950 + Math.floor(Math.random() * 40), SITE = "http://127.0.0.1:" + port;
const jar = spawn(JAVA, ["-jar", JAR], { stdio: "ignore", env: { ...process.env, JRITER_DATA: path.join(tmp, "data"), JRITER_WEB: WEB, JRITER_PORT: String(port), JRITER_FOYER: "", JRITER_HOME: ROOT } });
const results = [], errors = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
let edge, profile;
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(SITE + "/api/health")).ok) break; } catch {} await sleep(500); }
  const post = (u, body, h = {}) => fetch(SITE + u, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
  await post("/api/auth/setup", { code: "x", password: "pw" });
  const code = fs.readFileSync(path.join(tmp, "data", "setup-code.txt"), "utf8").trim();
  const made = await post("/api/auth/setup", { code, password: "pw" });
  const cookie = made.headers.get("set-cookie").split(";")[0];
  const sj = await (await post("/api/songs", { title: "Check song" }, { cookie })).json();
  const songId = sj.song?.id ?? sj.id;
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
  const eq = cookie.indexOf("=");
  await send("Network.setCookie", { name: cookie.slice(0, eq), value: cookie.slice(eq + 1), url: SITE });
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 128, bars: 2, tracks: [{ name: "A", instrument: "piano", notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 64, start: 1, length: 1, velocity: 100 }], steps: [], volume: 0.8 }], patterns: [{ name: "P", tracks: [{ notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 64, start: 1, length: 1, velocity: 100 }] }] }] });
  const KEY = `jriter-daw:song:${songId}`;
  let first = true;
  const go = async (hash, theme, w, h, mobile) => {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" }); await sleep(1500);
    await js(`localStorage.setItem("jriter.theme", ${JSON.stringify(theme)}); if (${first}) localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(project)}); true`);
    first = false;
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" + hash });
    for (let i = 0; i < 40; i++) { if (await js(`!!document.querySelector("[data-daw=play]")`)) break; await sleep(250); }
    await sleep(900);
  };
  const shot = async (name) => { const { data } = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(data, "base64")); };
  const overlaps = (sel) => js(`(() => { const bs = [...document.querySelectorAll(${JSON.stringify(sel)} + " button")].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    const hits = []; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { if (bs[i].contains(bs[j]) || bs[j].contains(bs[i])) continue; const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((bs[i].ariaLabel||bs[i].textContent.trim()).slice(0,20) + " x " + (bs[j].ariaLabel||bs[j].textContent.trim()).slice(0,20)); } return hits; })()`);
  const tn0 = (s) => s.patterns[s.pattern || 0].tracks[0].notes.map((n) => n.pitch).join(",");
  const stored = async () => JSON.parse(await js(`localStorage.getItem(${JSON.stringify(KEY)})`));
  const click = async (sel) => { await js(`document.querySelector(${JSON.stringify(sel)}).click(); true`); await sleep(500); };
  const clickText = async (scope, text, nth = 0) => { await js(`[...document.querySelectorAll(${JSON.stringify(scope)})].filter(b => b.textContent.trim() === ${JSON.stringify(text)})[${nth}].click(); true`); await sleep(500); };
  const setVal = async (sel, v) => { await js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`); await sleep(500); };
  const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
  const undo = async () => { await js(`[...document.querySelectorAll("button")].filter(b => b.textContent.trim() === "Undo").pop().click(); true`); await sleep(600); };
  const symbols = () => js(`[...document.querySelectorAll("[data-daw=chord] b")].map(b => b.textContent)`);

  for (const [theme, w, h, mobile] of [["dark", 1400, 900, false], ["light", 1400, 900, false], ["dark", 390, 844, true], ["light", 390, 844, true]]) {
    for (const [v, sel, label] of [["chords", "[role=dialog] .chords", "Chords"], ["script", "[role=dialog] .script", "Script"]]) {
      await go(`#/daw/${songId}?v=${v}`, theme, w, h, mobile);
      const tag = `${v}-${theme}-${w}`;
      await sleep(500);
      ok(`${tag}: view shown`, await js(`!!document.querySelector(${JSON.stringify(sel)})`));
      ok(`${tag}: ?v=${v} opens the Roll under the dialog`, await js(`location.hash.endsWith("v=roll") && !!document.querySelector("[data-daw=roll]")`), await js(`location.hash`));
      ok(`${tag}: no ${label} tab`, !(await js(`[...document.querySelectorAll("nav.views button, nav.views [role=radio]")].some(b => b.textContent.trim() === ${JSON.stringify(label)})`)));
      ok(`${tag}: not the classic fallback`, !(await js(`document.body.textContent.includes("still in the classic DAW")`)));
      const ov = await overlaps(sel); ok(`${tag}: no overlapping buttons`, !ov.length, ov.join("; "));
      ok(`${tag}: page fits the width`, await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
      await shot(tag);
    }
  }

  // ---- a new empty project: the Roll, with the Chords open
  const sj2 = await (await post("/api/songs", { title: "Empty song" }, { cookie })).json();
  const emptyId = sj2.song?.id ?? sj2.id;
  for (const [w, h, mobile] of [[1400, 900, false], [390, 844, true]]) {
    await go(`#/daw/${emptyId}`, "dark", w, h, mobile);
    await sleep(500);
    ok(`empty-${w}: opens on the Roll`, await js(`!!document.querySelector("[data-daw-view=roll] [data-daw=roll]")`));
    ok(`empty-${w}: with the Chords dialog open`, await js(`!!document.querySelector("[role=dialog] .chords")`));
    const ov = await overlaps("[role=dialog] .chords"); ok(`empty-${w}: no overlapping buttons in the chord editor`, !ov.length, ov.join("; "));
    ok(`empty-${w}: page fits the width`, await js(`document.documentElement.scrollWidth <= innerWidth + 1`));
    ok(`empty-${w}: To MIDI is on screen`, await js(`(() => { const r = document.querySelector("[data-daw=tomidi]").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`));
    await shot(`empty-${w}`);
  }
  // On a phone, To MIDI from there shows the new notes on the Roll (it scrolls inside its canvas).
  {
    await go(`#/daw/${emptyId}`, "dark", 390, 844, true);
    await sleep(500);
    await click("[data-daw=tomidi]");
    await sleep(600);
    const st = JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${emptyId}")`));
    const ps = st.patterns[st.pattern || 0].tracks.flatMap((t) => (t.notes || []).map((n) => n.pitch));
    const rows = await js(`document.querySelector("[data-daw=roll-canvas]")?.dataset.rows || ""`);
    const [top, bottom] = rows.split("-").map(Number);
    ok("phone: To MIDI shows the new notes on the Roll", ps.length > 0 && Math.max(...ps) <= top && Math.min(...ps) >= bottom, `rows ${rows}, notes ${Math.min(...ps)}-${Math.max(...ps)}`);
    await shot("phone-tomidi");
    await undo();
  }
  // A project with notes does not open the Chords by itself.
  await go(`#/daw/${songId}`, "dark", 390, 844, true);
  ok("a phone opens a project with notes on the Roll, no dialog", await js(`!!document.querySelector("[data-daw-view=roll]") && !document.querySelector("[role=dialog]")`));

  // ---- chords, desktop
  const part = async (label) => { await js(`[...document.querySelectorAll("[data-daw=chordpanel] [role=radio]")].find(b => b.textContent.trim() === ${JSON.stringify(label)}).click(); true`); await sleep(400); };
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  ok("chords: no dialog before the icon", !(await js(`!!document.querySelector("[role=dialog]")`)));
  await click("[data-daw=openchords]");
  ok("chords: the Roll's icon opens them in a dialog", await js(`!!document.querySelector("[role=dialog] .chords")`));
  ok("chords: focus starts on Hear it, not the chord field (no phone keyboard)", await js(`document.activeElement?.dataset?.daw === "hear"`));
  ok("chords: one part at a time, Chord first", await js(`!!document.querySelector("[data-daw=root]") && !document.querySelector('[aria-label="Beats up"]') && !document.querySelector("[data-daw=progtext]")`));
  let syms = await symbols();
  ok("chords: the default progression shows", syms.join(" ") === "Cmaj9 Am9 Dm9 G13", syms.join(" "));
  ok("chords: keyboard canvas is drawn", await js(`document.querySelector(".chords canvas").width > 100`));
  await clickText(".chords [data-daw=root]", "D");
  syms = await symbols(); ok("chords: a Root chip rewrites the symbol", syms[0] === "Dmaj9", syms.join(" "));
  await setVal("[data-daw=symbol]", "Cxyz");
  ok("chords: a bad symbol shows an error", (await text("[data-daw=chorderr]")).length > 0, await text("[data-daw=chorderr]"));
  await setVal("[data-daw=symbol]", "C7#9b13/E");
  syms = await symbols(); ok("chords: a typed symbol is kept", syms[0] === "C7#9b13/E" && !(await text("[data-daw=chorderr]")), syms[0]);
  await part("Voicing");
  ok("chords: Voicing shows the steppers and hides the Root chips", await js(`!!document.querySelector('[aria-label="Beats up"]') && !document.querySelector("[data-daw=root]")`));
  const b0 = await text("[data-daw=beats]");
  await click('[aria-label="Beats up"]');
  ok("chords: Beats + changes the card", (await text("[data-daw=beats]")) !== b0, b0 + " -> " + (await text("[data-daw=beats]")));
  await part("Progression");
  ok("chords: Progression shows the text field", await js(`!!document.querySelector("[data-daw=progtext]")`));
  await setVal("[data-daw=progtext]", "C F G Am");
  syms = await symbols(); ok("chords: the progression text rewrites the strip", syms.join(" ") === "C F G Am", syms.join(" "));
  // pick the last chord, delete, undo
  await js(`document.querySelectorAll("[data-daw=chord]")[3].click(); true`); await sleep(300);
  await click("[data-daw=delchord]");
  syms = await symbols(); ok("chords: delete removes the chord", syms.join(" ") === "C F G", syms.join(" "));
  await undo(); syms = await symbols(); ok("chords: Undo brings it back", syms.join(" ") === "C F G Am", syms.join(" "));
  await click('[aria-label="Move chord earlier"]');
  syms = await symbols(); ok("chords: move earlier", syms.join(" ") === "C G F Am", syms.join(" "));
  await shot("chords-edited");
  // To MIDI
  const before = (await stored()).tracks.length;
  await click("[data-daw=tomidi]");
  await sleep(600);
  const s = await stored();
  ok("chords: To MIDI shows the Roll", await js(`location.hash.includes("v=roll") && !!document.querySelector("[data-daw=roll]")`), await js(`location.hash`));
  ok("chords: To MIDI closes the dialog", !(await js(`!!document.querySelector("[role=dialog]")`)));
  const ci = s.tracks.findIndex((t) => t.name === "Chords"), ct = ci >= 0 ? { notes: s.patterns[s.pattern || 0].tracks[ci].notes } : null;
  ok("chords: To MIDI writes a Chords track with notes", s.tracks.length === before + 1 && ct && ct.notes.length > 8, ct ? String(ct.notes.length) : "no track");
  await undo();
  ok("chords: Undo takes the track away", (await stored()).tracks.length === before);

  // ---- scripts, desktop
  await go(`#/daw/${songId}?v=roll`, "dark", 1400, 900, false);
  ok("script: no dialog before the icon", !(await js(`!!document.querySelector("[role=dialog]")`)));
  await click("[data-daw=openscript]");
  await sleep(500);
  ok("script: the Roll's icon opens it in a dialog", await js(`!!document.querySelector("[role=dialog] .script")`));
  ok("script: focus starts on Run, not the name field (no phone keyboard)", await js(`document.activeElement?.dataset?.daw === "runscript"`));
  ok("script: its code box shows", (await js(`document.querySelector("[data-daw=scriptcode]").value.length`)) > 10);
  const notesOf = async () => (await stored()).patterns[(await stored()).pattern || 0].tracks[0].notes.map((n) => n.pitch).join(",");
  const n0 = tn0(await stored());
  await setVal("[data-daw=scriptcode]", "# up\neach note:\n  pitch += 12\n");
  ok("script: no error for a good script", !(await text("[data-daw=scripterr]")), await text("[data-daw=scripterr]"));
  await click("[data-daw=runscript]");
  const n1 = tn0(await stored());
  ok("script: Run changes the track's notes", n1 === "72,76", n0 + " -> " + n1);
  await undo();
  ok("script: Undo restores", tn0(await stored()) === n0);
  await setVal("[data-daw=scriptcode]", "each note:\n  pitch += += 3\n");
  ok("script: a broken script shows its error", (await text("[data-daw=scripterr]")).length > 0, await text("[data-daw=scripterr]"));
  await click("[data-daw=runscript]");
  ok("script: a broken script leaves the notes alone", tn0(await stored()) === n0);
  const cnt0 = (await stored()).scripts.length;
  await click("[data-daw=newscript]");
  ok("script: New adds one", (await stored()).scripts.length === cnt0 + 1);
  await click("[data-daw=delscript]");
  ok("script: Delete removes it", (await stored()).scripts.length === cnt0);
  await undo();
  ok("script: Undo brings it back", (await stored()).scripts.length === cnt0 + 1);
  await shot("script-edited");
  await js(`document.querySelector("[role=dialog]").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true`);
  await sleep(500);
  ok("script: Escape closes the dialog", !(await js(`!!document.querySelector("[role=dialog]")`)));
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } catch {}
  console.log(results.join("\n"));
  console.log(results.filter((r) => r.startsWith("PASS")).length + "/" + results.length);
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}