// samplerops.js: the sampler's pure bits, with no page. daw.js and the app's #/daw Browser share
// them, and tests/daw/samplerops.test.mjs reads them.
//
//   sampleOf(sound, read?) / samplerTrack(sound, read?): a library sound as a sampler instrument (see sampler.js)
//   addSamplerTo(song, sel, sound, read?): puts it on the picked empty sampler track or on a new one; returns the track index
//   resampledSample(s, src, seconds, len, st, rate): the instrument's sample after Resample (new sound, same settings)
//   matches(x, query, where): does a sound match the Browser's filter (name, folder, where it lives)
//   soundTree(sounds, prefix, query): sounds nested by their " / " folder path, as data
import { cleanSample } from "./sampler.js";

// `read` is what the Browser heard (ui/src/lib/audio/soundread.ts), optional: a sure one-shot read sets the root
// note, a sure loop read sets the tempo, and the read's one-shot/loop wins over the folder it sits in.
const SURE = 0.6;
export const sampleOf = (sound, read) => cleanSample({
  name: sound.name, src: sound.src, seconds: sound.seconds || 0, start: 0, end: 0, slices: [],
  root: read && read.type === "oneshot" && read.fit >= SURE ? read.note : 60,
  bpm: read && read.type === "loop" && read.bpmFit >= SURE ? read.bpm : 0,
  oneshot: read ? read.type === "oneshot" : sound.kind === "oneshot",
});
export const samplerTrack = (sound, read) => ({ name: sound.name, instrument: "sampler", key: 60, volume: 0.8, mute: false, solo: false, notes: [], sample: sampleOf(sound, read) });

export function addSamplerTo(song, sel, sound, read) {
  const at = song.tracks[sel];
  if (at && at.instrument === "sampler" && !at.sample) { at.sample = sampleOf(sound, read); at.name = sound.name; return sel; }
  song.tracks.push(samplerTrack(sound, read));
  return song.tracks.length - 1;
}

export function resampledSample(s, src, seconds, len, st, rate) {
  return cleanSample({
    ...s, name: (s.name + " resampled").slice(0, 80), src, seconds, start: 0, end: 0,
    slices: s.slices.map((c) => ((c - s.start) * st) / rate).filter((c) => c > 0 && c < len),
    pitch: 0, stretch: 1, env: null, bpm: s.bpm ? Math.round(((s.bpm * rate) / st) * 100) / 100 : 0,
  });
}

export function matches(x, query, where) {
  const q = String(query || "").trim().toLowerCase();
  return !q || (x.name + " " + (x.folder || "") + " " + (where || "")).toLowerCase().includes(q);
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });

// { n, sounds, dirs: [{ name, key, n, node }] }. A key is prefix + path + "/" so a path is never a prefix of its neighbour's.
export function soundTree(sounds, prefix, query) {
  const node = () => ({ n: 0, sounds: [], dirs: [], map: new Map() });
  const root = node();
  for (const x of sounds) {
    if (!matches(x, query)) continue;
    let at = root; at.n++;
    let path = "";
    for (const part of String(x.folder || "").split(" / ").filter(Boolean)) {
      path += part + "/";
      if (!at.map.has(part)) { const d = { name: part, key: prefix + path, n: 0, node: node() }; at.map.set(part, d); at.dirs.push(d); }
      const d = at.map.get(part); d.n++; at = d.node;
    }
    at.sounds.push(x);
  }
  const sort = (n) => { n.dirs.sort(byName); for (const d of n.dirs) sort(d.node); };
  sort(root);
  const strip = (n) => ({ n: n.n, sounds: n.sounds, dirs: n.dirs.map((d) => ({ name: d.name, key: d.key, n: d.n, node: strip(d.node) })) });
  return strip(root);
}
