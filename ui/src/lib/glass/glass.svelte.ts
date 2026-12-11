/* The glass shader, as the rest of the app sees it.
 *
 *   glassGL.attach(canvas)     Ground.svelte hands over its canvas once
 *   glassGL.mode(m)            the Backdrop blur setting: "native", "gl" or "off"
 *   glassGL.ground(url, hue)   what is behind everything; returns whether the shader took it
 *   glassGL.look({edge, dust}) the Chromatic aberration and Dust dials
 *   use:pane                   this element is a pane of glass: blur and split behind it
 *
 * When the shader is not running (switched off, no WebGL2, a lost context, reduced
 * transparency) `glass.active` is false, the CSS ground is shown instead, and the 2D dust in
 * lib/ambient takes over. The panes themselves are CSS either way, so they look the same.
 *
 * Nothing is drawn unless something changed: a pane moved, the ground is fading, the dust is
 * drifting, or a dial moved. Idle, a frame costs reading a few rectangles.
 */
import { GlassGL, type PaneInfo, type Speck } from "./gl";
import { dust as dust2d } from "../ambient";
import { clamp } from "../util";

export const glass = $state({ active: false, held: false, revived: 0 });

let gl: GlassGL | null = null;
let canvas: HTMLCanvasElement | null = null;
let wanted = false;
let native = true;
let raf = 0;
let lastKey = "";
let ground: { url: string | null; hue: number | null } = { url: null, hue: null };
let edgeDial = 200;
let falloffDial = 120;
let dustDial = 100;
const panes = new Set<HTMLElement>();
/* A pane that asked to arrive late (`use:pane={{ delay, fade }}`): its shader light (the
 * colour split, the dust it blurs) shimmers in after the pane's own entrance is over, so
 * nothing shows up before the thing it belongs to. */
const arrive = new Map<HTMLElement, { at: number; delay: number; fade: number }>();
function arrival(el: HTMLElement): number {
  const a = arrive.get(el);
  if (!a) return 1;
  const k = (performance.now() - a.at - a.delay) / a.fade;
  if (k >= 1) { arrive.delete(el); return 1; }
  return k <= 0 ? 0 : k * k * (3 - 2 * k);
}
const radii = new WeakMap<HTMLElement, { key: string; r: number }>();

const reducedTransparency = () => matchMedia("(prefers-reduced-transparency: reduce)").matches;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const dprNow = () => Math.min(window.devicePixelRatio || 1, 2);

// ── the particles ───────────────────────────────────────────────────────────────────────
//
// The same dust lib/ambient draws in 2D, here so the panes blur it. White, slow, all
// drifting the same way (air moving, not noise), each breathing in and out on its own
// period. Over artwork as well as over the dark (lens mode; the 2D dust still only shows
// without artwork). Positions are css px.

interface Mote { x: number; y: number; size: number; peak: number; vx: number; vy: number; phase: number; period: number; far?: boolean }
let motes: Mote[] = [];
let lastDust = 0;
const DUST_FPS = 30;
const DUST_GAIN = 5;

let grainDial = 15;
// Over artwork too: a lens shows its bokeh over a photo as much as over the dark, and dust
// that vanished whenever a song with a cover opened read as a fault.
// Not in the light theme: bokeh is light out of focus, and on a pale ground it reads as dirt.
const isLight = () => document.documentElement.getAttribute("data-theme") === "light";
const dustOn = () => dustDial > 0 && !!gl && !isLight();

function seedDust() {
  const power = dustDial / 100;
  const room = (innerWidth * innerHeight) / 18000;
  // Few: lens light is an accent in the glass, not a snowfall.
  const many = Math.round(clamp(room * 0.4, 6, 36) * Math.min(power, 1));
  motes = [];
  for (let i = 0; i < many; i++) {
    motes.push({
      x: Math.random() * innerWidth,
      y: Math.random() * innerHeight,
      size: 8 + Math.random() * (15 + 8 * power),
      peak: (0.05 + Math.random() * 0.12) + 0.55 * Math.pow(power, 1.6) * (0.3 + Math.random() * 0.7),
      vx: 0.4 + Math.random() * 0.8,
      vy: -(0.1 + Math.random() * 0.3),
      phase: Math.random(),
      period: 7000 + Math.random() * 8000,
    });
  }
  // A second layer further back: half as many, drifting at half the speed, so the two
  // slide against each other the way near and far things do.
  const deep = Math.round(many * 0.6);
  for (let i = 0; i < deep; i++) {
    motes.push({
      x: Math.random() * innerWidth,
      y: Math.random() * innerHeight,
      size: 10 + Math.random() * (14 + 6 * power),
      peak: (0.05 + Math.random() * 0.1) + 0.4 * Math.pow(power, 1.6) * (0.3 + Math.random() * 0.7),
      vx: 0.2 + Math.random() * 0.4,
      vy: -(0.05 + Math.random() * 0.15),
      phase: Math.random(),
      period: 9000 + Math.random() * 9000,
      far: true,
    });
  }
}

