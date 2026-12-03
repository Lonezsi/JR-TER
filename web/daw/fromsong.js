// fromsong.js: turn a JR!TER library song into a DAW project. Pure functions apart from fetchSongParts.
//
// What comes over:
//   the render      one audio track ("Render v3") with the song's current Effects chain as live inserts. The
//                   arrangement (if it is switched on) becomes audio clips back to back; if not, one clip.
//   every vocal take its own audio track, on its own lane, where it starts in the song. Its EQ and limiter become
//                   mixer inserts (rack.js units), its level a Gain insert; nothing is baked into the audio.
//   left behind     Autotune and the multiband sidechain have no live unit in the DAW, so they stay in JR!TER;
//                   songFromLibrary reports them in `left` so the page can say so.
// Clips sit on the DAW's sixteenth-of-a-bar grid, so a take that starts between two grid lines starts on the next
// one and its audio is trimmed by the gap (sample.start), which is under 1/16 of a bar and normally silence.
//
//   songFromLibrary({ title, versions, takes, arrangement, sound }) -> { text, left }   text is the DAW's song text
//   fetchSongParts(api, songId)                                     -> the same input, from the server

import { songToText } from "./midi.js";
import { cleanSample } from "./sampler.js";
import { emptySteps } from "./pattern.js";
import { DEFAULT_PROGRESSION } from "./chords.js";
import { defaultScripts } from "./script.js";
import { rackOf, newId } from "./rack.js";
import { MAX_LANES, QB } from "./playlist.js";

const BPM_DEFAULT = 120;
const num = (v, d) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const up = (bars) => Math.ceil(bars * QB - 1e-9) / QB; // up to the sixteenth-of-a-bar grid
const round = (n) => Math.round(n * 100) / 100;

let ids = 0;
const fxId = () => `f${Date.now().toString(36)}${ids++}`;

/** The song's Effects chain (a preset's data) as mixer inserts. Plugins do not exist there. */
export function insertsOf(data) {
  if (!data || data.bypass) return [];
  return rackOf(data).map(({ kind, ...u }) => {
    const fx = { ...u, type: kind };
    if (kind === "eq") { fx.id = "eq"; fx.bands = Array.isArray(data.bands) ? data.bands.map((b) => ({ ...b })) : []; }
    return fx;
  });
}

/** A vocal take's chain as mixer inserts, and the kinds that could not come. */
export function vocalInserts(take) {
  const off = take.fx === 0 || take.fx === false;
  const out = [], left = [];
  for (const e of Array.isArray(take.chain) ? take.chain : []) {
    if (!e || typeof e !== "object") continue;
    const on = !off && e.on !== false;
    if (e.type === "eq") {
      const bands = [];
      const band = (type, freq, gain, q) => bands.push({ id: newId(), type, freq, gain, q, on: true });
      if (num(+e.lowcut, 0) > 20) band("highpass", +e.lowcut, 0, 0.7);
      if (num(+e.low, 0)) band("lowshelf", 200, +e.low, 0.7);
      if (num(+e.mid, 0)) band("peaking", num(+e.midFreq, 2500), +e.mid, num(+e.midQ, 1));
      if (num(+e.high, 0)) band("highshelf", 8000, +e.high, 0.7);
      out.push({ id: "eq", type: "eq", on, bands });
    } else if (e.type === "limiter") {
      out.push({ id: fxId(), type: "limiter", on, threshold: num(+e.threshold, -12), ceiling: num(+e.ceiling, -1), attack: 2, release: num(+e.release, 120) });
    } else if (e.type === "autotune" || e.type === "sidechain") {
      if (!left.includes(e.type)) left.push(e.type);
    }
  }
  const gain = num(+take.gain, 1);
  if (gain > 0 && Math.abs(gain - 1) > 0.005) out.push({ id: fxId(), type: "gain", on: true, db: round(clamp(20 * Math.log10(gain), -24, 24)) });
  return { fx: out, left };
}

const sampleTrack = (name, sample, fx, mute) => ({
  name: String(name).slice(0, 80), instrument: "sampler", key: 60, steps: emptySteps(), volume: 0.8, mute: !!mute, solo: false, notes: [], sample, fx,
});

