<!-- Lens light INSIDE a pane: the near dust drawn again as small out of focus discs, above the
     pane's own frost and under its text. It lives in panes that blur with the browser's
     backdrop blur (the phone's sidebar): that blur reads only what is behind the pane, never
     the pane's own children, so this layer can move freely without making it flicker, while
     the canvas behind stands still (glassGL.hold).

     The layers, top to bottom: text, this, the pane's frost, the soft lens light in the
     still canvas, the page (slightly dimmed and blurred). -->
<script lang="ts">
  import { onMount } from "svelte";
  import { dustNow } from "./glass.svelte";

  let cv: HTMLCanvasElement;

  /* One disc per size bucket, drawn once: a lens's out of focus light, a flat bright
     middle, a brighter thin rim, a hint of magenta outside and green inside it, soft. */
  const sprites = new Map<number, HTMLCanvasElement>();
  function sprite(r: number, far: boolean): HTMLCanvasElement {
    const key = Math.max(2, Math.round(r));
    const id = far ? -key : key;
    let s = sprites.get(id);
    if (s) return s;
    // The far layer is the same light further out of focus: blurred well past its rim.
    const soft = far ? key * 0.32 : Math.max(0.8, key * 0.08);
    const pad = Math.ceil(soft * 3) + 4, size = key * 2 + pad * 2;
    s = document.createElement("canvas");
    s.width = s.height = size;
    const g = s.getContext("2d")!;
    const c = size / 2;
    g.filter = `blur(${soft}px)`;
    g.globalCompositeOperation = "lighter";
    const body = g.createRadialGradient(c, c, 0, c, c, key);
    body.addColorStop(0, "rgb(255 238 214 / 0.55)");
    body.addColorStop(0.78, "rgb(255 238 214 / 0.62)");
    body.addColorStop(0.93, "rgb(255 244 228 / 0.95)");
    body.addColorStop(1, "rgb(255 244 228 / 0)");
    g.fillStyle = body;
    g.beginPath(); g.arc(c, c, key, 0, Math.PI * 2); g.fill();
    g.lineWidth = Math.max(0.8, key * 0.06);
    g.strokeStyle = "rgb(255 80 200 / 0.35)";
    g.beginPath(); g.arc(c, c, key * 1.0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = "rgb(80 255 160 / 0.22)";
    g.beginPath(); g.arc(c, c, key * 0.86, 0, Math.PI * 2); g.stroke();
    sprites.set(id, s);
    return s;
  }

  onMount(() => {
    const ctx = cv.getContext("2d")!;
    let raf = 0, last = 0;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (t - last < 1000 / 30) return;
      last = t;
      const box = cv.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      let i = 0;
      for (const m of dustNow()) {
        i++;
        // Each speck its own distance from the focus, kept for its life (its place in the list).
        const depth = Math.abs((Math.sin(i * 91.3458) * 47453.5453) % 1);
        const x = (m.x - box.left) * dpr, y = (m.y - box.top) * dpr;
        const r = m.r * dpr * (m.far ? 2.2 + 1.4 * depth : 1.6 + 1.4 * depth);
        if (x < -r * 3 || y < -r * 3 || x > w + r * 3 || y > h + r * 3) continue;
        const s = sprite(r, m.far);
        ctx.globalAlpha = Math.min(1, m.a * (m.far ? 0.32 : 0.8 * (1.3 - 0.6 * depth)));
        ctx.drawImage(s, x - s.width / 2, y - s.height / 2);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });
</script>

<canvas class="lens-light" bind:this={cv} aria-hidden="true"></canvas>

<style>
  /* Above the pane's frost (a backdrop-filter makes the pane a stacking context, so -1 is
     still inside it) and under everything the pane holds. */
  .lens-light {
    position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1;
    border-radius: inherit; pointer-events: none;
  }
  @media (prefers-reduced-transparency: reduce) { .lens-light { display: none; } }
</style>
