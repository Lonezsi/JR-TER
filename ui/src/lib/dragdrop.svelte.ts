/* Pick a thing up and drop it where it makes sense, with a mouse or a thumb.
 *
 * The browser's own drag and drop does nothing on a touch screen, so this one is pointer based.
 *   use:dragSource={{ payload, label, icon }}   a row you can carry: a mouse drags after a few pixels,
 *                                               a finger after holding it still for a moment (a quick
 *                                               move first is the list scrolling). A press that never
 *                                               drags is a plain click, left to the element.
 *   use:dropTarget={{ accepts, drop }}          a place that takes some payloads. While something is
 *                                               carried, every place that takes it is marked
 *                                               (data-drop-ok) and the one under the pointer lights up
 *                                               (data-drop-over); DragGhost.svelte draws the outlines
 *                                               and the chip that follows the pointer.
 *   use:springOpen={open}                       a bar whose children carry data-spring="key": hold something
 *                                               carried over one for a moment and open(key) runs (the
 *                                               DAW's view tabs switch this way, the drop places follow).
 * Escape puts the thing back. The phone's drawer closes when something is picked up, so the room
 * underneath can be reached. The deciding (scroll or drag) is web/daw/dragpick.js. */
import { decide, holdOver, HOLD_MS } from "../../../web/daw/dragpick.js";
import type { LibSound } from "../../../web/daw/library.js";
import { shell } from "../shell/state.svelte";

export type Payload =
  | { kind: "sound"; sound: LibSound }
  | { kind: "midi"; sound: LibSound }
  | { kind: "jsynth"; preset: string }
  | { kind: "fx"; type: string; name?: string; code?: string };

export interface Carried { payload: Payload; label: string; icon: string }

export interface Zone { x: number; y: number; w: number; h: number; r: string; over: boolean; label: string }

/** What is being carried right now, where the pointer is, and the places that take it (drawn by DragGhost). */
export const carrying = $state<{ now: Carried | null; x: number; y: number; zones: Zone[]; over: string }>({ now: null, x: 0, y: 0, zones: [], over: "" });

interface Target { accepts(p: Payload): boolean; drop(p: Payload, at: { x: number; y: number }): void; label?(p: Payload): string }
const targets = new Map<HTMLElement, Target>();

/** The innermost target under a point that takes this payload. */
function targetAt(x: number, y: number, p: Payload): HTMLElement | null {
  for (let el = document.elementFromPoint(x, y) as HTMLElement | null; el; el = el.parentElement) {
    const t = targets.get(el);
    if (t && t.accepts(p)) return el;
  }
  return null;
}

const SPRING_MS = 600;
const springs = new Map<HTMLElement, (key: string) => void>();
let springEl: HTMLElement | null = null;
let springTimer: ReturnType<typeof setTimeout> | undefined;

function unspring() {
  clearTimeout(springTimer);
  springEl?.removeAttribute("data-spring-wait");
  springEl = null;
}
/** Is the pointer over a data-spring child of a springOpen bar? Start (or keep) the wait; leaving cancels it. */
function spring(x: number, y: number) {
  let el = document.elementFromPoint(x, y) as HTMLElement | null;
  let key: string | undefined;
  while (el && !(key = el.dataset?.spring)) el = el.parentElement;
  let bar: HTMLElement | null = el;
  while (bar && !springs.has(bar)) bar = bar.parentElement;
  if (!el || key === undefined || !bar) { unspring(); return; }
  if (el === springEl) return;
  unspring();
  springEl = el;
  el.setAttribute("data-spring-wait", "");
  const open = springs.get(bar)!, k = key;
  springTimer = setTimeout(() => {
    unspring();
    open(k);
    // the new view mounts its drop places a frame later: mark and measure them again
    requestAnimationFrame(() => { if (held) { light(null); mark(held); } });
  }, SPRING_MS);
}
export function springOpen(node: HTMLElement, open: (key: string) => void) {
  springs.set(node, open);
  return {
    update(next: (key: string) => void) { springs.set(node, next); },
    destroy() { springs.delete(node); },
  };
}

let lit: HTMLElement | null = null;
let held: Payload | null = null;
let frame = 0;

