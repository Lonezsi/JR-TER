// The project's History and Bin, as menus: the song's ⋯ (Daw.svelte) opens both, and a long press on
// Undo or Redo opens History. One place builds them so they read the same from wherever they open.
//   History: every undo step with what it changed (history.js describeChange) and when; the current one
//   ticked, the ones Redo could bring back faint above it. Picking a row goes to the song just after it.
//   Bin: deleted patterns (pattern.js, song.buried), each back with a tap, or the bin emptied.
import { showMenu, type MenuItem } from "$lib/menu.svelte";
import { describeChange } from "../../../../web/daw/history.js";
import { unburyPattern, forgetBuried, BURIED_DAYS } from "../../../../web/daw/pattern.js";
import type { DawProject } from "./project.svelte";

const ago = (t: number) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 45 ? "just now" : s < 3600 ? `${Math.round(s / 60) || 1} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

export function historyItems(project: DawProject): MenuItem[] {
  const { past, future, now } = project.historySteps();
  if (!past.length && !future.length) return [{ group: "History" }, { label: "Nothing to undo yet", disabled: true }];
  const rows: MenuItem[] = [{ group: "History" }];
  // the steps Redo could bring back, the furthest first, faint
  for (let i = future.length - 1; i >= 0; i--) {
    const from = i === 0 ? now : future[i - 1].text;
    rows.push({ label: describeChange(from, future[i].text), sub: "undone", icon: "redo", faint: true, run: () => project.jump(i + 1) });
  }
  // the steps behind us, newest first; the newest is where the song is now
  for (let k = past.length - 1; k >= 0; k--) {
    const after = k + 1 < past.length ? past[k + 1].text : now;
    const back = past.length - 1 - k;
    rows.push({ label: describeChange(past[k].text, after), sub: ago(past[k].at), checked: back === 0, run: () => project.jump(-back) });
  }
  rows.push({ label: "As it opened", sub: past.length ? "before all of these" : "where it is now", icon: "undo", checked: !past.length, run: () => project.jump(-past.length) });
  return rows;
}

type Buried = { at: number; pattern: { name?: string; hue?: number } };
export const buriedOf = (project: DawProject): Buried[] => { void project.rev; return ((project.song as unknown as { buried?: Buried[] }).buried) || []; };

export function binItems(project: DawProject): MenuItem[] {
  const buried = buriedOf(project);
  if (!buried.length) return [{ group: "Bin" }, { label: "Nothing in the bin", sub: `deleted patterns wait here ${BURIED_DAYS} days`, disabled: true }];
  const days = (t: number) => Math.floor((Date.now() - t) / 864e5);
  return [
    { group: "Bin" },
    ...buried.map((b, j) => ({
      label: b.pattern.name || "Pattern", icon: "undo",
      sub: `Pattern · deleted ${ago(b.at)} · ${Math.max(1, BURIED_DAYS - days(b.at))} days left`,
      tag: { text: "·", hue: Number.isFinite(b.pattern.hue) ? (b.pattern.hue as number) : 0, label: "its colour" },
      run: () => project.change((s) => { unburyPattern(s as never, j); }),
    })),
    { divider: true as const },
    { label: "Empty the bin", icon: "trash", danger: true, run: () => project.removing("Bin emptied.", (s) => forgetBuried(s as never)) },
  ];
}

export const showHistory = (project: DawProject, anchor: Element) => showMenu(historyItems(project), { anchor });
export const showBin = (project: DawProject, anchor: Element) => showMenu(binItems(project), { anchor });