/* The pointer, -1..1 from the middle of the window, and where the dust has eased to. */
let aimX = 0, aimY = 0, leanX = 0, leanY = 0;
if (typeof window !== "undefined") {
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    aimX = e.clientX / innerWidth * 2 - 1;
    aimY = e.clientY / innerHeight * 2 - 1;
  }, { passive: true });
}

/* The water the dust hangs in: a slow swirl, from a stream function (two drifting waves
 * crossed), so the flow has no sources or sinks and the specks curl round each other the
 * way motes do in a glass of water instead of jittering. css px a second. */
function flow(x: number, y: number, t: number, far: boolean): [number, number] {
  const k = far ? 0.6 : 1;
  const a = 0.0062, b = 0.0047, s = t / 1000;
  // psi = A sin(a x + 0.05 s) cos(b y - 0.04 s) + B sin(b x - a y + 0.03 s)
  const p1 = a * x + 0.05 * s, q1 = b * y - 0.04 * s, p2 = b * x - a * y + 0.03 * s;
  const A = 170 * k, B = 100 * k;
  const dpsiDx = A * a * Math.cos(p1) * Math.cos(q1) + B * b * Math.cos(p2);
  const dpsiDy = -A * b * Math.sin(p1) * Math.sin(q1) - B * a * Math.cos(p2);
  return [dpsiDy, -dpsiDx];
}

/** Where the dust is this frame, css px (radius, brightness), for LensLight to draw again
 *  inside a pane. Empty when there is no dust. */
let seen: { x: number; y: number; r: number; a: number; far: boolean }[] = [];
export function dustNow() { return dustOn() ? seen : []; }
/** The Chromatic aberration and Falloff dials as css px, for the lens light drawn in overlays. */
export function splitNow() { return 9 * Math.max(0, Math.min(4, edgeDial / 100)); }
export function falloffNow() { return falloffDial; }

function stepDust(t: number, dt: number): Speck[] {
  const dpr = dprNow();
  const out: Speck[] = [];
  seen = [];
  const still = reducedMotion();
  // The mouse leans the dust a few px, near more than far: a hint of depth, eased slowly.
  const ease = 1 - Math.exp(-dt / 900);
  leanX += (aimX - leanX) * ease; leanY += (aimY - leanY) * ease;
  for (const m of motes) {
    if (!still) {
      const [fx, fy] = flow(m.x, m.y, t, !!m.far);
      m.x += (m.vx + fx) * dt / 1000;
      m.y += (m.vy + fy) * dt / 1000;
      if (m.x - m.size > innerWidth) m.x = -m.size;
      if (m.x + m.size < 0) m.x = innerWidth + m.size;
      if (m.y + m.size < 0) m.y = innerHeight + m.size;
      if (m.y - m.size > innerHeight) m.y = -m.size;
    }
    const lean = still ? 0 : (m.far ? 3 : 7);
    const px = m.x - leanX * lean, py = m.y - leanY * lean;
    const breathe = still ? 1 : 0.55 + 0.45 * Math.sin(2 * Math.PI * (t / m.period + m.phase));
    // Brighter than the 2D dust on purpose: here a speck is spread across a 16px blur, so
    // most of its light lands on its neighbours, and at the 2D brightness it vanished.
    seen.push({ x: px, y: py, r: m.size / 2, a: Math.min(1, m.peak * breathe * DUST_GAIN), far: !!m.far });
    out.push({ x: px * dpr, y: py * dpr, r: (m.size / 2) * dpr, a: Math.min(1, m.peak * breathe * DUST_GAIN), far: m.far });
  }
  return out;
}

// ── the panes ───────────────────────────────────────────────────────────────────────────

