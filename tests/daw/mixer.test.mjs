import test from "node:test";
import assert from "node:assert/strict";
import { moveTrack } from "../../web/daw/pattern.js";
import { moveBus, canRoute, newFx, moveFx, cleanFx, cleanTrackMix, defaultMixer, cleanMixer, ensureMix, trackGain, level, oldMix, oldMixDb, oldDrive, upgradeOldFx, chainKey, MAX_FX, WAM_STATE_MAX, pluginOrigin, addBus, removeBus, wamUrl, loops, MAX_BUSES, FX_TYPES, MASTER_LIMITER } from "../../web/daw/mixer.js";
import { UNITS } from "../../web/daw/rack.js";
import { readFileSync } from "node:fs";
import { songToText, textToSong } from "../../web/daw/midi.js";

const seeded = () => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

test("new effects have their defaults", () => {
  const f = newFx("delay");
  assert.deepEqual([f.type, f.on, f.time, f.feedback, f.mix], ["delay", true, 350, 35, 20]);
  assert.throws(() => newFx("nope"));
});

test("cleanFx keeps a folded effect folded, and only says so when it is", () => {
  const [a, b] = cleanFx([{ type: "comp", fold: true }, { type: "comp", fold: "yes" }]);
  assert.equal(a.fold, true);
  assert.equal("fold" in b, false);
});

test("cleanFx drops unknown types, clamps, and caps the chain", () => {
  const out = cleanFx([{ type: "eq", low: 99 }, { type: "zap" }, null, { type: "comp", on: false, ratio: -3 }]);
  assert.equal(out.length, 2);
  assert.equal(out[0].bands[0].gain, 12);
  assert.equal(out[0].low, undefined);
  assert.equal(out[1].on, false);
  assert.equal(out[1].ratio, 1);
  assert.equal(cleanFx(Array.from({ length: 40 }, () => ({ type: "comp" }))).length, MAX_FX);
  // One EQ a strip: the bands of a second join the first (in series they add up, so it sounds the same).
  const two = cleanFx([{ type: "eq", bands: [{ id: "b1", freq: 100 }] }, { type: "comp" }, { type: "eq", bands: [{ id: "b1", freq: 900 }] }]);
  assert.deepEqual(two.map((f) => f.id), ["eq", "f2"]);
  assert.equal(two[0].bands.length, 2);
  assert.equal(new Set(two[0].bands.map((b) => b.id)).size, 2, "band ids stay apart");
  // Plugins run first; ids are kept, and made up where missing or doubled.
  const order = cleanFx([{ type: "comp", id: "c" }, { type: "wam" }, { type: "drive", id: "c" }]);
  assert.deepEqual(order.map((f) => f.type), ["wam", "comp", "drive"]);
  assert.equal(new Set(order.map((f) => f.id)).size, 3);
  assert.deepEqual(cleanFx("x"), []);
});

test("track mix and mixer fill in defaults", () => {
  assert.deepEqual(cleanTrackMix({}), { pan: 0, width: 100, sends: [0, 0], out: "m", fx: [] });
  assert.equal(cleanTrackMix({ pan: 5, sends: [2, -1] }).pan, 1);
  const m = cleanMixer(null);
  assert.equal(m.buses.length, 2);
  assert.equal(m.buses[0].fx[0].type, "reverb");
  assert.equal(m.buses[1].fx[0].mix, 100);
  assert.equal(cleanMixer({ buses: [{ name: "X", volume: 0.1, fx: [] }] }).buses.length, 2);
});

