// One icon per idea in the DAW. MEANING lists every icon ui/src/views/daw uses and what it
// means there; an icon not on the list fails, so a new one has to say what it stands for, and
// no two ideas may share one. The drawings are in ui/src/ui/Icon.svelte.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const MEANING = {
  // Places and things
  roll: "the Roll (piano roll): its tab, its piano-roll mode, editing a clip there",
  timeline: "the Layout, the whole song in time: its tab, Song mode, rendering the song, a clip on it",
  mixer: "the Mixer tab",
  render: "rendering to audio, and a rendered sound",
  pattern: "a pattern: Pattern mode, rendering the pattern, a MIDI file",
  steps: "the drum grid",
  chords: "Chords: the dialog and a chord",
  voicing: "a chord's voicing",
  list: "the progression as text",
  script: "a note script",
  dsp: "a sound script (an effect made of code)",
  eq: "a mixer effect",
  plug: "a plugin",
  projects: "the DAW's projects",
  songs: "a song in the library",
  inbox: "the Inbox",
  wave: "a sound, an audio clip",
  mic: "a vocal take",
  folder: "a folder of sounds",
  sidebar: "the Browser (the sidebar)",
  settings: "an instrument's settings",
  keyboard: "playing notes on the computer keyboard",
  "inst-keys": "a synth instrument",
  "inst-drums": "a drum instrument, a drum channel",
  "inst-jsynth": "a JR!TER synth",
  "inst-sample": "a one-shot as an instrument",
  sparkle: "a ready-made drum kit",
  // Transport and modes
  play: "play, hear",
  stop: "stop",
  record: "record",
  repeat: "the loop",
  tile: "a clip repeats its pattern when made longer (and Play at normal speed)",
  stretch: "a clip stretches its notes when made longer",
  // Tools and settings
  pen: "the Draw tool",
  knife: "the Slice tool: cut notes in two",
  "note-plain": "a normal note (the note type)",
  glide: "a glidy note: it slides into its pitch (the note type, the picked notes' Glide)",
  chop: "Chop: cut notes into a rhythm",
  eraser: "the Delete tool",
  select: "the Select tool",
  magnet: "snap",
  quantize: "quantize note starts to the snap",
  highlight: "highlight scale or keys",
  pitch: "the root note",
  velocity: "velocity",
  cents: "fine pitch in cents",
  swing: "swing",
  shuffle: "a step that plays a random note",
  automation: "automate a knob",
  "zoom-in": "zoom in time (wider), and the Zoom menu",
  "zoom-out": "zoom out in time (narrower)",
  "rows-taller": "taller rows or lanes",
  "rows-shorter": "shorter rows or lanes",
  normalize: "normalize the render",
  split: "one per instrument: split a pattern, render stems",
  scissors: "cut a clip",
  // Routing
  route: "where a strip's sound goes (its output)",
  send: "send part of a strip's sound to a bus",
  volume: "the master, what you hear",
  bolt: "a sidechain (ducking)",
  lock: "a trusted plugin site",
  external: "open in its own window",
  // Generic actions
  plus: "add, new, more",
  minus: "less",
  close: "close, take off, deselect",
  check: "accept, keep what is shown (Chop)",
  refresh: "back to the start settings (Chop's Reset)",
  trash: "delete",
  copy: "duplicate",
  paste: "put what was copied here",
  save: "kept with your account (saved channels)",
  edit: "rename",
  palette: "colour",
  undo: "undo, and bring back something deleted",
  redo: "redo",
  history: "the list of steps back and forward",
  more: "more actions",
  drag: "drag to reorder",
  upload: "open or import a file",
  download: "save or download a file",
  doc: "the project as text",
  "arrow-up": "move it up (a note a semitone, a card in a chain)",
  "arrow-down": "move it down",
  "arrow-left": "move it earlier",
  "arrow-right": "move it later",
  "chev-down": "open a list",
  "chev-right": "unfold a folder",
};

