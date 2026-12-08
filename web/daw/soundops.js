// soundops.js: what a track sounds like, and swapping it, with no page. The app's one sound
// picker (ui/src/views/daw/SoundPicker.svelte, on the track's row in the Roll, Drumroll, Mixer
// and Layout) uses these; tests/daw/soundops.test.mjs reads them.
//
//   SYNTHS                    the synth's sounds as picker choices
//   JSYNTHS                   the JR!TER synth's six presets as picker choices (jsynth.js)
//   jsynthTrack(preset)       a new track playing that preset
//   soundOf(track)            { kind: "synth", name, label } | { kind: "jsynth", name, label } | { kind: "sample", label } | { kind: "none", label }
//   songSounds(song, except)  the samples on the song's other tracks, one per src: [{ label, sample }]
//   setSound(song, i, choice) give track i another sound; choice is { kind: "synth", name },
//                             { kind: "jsynth", preset } or { kind: "sample", sample }. Gives true when something changed.
//   trackHue(i)               track i's hue (0-359), the colour of its instrument mark and its Layout clips
//   instrumentGlyph(sound)    the mark's icon for a soundOf() result: inst-sample|inst-jsynth|inst-keys|inst-drums|inst-none
//
// A swap changes the sound and nothing else: notes, the key, the pattern notes and every
// mixer setting (volume, pan, mute, solo, out, sends, fx) stay. A track still called by its old
// sound ("Piano", the old sample's name, "Track 3") takes the new sound's name; a name of your own
// stays. Going to a synth drops the sample, unless audio clips on the Layout still play it.
import { INSTRUMENTS } from "./synth.js";
import { cleanSample } from "./sampler.js";
import { PRESETS, presetSynth } from "./jsynth.js";

const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const SYNTHS = INSTRUMENTS.map((name) => ({ kind: "synth", name, label: title(name) }));
export const JSYNTHS = PRESETS.map((p) => ({ kind: "jsynth", preset: p.name, label: p.name }));

export function jsynthTrack(preset) {
  const synth = presetSynth(preset);
  if (!synth) return null;
  return { name: synth.name, instrument: "jsynth", key: 60, volume: 0.8, mute: false, solo: false, notes: [], synth };
}

export function soundOf(track) {
  if (!track) return { kind: "none", label: "No sound yet" };
  if (track.instrument === "sampler") return track.sample ? { kind: "sample", label: String(track.sample.name || "Sample") } : { kind: "none", label: "No sound yet" };
  if (track.instrument === "jsynth") return { kind: "jsynth", name: "jsynth", label: String((track.synth && track.synth.name) || "JR!TER synth") };
  const name = String(track.instrument || "piano");
  return { kind: "synth", name, label: title(name) };
}

// The instrument mark (ui/src/views/daw/InstrumentMark.svelte): a disc in the track's hue with a
// glyph used only for instruments. The Layout colours a track's clips with the same hue.
export function trackHue(i) { return (((Number(i) || 0) * 67 + 200) % 360 + 360) % 360; }
export function instrumentGlyph(sound) {
  const k = sound && sound.kind;
  if (k === "sample") return "inst-sample";
  if (k === "jsynth") return "inst-jsynth";
  if (k === "synth") return sound.name === "drums" ? "inst-drums" : "inst-keys";
  return "inst-none";
}

export function songSounds(song, except = -1) {
  const seen = new Set(), out = [];
  (song.tracks || []).forEach((t, i) => {
    if (i === except || !t.sample || !t.sample.src || seen.has(t.sample.src)) return;
    seen.add(t.sample.src);
    out.push({ label: String(t.sample.name || "Sample"), sample: t.sample });
  });
  return out;
}

export function setSound(song, i, choice) {
  const t = song.tracks && song.tracks[i];
  if (!t || !choice) return false;
  const was = soundOf(t);
  let label;
  if (choice.kind === "synth") {
    if (!INSTRUMENTS.includes(choice.name)) return false;
    if (t.instrument === choice.name) return false;
    t.instrument = choice.name;
    delete t.synth;
    const used = ((song.clips || [])).some((c) => c && c.track === i);
    if (!used) delete t.sample;
    label = title(choice.name);
  } else if (choice.kind === "jsynth") {
    const synth = presetSynth(choice.preset);
    if (!synth) return false;
    if (t.instrument === "jsynth" && JSON.stringify(t.synth) === JSON.stringify(synth)) return false;
    t.instrument = "jsynth";
    t.synth = synth;
    const used = ((song.clips || [])).some((c) => c && c.track === i);
    if (!used) delete t.sample;
    label = synth.name;
  } else if (choice.kind === "sample") {
    const s = cleanSample(choice.sample && JSON.parse(JSON.stringify(choice.sample)));
    if (!s) return false;
    if (t.instrument === "sampler" && t.sample && JSON.stringify(t.sample) === JSON.stringify(s)) return false;
    t.instrument = "sampler";
    delete t.synth;
    t.sample = s;
    label = s.name;
  } else return false;
  const name = String(t.name || "");
  if (!name || /^Track \d+$/.test(name) || name.toLowerCase() === was.label.toLowerCase()) t.name = label;
  return true;
}
