// mixer.js: the mixer's model and maths. Pure functions, no DOM, no Web Audio (tests/daw).
//
// Routing works the way a desktop DAW's mixer does: every track is an insert, the buses are more
// inserts, and any insert can feed any bus as well as its main output.
//
// Each track has (all optional in files, defaults fill in):  pan -1..1,  width 0..200 (% stereo width, 0 is mono, 100 as is; buses and the master have it too),  sends [..] 0..1, one per bus
// (how much of it goes to that bus),  out: where its fader goes, "m" (the master, the default) or
// "b<i>" (bus i),  fx: the track's insert effects, in order. volume, mute and solo stay on the track.
// The song has
//   mixer = { master: { volume, fx }, buses: [ {name, volume, pan, mute, out, fx, sends}, ... ] }
// with 2..MAX_BUSES buses (the first two start as Reverb and Delay). A bus's sends feed later buses
// only through `out`; a route that would make a loop (bus 1 into 2 into 1) goes to the master instead.
// The master ends in a fixed limiter that is not saved: rack.js's limiter at MASTER_LIMITER.
// The "limiter" type is rack.js's limiter too: { threshold, ceiling in dB, attack, release in ms }.
// An effect is { id, type, on, ...settings }: the id is what the effects chain (FxChain, the same one a song's
// Effects tab draws) knows it by; a strip has one EQ at most, so the EQ's id is "eq", and plugins come first. Types and their settings are in FX below:
// [min, max, default, unit].  Unknown types are dropped, numbers are clamped.
// The "eq" type is rack.js's parametric EQ: { bands: [ {id, type, freq, gain, q, on} ] }, up to 24, as a song's Sound tab.
// An old 3-band EQ (low, mid, high) opens as a low shelf 200 Hz, a bell 1 kHz Q 0.8 and a high shelf 5 kHz.
// lfo ({ target, shape, sync, rate, depth, cutoff }), sc ({ src, threshold, depth, attack, release }) and scmb (the same with low, mid, high
// depths instead of depth) are the mixer's own; src is the strip whose sound ducks this one ("t<i>" or "b<i>", "" for none).
// The "wam" type is a plugin: { url, name, state } (state is the plugin's own saved settings, at most 64 KB of JSON).
// softclip and ringmod ({ drive, ceiling, knee, mix } and { sync, freq, depth, rate, mix }) are rack.js's as well; sync is a word.
// comp, drive, delay, reverb are rack.js's too (its units: ms, %, dB, Hz). Song files older than version 11 had
// their own (seconds, 0..1, "dist"); upgradeOldFx converts them when a file opens.
// Old song files (v1-v4) have none of this and open with defaults.

import { cleanBands, UNITS, MAX_UNITS, newUnit } from "./rack.js";

export const MAX_FX = MAX_UNITS;
export const MAX_BUSES = 16;

// An effect's knobs as [min, max, default, unit], read off rack.js so there is one set of numbers.
const fromRack = (kind) => Object.fromEntries(UNITS[kind].knobs.map((k) => [k.key, [k.min, k.max, k.value, k.unit]]));

// A pick (a choice from a list) as [allowed values, default], read off rack.js too.
const picksFromRack = (kind) => Object.fromEntries((UNITS[kind].picks || []).map((p) => [p.key, [p.options.map((o) => o[0]), p.value]]));