const PATHS = {};
for (const m of read("ui/src/ui/Icon.svelte").matchAll(/^\s+"?([a-z0-9-]+)"?: "([^"]+)"/gm)) PATHS[m[1]] = m[2];

// Every icon name in an icon position in views/daw: <Icon name="x">, <Icon name={a ? "x" : "y"}>,
// `icon: ...` in menus and options, and the browser's KIND_ICON table.
const DIR = "ui/src/views/daw";
const files = fs.readdirSync(path.join(ROOT, DIR)).filter((f) => /\.(svelte|ts)$/.test(f));
function iconsIn(s) {
  const exprs = [...s.matchAll(/<Icon name="([^"]+)"/g)].map((m) => `"${m[1]}"`)
    .concat([...s.matchAll(/<Icon name=\{([^}]*)\}/g)].map((m) => m[1]))
    .concat([...s.matchAll(/\bicon: ([^,}\n]*)/g)].map((m) => m[1]))
    .concat([...s.matchAll(/KIND_ICON[^=]*= (\{[^}]*\})/g)].map((m) => m[1].replace(/\w+: /g, "")));
  const out = new Set();
  for (const e of exprs) for (const m of e.matchAll(/"([a-z0-9-]+)"/g)) if (PATHS[m[1]]) out.add(m[1]);
  return out;
}
const used = new Set(files.flatMap((f) => [...iconsIn(read(`${DIR}/${f}`))]));
const line = (f, has) => read(`${DIR}/${f}`).split("\n").find((l) => l.includes(has)) ?? "";

test("every icon the DAW uses says what it means, and every listed one is drawn", () => {
  assert.ok(used.size > 40, "the scan finds the DAW's icons");
  for (const n of used) assert.ok(MEANING[n], `${n} is used in ${DIR}: add it to MEANING with what it means`);
  for (const n of Object.keys(MEANING)) assert.ok(PATHS[n], `${n} is drawn in Icon.svelte`);
});

test("no two of the DAW's icons are the same drawing", () => {
  const seen = new Map();
  for (const n of used) {
    assert.ok(!seen.has(PATHS[n]), `${n} and ${seen.get(PATHS[n])} are the same drawing`);
    seen.set(PATHS[n], n);
  }
});

test("the old double meanings stay apart", () => {
  for (const n of ["grid", "album", "piano", "crop"]) assert.ok(!used.has(n), `${n} is not used in the DAW`);
  assert.match(line("Roll.svelte", 'aria-label="Quantize"'), /name="quantize"/);
  assert.match(line("Roll.svelte", '"Taller rows"'), /icon: "rows-taller"/);
  assert.match(line("Layout.svelte", '"Taller lanes"'), /icon: "rows-taller"/);
  assert.match(line("Roll.svelte", '"Fine pitch"'), /icon: "cents"/);
  assert.match(line("Daw.svelte", 'label: "Pattern"'), /icon: "pattern"/);
  assert.match(line("Render.svelte", 'label: "Pattern"'), /icon: "pattern"/);
  assert.match(line("Layout.svelte", 'label: "Repeat"'), /icon: "tile"/);
  assert.match(line("Chords.svelte", 'label: "Voicing"'), /icon: "voicing"/);
  const views = read(`${DIR}/project.svelte.ts`);
  for (const [label, icon] of [["Roll", "roll"], ["Layout", "timeline"], ["Mixer", "mixer"], ["Render", "render"]])
    assert.ok(views.includes(`label: "${label}", icon: "${icon}"`), `the ${label} tab wears ${icon}`);
});

test("the sidebar's DAW entry wears the DAW icon, drawn apart from the Mixer's", () => {
  assert.match(read("ui/src/shell/Sidebar.svelte"), /label: "D\^W", icon: "daw"/);
  assert.notEqual(PATHS.daw, PATHS.mixer);
  assert.ok(!used.has("daw"), "inside the DAW the mark, not the icon, stands for it");
});
