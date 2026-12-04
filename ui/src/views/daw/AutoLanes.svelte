<!-- Automation lanes under the Layout's clips: knobs that move over time.

     The model and maths are web/daw/automation.js (song.automation = [{ target, points: [{ beat, value }] }],
     beats on Play's timeline, 4 a bar); transport.js and bouncer.js play it. Layout.svelte's
     "Automate a knob" button adds a lane; this draws and edits them.

     Tap a lane to add a point. Drag a point to move it (it stays between its neighbours). Right
     click (or hold, on touch) deletes it, with Undo. With the keyboard on a point: left and right
     move it a snap step (Shift: a bar), up and down change its value, Delete removes it. -->
<script lang="ts">
  import { tick } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import { targetSpec, addPoint, removePoint, type AutoLane, type AutoSpec } from "../../../../web/daw/automation.js";
  import { snapRound } from "../../../../web/daw/snap.js";
  import type { DawProject } from "./project.svelte";

  let { project, BP, step }: { project: DawProject; BP: number; step: number } = $props();

  const H = 64; // a lane's height in px
  const FAR = 100000; // the line runs on past the last point; the lane clips it
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const fmt = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

  type Shown = { li: number; target: string; spec: AutoSpec; points: { beat: number; value: number }[] };
  // Read again after every change (project.rev); points are copied so the lanes redraw.
  const lanes = $derived.by(() => {
    void project.rev;
    const song = project.song;
    const out: Shown[] = [];
    ((song.automation as AutoLane[] | undefined) || []).forEach((l, li) => {
      const spec = targetSpec(song, l.target);
      if (spec) out.push({ li, target: l.target, spec, points: l.points.map((p) => ({ beat: p.beat, value: p.value })) });
    });
    return out;
  });

  const xOf = (beat: number) => (beat / 4) * BP;
  const yOf = (spec: AutoSpec, v: number) => (1 - (v - spec.min) / (spec.max - spec.min)) * (H - 12) + 6;
  const beatOf = (x: number) => { const b = (x / BP) * 4; return Math.max(0, step > 0 ? snapRound(b, step) : b); };
  const valueOf = (spec: AutoSpec, y: number) => Math.round((spec.min + (1 - clamp((y - 6) / (H - 12), 0, 1)) * (spec.max - spec.min)) * 10000) / 10000;

  /** The line through the points; it holds the first value from the start and the last to the lane's end. */
  function line(l: Shown) {
    const p = l.points;
    if (!p.length) return "";
    const pts = [[0, yOf(l.spec, p[0].value)], ...p.map((q) => [xOf(q.beat), yOf(l.spec, q.value)]), [FAR, yOf(l.spec, p[p.length - 1].value)]];
    return pts.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" ");
  }

  const laneOf = (li: number) => ((project.song.automation as AutoLane[] | undefined) || [])[li];
  /** The neighbours' beats: a point never passes them. */
  function bounds(ln: AutoLane, i: number) {
    return { lo: i > 0 ? ln.points[i - 1].beat : 0, hi: i < ln.points.length - 1 ? ln.points[i + 1].beat : Infinity };
  }

  let quiet = 0; // the click a long press ends with must not add a point
  function add(e: MouseEvent, l: Shown) {
    if ((e.target as Element).closest(".al-pt") || Date.now() < quiet) return;
    const r = (e.currentTarget as Element).getBoundingClientRect();
    const beat = beatOf(e.clientX - r.left), value = valueOf(l.spec, e.clientY - r.top);
    project.change((s) => { const ln = (s.automation as AutoLane[])[l.li]; if (ln) addPoint(ln, beat, value); });
  }
  function drop(li: number, i: number) {
    quiet = Date.now() + 700;
    project.removing("Point deleted.", (s) => { const ln = (s.automation as AutoLane[])[li]; if (ln) removePoint(ln, i); });
  }
  function removeLane(l: Shown) {
    project.removing("Lane removed.", (s) => { (s.automation as AutoLane[]).splice(l.li, 1); });
  }

  type Drag = { li: number; i: number; id: number; x0: number; y0: number; moved: boolean; before: string; laneEl: Element };
  let drag: Drag | null = null;
  let hold: ReturnType<typeof setTimeout> | undefined;

  function ptDown(e: PointerEvent, li: number, i: number) {
    e.stopPropagation();
    if (e.button === 2) { e.preventDefault(); drop(li, i); return; } // FL: right click deletes
    if (e.button !== 0) return;
    const el = e.currentTarget as Element;
    drag = { li, i, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, before: project.snap(), laneEl: el.parentElement! };
    try { el.setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
    clearTimeout(hold);
    // A long press deletes on touch only: a mouse has its right button for that.
    if (e.pointerType !== "mouse") hold = setTimeout(() => {
      if (drag && !drag.moved) { const d = drag; drag = null; navigator.vibrate?.(12); drop(d.li, d.i); }
    }, 460);
  }
  function ptMove(e: PointerEvent) {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
    d.moved = true; clearTimeout(hold);
    const ln = laneOf(d.li), spec = ln && targetSpec(project.song, ln.target), p = ln?.points[d.i];
    if (!spec || !p) return;
    const r = d.laneEl.getBoundingClientRect(), { lo, hi } = bounds(ln, d.i);
    p.beat = clamp(beatOf(e.clientX - r.left), lo, hi);
    p.value = valueOf(spec, e.clientY - r.top);
    project.rev++; // the song moves in place; it is saved once at the end
  }
  function ptUp(e: PointerEvent) {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    clearTimeout(hold); drag = null;
    if (d.moved && project.snap() !== d.before) project.change(() => {});
  }

  async function ptKey(e: KeyboardEvent, l: Shown, i: number) {
    const k = e.key;
    if (k === "Delete" || k === "Backspace") { e.preventDefault(); drop(l.li, i); return; }
    const ln = laneOf(l.li), p = ln?.points[i];
    if (!ln || !p) return;
    const { lo, hi } = bounds(ln, i), sp = l.spec;
    if (k === "ArrowLeft" || k === "ArrowRight") {
      const d = (k === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 4 : step || 0.25);
      project.change(() => { p.beat = clamp(p.beat + d, lo, hi); });
    } else if (k === "ArrowUp" || k === "ArrowDown") {
      const d = ((k === "ArrowUp" ? 1 : -1) * (sp.max - sp.min)) / 20;
      project.change(() => { p.value = Math.round(clamp(p.value + d, sp.min, sp.max) * 10000) / 10000; });
    } else return;
    e.preventDefault(); e.stopPropagation();
    await tick();
    document.querySelector<HTMLElement>(`[data-al-pt="${l.li}-${i}"]`)?.focus();
  }
</script>

{#if lanes.length}
  <div class="autolanes" style="--h:{H}px">
    {#each lanes as l (l.li + ":" + l.target)}
      <div class="al-head">
        <span class="al-name">{l.spec.label}</span>
        <button class="icon-btn sm" title="Remove this lane" aria-label="Remove the lane {l.spec.label}" onclick={() => removeLane(l)}><Icon name="close" size={14} /></button>
      </div>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="al-lane" data-daw="autolane" data-target={l.target} title="Click to add a point" onclick={(e) => add(e, l)}>
        <svg width="100%" height={H} aria-hidden="true"><polyline points={line(l)} /></svg>
        {#each l.points as p, i (i)}
          <button class="al-pt" data-al-pt="{l.li}-{i}" style="left:{xOf(p.beat)}px;top:{yOf(l.spec, p.value)}px"
                  aria-label="{l.spec.label}, bar {(p.beat / 4 + 1).toFixed(2)}, value {fmt(p.value)}"
                  onpointerdown={(e) => ptDown(e, l.li, i)} onpointermove={ptMove} onpointerup={ptUp} onpointercancel={ptUp}
                  onkeydown={(e) => ptKey(e, l, i)} oncontextmenu={(e) => e.preventDefault()}></button>
        {/each}
      </div>
    {/each}
  </div>
{/if}

<style>
  .autolanes { border-top: 1px solid var(--line); }
  .al-head {
    position: sticky; left: 0; width: max-content; max-width: 100%;
    display: flex; align-items: center; gap: var(--s1); padding: var(--s1) var(--s2) 0;
    font-size: var(--t-xs); color: var(--text-3);
  }
  .al-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .al-lane {
    position: relative; height: var(--h); cursor: crosshair; touch-action: pan-x pan-y;
    border-bottom: 1px solid var(--line);
    background-image:
      linear-gradient(to right, var(--line-2) 1px, transparent 1px),
      linear-gradient(to right, var(--line) 1px, transparent 1px);
    background-size: calc(var(--bar) * 4) 100%, var(--bar) 100%;
  }
  .al-lane svg { position: absolute; inset: 0; pointer-events: none; }
  .al-lane polyline { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; }
  .al-pt {
    position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; padding: 0;
    border-radius: 50%; border: 2px solid var(--accent); background: var(--surface);
    cursor: grab; touch-action: none; user-select: none;
    transition: transform var(--fast);
  }
  .al-pt:active { cursor: grabbing; transform: scale(1.2); }
  .al-pt:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  @media (pointer: coarse) { .al-pt { width: 20px; height: 20px; margin: -10px 0 0 -10px; } }
  @media (prefers-reduced-motion: reduce) { .al-pt { transition: none; } }
</style>