export const FX = {
  // The EQ is rack.js's parametric EQ: no knobs here, its bands are in fx.bands.
  eq:     { label: "EQ",     params: {} },
  comp:   { label: "Comp",   params: fromRack("comp") },
  drive:  { label: "Drive",  params: fromRack("drive") },
  delay:  { label: "Delay",  params: fromRack("delay") },
  reverb: { label: "Reverb", params: fromRack("reverb") },
  width:  { label: "Width",  params: fromRack("width") },
  gain:   { label: "Gain",   params: fromRack("gain") },
  // Only the DAW mixer has these two (rack.js DAW_ADDABLE). Ring mod's sync is a pick: "off" or a note value of the tempo.
  softclip: { label: "Softclip", params: fromRack("softclip") },
  ringmod: { label: "Ring mod", params: fromRack("ringmod"), picks: picksFromRack("ringmod") },
  // rack.js's limiter; its knobs (ranges, defaults) are read off rack.js, so there is one set of numbers.
  limiter: { label: "Limiter", params: fromRack("limiter") },
  // The mixer's own: an LFO, and two ducking effects keyed by another strip (fx.src, "t<i>" or "b<i>").
  lfo:    { label: "LFO",    params: fromRack("lfo"), picks: picksFromRack("lfo") },
  sc:     { label: "Sidechain", params: fromRack("sc") },
  scmb:   { label: "Multiband sidechain", params: fromRack("scmb") },
  // A Web Audio Module (WAM 2) plugin loaded from an address: { url, name, state }. No knobs here; the plugin has its own window.
  wam:    { label: "Plugin", params: {} },
  // A sound script (dsp.js): { name, code, values }. Its sliders are the script's own param lines, kept in values.
  dsp:    { label: "Script", params: {} },
};
export const FX_TYPES = ["eq", "comp", "drive", "delay", "reverb", "width", "gain", "limiter", "softclip", "ringmod", "lfo", "sc", "scmb", "wam", "dsp"];
// Plugins and sound scripts have their own cards above the effects chain, and come first on a strip.
export const ownCard = (f) => !!f && (f.type === "wam" || f.type === "dsp");
export const DSP_CODE_MAX = 4000;
const VALUE_KEY = /^[A-Za-z_]\w{0,30}$/;
// The master's fixed limiter (not saved), built by rack.js like any Limiter effect.
export const MASTER_LIMITER = { id: "master", kind: "limiter", on: true, threshold: -1, ceiling: -1, attack: 3, release: 100 };
export const WAM_STATE_MAX = 65536;
// A plugin address: https, http on this machine (localhost, 127.0.0.1), or a path on this server. Anything else is dropped.
export const wamUrl = (u) => (typeof u === "string" && u.length <= 500 && /^(https:\/\/[^\s]+|http:\/\/(localhost|127\.0\.0\.1)(:[0-9]+)?\/[^\s]*|\/(?!\/)[^\s]*)$/.test(u) ? u : "");

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (Number.isFinite(v) ? v : d);

export function newFx(type) {
  const spec = FX[type];
  if (!spec) throw new Error("Unknown effect " + type);
  const fx = { id: newUnit(type === "wam" || type === "dsp" ? "gain" : type).id, type, on: true };
  for (const [k, [, , d]] of Object.entries(spec.params)) fx[k] = d;
  for (const [k, [, d]] of Object.entries(spec.picks || {})) fx[k] = d;
  if (type === "wam") Object.assign(fx, { url: "", name: "", state: null });
  if (type === "dsp") Object.assign(fx, { name: "Script", code: "", values: {} });
  if (type === "eq") fx.bands = [];
  return fx;
}

// An old 3-band EQ (low, mid, high in dB, -12..12) as the bands that sound the same.
export function oldEqBands(x) {
  const g = (v) => clamp(num(v, 0), -12, 12);
  return [
    { id: "b1", type: "lowshelf", freq: 200, gain: g(x && x.low), q: 0.7, on: true },
    { id: "b2", type: "peaking", freq: 1000, gain: g(x && x.mid), q: 0.8, on: true },
    { id: "b3", type: "highshelf", freq: 5000, gain: g(x && x.high), q: 0.7, on: true },
  ];
}

// Move the effect at `from` to `to` in place (`to` is clamped); returns the list.
export function moveFx(list, from, to) {
  to = Math.max(0, Math.min(list.length - 1, to));
  if (from === to || from < 0 || from >= list.length) return list;
  list.splice(to, 0, list.splice(from, 1)[0]);
  return list;
}