function opacityOf(el: HTMLElement): number {
  let a = 1;
  for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) {
    const o = parseFloat(getComputedStyle(n).opacity);
    if (o < 1) a *= o;
    if (a <= 0.001) return 0;
  }
  return a;
}

function radiusOf(el: HTMLElement, w: number, h: number, dpr: number): number {
  const key = `${Math.round(w)}x${Math.round(h)}`;
  const kept = radii.get(el);
  if (kept && kept.key === key) return kept.r;
  const raw = getComputedStyle(el).borderTopLeftRadius;
  let r = parseFloat(raw) || 0;
  if (raw.endsWith("%")) r = (r / 100) * Math.min(w, h);
  r = Math.min(r, Math.min(w, h) / 2) * dpr;
  radii.set(el, { key, r });
  return r;
}

/* Glass in the page itself: every card, and every .glass a screen holds, gets the same glass
 * as the bars (the shader's blur, grain, colour split and lens light). Glass inside glass is
 * glass too, one step deeper: drawn after the glass around it (document order), with the lens
 * light under it blurred further, so the layers stack. Not inside an overlay (.glass-2,
 * .frosted, .modal): that is the browser's blur. Found each frame, so cards that come and go
 * need nothing of their own. Clipped to the scroller, so the glass ends where the page runs
 * out under the bars. */
const depthOf = new Map<HTMLElement, number>();
function pageGlass(): HTMLElement[] {
  const out: HTMLElement[] = [];
  depthOf.clear();
  for (const el of document.querySelectorAll<HTMLElement>(".screen .card, .screen .glass")) {
    if (panes.has(el)) continue;
    if (el.closest(".glass-2, .frosted, .modal")) continue;
    let depth = 1;
    for (let up = el.parentElement?.closest<HTMLElement>(".glass, .card"); up; up = up.parentElement?.closest<HTMLElement>(".glass, .card")) {
      if (up.closest(".screen")) depth++;
    }
    depthOf.set(el, depth);
    out.push(el);
  }
  return out;
}

function collect(): { list: PaneInfo[]; key: string } {
  const dpr = dprNow();
  const list: PaneInfo[] = [];
  let key = "";
  const scroller = native ? null : document.querySelector<HTMLElement>(".scroll");
  const view = scroller?.getBoundingClientRect();
  for (const el of native ? panes : [...panes, ...pageGlass()]) {
    // Panes behind an open search or sheet stay glass: the overlay's dim blurs over them,
    // so dropping them here would make their glass pop back on as it closes.
    let r: { left: number; top: number; width: number; height: number; right: number; bottom: number } = el.getBoundingClientRect();
    if (view && !panes.has(el)) {
      const top = Math.max(r.top, view.top), bottom = Math.min(r.bottom, view.bottom);
      if (bottom - top < 2) continue;
      r = { left: r.left, right: r.right, width: r.width, top, bottom, height: bottom - top };
    }
    if (r.width < 2 || r.height < 2) continue;
    if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    const a = opacityOf(el) * arrival(el);
    if (a <= 0.003) continue;
    // Lens light shows in panes with room for it: the sidebar, the player, the tab bar, sheets.
    // A round button is too small for a glint to be anything but a blot, and the search pill
    // opts out (data-clear): it is where you read what you type.
    const dust = Math.max(r.width, r.height) >= 140 && !el.hasAttribute("data-clear");
    const p = { x: r.left * dpr, y: r.top * dpr, w: r.width * dpr, h: r.height * dpr, r: radiusOf(el, r.width, r.height, dpr), a, dust, depth: depthOf.get(el) ?? 0 };
    list.push(p);
    key += `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.w.toFixed(1)},${p.h.toFixed(1)},${p.a.toFixed(3)};`;
  }
  return { list, key };
}

// ── the loop ────────────────────────────────────────────────────────────────────────────

/* Held: the canvas is a still picture. The phone's sidebar blurs it with the browser's
 * backdrop blur (base.css), which flickers whenever what is under it is redrawn, so while
 * the sidebar is out nothing here is: no dust steps, no frames while the sidebar slides.
 * Once the panes have stood still for a moment one frame is drawn (the sidebar's own lens
 * glass in its final place), and that picture stays until the hold ends. */
