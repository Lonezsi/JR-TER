<!-- One knob for the app, as QKnob's dial but linear: drag up or down (or sideways), roll the wheel, arrow keys,
     double click (or Home) to reset. On a touch screen it turns with a sideways drag, so an up or down
     swipe still scrolls the page; a swipe the page takes as a scroll puts the knob back where it was. `bipolar` draws the arc from the top centre outwards (pan).

       <Knob value={v} min={-1} max={1} step={0.01} reset={0} bipolar label="Pan" format={(v) => …} oninput={(v) => …} /> -->
<script lang="ts">
  let { value, min, max, step = 0.01, reset, label, format, bipolar = false, size = 34, oninput }: {
    value: number; min: number; max: number; step?: number; reset?: number; label: string;
    format?: (v: number) => string; bipolar?: boolean; size?: number; oninput: (v: number) => void;
  } = $props();

  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const snap = (v: number) => clamp(Math.round(v / step) * step, min, max);
  const f = $derived(clamp((value - min) / (max - min), 0, 1));
  const angle = $derived(-135 + f * 270);
  const C = 2 * Math.PI * 14;
  // the arc: from the start (or the middle, bipolar) to the value, in degrees of the 270 sweep
  const from = $derived(bipolar ? 0.5 : 0);
  const lo = $derived(Math.min(from, f)), len = $derived(Math.abs(f - from));
  const dash = $derived((len * 270 / 360) * C);
  const rot = $derived(135 + lo * 270);
  let turning = $state(false);

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    const touch = e.pointerType !== "mouse";
    if (!touch) e.preventDefault();
    const node = e.currentTarget as HTMLElement;
    if (!touch) node.focus({ preventScroll: true });
    const x0 = e.clientX, y0 = e.clientY, start = f, was = value;
    turning = true;
    if (!touch) try { node.setPointerCapture(e.pointerId); } catch { /* the drag still works */ }
    const move = (ev: PointerEvent) => oninput(snap(min + clamp(start + (touch ? ev.clientX - x0 : ev.clientX - x0 + y0 - ev.clientY) / 140, 0, 1) * (max - min)));
    const up = (ev: PointerEvent) => {
      if (ev.type === "pointercancel" && touch && value !== was) oninput(was); // the page scrolled: as it was
      turning = false;
      try { node.releasePointerCapture(ev.pointerId); } catch { /* already */ }
      node.removeEventListener("pointermove", move); node.removeEventListener("pointerup", up); node.removeEventListener("pointercancel", up);
    };
    node.addEventListener("pointermove", move); node.addEventListener("pointerup", up); node.addEventListener("pointercancel", up);
  }
  function key(e: KeyboardEvent) {
    const big = (max - min) * 0.1, small = (max - min) * 0.02;
    const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? small : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -small
      : e.key === "PageUp" ? big : e.key === "PageDown" ? -big : 0;
    if (e.key === "Home" && reset !== undefined) { e.preventDefault(); oninput(reset); return; }
    if (e.key === "End") { e.preventDefault(); oninput(max); return; }
    if (!d) return;
    e.preventDefault();
    oninput(snap(value + d));
  }
  function roll(e: WheelEvent) { e.preventDefault(); oninput(snap(value - Math.sign(e.deltaY) * (max - min) * 0.03)); }
  const text = $derived(format ? format(value) : String(Math.round(value * 100) / 100));
</script>

<span class="knob" class:turning role="slider" tabindex="0" aria-label={label} aria-valuemin={min} aria-valuemax={max}
      aria-valuenow={value} aria-valuetext={text} data-tip="{label}: {text}" style:--k="{size}px"
      onpointerdown={down} onkeydown={key} onwheel={roll}
      ondblclick={() => { if (reset !== undefined) oninput(reset); }}>
  <svg viewBox="0 0 34 34" width="100%" height="100%" aria-hidden="true">
    <circle cx="17" cy="17" r="14" fill="none" stroke="var(--line-2)" stroke-width="3" />
    <circle cx="17" cy="17" r="14" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"
            stroke-dasharray="{dash} 999" transform="rotate({rot} 17 17)" />
    <line x1="17" y1="17" x2="17" y2="8" stroke="var(--text)" stroke-width="2" stroke-linecap="round" transform="rotate({angle} 17 17)" />
  </svg>
</span>

<style>
  .knob { position: relative; display: block; flex: none; width: var(--k); height: var(--k); cursor: ns-resize; touch-action: pan-y; border-radius: 50%; user-select: none; -webkit-user-select: none; }
  .knob:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  @media (pointer: coarse) { .knob { width: calc(var(--k) + 6px); height: calc(var(--k) + 6px); } }
</style>