const ID = /^[A-Za-z0-9_-]{1,40}$/;
export function cleanFx(list) {
  if (!Array.isArray(list)) return [];
  const out = [], ids = new Set();
  let eq = null;
  for (const x of list) {
    if (!x || !FX[x.type] || out.length >= MAX_FX) continue;
    // One EQ a strip: a second one's bands join the first. EQs one after another add up, so it sounds the same.
    if (x.type === "eq" && eq) {
      if (x.on !== false) {
        const more = (Array.isArray(x.bands) ? cleanBands(x.bands) : oldEqBands(x)).map((b, n) => ({ ...b, id: eq.bands.some((o) => o.id === b.id) ? `m${eq.bands.length}${n}` : b.id }));
        eq.bands = cleanBands([...eq.bands, ...more]);
      }
      continue;
    }
    let id = x.type === "eq" ? "eq" : typeof x.id === "string" && ID.test(x.id) && x.id !== "eq" ? x.id : "";
    if (!id || ids.has(id)) { let n = out.length + 1; while (ids.has("f" + n)) n++; id = "f" + n; }
    ids.add(id);
    const fx = { id, type: x.type, on: x.on !== false };
    if (x.fold === true) fx.fold = true; // folded in the mixer: only its header shows
    for (const [k, [lo, hi, d]] of Object.entries(FX[x.type].params)) fx[k] = clamp(num(x[k], d), lo, hi);
    for (const [k, [allowed, d]] of Object.entries(FX[x.type].picks || {})) fx[k] = allowed.includes(x[k]) ? x[k] : d;
    if (x.type === "sc" || x.type === "scmb") fx.src = typeof x.src === "string" && /^[tb]\d{1,3}$/.test(x.src) ? x.src : "";
    if (x.type === "eq") fx.bands = Array.isArray(x.bands) ? cleanBands(x.bands) : oldEqBands(x);
    if (x.type === "wam") {
      fx.url = wamUrl(x.url);
      fx.name = typeof x.name === "string" ? x.name.slice(0, 80) : "";
      let st = null;
      try { st = x.state != null && JSON.stringify(x.state).length <= WAM_STATE_MAX ? JSON.parse(JSON.stringify(x.state)) : null; } catch { st = null; }
      fx.state = st;
    }
    if (x.type === "dsp") {
      fx.name = typeof x.name === "string" ? x.name.slice(0, 80) : "Script";
      fx.code = typeof x.code === "string" ? x.code.slice(0, DSP_CODE_MAX) : "";
      fx.values = {};
      if (x.values && typeof x.values === "object") {
        for (const [k, v] of Object.entries(x.values)) {
          if (Object.keys(fx.values).length >= 16) break;
          if (VALUE_KEY.test(k) && Number.isFinite(v)) fx.values[k] = v;
        }
      }
    }
    if (fx.type === "eq") eq = fx;
    out.push(fx);
  }
  // Plugins and sound scripts run first, then the effects (the chain the effects panel shows).
  return [...out.filter(ownCard), ...out.filter((f) => !ownCard(f))];
}

// Where an insert's fader goes: "m", "b<i>" for a bus that exists, or "t<i>" for a track's own strip
// (any insert into any other, as long as it makes no loop: breakLoops sees to that).
const cleanOut = (o, buses, tracks = Infinity) =>
  (typeof o === "string" && ((/^b\d+$/.test(o) && +o.slice(1) < buses) || (/^t\d+$/.test(o) && +o.slice(1) < tracks)) ? o : "m");

// `buses` is how many buses the song has (sends are one per bus). Left out, it is what the track carries.
// `tracks` is how many tracks there are, for an output into a track; left out, any track index stays.
export function cleanTrackMix(t, buses, tracks) {
  const s = t && Array.isArray(t.sends) ? t.sends : [];
  const n = clamp(Math.round(num(buses, Math.max(2, s.length))), 2, MAX_BUSES);
  return {
    pan: clamp(num(t && t.pan, 0), -1, 1),
    width: clamp(num(t && t.width, 100), 0, 200),
    sends: Array.from({ length: n }, (_, i) => clamp(num(s[i], 0), 0, 1)),
    out: cleanOut(t && t.out, n, tracks),
    fx: cleanFx(t && t.fx),
  };
}

export function newBus(name, fx = []) {
  return { name, volume: 0.8, pan: 0, width: 100, mute: false, out: "m", fx };
}

