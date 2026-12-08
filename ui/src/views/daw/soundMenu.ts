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
import { soundTree, type SoundNode } from "../../../../web/daw/samplerops.js";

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
    { label: "Samples", icon: "songs", sub: "Renders and each song's takes", items: [], load: async () => [
      { label: "Renders waiting", icon: "album", items: [], load: async () => soundItems(await waitingRenders(), pick) },
      ...(await librarySongs()).map((s): MenuItem => ({ label: s.title, icon: "songs", items: [], load: async () => soundItems(await soundsOf(s.id), pick) })),
    ] },
  ];
}