test("routing: any number of buses, a send per bus, outputs, and never a loop", () => {
  const s = ensureMix({ tracks: [{ name: "kick" }, { name: "snare" }] });
  const drums = addBus(s, "Drums");
  assert.equal(drums, 2);
  assert.equal(s.mixer.buses.length, 3);
  assert.deepEqual(s.tracks[0].sends, [0, 0, 0]);
  s.tracks[0].out = "b2"; s.tracks[1].out = "b2";
  s.mixer.buses[2].out = "b0";                       // drums into the reverb bus: fine
  ensureMix(s);
  assert.equal(s.tracks[0].out, "b2");
  assert.equal(s.mixer.buses[2].out, "b0");
  assert.equal(loops(s.mixer.buses, 0, 2), true);    // reverb back into drums would loop
  s.mixer.buses[0].out = "b2"; ensureMix(s);
  assert.equal(s.mixer.buses[0].out, "m", "a loop goes to the master");
  s.mixer.buses[1].out = "b1"; ensureMix(s);
  assert.equal(s.mixer.buses[1].out, "m", "into itself goes to the master");
  // taking a bus out: what went into it goes to the master, later buses move down
  s.tracks[1].sends = [0, 0.5, 0.9];
  assert.equal(removeBus(s, 0), true);
  assert.equal(s.tracks[0].out, "b1");
  assert.deepEqual(s.tracks[1].sends, [0.5, 0.9]);
  assert.equal(s.mixer.buses[1].out, "m");
  assert.equal(removeBus(s, 0), false, "never fewer than two");
  assert.equal(cleanTrackMix({ out: "b9" }, 3).out, "m", "a bus that is not there is the master");
  for (let i = 0; i < 40; i++) addBus(s);
  assert.equal(s.mixer.buses.length, MAX_BUSES);
});

test("ensureMix fills an old song", () => {
  const s = ensureMix({ tracks: [{ name: "a" }, { name: "b" }] });
  assert.equal(s.tracks[1].pan, 0);
  assert.deepEqual(s.tracks[0].sends, [0, 0]);
  assert.ok(s.mixer.master);
});

test("trackGain: mute and solo", () => {
  assert.equal(trackGain({ volume: 0.5 }, false), 0.5);
  assert.equal(trackGain({ volume: 0.5, mute: true }, false), 0);
  assert.equal(trackGain({ volume: 0.5 }, true), 0);
  assert.equal(trackGain({ volume: 0.5, solo: true }, true), 0.5);
});

test("level: silence is -60, a half-scale peak is about -6 dB", () => {
  assert.equal(level(new Float32Array(64)), -60);
  const s = new Float32Array(64).map((_, i) => 0.5 * Math.sin(i / 3));
  s[10] = 0.5;
  assert.ok(Math.abs(level(s) + 6.02) < 0.1);
});

test("chainKey changes with order and bypass", () => {
  const a = chainKey([{ type: "eq", on: true }, { type: "comp", on: true }]);
  assert.notEqual(a, chainKey([{ type: "comp", on: true }, { type: "eq", on: true }]));
  assert.notEqual(a, chainKey([{ type: "eq", on: false }, { type: "comp", on: true }]));
});

test("the text format keeps the mixer; a version 4 file opens with defaults", () => {
  const song = textToSong(songToText({ bpm: 120, bars: 4, tracks: [{ name: "T", instrument: "piano", notes: [], volume: 0.8, pan: -0.5, sends: [0.2, 0.7], out: "b1", fx: [newFx("eq"), { ...newFx("drive"), amount: 90 }] }] }));
  assert.equal(song.tracks[0].out, "b1");
  song.mixer.master.volume = 0.3; song.mixer.buses[1].name = "Echo";
  const back = textToSong(songToText(song));
  assert.equal(back.tracks[0].pan, -0.5);
  assert.deepEqual(back.tracks[0].sends, [0.2, 0.7]);
  assert.deepEqual(back.tracks[0].fx.map((f) => f.type), ["eq", "drive"]);
  assert.equal(back.tracks[0].fx[1].amount, 90);
  assert.equal(back.mixer.master.volume, 0.3);
  assert.equal(back.mixer.buses[1].name, "Echo");
  const old = textToSong(JSON.stringify({ format: "jriter-daw", version: 4, bpm: 100, bars: 2, tracks: [{ name: "x", instrument: "bass", notes: [] }] }));
  assert.equal(old.tracks[0].pan, 0);
  assert.deepEqual(old.tracks[0].fx, []);
  const noIds = (m) => JSON.parse(JSON.stringify(m, (k, v) => (k === "id" ? undefined : v)));
  assert.deepEqual(noIds(old.mixer), noIds(defaultMixer()));
});