export function defaultMixer() {
  return {
    master: { volume: 0.8, width: 100, fx: [] },
    buses: [
      newBus("Reverb", [newFx("reverb")].map((f) => ({ ...f, id: "f1", mix: 100 }))),
      newBus("Delay", [newFx("delay")].map((f) => ({ ...f, id: "f1", mix: 100 }))),
    ],
  };
}

// Would sending bus `from` into bus `to` make a loop? Follows `to`'s outputs to the end.
export function loops(buses, from, to) {
  let at = to, steps = 0;
  while (steps++ <= buses.length) {
    if (at === from) return true;
    const o = buses[at] && buses[at].out;
    if (!o || o[0] !== "b") return false;
    at = +o.slice(1);
  }
  return true;
}

export function cleanMixer(m, tracks) {
  const d = defaultMixer();
  if (!m || typeof m !== "object") return d;
  const mb = (Array.isArray(m.buses) ? m.buses : []).slice(0, MAX_BUSES);
  const n = Math.max(2, mb.length);
  const bus = (b, i) => {
    const def = d.buses[i] || newBus("Insert " + (i + 1));
    return {
      name: String((b && b.name) || def.name).slice(0, 40),
      volume: clamp(num(b && b.volume, def.volume), 0, 1),
      pan: clamp(num(b && b.pan, 0), -1, 1),
      width: clamp(num(b && b.width, 100), 0, 200),
      mute: !!(b && b.mute),
      out: cleanOut(b && b.out, n, tracks),
      fx: b && Array.isArray(b.fx) ? cleanFx(b.fx) : def.fx,
    };
  };
  const buses = Array.from({ length: n }, (_, i) => bus(mb[i], i));
  // No loops: a bus whose output leads back to itself goes to the master.
  buses.forEach((b, i) => { if (b.out[0] === "b" && (+b.out.slice(1) === i || loops(buses, i, +b.out.slice(1)))) b.out = "m"; });
  return {
    master: { volume: clamp(num(m.master && m.master.volume, 0.8), 0, 1), width: clamp(num(m.master && m.master.width, 100), 0, 200), fx: cleanFx(m.master && m.master.fx) },
    buses,
  };
}

// The routing as a graph: who feeds whom. Ids are "t<i>" and "b<i>"; an edge is an output, or a
// track's send to a bus that is turned up (a send at 0 isn't wired, see mixgraph.js).
function feeds(song, id) {
  const i = +id.slice(1), x = id[0] === "t" ? song.tracks[i] : song.mixer.buses[i];
  if (!x) return [];
  const out = x.out && x.out !== "m" ? [x.out] : [];
  if (id[0] === "t" && Array.isArray(x.sends)) x.sends.forEach((v, k) => { if (v > 0) out.push("b" + k); });
  // a sidechain effect on another strip listens to this one: that is an edge too
  const hears = (y, yid) => { if (y && Array.isArray(y.fx) && y.fx.some((f) => f.src === id)) out.push(yid); };
  song.tracks.forEach((y, j) => hears(y, "t" + j));
  song.mixer.buses.forEach((y, j) => hears(y, "b" + j));
  hears(song.mixer.master, "m");
  return out;
}
// Does sound from `a` reach `b`?
export function reaches(song, a, b) {
  const seen = new Set(), todo = [a];
  while (todo.length) {
    const at = todo.pop();
    if (at === b) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    todo.push(...feeds(song, at));
  }
  return false;
}
// May `from` ("t<i>", "b<i>") feed `to` ("m", "t<i>", "b<i>")? Never the master into anything, never
// itself, and never a route that comes back round: `to` must not already reach `from`.
export function canRoute(song, from, to) {
  if (from === "m" || to === from) return false;
  if (to === "m") return true;
  return !reaches(song, to, from);
}
// Take out whatever makes a loop, in place: outputs first (buses from the last, then tracks), then sends.
// What goes is the edge that closes the loop: an output goes back to the master, a send to 0.
export function breakLoops(song) {
  const buses = song.mixer.buses, tracks = song.tracks;
  const outs = [...buses.map((b, i) => ["b" + i, b]).reverse(), ...tracks.map((t, i) => ["t" + i, t])];
  const keep = new Map(outs.map(([id, x]) => [id, x.out]));
  const sends = tracks.map((t) => (t.sends || []).slice());
  for (const [, x] of outs) x.out = "m";
  for (const t of tracks) if (t.sends) t.sends.fill(0);
  for (const [id, x] of outs) { const o = keep.get(id); if (o && o !== "m" && canRoute(song, id, o)) x.out = o; }
  tracks.forEach((t, i) => (sends[i] || []).forEach((v, k) => { if (v > 0 && canRoute(song, "t" + i, "b" + k)) t.sends[k] = v; }));
  // sidechain sources last: one that would close a loop (or points at nothing, or at its own strip) is cleared
  const keyed = [...tracks.map((t, i) => ["t" + i, t]), ...buses.map((b, i) => ["b" + i, b]), ["m", song.mixer.master]];
  const srcs = [];
  for (const [id, x] of keyed) for (const f of x.fx || []) if (f.src) { srcs.push([id, f, f.src]); f.src = ""; }
  for (const [id, f, src] of srcs) {
    const ok = src !== id && (src[0] === "t" ? +src.slice(1) < tracks.length : +src.slice(1) < buses.length) && !reaches(song, id, src);
    if (ok) f.src = src;
  }
  return song;
}

