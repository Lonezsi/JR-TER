// The sidechain effect must not change a track's loudness or channel count while its key is silent (a mono track
// used to come out 3 dB louder: the worklet forced a stereo output). Renders the real mixer (web/daw/mixgraph.js)
// in an OfflineAudioContext in headless Edge, with and without an "sc" effect, and compares levels.
// Part of node tests/daw/e2e.mjs; alone: node tests/daw/e2e/duck.mjs (env in setup.mjs). Needs no jar.
import fs from "node:fs"; import http from "node:http"; import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, EDGE } from "./setup.mjs";
const { makeProfile, closeBrowser, startBrowser, freePort } = await import(pathToFileURL(path.join(ROOT, "tests/daw/profile.mjs")).href);
const results = [], errors = [];
const ok = (name, cond, extra = "") => { results.push((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
const WEB = path.join(ROOT, "web");
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split("?")[0]);
  if (u === "/blank.html") { res.setHeader("content-type", "text/html"); return res.end("<!doctype html><title>duck</title>"); }
  const f = path.normalize(path.join(WEB, u));
  if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader("content-type", TYPES[path.extname(f)] || "application/octet-stream"); res.end(fs.readFileSync(f));
});
let edge, profile;
try {
  const port = await freePort();
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  profile = makeProfile("daw-e2e-");
  let ws; ({ proc: edge, ws } = await startBrowser({ edge: EDGE, profile }));
  let id = 1, session; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.bad(new Error(d.error.message)) : w.ok(d.result); }
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const send = (method, params = {}, s = true) => new Promise((a, b) => { const i = id++; wait.set(i, { ok: a, bad: b }); ws.send(JSON.stringify({ id: i, method, params, ...(s && session ? { sessionId: session } : {}) })); });
  const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const { targetId } = await send("Target.createTarget", { url: "about:blank" }, false);
  ({ sessionId: session } = await send("Target.attachToTarget", { targetId, flatten: true }, false));
  await send("Runtime.enable"); await send("Page.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/blank.html` }); await new Promise((r) => setTimeout(r, 500));
  // One render: track 0 plays `src` (mono or stereo), with or without an sc effect keyed by track 1; track 1 plays `key`.
  // Returns the RMS of each output channel (track 1 itself is faded out, so only track 0 is heard).
  const rms = await js(`(async () => {
    const { createMixer } = await import("/daw/mixgraph.js");
    const { newFx, ensureMix } = await import("/daw/mixer.js");
    const SR = 44100;
    async function run({ stereo, sc, key }) {
      const off = new OfflineAudioContext(2, SR, SR), m = createMixer(off);
      const tr = (name) => ({ name, notes: [] });
      const song = ensureMix({ bpm: 120, pattern: 0, patterns: [{ name: "P", tracks: [] }], tracks: [tr("A"), tr("B")], clips: [], automation: [] });
      if (sc) song.tracks[0].fx = [{ ...newFx("sc"), src: "t1" }];
      song.tracks[1].volume = 0; song.tracks[1].mute = true;
      m.sync(song); await m.ready();
      const osc = (hz) => { const o = off.createOscillator(); o.frequency.value = hz; o.start(); return o; };
      if (stereo) { const mg = off.createChannelMerger(2); osc(220).connect(mg, 0, 0); const q = off.createGain(); q.gain.value = 0.5; osc(330).connect(q); q.connect(mg, 0, 1); mg.connect(m.input(0)); }
      else { const b = off.createBuffer(1, SR, SR); const d = b.getChannelData(0); for (let i = 0; i < SR; i++) d[i] = 0.5 * Math.sin(2 * Math.PI * 220 * i / SR);
        const s = off.createBufferSource(); s.buffer = b; s.connect(m.input(0)); s.start(); }
      if (key) { const g = off.createGain(); g.gain.value = 0.8; osc(100).connect(g); g.connect(m.input(1)); }
      else m.input(1);
      const r = await off.startRendering();
      return [0, 1].map((c) => { const d = r.getChannelData(c).subarray(SR >> 1); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); });
    }
    return { mono: await run({}), monoSc: await run({ sc: true }), st: await run({ stereo: true }), stSc: await run({ stereo: true, sc: true }),
      monoKey: await run({ sc: true, key: true }) };
  })()`);
  const db = (a, b) => 20 * Math.log10(a / b);
  const fmt = (v) => v.map((x) => x.toFixed(4)).join("/");
  ok("a mono track with a quiet-key sidechain keeps its level", Math.abs(db(rms.monoSc[0], rms.mono[0])) < 0.1 && Math.abs(db(rms.monoSc[1], rms.mono[1])) < 0.1, `${fmt(rms.mono)} vs ${fmt(rms.monoSc)}`);
  ok("a stereo track with a quiet-key sidechain keeps its level", Math.abs(db(rms.stSc[0], rms.st[0])) < 0.1 && Math.abs(db(rms.stSc[1], rms.st[1])) < 0.1, `${fmt(rms.st)} vs ${fmt(rms.stSc)}`);
  ok("the stereo track stays stereo", Math.abs(rms.stSc[0] - rms.stSc[1]) < 1e-6 ? false : true, fmt(rms.stSc));
  ok("a loud key ducks a mono track by at least 3 dB", db(rms.monoKey[0], rms.mono[0]) < -3, `${db(rms.monoKey[0], rms.mono[0]).toFixed(1)} dB`);
  ok("no page errors", !errors.length, errors.join(" | ").slice(0, 600));
} catch (e) { results.push("ERROR " + (e.stack || e)); }
finally {
  if (edge) await closeBrowser(edge, profile).catch(() => {});
  server.close();
  console.log(results.join("\n"));
  process.exit(results.length && results.every((r) => r.startsWith("PASS")) ? 0 : 1);
}
