// The DAW around the views: the sidebar panel, Undo and Redo, Save and Open (.json, .mid), Bounce to a version and back, the phone drawer.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/files.mjs (env in setup.mjs).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url";
import { ROOT, WEB, OUT, JAR, JAVA, EDGE } from "./setup.mjs";
const { makeProfile, closeBrowser } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jr-dawnext-"));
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
  const { textToSong } = await import(pathToFileURL(path.join(ROOT, "web/daw/midi.js")).href);
  const project = JSON.stringify({ format: "jriter-daw", version: 11, bpm: 128, bars: 1,
    tracks: [{ name: "Keys", instrument: "piano", key: 60, notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 64, start: 1, length: 1, velocity: 100 }], steps: Array(16).fill(null), volume: 0.8 }],
    patterns: [{ name: "One", tracks: [{ notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 64, start: 1, length: 1, velocity: 100 }], steps: Array(16).fill(null) }] }] });
  const go = async (hash, theme, w, h, mobile, seed = true) => {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" }); await sleep(1500);
    await js(`localStorage.setItem("jriter.theme", ${JSON.stringify(theme)}); ${seed ? `localStorage.setItem("jriter-daw:song:${songId}", ${JSON.stringify(project)});` : ""} true`);
    await send("Page.navigate", { url: "about:blank" }); await sleep(200);
    await send("Page.navigate", { url: SITE + "/" + hash });
    for (let i = 0; i < 40; i++) { if (await js(`!!document.querySelector("[data-daw=play]")`)) break; await sleep(250); }
    await sleep(1200);
  };
  const shot = async (name) => { const { data } = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(data, "base64")); };
  const overlaps = (sel) => js(`(() => { const bs = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height; });
    const hits = []; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { if (bs[i].contains(bs[j]) || bs[j].contains(bs[i])) continue; const a = bs[i].getBoundingClientRect(), b = bs[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((bs[i].ariaLabel||bs[i].textContent.trim()).slice(0,20) + " x " + (bs[j].ariaLabel||bs[j].textContent.trim()).slice(0,20)); } return hits; })()`);
  const stored = async () => JSON.parse(await js(`localStorage.getItem("jriter-daw:song:${songId}")`));
  const q = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.click(); true`);
  const byText = (t) => js(`(() => { const b = [...document.querySelectorAll("button, [role=menuitem]")].filter(b => b.textContent.trim().startsWith(${JSON.stringify(t)})).at(-1); if (b) b.click(); return !!b; })()`);
  const key = async (k, code, vk, modifiers = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }); await sleep(800); };
  const setBpm = (v) => js(`(() => { const i = document.querySelector("[data-daw=bpm]"); i.value = "${v}"; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); i.blur(); return true; })()`);
  const versions = async () => (await (await fetch(SITE + `/api/songs/${songId}/versions`, { headers: { cookie } })).json()).versions || [];

  // ---- wide, dark: the sidebar shows the DAW ------------------------------------------------
  await go(`#/daw/${songId}?v=song`, "dark", 1400, 900, false);
  ok("sidebar shows the DAW panel on #/daw", await js(`!!document.querySelector(".rail [data-daw=rail]")`));
  ok("the sidebar's panel has the sounds", await js(`!!document.querySelector(".rail [data-daw=rail] [data-daw=browser]")`));
  ok("the sidebar's panel has From the song", await js(`!!document.querySelector(".rail [data-daw=fromsong]")`));
  ok("the sidebar's DAW place goes to #/daw and is lit", await js(`(() => { const a = [...document.querySelectorAll(".rail a.place")].find(a => a.textContent.trim() === "DAW"); return !!a && a.getAttribute("href") === "#/daw" && a.classList.contains("on"); })()`));
  ok("Undo starts greyed out", await js(`document.querySelector("[data-daw=undo]").disabled === true`));
  ok("no overlapping buttons in the transport (1400)", !(await overlaps(".transport button")).length, (await overlaps(".transport button")).join());
  ok("no overlapping buttons in the sidebar panel", !(await overlaps(".rail [data-daw=rail] button")).length, (await overlaps(".rail [data-daw=rail] button")).join());
  await shot("wide-dark");

  // ---- undo and redo -------------------------------------------------------------------------
  await setBpm(140); await sleep(800);
  ok("an edit saves (BPM 140)", (await stored()).bpm === 140, String((await stored()).bpm));
  ok("Undo is lit after an edit", await js(`document.querySelector("[data-daw=undo]").disabled === false`));
  await js(`document.body.focus(); true`);
  await key("z", "KeyZ", 90, 2);
  ok("Ctrl+Z undoes it (BPM 128)", (await stored()).bpm === 128, String((await stored()).bpm));
  ok("the transport shows 128 again", await js(`document.querySelector("[data-daw=bpm]").value === "128"`));
  await key("y", "KeyY", 89, 2);
  ok("Ctrl+Y redoes it (BPM 140)", (await stored()).bpm === 140, String((await stored()).bpm));
  await q("[data-daw=undo]"); await sleep(800);
  ok("the Undo button undoes too", (await stored()).bpm === 128);
  await q("[data-daw=redo]"); await sleep(800);
  ok("the Redo button redoes too", (await stored()).bpm === 140);

  // ---- New: an empty project; on one that is already empty it only says so ----------------------
  ok("the transport has a New button", await js(`!!document.querySelector("[data-daw=new]")`));
  await q("[data-daw=new]"); await sleep(900);
  const gotToast = await js(`document.body.textContent.includes("New empty project") || document.body.textContent.includes("already empty")`);
  ok("New answers with a toast", gotToast);
  if (await js(`document.body.textContent.includes("New empty project")`)) {
    ok("New starts empty (BPM 120) and keeps the old one", (await stored()).bpm === 120 && await js(`Object.keys(localStorage).some((k) => k.startsWith("jriter-daw:kept:"))`));
    await byText("Undo"); await sleep(900);
    ok("the toast's Undo brings the old project back (BPM 140) and drops the kept copy", (await stored()).bpm === 140 && await js(`!Object.keys(localStorage).some((k) => k.startsWith("jriter-daw:kept:"))`));
  } else ok("New on an empty project keeps it", (await stored()).bpm === 140);

  // ---- files ---------------------------------------------------------------------------------
  const dl = path.join(OUT, "dl"); fs.mkdirSync(dl, { recursive: true });
  for (const f of fs.readdirSync(dl)) fs.rmSync(path.join(dl, f));
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dl }, false);
  await q("[data-daw=more]"); await sleep(500);
  ok("More opens a menu with Save as .json", await byText("Save as .json"));
  let saved = null; for (let i = 0; i < 20 && !saved; i++) { await sleep(300); if (fs.existsSync(path.join(dl, "song.json"))) saved = fs.readFileSync(path.join(dl, "song.json"), "utf8"); }
  let back = null; try { back = textToSong(saved); } catch {}
  ok("Save as .json downloads a project textToSong reads", !!back && back.bpm === 140, back ? String(back.bpm) : "no file");
  await q("[data-daw=more]"); await sleep(500);
  ok("More has Save as .mid", await byText("Save as .mid"));
  let mid = null; for (let i = 0; i < 20 && !mid; i++) { await sleep(300); if (fs.existsSync(path.join(dl, "song.mid"))) mid = fs.readFileSync(path.join(dl, "song.mid")); }
  ok("Save as .mid downloads a MIDI file", !!mid && mid.subarray(0, 4).toString() === "MThd");
  const other = path.join(OUT, "other.json"); const o = JSON.parse(project); o.bpm = 99; fs.writeFileSync(other, JSON.stringify(o));
  const { root } = await send("DOM.getDocument", {});
  const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "[data-daw=file]" });
  await send("DOM.setFileInputFiles", { nodeId, files: [other] }); await sleep(1200);
  ok("Open a song file opens it (BPM 99)", (await stored()).bpm === 99, String((await stored()).bpm));
  await js(`document.body.focus(); true`);
  await key("z", "KeyZ", 90, 2);
  ok("Ctrl+Z after Open brings yours back (BPM 140)", (await stored()).bpm === 140, String((await stored()).bpm));

  // ---- bounce --------------------------------------------------------------------------------
  const had = (await versions()).length;
  await q("[data-daw=bounce]");
  let vs = []; for (let i = 0; i < 60; i++) { await sleep(500); vs = await versions(); if (vs.length > had) break; }
  const v = vs.find((x) => x.has_daw);
  ok("Bounce makes a version of the song with its project kept", vs.length > had && !!v, JSON.stringify(vs.map((x) => [x.n, x.has_daw])));
  if (v) {
    // The bounced audio is the song, not silence: read the WAV the version keeps.
    const wav = Buffer.from(await (await fetch(SITE + `/api/versions/${v.id}/audio`, { headers: { cookie } })).arrayBuffer());
    let at = 12, rms = 0, secs = 0;
    while (wav.length >= 12 && wav.toString("ascii", 0, 4) === "RIFF" && at + 8 <= wav.length) {
      const id = wav.toString("ascii", at, at + 4), size = wav.readUInt32LE(at + 4);
      if (id === "data") {
        const ch = wav.readUInt16LE(22), rate = wav.readUInt32LE(24), end = Math.min(wav.length, at + 8 + size);
        let sum = 0, n = 0; for (let i = at + 8; i + 1 < end; i += 2) { const s = wav.readInt16LE(i) / 32768; sum += s * s; n++; }
        rms = Math.sqrt(sum / Math.max(1, n)); secs = n / ch / rate; break;
      }
      at += 8 + size + (size & 1);
    }
    ok("Bounce gives non-silent audio as long as the song", rms > 0.001 && secs > 1, `rms ${rms.toFixed(4)}, ${secs.toFixed(2)} s`);
  }
  let chip = false; for (let i = 0; i < 20 && !chip; i++) { await sleep(300); chip = await js(`!!document.querySelector(".rail [data-daw=bounce-chip]")`); }
  ok("the bounce shows as a chip in the sidebar", chip);
  if (v) {
    const dj = await (await fetch(SITE + `/api/versions/${v.id}/daw`, { headers: { cookie } })).json();
    ok("the kept project is the one bounced (BPM 140)", textToSong(dj.text).bpm === 140);
    await setBpm(77); await sleep(900);
    await q(".rail [data-daw=bounce-chip]"); await sleep(1500);
    ok("a Bounces chip opens that project (BPM 140)", (await stored()).bpm === 140, String((await stored()).bpm));
    await setBpm(66); await sleep(900);
    await go(`#/daw/${songId}?version=${v.id}`, "light", 1400, 900, false, false);
    await sleep(1500);
    ok("#/daw/ID?version=VID opens the bounce's project", (await stored()).bpm === 140, String((await stored()).bpm));
    await shot("wide-light");
    ok("no overlapping buttons in the transport (light)", !(await overlaps(".transport button")).length);
  }

  // ---- leaving the DAW, the New menu ----------------------------------------------------------
  await js(`location.hash = "#/library"; true`); await sleep(1500);
  ok("on the library the sidebar's lists are back", await js(`!document.querySelector(".rail [data-daw=rail]") && /Most visited/.test(document.querySelector(".rail").textContent)`));
  await js(`[...document.querySelectorAll('button[aria-label="New"]')].find(b => !b.closest(".rail")).click(); true`); await sleep(500);
  await byText("Open the DAW"); await sleep(1500);
  ok("New > Open the DAW opens #/daw", await js(`location.hash.startsWith("#/daw")`), await js(`location.hash`));
  ok("the loose project's panel has no From the song", await js(`!!document.querySelector(".rail [data-daw=rail]") && !document.querySelector(".rail [data-daw=fromsong]")`));

  // ---- phone -----------------------------------------------------------------------------------
  await go(`#/daw/${songId}?v=song`, "dark", 390, 844, true, false);
  ok("no overlapping buttons in the transport (390)", !(await overlaps(".transport button")).length, (await overlaps(".transport button")).join());
  ok("the transport fits the phone", await js(`document.querySelector(".transport").scrollWidth <= document.querySelector(".transport").clientWidth + 1`));
  await shot("phone-dark");
  await js(`document.querySelector('button[aria-label="Sidebar"]')?.click(); true`); await sleep(1200);
  ok("phone drawer shows the DAW panel", await js(`!!document.querySelector("[data-daw=rail] [data-daw=browser]")`));
  await shot("phone-drawer");
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 400));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  try { jar.kill(); spawn("taskkill", ["/F", "/T", "/PID", String(jar.pid)], { stdio: "ignore" }); } catch {}
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
