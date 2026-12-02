// The effects chain on its own, for pages outside the app (the DAW's mixer). Built with the
// app as /fx.js (vite.config.ts), so it is the same component the song's Effects tab draws,
// not a copy: one way to show and edit effects everywhere.
//
//   await start()                  loads the library's settings once (your saved effect
//                                  presets live there; without them, saving one would
//                                  write over the rest) and puts up the menu, dialog,
//                                  toast and tooltip hosts the chain uses
//   chain(target, props) -> { set(props), destroy() }
//                                  props: { data, ops, focusKey, addable? } (FxChain's)
import { mount, unmount } from "svelte";
import FxChain, { type FxOps } from "$lib/fx/FxChain.svelte";
import MenuHost from "$ui/MenuHost.svelte";
import SheetHost from "$ui/SheetHost.svelte";
import Toasts from "$ui/Toasts.svelte";
import TooltipHost from "$ui/TooltipHost.svelte";
import { loadState } from "$lib/app.svelte";
import type { SoundData, UnitKind } from "$lib/types";

let started: Promise<boolean> | null = null;
export function start(): Promise<boolean> {
  if (started) return started;
  const host = document.createElement("div");
  host.className = "fx-hosts";
  document.body.append(host);
  for (const C of [MenuHost, SheetHost, Toasts, TooltipHost]) mount(C, { target: host });
  return (started = loadState());
}

export interface ChainProps { data: SoundData; ops: FxOps; focusKey: string; addable?: UnitKind[] }
export function chain(target: HTMLElement, props: ChainProps) {
  // Raw: the page hands over a fresh data object after every change, so nothing needs
  // watching deeper than the props themselves.
  let p = $state.raw({ ...props });
  const made = mount(FxChain, { target, props: { get data() { return p.data; }, get ops() { return p.ops; },
    get focusKey() { return p.focusKey; }, get addable() { return p.addable; }, slot: "A" as const } });
  return {
    set(next: Partial<ChainProps>) { p = { ...p, ...next }; },
    destroy() { unmount(made); },
  };
}
