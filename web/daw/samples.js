// samples.js: the DAW's default instruments (piano, pad, bass, pluck, drums) as recordings.
// No DOM. synth.js plays through it and falls back to its own oscillators until a sound is loaded.
//
//   pickZone(zones, pitch)       { zone, rate }: the zone whose root is nearest the pitch (the lower one on a tie),
//                                and the playbackRate that moves it there
//   drumHit(kit, pitch)          { file, rate } for a drum note, or null
//   createSampled(ctx, opts)     { ready(instrument), load(instruments), play(note, dest) }
//   clearSampleCache()           forget every decoded sound (tests)
//
// The recordings are public domain and live in web/daw/sounds/ (kits.json says which file plays
// where, LICENSES.txt where each came from; tools/daw_sounds.py makes them). Decoded buffers are
// kept once for every audio context, so a bounce reuses what Play already loaded.

import { bendParam } from "./glide.js";
const DIR = "/daw/sounds/";
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function pickZone(zones, pitch) {
  let best = null;
  for (const z of zones || []) if (!best || Math.abs(z.root - pitch) < Math.abs(best.root - pitch)) best = z;
  return best ? { zone: best, rate: Math.pow(2, (pitch - best.root) / 12) } : null;
}

export function drumHit(kit, pitch) {
  const h = kit && kit.hits && kit.hits[String(pitch)];
  if (!h) return null;
  return typeof h === "string" ? { file: h, rate: 1 } : { file: h.file, rate: h.rate || 1 };
}

const buffers = new Map(); // url -> Promise<AudioBuffer>
let kitsPromise = null;
export function clearSampleCache() { buffers.clear(); kitsPromise = null; }

const defaultFetch = (url) => fetch(url, { credentials: "include" }).then((r) => {
  if (!r.ok) throw new Error("The server said " + r.status + " for " + url);
  return r.arrayBuffer();
});

export function createSampled(ctx, { fetchBytes = defaultFetch, base = DIR } = {}) {
  const have = new Map(); // url -> AudioBuffer once decoded
  let kits = null;
  const kitsNow = () => (kitsPromise || (kitsPromise = fetchBytes(base + "kits.json")
    .then((b) => JSON.parse(new TextDecoder().decode(b)))
    .catch((e) => { kitsPromise = null; throw e; })));
  const files = (inst) => {
    const k = kits && kits.instruments && kits.instruments[inst];
    if (!k) return [];
    if (inst === "drums") return [...new Set(Object.values(k.hits || {}).map((h) => (typeof h === "string" ? h : h.file)))];
    return (k.zones || []).map((z) => z.file);
  };
  function buffer(file) {
    const url = base + file;
    let p = buffers.get(url);
    if (!p) {
      p = fetchBytes(url).then((b) => ctx.decodeAudioData(b)).catch((e) => { buffers.delete(url); throw e; });
      buffers.set(url, p);
    }
    return p.then((buf) => { have.set(url, buf); return buf; });
  }

  async function load(instruments) {
    try { kits = await kitsNow(); } catch { return; }
    const names = [...new Set(instruments || [])];
    await Promise.all(names.flatMap(files).map((f) => buffer(f).catch(() => null)));
  }
  const loaded = (file) => have.get(base + file) || null;
  function ready(inst) {
    const f = files(inst);
    return f.length > 0 && f.every((x) => loaded(x));
  }

  function play(note, dest) {
    const { instrument, pitch, time, length, velocity } = note;
    const k = kits && kits.instruments && kits.instruments[instrument];
    if (!k || !ready(instrument)) return null;
    const vol = Math.pow(clamp((velocity || 90) / 127, 0.02, 1), 1.5) * (k.gain || 1);
    const hit = instrument === "drums" ? drumHit(k, pitch) : null;
    if (instrument === "drums" && !hit) return null;
    const g = ctx.createGain();
    g.connect(dest);
    const src = ctx.createBufferSource();
    if (hit) {
      const buf = loaded(hit.file);
      src.buffer = buf; src.playbackRate.value = hit.rate;
      g.gain.setValueAtTime(vol, time);
      src.connect(g); src.start(time);
      return time + buf.duration / hit.rate;
    }
    const pick = pickZone(k.zones, pitch);
    const buf = loaded(pick.zone.file), rate = pick.rate;
    const hold = time + Math.max(0.05, length), attack = k.attack || 0.003, rel = k.release || 0.2;
    src.buffer = buf; src.playbackRate.value = rate;
    bendParam(src.playbackRate, "rate", rate, note, time, Math.max(0.05, length)); // a glidy note (glide.js)
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + Math.min(attack, hold - time));
    g.gain.setValueAtTime(vol, hold);
    g.gain.linearRampToValueAtTime(0.0001, hold + rel);
    const loop = pick.zone.loop;
    if (loop) { src.loop = true; src.loopStart = loop[0]; src.loopEnd = loop[1]; }
    src.connect(g);
    src.start(time);
    const end = Math.min(hold + rel, time + buf.duration / rate);
    src.stop(loop ? hold + rel + 0.02 : end + 0.02);
    return end;
  }

  return { ready, load, play };
}