// Fill in whatever a song is missing, in place.
export function ensureMix(song) {
  song.mixer = cleanMixer(song.mixer, song.tracks.length);
  for (const t of song.tracks) Object.assign(t, cleanTrackMix(t, song.mixer.buses.length, song.tracks.length));
  return breakLoops(song);
}

// Track i taken out: outputs into it go to the master, outputs into later tracks move down one.
export function shiftTrackOuts(song, i) {
  const shift = (o) => (typeof o !== "string" || o[0] !== "t" ? o : +o.slice(1) === i ? "m" : +o.slice(1) > i ? "t" + (+o.slice(1) - 1) : o);
  for (const t of song.tracks) t.out = shift(t.out);
  for (const b of (song.mixer && song.mixer.buses) || []) b.out = shift(b.out);
}

// A bus added at the end: it starts empty, at the master, and every track gets a send to it at 0.
export function addBus(song, name) {
  ensureMix(song);
  if (song.mixer.buses.length >= MAX_BUSES) return null;
  song.mixer.buses.push(newBus(name || "Insert " + (song.mixer.buses.length + 1)));
  ensureMix(song);
  return song.mixer.buses.length - 1;
}

// Take bus i out: what went into it goes to the master, later buses move down one.
export function removeBus(song, i) {
  ensureMix(song);
  const buses = song.mixer.buses;
  if (buses.length <= 2 || !buses[i]) return false;
  const shift = (o) => (o === "m" ? "m" : +o.slice(1) === i ? "m" : +o.slice(1) > i ? "b" + (+o.slice(1) - 1) : o);
  for (const t of song.tracks) { t.sends.splice(i, 1); t.out = shift(t.out); }
  buses.splice(i, 1);
  for (const b of buses) b.out = shift(b.out);
  ensureMix(song);
  return true;
}


// Where index `x` ends up when the item at `from` is moved to `to` (the others slide aside).
export const slot = (x, from, to) => (x === from ? to : from < to && x > from && x <= to ? x - 1 : from > to && x >= to && x < from ? x + 1 : x);

// Every effect list in the song: the tracks', the buses' and the master's.
const fxLists = (song) => [...song.tracks.map((t) => t.fx), ...((song.mixer && song.mixer.buses) || []).map((b) => b.fx), song.mixer && song.mixer.master && song.mixer.master.fx].filter(Array.isArray);

// A strip id ("t<i>" or "b<i>") through a re-numbering of one kind; anything else is left alone.
const mapId = (id, kind, f) => (typeof id === "string" && id[0] === kind && /^[tb]\d+$/.test(id) ? kind + f(+id.slice(1)) : id);