let held = false;
const holders = new Set<unknown>();
let heldKey = "";
let heldSince = 0;
/* The dust behind a hold is frozen, not skipped: when the hold ends it goes on from where it
 * stood, with its clock (the breathing) moved on by only the time it was running. The dust
 * the overlay's LensLight drew meanwhile is dropped with the overlay. */
let frozen: { motes: Mote[]; leanX: number; leanY: number; at: number } | null = null;
let pausedFor = 0;
let heldDrawn = "";
const SETTLE_MS = 160;

function draw(t: number) {
  if (!gl) return;
  if (held) {
    // The dust goes on moving (LensLight draws it inside the pane); only the canvas waits.
    if (dustOn() && t - lastDust >= 1000 / DUST_FPS) {
      stepDust(t - pausedFor, lastDust ? Math.min(100, t - lastDust) : 0);
      lastDust = t;
    }
    const { list, key } = collect();
    if (key !== heldKey) { heldKey = key; heldSince = t; return; }
    if (key === heldDrawn || t - heldSince < SETTLE_MS) return;
    heldDrawn = key;
    gl.touch();
    gl.render(list, t, true);
    lastKey = key;
    return;
  }
  if (dustOn() && t - lastDust >= 1000 / DUST_FPS) {
    gl.setSpecks(stepDust(t - pausedFor, lastDust ? Math.min(100, t - lastDust) : 0));
    lastDust = t;
  }
  const { list, key } = collect();
  const moved = key !== lastKey;
  lastKey = key;
  gl.render(list, t, moved);
}

function frame(t: number) {
  raf = requestAnimationFrame(frame);
  if (document.hidden || !gl) return;
  try { draw(t); }
  catch (e) { console.warn("[glass] drawing failed, back to CSS", e); stop(); }
}

function size() {
  if (!gl) return;
  gl.resize(innerWidth, innerHeight, dprNow());
  if (dustOn()) seedDust();
  lastKey = "";
}

function start(): boolean {
  if (gl || !canvas) return !!gl;
  if (reducedTransparency()) return false;
  try {
    gl = new GlassGL(canvas);
  } catch (e) {
    console.warn("[glass] using CSS:", (e as Error).message);
    gl = null;
    return false;
  }
  gl.resize(innerWidth, innerHeight, dprNow());
  gl.setEdge(edgeDial);
  gl.setGrain(grainDial);
  gl.setNative(native);
  gl.setGround(ground, performance.now());
  motes = [];
  if (dustOn()) seedDust();
  gl.setSpecks([]);
  // One frame now, before the browser paints, so the switch from the CSS ground is never
  // a visible frame of nothing.
  lastKey = "";
  draw(performance.now());
  glass.active = true;
  document.documentElement.setAttribute("data-glass", "gl");
  dust2d.stop();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
  return true;
}

function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
  try { gl?.destroy(); } catch { /* a lost context has nothing left to free */ }
  gl = null;
  motes = [];
  if (glass.active) {
    glass.active = false;
    document.documentElement.removeAttribute("data-glass");
    if (!ground.url) dust2d.start(ground.hue);
  }
}

function onLost(e: Event) { e.preventDefault(); stop(); }
function onRestored() { if (wanted) start(); }