/** Where a target really shows: its box cut to every ancestor that clips it, and to the screen. */
function visibleRect(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  let l = Math.max(0, r.left), t = Math.max(0, r.top), rt = Math.min(innerWidth, r.right), b = Math.min(innerHeight, r.bottom);
  for (let up = el.parentElement; up; up = up.parentElement) {
    const o = getComputedStyle(up);
    if (o.overflowX === "visible" && o.overflowY === "visible") continue;
    const c = up.getBoundingClientRect();
    l = Math.max(l, c.left); t = Math.max(t, c.top); rt = Math.min(rt, c.right); b = Math.min(b, c.bottom);
  }
  return rt - l > 8 && b - t > 8 ? { x: l, y: t, w: rt - l, h: b - t } : null;
}
/** The outlines are drawn from these boxes, on a layer above the page, so nothing can cut them off. */
function measure() {
  frame = 0;
  const zones: Zone[] = [];
  let over = "";
  if (held) for (const [el, t] of targets) {
    if (!t.accepts(held) || !el.isConnected) continue;
    const v = visibleRect(el);
    if (!v) continue;
    const label = t.label?.(held) ?? "", isOver = el === lit;
    if (isOver) over = label;
    zones.push({ ...v, r: getComputedStyle(el).borderRadius || "8px", over: isOver, label });
  }
  carrying.zones = zones;
  carrying.over = over;
}
function remeasure() { if (held && !frame) frame = requestAnimationFrame(measure); }
function light(el: HTMLElement | null) {
  if (lit === el) return;
  lit?.removeAttribute("data-drop-over");
  lit = el;
  lit?.setAttribute("data-drop-over", "");
  measure();
}
function mark(p: Payload | null) {
  held = p;
  for (const [el, t] of targets) {
    if (p && t.accepts(p)) el.setAttribute("data-drop-ok", ""); else el.removeAttribute("data-drop-ok");
  }
  if (p) {
    window.addEventListener("scroll", remeasure, true);
    window.addEventListener("resize", remeasure);
    measure();
  } else {
    window.removeEventListener("scroll", remeasure, true);
    window.removeEventListener("resize", remeasure);
    cancelAnimationFrame(frame); frame = 0;
    carrying.zones = []; carrying.over = "";
    light(null);
  }
}

export function dropTarget(node: HTMLElement, opts: Target) {
  targets.set(node, opts);
  if (held && opts.accepts(held)) { node.setAttribute("data-drop-ok", ""); remeasure(); }
  return {
    update(next: Target) { targets.set(node, next); },
    destroy() { targets.delete(node); node.removeAttribute("data-drop-ok"); node.removeAttribute("data-drop-over"); if (lit === node) lit = null; },
  };
}

interface Source { payload: () => Payload | null; label: string; icon: string }

export function dragSource(node: HTMLElement, opts: Source) {
  let cur = opts;
  let id = -1, pointer = "mouse", x0 = 0, y0 = 0, t0 = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false, on = false, payload: Payload | null = null;

  const vibrate = () => { try { navigator.vibrate?.(10); } catch { /* refused */ } };
  function end() {
    clearTimeout(timer);
    unspring();
    if (on) {
      on = false;
      carrying.now = null;
      document.documentElement.removeAttribute("data-carrying");
      mark(null);
      window.removeEventListener("keydown", esc, true);
    }
    held = false; id = -1; payload = null;
    node.removeAttribute("data-held");
  }
  const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); swallowClick(); end(); } };
  function swallowClick() {
    const eat = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", eat, { capture: true }), 400);
  }
  function start(e: PointerEvent) {
    payload = cur.payload();
    if (!payload) { end(); return; }
    on = true;
    carrying.now = { payload, label: cur.label, icon: cur.icon };
    carrying.x = e.clientX; carrying.y = e.clientY;
    document.documentElement.setAttribute("data-carrying", "");
    shell.drawer = false;
    try { node.setPointerCapture(e.pointerId); } catch { /* it ends with the press anyway */ }
    window.addEventListener("keydown", esc, true);
    mark(payload);
    if (!held) vibrate();
  }

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || id !== -1) return;
    id = e.pointerId; pointer = e.pointerType; x0 = e.clientX; y0 = e.clientY; t0 = e.timeStamp;
    held = false;
    // The moves must keep coming to this row once the pointer has left it (a touch has this already).
    try { node.setPointerCapture(e.pointerId); } catch { /* the press still works without it */ }
    if (pointer !== "mouse") {
      timer = setTimeout(() => { held = true; node.setAttribute("data-held", ""); vibrate(); }, HOLD_MS);
    }
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    if (on) {
      carrying.x = e.clientX; carrying.y = e.clientY;
      if (payload) { light(targetAt(e.clientX, e.clientY, payload)); spring(e.clientX, e.clientY); }
      return;
    }
    const ms = e.timeStamp - t0;
    const what = decide({ pointer, dx: e.clientX - x0, dy: e.clientY - y0, ms });
    if (what === "scroll") { end(); return; }
    if (what === "drag") { held = holdOver(ms); start(e); }
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    if (on && payload) {
      const hit = targetAt(e.clientX, e.clientY, payload);
      const p = payload;
      swallowClick();
      end();
      if (hit) targets.get(hit)?.drop(p, { x: e.clientX, y: e.clientY });
      return;
    }
    end();
  };
  const cancel = (e: PointerEvent) => { if (e.pointerId === id) end(); };
  // A held finger must not scroll the list or open the browser's own menu.
  // The hold counts by the clock too, not only by its timer: on a busy phone the timer can fire after the first move.
  const touchMove = (e: TouchEvent) => { if (held || on || (id !== -1 && pointer !== "mouse" && holdOver(e.timeStamp - t0))) e.preventDefault(); };
  const menu = (e: Event) => { if (held || on) e.preventDefault(); };

  node.addEventListener("pointerdown", down);
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", up);
  node.addEventListener("pointercancel", cancel);
  node.addEventListener("touchmove", touchMove, { passive: false });
  node.addEventListener("contextmenu", menu);
  return {
    update(next: Source) { cur = next; },
    destroy() {
      end();
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", cancel);
      node.removeEventListener("touchmove", touchMove);
      node.removeEventListener("contextmenu", menu);
    },
  };
}