// Move bus `from` to position `to` in place, and everything that points at a bus follows: tracks' sends
// (one per bus, in order), every output into a bus, sidechain sources, and automation of the buses.
export function moveBus(song, from, to) {
  ensureMix(song);
  const buses = song.mixer.buses;
  to = Math.max(0, Math.min(buses.length - 1, to));
  if (from === to || !buses[from]) return false;
  const f = (x) => slot(x, from, to);
  for (const t of song.tracks) { t.sends = t.sends.slice(); t.sends.splice(to, 0, t.sends.splice(from, 1)[0]); t.out = mapId(t.out, "b", f); }
  buses.splice(to, 0, buses.splice(from, 1)[0]);
  for (const b of buses) b.out = mapId(b.out, "b", f);
  for (const l of fxLists(song)) for (const x of l) if (x.src) x.src = mapId(x.src, "b", f);
  for (const l of song.automation || []) {
    const m = /^bus(\d+)\.(.*)$/.exec(l.target);
    if (m) l.target = "bus" + f(+m[1]) + "." + m[2];
    const k = /^(t\d+)\.send(\d+)$/.exec(l.target);
    if (k) l.target = k[1] + ".send" + f(+k[2]);
  }
  return ensureMix(song) && true;
}

// Move track `from` to position `to` in place, and everything that points at a track follows: the
// notes in every pattern, audio clips, outputs into a track, sidechain sources, automation, the picked pattern's notes.
export function moveTrack(song, from, to) {
  ensureMix(song);
  to = Math.max(0, Math.min(song.tracks.length - 1, to));
  if (from === to || !song.tracks[from]) return false;
  const f = (x) => slot(x, from, to);
  const mv = (a) => { a.splice(to, 0, a.splice(from, 1)[0]); };
  for (const p of song.patterns || []) if (Array.isArray(p.tracks) && from < p.tracks.length) { while (p.tracks.length < song.tracks.length) p.tracks.push({ notes: [] }); mv(p.tracks); }
  mv(song.tracks);
  for (const t of song.tracks) t.out = mapId(t.out, "t", f);
  for (const b of song.mixer.buses) b.out = mapId(b.out, "t", f);
  for (const l of fxLists(song)) for (const x of l) if (x.src) x.src = mapId(x.src, "t", f);
  for (const c of song.clips || []) if (Number.isInteger(c.track)) c.track = f(c.track);
  for (const l of song.automation || []) {
    const m = /^t(\d+)\.(.*)$/.exec(l.target);
    if (m) l.target = "t" + f(+m[1]) + "." + m[2];
  }
  return ensureMix(song) && true;
}

export const trackGain = (t, anySolo) => ((t.mute || (anySolo && !t.solo)) ? 0 : num(t.volume, 0.8));

// Peak of a block of samples in dB, never below -60.
export function level(samples) {
  let p = 0;
  for (let i = 0; i < samples.length; i++) p = Math.max(p, Math.abs(samples[i]));
  return p <= 0.001 ? -60 : Math.max(-60, 20 * Math.log10(p));
}

export const chainKey = (fx) => fx.map((f) => f.type + (f.on ? "1" : "0") + (f.type === "wam" ? "@" + f.url : "") +
  (f.type === "eq" ? "#" + (f.bands || []).map((b) => b.id + b.type + (b.on ? 1 : 0)).join("|") : "")).join(",");
// Where a plugin address comes from: "" for this server, else its origin (what the person allows).
// https sites, and http only on this machine (localhost, 127.0.0.1: a plugin being built).
const OTHER_SITE = /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:[0-9]+)?(\/|$))/;
export const pluginOrigin = (u) => (OTHER_SITE.test(u || "") ? new URL(u).origin : "");

