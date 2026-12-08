// The Add window and the instrument window (sampler or JR!TER synth) are the app's own sheets
// (lib/dialog, drawn by ui/SheetHost.svelte), like Chords and Script: one glass modal, one way to close,
// Back on a phone, the page behind inert. SoundDialogs.svelte opens and closes them as
// project.adding / project.editing change. Both carry keyplay, so the Keys switch keeps playing.
import { sheet, sheets } from "$lib/dialog.svelte";
import AddWindow from "./AddWindow.svelte";
import InstrumentWindow from "./InstrumentWindow.svelte";
import InstrumentMark from "./InstrumentMark.svelte";
import { soundOf, trackHue, instrumentGlyph } from "../../../../web/daw/soundops.js";
import { FX } from "../../../../web/daw/mixer.js";
import type { DawProject } from "./project.svelte";

const ours = (project: DawProject, body: unknown) => sheets.stack.filter((s) => s.body === body && s.props?.project === project);

// The instrument mark before the title: the track's own, or for a sound or preset being added, the
// mark of the track it would become (the next one).
const markFor = (hue: number, glyph: string) => ({ body: InstrumentMark, props: { hue, glyph, size: "lg" } });
function addLead(project: DawProject) {
  const p = project.adding;
  if (p?.kind === "sound") return markFor(trackHue(project.song.tracks.length), "inst-sample");
  if (p?.kind === "jsynth") return markFor(trackHue(project.song.tracks.length), "inst-jsynth");
  return undefined;
}

function addTitle(project: DawProject): { title: string; sub: string } {
  const p = project.adding;
  if (!p) return { title: "Add", sub: "" };
  if (p.kind === "jsynth") return { title: p.preset, sub: "JR!TER synth" };
  if (p.kind === "fx") return { title: p.name || FX[p.type]?.label || (p.type === "wam" ? "Plugin" : p.type), sub: p.type === "wam" ? "Plugin" : p.type === "dsp" ? "Sound script" : "Effect" };
  return { title: p.sound.name, sub: p.kind === "midi" ? "MIDI file" : "Sound" };
}

export function openAddSheet(project: DawProject) {
  if (ours(project, AddWindow).length) return;
  const { title, sub } = addTitle(project);
  sheet({ title, sub, lead: addLead(project), confirm: "", cancel: "Close", keyplay: true, tag: "add-sheet", body: AddWindow, props: { project } })
    .then(() => { if (project.adding) project.closeAdd(); });
}
export function closeAddSheet(project: DawProject) { for (const s of ours(project, AddWindow)) s.resolve(null); }

/** Open track i's instrument window; one open at a time, so another track's replaces it. */
export function openInstrumentSheet(project: DawProject, i: number) {
  const t = project.song.tracks[i];
  if (!t) return;
  if (ours(project, InstrumentWindow).some((s) => s.props?.track === i)) return;
  closeInstrumentSheet(project);
  const sound = soundOf(t), kind = t.instrument === "jsynth" ? "JR!TER synth" : "Sampler";
  sheet({ title: String(t.name), sub: sound.kind === "sample" || sound.kind === "jsynth" ? `${sound.label} · ${kind}` : kind, lead: markFor(trackHue(i), instrumentGlyph(sound)), wide: true, confirm: "", cancel: "Close", keyplay: true, tag: "instrument-sheet", body: InstrumentWindow, props: { project, track: i } })
    .then(() => { if (project.editing === i) project.editing = null; });
}
export function closeInstrumentSheet(project: DawProject) { for (const s of ours(project, InstrumentWindow)) s.resolve(null); }
