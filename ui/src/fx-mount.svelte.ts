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
//   backdrop(title?)               every .glass on the page made a pane of shader glass, and
//                                  the app's Ground (the shader, its dust and the wash) behind
//                                  the page, with the library's accent, look dials and font,
//                                  as App.svelte puts them up; title gives the wash its hue
import { mount, unmount } from "svelte";
import FxChain, { type FxOps } from "$lib/fx/FxChain.svelte";
import MenuHost from "$ui/MenuHost.svelte";
import SheetHost from "$ui/SheetHost.svelte";
import Toasts from "$ui/Toasts.svelte";
import TooltipHost from "$ui/TooltipHost.svelte";
import { app, loadState } from "$lib/app.svelte";
import Ground from "./shell/Ground.svelte";
import { accent, applyLook, wearFont, setGround } from "$lib/look.svelte";
import { hue } from "$lib/util";
import { pane, glassGL } from "$lib/glass/glass.svelte";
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

let grounded = false;
export async function backdrop(title?: string) {
  // The page's .glass panes are shader glass, as the app's are (use:pane): blurred ground behind them.
  for (const el of document.querySelectorAll<HTMLElement>(".glass")) pane(el);
  if (!grounded) {
    grounded = true;
    // Under everything the page draws, and never in its way.
    const host = document.createElement("div");
    host.className = "fx-ground";
    host.style.cssText = "position:fixed;inset:0;z-index:-1;pointer-events:none";
    document.body.prepend(host);
    mount(Ground, { target: host });
    // Held still: the DAW's panes cover nearly the whole screen, so redrawing the blur under them
    // on every frame (as the app does under its few bars) is most of a weak GPU's time. Held, the
    // picture is drawn once and again only when a pane moves, as it is under the app's sheets.
    // A moment first, so the dust is in the picture it holds.
    setTimeout(() => glassGL.hold(host, true), 1200);
  }
  if (!(await start())) return;
  accent.refresh();
  applyLook(app.settings);
  wearFont(app.summary.appearance);
  setGround(null, title ? hue(title) : null);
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
