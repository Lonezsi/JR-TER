/* The library as a menu tree that loads as you open it (MenuItem.load in lib/menu.svelte.ts).
 *
 * libraryMenu(pick) gives the entries the instrument chip's replace menu ends with:
 *   Your one-shots   -> folders -> sounds        (fetched when "Your one-shots" opens)
 *   This PC          -> folders -> sounds        (the JRITER window only)
 *   Samples          -> Renders waiting, each song -> its takes and vocals  (a song's sounds are fetched when it opens)
 * Nothing is read until you open it, so a library of thousands costs nothing to open the menu. */
import type { MenuItem } from "$lib/menu.svelte";
import { librarySongs, soundsOf, waitingRenders, mySamples, type LibSound } from "../../../../web/daw/library.js";
import { desktopPair, pcSounds } from "../../../../web/daw/thispc.js";
import { soundTree, sampleOf, type SoundNode } from "../../../../web/daw/samplerops.js";
import { SYNTHS, JSYNTHS, soundOf, songSounds, instrumentGlyph, type SoundChoice } from "../../../../web/daw/soundops.js";
import { toast } from "$lib/toast.svelte";
import type { DawProject } from "./project.svelte";

const count = (n: number) => `${n} ${n === 1 ? "sound" : "sounds"}`;

/** One folder's contents: its folders (each opening its own list) and then its sounds. */
export function nodeItems(node: SoundNode, pick: (x: LibSound) => void): MenuItem[] {
  return [
    ...node.dirs.map((d): MenuItem => ({ label: d.name, icon: "folder", sub: count(d.n), items: [], load: async () => nodeItems(d.node, pick) })),
    ...node.sounds.map((x): MenuItem => ({ label: x.name, icon: "wave", run: () => pick(x) })),
  ];
}
const soundItems = (list: LibSound[], pick: (x: LibSound) => void): MenuItem[] =>
  list.filter((x) => x.kind !== "midi").map((x): MenuItem => ({ label: x.name, icon: "wave", run: () => pick(x) }));

export function libraryMenu(pick: (x: LibSound) => void, opts: { share?: string } = {}): MenuItem[] {
  if (opts.share) return [];
  const tree = (read: () => Promise<LibSound[]>, prefix: string) => async () =>
    nodeItems(soundTree((await read()).filter((x) => x.kind !== "midi"), prefix, ""), pick);
  return [
    { label: "Your one-shots", icon: "folder", items: [], load: tree(mySamples, "shot:") },
    desktopPair(localStorage) ? { label: "This PC", icon: "folder", items: [], load: tree(pcSounds, "pcd:") } : null,
    { label: "Samples", icon: "wave", sub: "Renders and each song's takes", items: [], load: async () => [
      { label: "Renders waiting", icon: "album", items: [], load: async () => soundItems(await waitingRenders(), pick) },
      ...(await librarySongs()).map((s): MenuItem => ({ label: s.title, icon: "songs", items: [], load: async () => soundItems(await soundsOf(s.id), pick) })),
    ] },
  ];
}

/** The synths, presets, the song's sounds and the library, as one menu. `pick` gets a synth or preset or in-song
 *  sample, `lib` a library sound; `cur` ticks what is playing now (none for a new instrument). */
function soundChoices(project: DawProject, except: number, cur: ReturnType<typeof soundOf> | null,
  pick: (c: SoundChoice) => void, lib: (x: LibSound) => void, browser: MenuItem): MenuItem[] {
  const inSong = songSounds(project.song, except);
  return [
    { group: "Synth" },
    ...SYNTHS.map((x) => ({ label: x.label, icon: x.name === "drums" ? "grid" : "piano", checked: !!cur && cur.kind === "synth" && cur.name === x.name,
      run: () => pick({ kind: "synth", name: x.name }) })),
    { group: "JR!TER synth" },
    ...JSYNTHS.map((x) => ({ label: x.label, icon: "inst-jsynth", checked: !!cur && cur.kind === "jsynth" && cur.label === x.label,
      run: () => pick({ kind: "jsynth", preset: x.preset }) })),
    inSong.length > 0 && { group: "Sounds in this song" },
    ...inSong.map((x) => ({ label: x.label, icon: "wave", checked: !!cur && cur.kind === "sample" && cur.label === x.label,
      run: () => pick({ kind: "sample", sample: x.sample }) })),
    { divider: true },
    ...libraryMenu(lib, { share: project.share }),
    browser,
  ];
}

/** The replace menu of a track's instrument (the Roll's "Swap this sound", the empty sampler's "Pick a sound"). Built when it opens. */
export function instrumentMenu(project: DawProject, track: number, then?: () => void): MenuItem[] {
  return soundChoices(project, track, soundOf(project.song.tracks[track]),
    (c) => project.setSound(track, c),
    (x) => { if (sampleOf(x)) project.replaceWith(track, x); },
    { label: "Pick from the Browser…", icon: "sidebar", sub: "The next sound you add there",
      run: () => { project.swapTo = track; project.sel = track; then?.(); toast("Tap a sound in the Browser (the sidebar) to put it on this track."); } });
}

/** Every sound, each one added as a NEW track (so a sound can be in the song twice). */
export function newInstrumentMenu(project: DawProject): MenuItem[] {
  return soundChoices(project, -1, null,
    (c) => project.addInstrument(c),
    (x) => { project.swapTo = null; void project.addSampler(x); },
    { label: "Pick from the Browser…", icon: "sidebar", sub: "The next sound you add there",
      run: () => { project.swapTo = null; toast("Tap a sound in the Browser (the sidebar) to add it as a new track."); } });
}

/** The Roll's instrument dropdown: the song's instruments, then New, Duplicate and Swap. */
export function trackMenu(project: DawProject): MenuItem[] {
  const tracks = project.song.tracks;
  const cur = tracks[project.sel];
  // The open pattern's notes are in the tracks (pattern.js usePattern): the instruments that
  // play in it come first, each with how many notes; the rest of the song's follow.
  const pats = project.song.patterns as { name?: string }[] | undefined, k = Number(project.song.pattern) || 0;
  const pname = pats?.[k]?.name || `Pattern ${k + 1}`;
  const row = (t: (typeof tracks)[number], i: number, n: number): MenuItem => {
    const snd = soundOf(t);
    return { label: String(t.name), sub: snd.label, icon: instrumentGlyph(snd), hint: n ? `${n} ${n === 1 ? "note" : "notes"}` : undefined,
      checked: i === project.sel, run: () => { project.sel = i; } };
  };
  const all = tracks.map((t, i) => ({ t, i, n: ((t.notes as unknown[] | undefined) || []).length }));
  const used = all.filter((x) => x.n > 0), rest = all.filter((x) => x.n === 0);
  return [
    ...(used.length ? [{ group: `Playing in ${pname}` }, ...used.map((x) => row(x.t, x.i, x.n))] : []),
    ...(rest.length ? [{ group: used.length ? "Not in this pattern" : `Nothing plays in ${pname} yet` }, ...rest.map((x) => row(x.t, x.i, 0))] : []),
    { divider: true },
    { label: "New instrument", icon: "plus", sub: "Any synth or sound, as a new track", items: [], load: async () => newInstrumentMenu(project) },
    cur && { label: `Duplicate ${cur.name}`, icon: "copy", sub: "A copy with its sound, settings and notes", run: () => project.duplicateTrack(project.sel) },
    cur && { label: "Swap this sound", sub: `Replace what ${cur.name} plays`, items: [], load: async () => instrumentMenu(project, project.sel) },
  ];
}