// ── old effects (song files before version 11) ──────────────────────────────────────────────
const r1 = (n) => Math.round(n * 10) / 10;
// An old mix (0..1: dry 1 - m/2, wet m) as rack.js's % (equal power) with the same wet:dry balance.
export const oldMix = (m) => { m = clamp(num(m, 0.3), 0, 1); return r1(Math.atan2(m, 1 - m / 2) / (Math.PI / 2) * 100); };
// The level the old mix had over the new one, in dB (Drive puts it on its Output knob).
export const oldMixDb = (m) => { m = clamp(num(m, 0.3), 0, 1); return r1(20 * Math.log10(Math.hypot(1 - m / 2, m))); };
// Old drive (0..1; curve (1+k)x/(1+k|x|), k = 100d) as rack.js's amount %, matching the curve's slope at 0
// (rack: tanh(kx)/tanh(k) with k = 1 + 0.4 * amount, slope k/tanh(k)).
export function oldDrive(d) {
  const target = 1 + 100 * clamp(num(d, 0.4), 0, 1);
  if (target <= 1 / Math.tanh(1)) return 0;
  let lo = 1, hi = 41;
  for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2; if (k / Math.tanh(k) < target) lo = k; else hi = k; }
  return clamp(r1(((lo + hi) / 2 - 1) / 0.4), 0, 100);
}

// One old effect as rack.js's, or the same object if it is not one of the old kinds.
function oldEffect(x) {
  const on = x.on !== false, n = (v, d) => num(v, d);
  switch (x.type) {
    case "comp": return { type: "comp", on, threshold: n(x.threshold, -18), ratio: n(x.ratio, 4),
      attack: r1(n(x.attack, 0.01) * 1000), release: r1(n(x.release, 0.2) * 1000), knee: 6, makeup: 0 };
    case "dist": return { type: "drive", on, amount: oldDrive(x.drive), mix: oldMix(n(x.mix, 1)), output: oldMixDb(n(x.mix, 1)) };
    case "delay": return { type: "delay", on, time: r1(n(x.time, 0.375) * 1000), feedback: r1(n(x.feedback, 0.35) * 100), tone: 16000, mix: oldMix(n(x.mix, 0.3)) };
    case "reverb": return { type: "reverb", on, size: n(x.size, 2), predelay: 0, tone: 18000, mix: oldMix(n(x.mix, 0.3)) };
    default: return x;
  }
}

// An automation lane's value on an old effect's knob, in rack.js's units; null param = keep.
function oldLane(fx, param) {
  if (!fx) return null;
  const f = { comp: { attack: [null, (v) => r1(v * 1000)], release: [null, (v) => r1(v * 1000)] },
    dist: { drive: ["amount", oldDrive], mix: [null, oldMix] },
    delay: { time: [null, (v) => r1(v * 1000)], feedback: [null, (v) => r1(v * 100)], mix: [null, oldMix] },
    reverb: { mix: [null, oldMix] } }[fx.type];
  return f && f[param] ? f[param] : null;
}

// Convert a parsed song (version < 11) in place: every effect list and the automation lanes on them.
export function upgradeOldFx(j) {
  const lists = { master: j.mixer && j.mixer.master };
  (Array.isArray(j.tracks) ? j.tracks : []).forEach((t, i) => { lists["t" + i] = t; });
  (j.mixer && Array.isArray(j.mixer.buses) ? j.mixer.buses : []).forEach((b, i) => { lists["bus" + i] = b; });
  const fxAt = (who, k) => { const o = lists[who]; return o && Array.isArray(o.fx) ? o.fx[k] : null; };
  if (Array.isArray(j.automation)) {
    for (const lane of j.automation) {
      const m = lane && typeof lane.target === "string" && /^(t\d+|master|bus\d+)\.fx(\d+)\.(\w+)$/.exec(lane.target);
      if (!m) continue;
      const map = oldLane(fxAt(m[1], +m[2]), m[3]);
      if (!map) continue;
      if (map[0]) lane.target = `${m[1]}.fx${m[2]}.${map[0]}`;
      for (const p of Array.isArray(lane.points) ? lane.points : []) if (p && Number.isFinite(p.value)) p.value = map[1](p.value);
    }
  }
  for (const o of Object.values(lists)) if (o && Array.isArray(o.fx)) o.fx = o.fx.map((x) => (x && typeof x === "object" ? oldEffect(x) : x));
  return j;
}