export const glassGL = {
  get active() { return glass.active; },

  attach(target: HTMLCanvasElement) {
    canvas = target;
    target.addEventListener("webglcontextlost", onLost);
    target.addEventListener("webglcontextrestored", onRestored);
    if (wanted) start();
  },

  detach() {
    stop();
    canvas?.removeEventListener("webglcontextlost", onLost);
    canvas?.removeEventListener("webglcontextrestored", onRestored);
    canvas = null;
  },

  /** "native": the browser blurs everything under each pane (backdrop-filter), over a ground
   *  and particles the shader draws. "gl": the shader blurs and splits on its own, over the
   *  ground only. "off": the CSS ground, no blur. */
  mode(mode: "native" | "gl" | "off") {
    wanted = mode !== "off";
    native = mode === "native";
    if (!wanted) { stop(); return; }
    if (gl) gl.setNative(native); else start();
  },

  /** Returns true when the shader drew it, so the caller knows not to start the 2D dust. */
  ground(url: string | null, hue: number | null): boolean {
    ground = { url, hue };
    if (!gl) return false;
    gl.setGround(ground, performance.now());
    if (dustOn()) { if (!motes.length) seedDust(); }
    else { motes = []; gl.setSpecks([]); }
    return true;
  },

  /** Keep the canvas still for as long as anyone holds it (an open overlay, the drawer). */
  hold(by: unknown, on: boolean) {
    if (on) holders.add(by); else holders.delete(by);
    const next = holders.size > 0;
    if (next === held) return;
    held = next;
    glass.held = next;           // Shell pauses the page's animations under any overlay
    const now = performance.now();
    if (held) {
      frozen = { motes: motes.map((m) => ({ ...m })), leanX, leanY, at: now };
    } else if (frozen) {
      if (motes.length === frozen.motes.length) { motes = frozen.motes; leanX = frozen.leanX; leanY = frozen.leanY; }
      pausedFor += now - frozen.at;
      frozen = null;
      lastDust = 0;
    }
    heldKey = lastKey; heldDrawn = lastKey; heldSince = now;
  },

  look(settings: { edge?: number; dust?: number; dither?: number; falloff?: number }) {
    if (settings.edge !== undefined) edgeDial = settings.edge;
    if (settings.falloff !== undefined) { falloffDial = settings.falloff; gl?.setFalloff(falloffDial); }
    if (settings.dither !== undefined) { grainDial = settings.dither; gl?.setGrain(grainDial); }
    if (settings.dust !== undefined) {
      const changed = settings.dust !== dustDial;
      dustDial = settings.dust;
      if (changed && gl) { if (dustOn()) seedDust(); else { motes = []; gl.setSpecks([]); } }
    }
    gl?.setEdge(edgeDial);
  },
};

/* The tab came back (Android drops a background tab's graphics memory): rebuild the canvas,
 * draw it once more even while it is held, and have the browser's blur re-read its backdrop. */
function revive() {
  const root = document.documentElement;
  root.setAttribute("data-reviving", "");
  requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-reviving")));
  glass.revived++;
  if (!wanted) return;
  if (gl && gl.lost) { stop(); start(); return; }
  if (!gl) { if (canvas) start(); return; }
  size();
  gl.redrawAll();
  heldDrawn = ""; heldKey = ""; heldSince = 0;
  try { draw(performance.now()); } catch (e) { console.warn("[glass] redraw failed", e); }
}

if (typeof window !== "undefined") {
  window.addEventListener("resize", size);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) revive(); });
  window.addEventListener("pageshow", revive);
  // The theme switches without a reload: the dust goes with the dark and comes back with it.
  new MutationObserver(() => {
    if (!gl) return;
    if (dustOn()) { if (!motes.length) seedDust(); }
    else { motes = []; seen = []; gl.setSpecks([]); }
    lastKey = "";
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-reduced-transparency: reduce)").addEventListener?.("change", () => {
    if (reducedTransparency()) stop(); else if (wanted) start();
  });
}

/** `use:pane`: this element is a pane of glass. Its own film, edge and shadow are CSS; the
 *  shader draws the blurred, split picture behind it. */
/** A pane on its way out: its shader light goes now, not when its exit animation ends. */
export function leavePane(node: Element) {
  panes.delete(node as HTMLElement);
  arrive.delete(node as HTMLElement);
  lastKey = "";
}
export function pane(node: HTMLElement, opts?: { delay?: number; fade?: number }) {
  panes.add(node);
  if (opts?.delay || opts?.fade) arrive.set(node, { at: performance.now(), delay: opts.delay ?? 0, fade: opts.fade ?? 400 });
  lastKey = "";
  return {
    destroy() {
      panes.delete(node);
      arrive.delete(node);
      lastKey = "";
    },
  };
}

/** A pane that floats over the page must live at the top of it. A blur only sees what is behind
 *  its nearest blurred ancestor, so a popover inside a glass card or the transport shows the page
 *  through it sharp. `use:lift` moves the node to the app's root (#app, where Svelte still hears
 *  its clicks); give it `position: fixed` with screen coordinates, then `use:overlay`. */
export function lift(node: HTMLElement) {
  (document.getElementById("app") || document.body).appendChild(node);
  return { destroy() { node.remove(); } };
}

/** Glass over the page (a sheet, the search, a menu, a toast): the browser's blur, which
 *  flickers over anything redrawn under it, so the canvas stands still while it is open.
 *  Its lens light is drawn inside it (LensLight), above the blur, where it may move. */
export function overlay(node: HTMLElement) {
  glassGL.hold(node, true);
  return { destroy() { glassGL.hold(node, false); } };
}
