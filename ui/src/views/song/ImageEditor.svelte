<!-- A very small picture editor, shown before artwork goes up: crop, flip, rotate. Nothing else.

     The picture is drawn turned and flipped as it will be saved; the crop is a frame on top of
     it you drag (inside it to move it, a corner to resize it), square to start with, since a
     cover is square, with a toggle for any shape. Everything is also on the keyboard: arrows
     move the frame (Shift: further), [ and ] rotate, H and V flip, S squares, Enter saves.

     It works in fractions of the turned picture, so turning resets the frame and flipping
     mirrors it. Saving draws the frame's part of the full-size picture into a canvas (at most
     4000px a side) and hands back a new file: a PNG stays PNG, anything else becomes JPEG.
     "Use as it is" hands back the original untouched. Used as a sheet body (lib/dialog). -->
<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "$ui/Icon.svelte";

  let { file, close }: { file: File; close: (value: File | null | undefined) => void } = $props();

  let img = $state<HTMLImageElement | null>(null);
  let failed = $state(false);
  let rot = $state(0);                 // 0, 90, 180, 270, clockwise
  let flipH = $state(false), flipV = $state(false);
  let square = $state(true);
  // The frame, in fractions (0..1) of the turned picture.
  let crop = $state({ x: 0, y: 0, w: 1, h: 1 });
  let view = $state<HTMLCanvasElement>();
  let stage = $state<HTMLElement>();
  let working = $state(false);

  // svelte-ignore state_referenced_locally
  const url = URL.createObjectURL(file);   // one editor per file: it never changes
  onMount(() => {
    const im = new Image();
    im.onload = () => { img = im; reset(); };
    im.onerror = () => (failed = true);
    im.src = url;
    return () => URL.revokeObjectURL(url);
  });

  /** The turned picture's size in pixels. */
  const size = $derived(img ? (rot % 180 ? { w: img.naturalHeight, h: img.naturalWidth } : { w: img.naturalWidth, h: img.naturalHeight }) : { w: 1, h: 1 });

  /** The biggest centred square, or the whole picture. */
  function reset() {
    if (!square) { crop = { x: 0, y: 0, w: 1, h: 1 }; return; }
    const s = Math.min(size.w, size.h);
    crop = { w: s / size.w, h: s / size.h, x: (1 - s / size.w) / 2, y: (1 - s / size.h) / 2 };
  }

  /** The picture turned and flipped, at `scale` of its own size. */
  function draw(canvas: HTMLCanvasElement, scale: number) {
    if (!img) return;
    const w = Math.max(1, Math.round(size.w * scale)), h = Math.max(1, Math.round(size.h * scale));
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d")!;
    g.translate(w / 2, h / 2);
    g.scale(flipH ? -1 : 1, flipV ? -1 : 1);     // flips are along the screen, whatever the turn
    g.rotate((rot * Math.PI) / 180);
    const sw = img.naturalWidth * scale, sh = img.naturalHeight * scale;
    g.drawImage(img, -sw / 2, -sh / 2, sw, sh);
  }
  $effect(() => {
    void rot; void flipH; void flipV;
    if (!view || !img) return;
    // Sharp on the screen it's on, never bigger than it needs to be.
    const fit = Math.min(1, (560 * devicePixelRatio) / size.w, (420 * devicePixelRatio) / size.h);
    draw(view, fit);
  });

  function turn(by: number) { rot = (rot + by + 360) % 360; reset(); }
  function mirror(h: boolean) {
    if (h) { flipH = !flipH; crop = { ...crop, x: 1 - crop.x - crop.w }; }
    else { flipV = !flipV; crop = { ...crop, y: 1 - crop.y - crop.h }; }
  }
  function toggleSquare() { square = !square; if (square) fitSquare(); }
  /** Square the frame about its centre, as big as it can be. */
  function fitSquare() {
    const cx = (crop.x + crop.w / 2) * size.w, cy = (crop.y + crop.h / 2) * size.h;
    const s = Math.min(crop.w * size.w, crop.h * size.h);
    put({ x: (cx - s / 2) / size.w, y: (cy - s / 2) / size.h, w: s / size.w, h: s / size.h });
  }
  /** Keep the frame inside the picture. */
  function put(c: { x: number; y: number; w: number; h: number }) {
    const w = Math.min(1, Math.max(0.02, c.w)), h = Math.min(1, Math.max(0.02, c.h));
    crop = { w, h, x: Math.min(1 - w, Math.max(0, c.x)), y: Math.min(1 - h, Math.max(0, c.y)) };
  }

  // ── dragging the frame ────────────────────────────────────────────────────
  type Grab = { id: number; what: "move" | "nw" | "ne" | "sw" | "se"; x0: number; y0: number; c0: typeof crop };
  let grab: Grab | null = null;
  function down(e: PointerEvent, what: Grab["what"]) {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    grab = { id: e.pointerId, what, x0: e.clientX, y0: e.clientY, c0: { ...crop } };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!grab || e.pointerId !== grab.id || !view) return;
    const r = view.getBoundingClientRect();
    const dx = (e.clientX - grab.x0) / r.width, dy = (e.clientY - grab.y0) / r.height;
    const c = grab.c0;
    if (grab.what === "move") { put({ ...c, x: c.x + dx, y: c.y + dy }); return; }
    // A corner: the opposite corner stays where it is.
    const west = grab.what.includes("w"), north = grab.what.includes("n");
    const ax = west ? c.x + c.w : c.x, ay = north ? c.y + c.h : c.y;
    let w = Math.max(0.02, west ? c.w - dx : c.w + dx), h = Math.max(0.02, north ? c.h - dy : c.h + dy);
    w = Math.min(w, west ? ax : 1 - ax); h = Math.min(h, north ? ay : 1 - ay);
    if (square) {
      const s = Math.min(w * size.w, h * size.h);
      w = s / size.w; h = s / size.h;
    }
    put({ w, h, x: west ? ax - w : ax, y: north ? ay - h : ay });
  }
  function up(e: PointerEvent) { if (grab && e.pointerId === grab.id) grab = null; }

  function keys(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest("button:not(.frame)")) return;
    const step = e.shiftKey ? 0.1 : 0.01;
    const k = e.key;
    if (k === "ArrowLeft") put({ ...crop, x: crop.x - step });
    else if (k === "ArrowRight") put({ ...crop, x: crop.x + step });
    else if (k === "ArrowUp") put({ ...crop, y: crop.y - step });
    else if (k === "ArrowDown") put({ ...crop, y: crop.y + step });
    else if (k === "]") turn(90);
    else if (k === "[") turn(-90);
    else if (k === "h" || k === "H") mirror(true);
    else if (k === "v" || k === "V") mirror(false);
    else if (k === "s" || k === "S") toggleSquare();
    else if (k === "Enter") save();
    else return;
    e.preventDefault();
  }

  const unchanged = $derived(!rot && !flipH && !flipV && crop.x < 1e-4 && crop.y < 1e-4 && crop.w > 0.9999 && crop.h > 0.9999);
  async function save() {
    if (!img || working) return;
    if (unchanged) { close(file); return; }
    working = true;
    const full = document.createElement("canvas");
    const scale = Math.min(1, 4000 / Math.max(crop.w * size.w, crop.h * size.h));
    draw(full, scale);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(crop.w * full.width)); out.height = Math.max(1, Math.round(crop.h * full.height));
    out.getContext("2d")!.drawImage(full, -Math.round(crop.x * full.width), -Math.round(crop.y * full.height));
    const png = file.type === "image/png";
    const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, png ? "image/png" : "image/jpeg", 0.92));
    working = false;
    if (!blob) { close(file); return; }
    const name = file.name.replace(/\.[^.]+$/, "") + (png ? ".png" : ".jpg");
    close(new File([blob], name, { type: blob.type }));
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ed" onkeydown={keys}>
  <div class="tools" role="toolbar" aria-label="Picture">
    <button type="button" class="icon-btn" title="Turn left ([)" aria-label="Turn left" onclick={() => turn(-90)}><Icon name="rotate-left" size={18} /></button>
    <button type="button" class="icon-btn" title="Turn right (])" aria-label="Turn right" onclick={() => turn(90)}><Icon name="rotate-right" size={18} /></button>
    <button type="button" class="icon-btn" class:on={flipH} aria-pressed={flipH} title="Flip sideways (H)" aria-label="Flip sideways" onclick={() => mirror(true)}><Icon name="flip-h" size={18} /></button>
    <button type="button" class="icon-btn" class:on={flipV} aria-pressed={flipV} title="Flip upside down (V)" aria-label="Flip upside down" onclick={() => mirror(false)}><Icon name="flip-v" size={18} /></button>
    <span class="sep" aria-hidden="true"></span>
    <button type="button" class="icon-btn" class:on={square} aria-pressed={square} title="Square crop (S)" aria-label="Square crop" onclick={toggleSquare}><Icon name="crop" size={18} /></button>
    <button type="button" class="icon-btn" title="Start over" aria-label="Start over" onclick={() => { rot = 0; flipH = false; flipV = false; reset(); }}><Icon name="undo" size={18} /></button>
  </div>

  <div class="stage" bind:this={stage}>
    {#if failed}
      <p class="faint">This picture can't be opened here. It can still go up as it is.</p>
    {:else if !img}
      <span class="spinner"></span>
    {:else}
      <div class="pic">
        <canvas bind:this={view} aria-label="The picture, turned and flipped"></canvas>
        <button type="button" class="frame" aria-label="Crop frame: arrows move it"
                style:left="{crop.x * 100}%" style:top="{crop.y * 100}%" style:width="{crop.w * 100}%" style:height="{crop.h * 100}%"
                onpointerdown={(e) => down(e, "move")} onpointermove={move} onpointerup={up} onpointercancel={up}>
          {#each ["nw", "ne", "sw", "se"] as c (c)}
            <span class="handle {c}" onpointerdown={(e) => down(e, c as Grab["what"])} onpointermove={move} onpointerup={up} onpointercancel={up}></span>
          {/each}
          <span class="grid" aria-hidden="true"></span>
        </button>
      </div>
    {/if}
  </div>

  <div class="foot">
    <span class="faint small num">{img ? `${Math.round(crop.w * size.w)} × ${Math.round(crop.h * size.h)}` : ""}</span>
    <span class="grow"></span>
    <button type="button" class="btn ghost" onclick={() => close(null)}>Cancel</button>
    <button type="button" class="btn" onclick={() => close(file)}>Use as it is</button>
    <button type="button" class="btn primary" disabled={!img || working} onclick={save}>{working ? "Saving…" : "Save"}</button>
  </div>
</div>

<style>
  .ed { display: flex; flex-direction: column; gap: var(--s3); }
  .tools { display: flex; align-items: center; gap: var(--s1); }
  .tools .on { color: var(--accent-text); background: var(--accent-soft); }
  .sep { width: 1px; height: 20px; background: var(--line-2); margin: 0 var(--s1); }
  .stage { display: grid; place-items: center; min-height: 200px; padding: var(--s2); border-radius: var(--r-md); background: rgb(0 0 0 / 0.35); }
  .pic { position: relative; line-height: 0; overflow: hidden; touch-action: none; }
  canvas { display: block; max-width: min(560px, 100%); max-height: 420px; width: auto; height: auto; }
  /* The frame darkens everything outside it with a shadow as big as the picture. */
  .frame { position: absolute; padding: 0; border: 1.5px solid rgb(255 255 255 / 0.9); border-radius: 2px; cursor: move;
           box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.55); background: transparent; touch-action: none; }
  .frame:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .grid { position: absolute; inset: 0; pointer-events: none;
          background: linear-gradient(90deg, transparent 33.2%, rgb(255 255 255 / 0.25) 33.3% 33.5%, transparent 33.6% 66.5%, rgb(255 255 255 / 0.25) 66.6% 66.8%, transparent 66.9%),
                      linear-gradient(180deg, transparent 33.2%, rgb(255 255 255 / 0.25) 33.3% 33.5%, transparent 33.6% 66.5%, rgb(255 255 255 / 0.25) 66.6% 66.8%, transparent 66.9%); }
  .handle { position: absolute; width: 18px; height: 18px; border: 3px solid #fff; z-index: 1; }
  .handle.nw { left: -4px; top: -4px; border-right: 0; border-bottom: 0; cursor: nwse-resize; }
  .handle.ne { right: -4px; top: -4px; border-left: 0; border-bottom: 0; cursor: nesw-resize; }
  .handle.sw { left: -4px; bottom: -4px; border-right: 0; border-top: 0; cursor: nesw-resize; }
  .handle.se { right: -4px; bottom: -4px; border-left: 0; border-top: 0; cursor: nwse-resize; }
  /* Bigger corners to catch with a finger. */
  @media (pointer: coarse) { .handle { width: 26px; height: 26px; } }
  .foot { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
</style>