export function songFromLibrary({ title, versions = [], takes = [], arrangement = null, sound = null }) {
  const arr = arrangement && arrangement.enabled && Array.isArray(arrangement.clips) && arrangement.clips.length ? arrangement : null;
  const bpm = clamp(num(arrangement && arrangement.bpm, BPM_DEFAULT), 20, 300);
  const list = [...versions].sort((a, b) => num(b.n, 0) - num(a.n, 0));
  const render = (arr && list.find((v) => v.id === arrangement.version_id)) || list[0] || null;
  const tracks = [], clips = [], left = [];

  if (render) {
    const secs = num(render.duration, 0);
    const sample = cleanSample({
      name: "Render v" + render.n, src: `/api/versions/${render.id}/audio`, seconds: secs,
      start: arr ? Math.max(0, num(arrangement.offset, 0)) : 0, bpm: arr ? bpm : 0,
    });
    const i = tracks.push(sampleTrack("Render v" + render.n, sample, insertsOf(sound), false)) - 1;
    if (arr) {
      let beats = 0;
      for (const c of arr.clips) {
        const len = num(c.beats, 0);
        if (len <= 0) continue;
        clips.push({ track: i, lane: 0, start: up(beats / 4), length: Math.max(1 / QB, len / 4), offset: Math.max(0, num(c.from, 0) / 4) });
        beats += len;
      }
    } else {
      clips.push({ track: i, lane: 0, start: 0, length: secs > 0 ? Math.max(1, Math.ceil((secs * bpm) / 240)) : 8, offset: 0 });
    }
  }

  takes.forEach((t, n) => {
    const barSec = 240 / bpm;
    const at = up(num(t.offset, 0) / barSec);
    const trim = Math.max(0, at * barSec - num(t.offset, 0));
    const secs = num(t.duration, 0);
    const name = t.label || t.name || "Vocal " + (n + 1);
    const { fx, left: lost } = vocalInserts(t);
    if (lost.length) left.push({ take: name, kinds: lost });
    const sample = cleanSample({ name, src: `/api/vocals/${t.id}/audio`, seconds: secs, start: trim, bpm: 0 });
    const i = tracks.push(sampleTrack(name, sample, fx, !t.enabled || num(+t.gain, 1) <= 0)) - 1;
    clips.push({ track: i, lane: 1 + (n % (MAX_LANES - 1)), start: at, length: Math.max(1 / QB, up(Math.max(0, secs - trim) / barSec)), offset: 0 });
  });

  const bars = clamp(Math.max(4, ...clips.map((c) => Math.ceil(c.start + c.length))), 1, 64);
  const song = {
    bpm, bars, swing: 0, pattern: 0, mode: "song", clips, automation: [],
    patterns: [{ name: "Pattern 1", tracks: [] }],
    chords: JSON.parse(JSON.stringify(DEFAULT_PROGRESSION)), scripts: defaultScripts(),
    tracks: tracks.length ? tracks : [{ name: "Piano", instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [] }],
  };
  return { text: songToText(song), left };
}

async function get(url, optional) {
  const r = await fetch(url, { credentials: "include" });
  if (r.status === 401 || r.status === 403) throw new Error("signin");
  if (!r.ok) { if (optional) return null; throw new Error("The library said " + r.status + "."); }
  return r.json();
}

export async function fetchSongParts(api, songId) {
  const id = encodeURIComponent(songId);
  const [song, versions, takes, arrangement, sound] = await Promise.all([
    get(`${api}/songs/${id}`, true), get(`${api}/songs/${id}/versions`), get(`${api}/songs/${id}/vocals`),
    get(`${api}/songs/${id}/arrangement`, true), get(`${api}/songs/${id}/sound`, true),
  ]);
  const presets = (sound && sound.presets) || [];
  const cur = presets.find((p) => p.is_current) || presets[0];
  let data = cur ? cur.data : null;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch { data = null; } }
  return {
    title: song && song.song ? song.song.title : "", versions: versions.versions || [], takes: takes.takes || [],
    arrangement: arrangement ? arrangement.arrangement : null, sound: data,
  };
}
