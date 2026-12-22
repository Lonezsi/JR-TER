<!-- A sound's waveform with its trim and cuts, drawn and edited in place. One piece for the sampler
     instrument (Instrument.svelte) and for the Add window (SoundDialogs.svelte).

     Drag the ends to trim (turn, then keep on release); a tap hears from that point (hear); a long
     press adds or takes away a cut (edit); , and . move the start, with Shift the end, with Alt ten
     times as far (edit). It never changes the sample itself: the owner of the sample does.
     A sound that cannot be read says so in the box and is not tried again for the same src. -->
<script module lang="ts">
  // Sounds that would not decode: said once in the box, never fetched again from here.
  const unreadable = new Set<string>();
</script>
<script lang="ts">
  import { addSlice, removeSliceNear, sampleEnd, peaks, type Sample } from "../../../../web/daw/sampler.js";

  let { sample, load, turn, keep, edit, hear, id = "wave", label = "" }: {
    sample: Sample | null;
    load: (src: string) => Promise<AudioBuffer>;
    turn: (fn: (x: Sample) => void) => void;
    keep: () => void;
    edit: (fn: (x: Sample) => void) => void;
    hear: (from: number, to: number) => void;
    id?: string;
    label?: string;
  } = $props();

  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const s = $derived(sample);

  const wave = new Map<string, number[]>();
  let shape = $state.raw<number[] | null>(null);
  let cv: HTMLCanvasElement | undefined = $state();
  let cw = $state(0), ch = $state(0);
  let bad = $state(false);
  $effect(() => {
    const src = s?.src;
    shape = null; bad = false;
    if (!src) return;
    const known = wave.get(src);
    if (known) { shape = known; return; }
    if (unreadable.has(src)) { bad = true; return; }
    load(src).then((buf) => {
      const p = peaks(buf.getChannelData(0), 600);
      wave.set(src, p);
      edit((x) => { if (x.src === src && !x.seconds) x.seconds = buf.duration; });
      if (s?.src === src) shape = p;
    }).catch(() => { unreadable.add(src); if (s?.src === src) bad = true; });
  });
  const css = (el: Element, name: string, fallback: string) => getComputedStyle(el).getPropertyValue(name).trim() || fallback;
  $effect(() => {
    const x = s, c = cv;
    if (!x || !c || cw < 2 || ch < 2) return;
    const d = devicePixelRatio || 1;
    c.width = Math.round(cw * d); c.height = Math.round(ch * d);
    const g = c.getContext("2d"); if (!g) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    const fg = css(c, "color", "#ddd"), acc = css(c, "--accent", "#FAA8B8");
    const bars = Math.max(8, Math.floor(cw / 3));
    g.clearRect(0, 0, cw, ch);
    if (!shape) return; // nothing is drawn until the sound has decoded
    const total = x.seconds || 1, end = sampleEnd(x as Sample), X = (t: number) => (t / total) * cw;
    g.fillStyle = fg;
    for (let i = 0; i < bars; i++) {
      const v = shape[Math.min(shape.length - 1, Math.floor((i / bars) * shape.length))], h = Math.max(1, v * ch * 0.9);
      const t = ((i * 3) / cw) * total;
      g.globalAlpha = t >= x.start && t <= end ? 1 : 0.25;
      g.fillRect(i * 3, (ch - h) / 2, 2, h);
    }
    g.globalAlpha = 1; g.strokeStyle = acc; g.fillStyle = acc; g.lineWidth = 2; g.font = "11px sans-serif";
    [x.start, ...x.slices, end].forEach((t, k) => {
      g.beginPath(); g.moveTo(X(t), 0); g.lineTo(X(t), ch); g.stroke();
      if (x.slices.length && k <= x.slices.length) g.fillText(String(k + 1), X(t) + 4, 12);
    });
  });

  type Drag = { id: number; x0: number; edge: "" | "start" | "end"; moved: boolean; sec: number; tol: number };
  let drag: Drag | null = null, hold = 0;
  const secAt = (e: PointerEvent) => { const r = cv!.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * (s?.seconds || 0); };
  function down(e: PointerEvent) {
    if (!s || !s.seconds || e.button > 0) return;
    const t = secAt(e), tol = (14 / cv!.getBoundingClientRect().width) * s.seconds, end = sampleEnd(s as Sample);
    const edge = Math.abs(t - s.start) <= tol ? "start" : Math.abs(t - end) <= tol ? "end" : "";
    drag = { id: e.pointerId, x0: e.clientX, edge, moved: false, sec: t, tol };
    try { cv!.setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
    clearTimeout(hold);
    if (!edge) hold = window.setTimeout(() => {
      if (!drag || drag.moved) return;
      const d = drag; drag = null; navigator.vibrate?.(12);
      edit((x) => { if (!removeSliceNear(x, d.sec, d.tol)) addSlice(x, d.sec); });
    }, 460);
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) < 6) return;
    drag.moved = true; clearTimeout(hold);
    if (!drag.edge) return;
    const t = secAt(e), which = drag.edge;
    turn((x) => {
      if (which === "start") x.start = clamp(t, 0, sampleEnd(x) - 0.01); else x.end = clamp(t, x.start + 0.01, x.seconds);
      x.slices = x.slices.filter((c) => c > x.start && c < sampleEnd(x));
    });
  }
  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    clearTimeout(hold);
    const d = drag; drag = null;
    if (d.moved) keep();
    else if (s) hear(d.sec, sampleEnd(s as Sample)); // a tap plays from that point
  }
  function key(e: KeyboardEvent) {
    if (!s || (e.key !== "," && e.key !== ".")) return;
    e.preventDefault();
    const dt = (e.key === "." ? 1 : -1) * 0.01 * (e.altKey ? 10 : 1);
    edit((x) => {
      if (e.shiftKey) x.end = clamp(sampleEnd(x) + dt, x.start + 0.01, x.seconds || 1e6);
      else x.start = clamp(x.start + dt, 0, sampleEnd(x) - 0.01);
      x.slices = x.slices.filter((c) => c > x.start && c < sampleEnd(x));
    });
  }
</script>

<div class="wavebox" bind:clientWidth={cw} bind:clientHeight={ch}>
  <canvas class="wave" bind:this={cv} tabindex="0" data-daw={id}
          title="Drag the ends to trim. Tap to hear from there. Hold to add or remove a cut."
          aria-label="Waveform of {label || s?.name || 'the sound'}. Comma and period move the start, with Shift the end."
          onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={key}></canvas>
  {#if bad}<p class="bad" role="status" data-daw="wave-bad">Can't read this sound</p>{/if}
</div>

<style>
  .wavebox { position: relative; height: clamp(96px, 22vh, 150px); border: 1px solid var(--line); border-radius: var(--r-md); background: var(--well); overflow: hidden; }
  .wave { position: absolute; inset: 0; width: 100%; height: 100%; color: var(--text); touch-action: none; cursor: crosshair; }
  .bad { position: absolute; inset: 0; margin: 0; display: grid; place-items: center; pointer-events: none; color: var(--text-3); font-size: var(--t-sm); }
  .wave:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
</style>