test("moveFx reorders in place, clamps, and ignores a bad index", () => {
  assert.deepEqual(moveFx(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moveFx(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assert.deepEqual(moveFx(["a", "b", "c"], 0, 9), ["b", "c", "a"]);
  assert.deepEqual(moveFx(["a", "b", "c"], 7, 0), ["a", "b", "c"]);
});

test("a plugin effect has an address, a name and a saved state", () => {
  const f = newFx("wam");
  assert.deepEqual([f.type, f.on, f.url, f.name, f.state], ["wam", true, "", "", null]);
});

test("cleanFx keeps https and same-server plugin addresses and drops the rest", () => {
  const out = cleanFx([
    { type: "wam", url: "https://plugins.example/x.js", name: "X", state: { a: 1 } },
    { type: "wam", url: "/daw/vendor/wam/test-gain.js" },
    { type: "wam", url: "http://plugins.example/x.js" },
    { type: "wam", url: "javascript:alert(1)" },
    { type: "wam", url: "//evil.example/x.js" },
    { type: "wam", url: "https://a.example/" + "x".repeat(600) },
  ]);
  assert.deepEqual(out.map((f) => f.url), ["https://plugins.example/x.js", "/daw/vendor/wam/test-gain.js", "", "", "", ""]);
  assert.deepEqual(out[0].state, { a: 1 });
  assert.equal(out[1].state, null);
});

test("a plugin's saved state is dropped when it is too big", () => {
  const [f] = cleanFx([{ type: "wam", url: "/p.js", state: { blob: "x".repeat(WAM_STATE_MAX) } }]);
  assert.equal(f.state, null);
});

test("chainKey changes when a plugin's address does, and pluginOrigin says whose it is", () => {
  const a = [{ type: "wam", on: true, url: "/a.js" }], b = [{ type: "wam", on: true, url: "/b.js" }];
  assert.notEqual(chainKey(a), chainKey(b));
  assert.equal(pluginOrigin("https://plugins.example/x/y.js"), "https://plugins.example");
  assert.equal(pluginOrigin("/a.js"), "");
  assert.equal(pluginOrigin("http://localhost:5173/x.js"), "http://localhost:5173");
  assert.equal(pluginOrigin("http://127.0.0.1:9/x.js"), "http://127.0.0.1:9");
  assert.equal(pluginOrigin("http://evil.example/x.js"), "");
  assert.equal(pluginOrigin("http://localhost.evil.example/x.js"), "");
});

test("a plugin address is https, http on this machine, or a path here", () => {
  for (const ok of ["https://p.example/x.js", "http://localhost:8080/x.js", "http://127.0.0.1/x.js", "/vendor/x.js"])
    assert.equal(wamUrl(ok), ok, ok);
  for (const bad of ["http://p.example/x.js", "http://localhost.evil.example/x.js", "http://localhost", "//p.example/x.js", "javascript:x", "https://a b/x.js"])
    assert.equal(wamUrl(bad), "", bad);
});

test("plugins survive the song text round trip", () => {
  const song = textToSong(songToText({ ...textToSong(JSON.stringify({ format: "jriter-daw", version: 1, bpm: 120, bars: 1, tracks: [{ name: "T", instrument: "piano", notes: [], fx: [{ type: "wam", url: "https://p.example/x.js", name: "X", state: { k: [1, 2] } }] }] })) }));
  const f = song.tracks[0].fx[0];
  assert.deepEqual([f.type, f.url, f.name, f.state], ["wam", "https://p.example/x.js", "X", { k: [1, 2] }]);
});

test("an old 3-band EQ opens as a low shelf, a bell and a high shelf", () => {
  const [f] = cleanFx([{ type: "eq", on: true, low: 6, mid: -4, high: 3 }]);
  assert.deepEqual(f.bands, [
    { id: "b1", type: "lowshelf", freq: 200, gain: 6, q: 0.7, on: true },
    { id: "b2", type: "peaking", freq: 1000, gain: -4, q: 0.8, on: true },
    { id: "b3", type: "highshelf", freq: 5000, gain: 3, q: 0.7, on: true },
  ]);
  assert.equal(f.high, undefined);
});

test("an EQ with bands keeps them (up to 24, clamped); a new EQ has none", () => {
  assert.deepEqual(newFx("eq").bands, []);
  const [f] = cleanFx([{ type: "eq", bands: Array.from({ length: 30 }, () => ({ type: "bogus", gain: 99 })) }]);
  assert.equal(f.bands.length, 24);
  assert.equal(f.bands[0].type, "peaking");
  assert.equal(f.bands[0].gain, 30);
  assert.deepEqual(cleanFx([{ type: "eq", bands: [] }])[0].bands, []);
});

test("chainKey changes when an EQ band is added, retyped or switched off", () => {
  const eq = (bands) => chainKey([{ type: "eq", on: true, bands }]);
  const b = { id: "a", type: "peaking", on: true };
  assert.notEqual(eq([b]), eq([]));
  assert.notEqual(eq([b]), eq([{ ...b, type: "lowshelf" }]));
  assert.notEqual(eq([b]), eq([{ ...b, on: false }]));
  assert.equal(eq([b]), eq([{ ...b, freq: 99, gain: 3 }]));
});

test("EQ bands survive saving and opening a song", () => {
  const eq = { ...newFx("eq"), bands: [{ id: "z", type: "notch", freq: 440, gain: 0, q: 5, on: false }] };
  const song = textToSong(songToText({ bpm: 120, bars: 4, tracks: [{ name: "T", instrument: "piano", notes: [], fx: [eq] }] }));
  assert.deepEqual(song.tracks[0].fx[0].bands, eq.bands);
});

test("a Limiter has rack.js's defaults, is clamped, and survives saving", () => {
  const f = newFx("limiter");
  const want = Object.fromEntries(UNITS.limiter.knobs.map((k) => [k.key, k.value]));
  assert.deepEqual({ threshold: f.threshold, ceiling: f.ceiling, attack: f.attack, release: f.release }, want);
  assert.deepEqual(want, { threshold: -6, ceiling: -0.3, attack: 5, release: 120 });
  const [c] = cleanFx([{ type: "limiter", threshold: 5, ceiling: -99, attack: 500, release: 1 }]);
  assert.deepEqual({ threshold: c.threshold, ceiling: c.ceiling, attack: c.attack, release: c.release }, { threshold: 0, ceiling: -30, attack: 100, release: 10 });
  const song = textToSong(songToText({ bpm: 120, bars: 4, tracks: [{ name: "T", instrument: "piano", notes: [], fx: [{ ...f, ceiling: -3 }] }] }));
  assert.equal(song.tracks[0].fx[0].type, "limiter");
  assert.equal(song.tracks[0].fx[0].ceiling, -3);
  assert.ok(FX_TYPES.includes("limiter"));
});

test("the master limiter is a card in the master's effects, and mixgraph.js has no limiter of its own", () => {
  assert.deepEqual([MASTER_LIMITER.threshold, MASTER_LIMITER.ceiling, MASTER_LIMITER.attack, MASTER_LIMITER.release], [-1, -1, 3, 100]);
  const g = readFileSync(new URL("../../web/daw/mixgraph.js", import.meta.url), "utf8");
  assert.ok(!/limiter\.threshold|ratio\.value = 20|MASTER_LIMITER/.test(g));
  const lim = defaultMixer().master.fx.at(-1);
  assert.deepEqual([lim.type, lim.on, lim.threshold, lim.ceiling, lim.attack, lim.release], ["limiter", true, -1, -1, 3, 100]);
  // a song from before keeps its sound: the limiter comes in once, at the end; one that took it out stays without
  const old = cleanMixer({ master: { volume: 0.8, fx: [{ id: "e1", type: "drive", on: true }] }, buses: [] });
  assert.deepEqual(old.master.fx.map((f) => f.type), ["drive", "limiter"]);
  assert.deepEqual(cleanMixer({ master: { volume: 0.8, fx: [], limited: true }, buses: [] }).master.fx, []);
});

const oldSong = (fx, version = 10, extra = {}) => JSON.stringify({ format: "jriter-daw", version, bpm: 120, bars: 4, tracks: [{ name: "T", instrument: "piano", notes: [], fx }], ...extra });

test("old comp, dist, delay and reverb (version 10) open in rack.js's units", () => {
  const song = textToSong(oldSong([
    { type: "comp", on: true, threshold: -20, ratio: 5, attack: 0.02, release: 0.3 },
    { type: "dist", on: true, drive: 0.4, mix: 1 },
    { type: "delay", on: false, time: 0.5, feedback: 0.4, mix: 0.3 },
    { type: "reverb", on: true, size: 3, mix: 0.3 },
  ]));
  const [c, d, e, r] = song.tracks[0].fx;
  assert.deepEqual([c.type, c.threshold, c.ratio, c.attack, c.release, c.knee, c.makeup], ["comp", -20, 5, 20, 300, 6, 0]);
  assert.deepEqual([d.type, d.amount, d.mix], ["drive", 100, 70.5]);
  assert.equal(d.output, 1);
  assert.deepEqual([e.type, e.on, e.time, e.feedback, e.tone, e.mix], ["delay", false, 500, 40, 16000, oldMix(0.3)]);
  assert.deepEqual([r.type, r.size, r.predelay, r.tone, r.mix], ["reverb", 3, 0, 18000, oldMix(0.3)]);
});

test("old mix keeps the wet:dry balance; old drive matches the curve's slope", () => {
  assert.equal(oldMix(0), 0);
  assert.ok(Math.abs(oldMix(1) - 70.5) < 0.1);
  for (const m of [0.1, 0.3, 0.7]) {
    const p = oldMix(m) / 100 * Math.PI / 2;
    assert.ok(Math.abs(Math.sin(p) / Math.cos(p) - m / (1 - m / 2)) < 0.01);
  }
  assert.equal(oldMixDb(0), 0);
  assert.equal(oldDrive(0), 0);
  assert.equal(oldDrive(0.4), 100);
  assert.ok(Math.abs(oldDrive(0.1) - 25) < 5);
});

test("a version 11 file is not converted again, and a stray dist is dropped", () => {
  const song = textToSong(oldSong([{ type: "comp", on: true, attack: 10, release: 150 }, { type: "dist", drive: 0.5 }], 11));
  assert.equal(song.tracks[0].fx.length, 1);
  assert.equal(song.tracks[0].fx[0].attack, 10);
});

test("upgradeOldFx reaches the master and the buses", () => {
  const j = upgradeOldFx({ tracks: [], mixer: { master: { fx: [{ type: "dist", drive: 1 }] }, buses: [{ fx: [{ type: "reverb", mix: 1 }] }] } });
  assert.equal(j.mixer.master.fx[0].type, "drive");
  assert.equal(j.mixer.buses[0].fx[0].mix, oldMix(1));
});

test("mixgraph.js builds no effects of its own: only rack.js does", () => {
  const g = readFileSync(new URL("../../web/daw/mixgraph.js", import.meta.url), "utf8");
  assert.ok(!/createDynamicsCompressor|createConvolver|createWaveShaper|createDelay/.test(g));
});

test("a sound script (dsp) keeps its name, code and values, cleaned, and comes first with the plugins", () => {
  const f = newFx("dsp");
  assert.deepEqual([f.type, f.on, f.name, f.code, f.values], ["dsp", true, "Script", "", {}]);
  const out = cleanFx([
    { type: "comp", id: "c" },
    { type: "dsp", id: "s", name: "Crush", code: "out = in", values: { bits: 4, "bad key": 1, nan: NaN, s: "x" } },
    { type: "wam" },
    { type: "dsp", code: "x".repeat(5000), values: "nope" },
  ]);
  assert.deepEqual(out.map((x) => x.type), ["dsp", "wam", "dsp", "comp"]);
  assert.deepEqual([out[0].name, out[0].code, out[0].values], ["Crush", "out = in", { bits: 4 }]);
  assert.equal(out[2].code.length, 4000);
  assert.deepEqual(out[2].values, {});
  assert.ok(FX_TYPES.includes("dsp"));
});

test("softclip and ringmod: defaults, clamps, a bad sync falls back, and the text keeps them", () => {
  assert.deepEqual(["softclip", "ringmod"].filter((t) => !FX_TYPES.includes(t)), []);
  const r = newFx("ringmod");
  assert.deepEqual([r.sync, r.freq, r.depth, r.rate, r.mix], ["off", 440, 0, 0.5, 50]);
  const [a, b] = cleanFx([{ type: "ringmod", sync: "1/8", freq: 9000 }, { type: "ringmod", sync: "1/3" }]);
  assert.deepEqual([a.sync, a.freq, b.sync], ["1/8", 5000, "off"]);
  const s = newFx("softclip");
  assert.deepEqual([s.drive, s.ceiling, s.knee, s.mix], [6, -1, 50, 100]);
  const song = textToSong(songToText({ bpm: 120, bars: 4, tracks: [{ name: "T", instrument: "piano", notes: [], fx: [{ ...s, drive: 18, knee: 20 }, { ...r, sync: "1/16", depth: 30 }] }] }));
  const [x, y] = song.tracks[0].fx;
  assert.deepEqual([x.type, x.drive, x.knee], ["softclip", 18, 20]);
  assert.deepEqual([y.type, y.sync, y.depth], ["ringmod", "1/16", 30]);
});

test("routing: any strip into any track or bus, never a loop, and outputs follow a deleted track", async () => {
  const { canRoute, reaches, breakLoops, shiftTrackOuts } = await import("../../web/daw/mixer.js");
  const { removeTrackEverywhere } = await import("../../web/daw/pattern.js");
  const t = (name) => ({ name, instrument: "piano", key: 60, volume: 0.8, notes: [] });
  const s = ensureMix({ tracks: [t("a"), t("b"), t("c")], patterns: [] });
  assert.equal(canRoute(s, "t0", "t1"), true, "a track into another track");
  s.tracks[0].out = "t1"; ensureMix(s);
  assert.equal(s.tracks[0].out, "t1");
  assert.equal(canRoute(s, "t1", "t0"), false, "back again would loop");
  assert.equal(canRoute(s, "b0", "t1"), true, "a bus into a track");
  s.mixer.buses[0].out = "t2"; ensureMix(s);
  assert.equal(s.mixer.buses[0].out, "t2");
  assert.equal(canRoute(s, "t2", "b0"), false, "a send from that track to the same bus would loop");
  s.tracks[2].sends[0] = 0.5; ensureMix(s);
  assert.equal(s.tracks[2].sends[0], 0, "a looping send goes to 0");
  assert.equal(reaches(s, "t0", "t1"), true);
  s.tracks[1].out = "t0"; breakLoops(s);
  assert.notEqual(s.tracks[0].out === "t1" && s.tracks[1].out === "t0", true, "a loop is broken");
  // deleting track 1: into it goes to the master, into track 2 moves down to 1
  s.tracks[0].out = "t1"; s.tracks[1].out = "m"; s.mixer.buses[0].out = "t2"; ensureMix(s);
  removeTrackEverywhere(s, 1);
  assert.equal(s.tracks[0].out, "m");
  assert.equal(s.mixer.buses[0].out, "t1");
  assert.equal(typeof shiftTrackOuts, "function");
  assert.equal(ensureMix({ tracks: [t("x")], patterns: [], mixer: { buses: [{ out: "t7" }, {}] } }).mixer.buses[0].out, "m", "into a track that isn't there");
});

// the pattern being edited lives in the tracks' notes (pattern.js THE RULE); a second pattern is stored
const song3 = () => ensureMix({ bpm: 120, pattern: 0, patterns: [{ name: "P", tracks: [] }, { name: "Q", tracks: [{ notes: ["a2"] }, { notes: ["b2"] }, { notes: ["c2"] }] }],
  tracks: [{ name: "A", notes: ["a"] }, { name: "B", out: "t0", notes: ["b"] }, { name: "C", notes: ["c"] }], clips: [{ track: 2 }], automation: [{ target: "t2.volume", points: [] }, { target: "bus1.volume", points: [] }] });

test("width: defaults to 100, clamps 0..200, on tracks, buses and the master", () => {
  const s = song3();
  assert.equal(s.tracks[0].width, 100);
  assert.equal(s.mixer.buses[0].width, 100);
  assert.equal(s.mixer.master.width, 100);
  assert.equal(cleanTrackMix({ width: 999 }).width, 200);
  assert.equal(cleanTrackMix({ width: -3 }).width, 0);
});

test("moveTrack: notes, outputs, clips, automation and sidechain sources follow the track", () => {
  const s = song3();
  s.tracks[2].fx = [{ ...newFx("sc"), src: "t0" }];
  assert.ok(moveTrack(s, 0, 2)); // A goes last: B, C, A
  assert.deepEqual(s.tracks.map((t) => t.name), ["B", "C", "A"]);
  assert.deepEqual(s.tracks.map((t) => t.notes[0]), ["b", "c", "a"]);
  assert.deepEqual(s.patterns[0].tracks.map((t) => t.notes[0]), ["b", "c", "a"]);
  assert.deepEqual(s.patterns[1].tracks.map((t) => t.notes[0]), ["b2", "c2", "a2"]);
  assert.equal(s.tracks[0].out, "t2", "B still goes to A");
  assert.equal(s.tracks[1].fx[0].src, "t2", "C's sidechain still hears A");
  assert.equal(s.clips[0].track, 1, "the clip stays on C");
  assert.equal(s.automation[0].target, "t1.volume");
  assert.equal(moveTrack(s, 1, 1), false);
});

test("moveBus: sends, outputs and automation follow the bus", () => {
  const s = ensureMix({ patterns: [], tracks: [{ name: "A", sends: [0.5, 0.25], out: "b1" }], automation: [{ target: "bus1.volume", points: [] }] });
  s.mixer.buses[0].name = "Rev"; s.mixer.buses[1].name = "Del";
  s.mixer.buses[0].out = "b1";
  assert.ok(moveBus(s, 0, 1));
  assert.deepEqual(s.mixer.buses.map((b) => b.name), ["Del", "Rev"]);
  assert.deepEqual(s.tracks[0].sends, [0.25, 0.5]);
  assert.equal(s.tracks[0].out, "b0", "the track still goes to Del");
  assert.equal(s.mixer.buses[1].out, "b0", "Rev still goes to Del");
  assert.equal(s.automation[0].target, "bus0.volume");
});

test("sidechain effects: lfo, sc and scmb clean; src makes an edge and never a loop", () => {
  const [l, c, m] = cleanFx([{ type: "lfo", target: "pan", depth: 500, sync: "1/4" }, { type: "sc", src: "t1", depth: 40 }, { type: "scmb", src: "zz" }]);
  assert.deepEqual([l.target, l.depth, l.sync, c.src, c.depth, m.src], ["pan", 100, "1/4", "t1", 40, ""]);
  assert.equal(newFx("scmb").low, 80);
  const s = ensureMix({ tracks: [{ name: "A" }, { name: "B" }] });
  s.tracks[1].fx = [{ ...newFx("sc"), src: "t0" }]; // B ducks under A
  ensureMix(s);
  assert.equal(s.tracks[1].fx[0].src, "t0");
  assert.equal(canRoute(s, "t1", "t0"), false, "A can't be fed by B: B hears A");
  s.tracks[0].fx = [{ ...newFx("sc"), src: "t1" }]; // A ducks under B: a loop
  ensureMix(s);
  assert.equal([s.tracks[0].fx[0].src, s.tracks[1].fx[0].src].filter(Boolean).length, 1, "one of the two edges goes");
  s.tracks[0].fx = [];
  s.tracks[1].fx[0].src = "t0";
  ensureMix(s);
  s.tracks[1].fx[0].src = "t1"; // under itself
  ensureMix(s);
  assert.equal(s.tracks[1].fx[0].src, "");
});
