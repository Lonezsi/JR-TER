<!-- The DAW's chord editor, in the app's dialog (chordSheet.ts), opened from the chords icon at the Roll's
     top right (an old #/daw?v=chords link and a new empty project open it too), on the one project;
     the rules (splitting a symbol into root, type and alterations, moving chords, writing them into
     a track) are web/daw/chordops.js.

     Build a progression, voice it, hear it, then "To MIDI" turns it into notes. One way: nothing here
     reads notes back into chords. The symbol stays the truth; the chips only rewrite it.
     Tap a chord to pick it; hold it (or press Delete) to remove it, with Undo.
     On top, the same captioned bar as the Roll's: Hear, where the notes go, To MIDI, and one More
     (⋯) for the picked chord (add one after it, move it, delete it). Then the chords, the little
     keyboard, and three parts (Chord, Voicing, Progression), one tap away. To MIDI closes the dialog
     so the Roll shows the notes. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Dropdown from "$ui/Dropdown.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import { parseChord, voiceProgression, progressionToNotes, progressionFromText, progressionToText, ROOT_NAMES } from "../../../../web/daw/chords.js";
  import type { Progression } from "../../../../web/daw/chords.js";
  import { splitSymbol, joinSymbol, flatName, moveChord, addChordAfter, QUALITY, ALTER, DROPS } from "../../../../web/daw/chordops.js";
  import { toast } from "$lib/toast.svelte";
  import { showMenu } from "$lib/menu.svelte";
  import type { DawProject } from "./project.svelte";

  // close comes from the dialog (lib/dialog's sheet body).
  let { project, close }: { project: DawProject; close?: (value?: unknown) => void } = $props();

  const PANELS = [
    { value: "chord", label: "Chord", icon: "chords", title: "Root, type and extensions of the picked chord" },
    { value: "voicing", label: "Voicing", icon: "voicing", title: "Inversion, octave, length, drops, voice leading, strum, velocity" },
    { value: "progression", label: "Progression", icon: "list", title: "The progression as text; move or delete the picked chord" },
  ] as const;
  let panel = $state<"chord" | "voicing" | "progression">("chord");

  let si = $state(0);
  let err = $state("");
  let hearing = $state(false);
  let target = $state("new");
  let canvas = $state<HTMLCanvasElement>();
  let textBox = $state<HTMLInputElement>();

  const prog = () => project.song.chords as Progression;
  const clampInt = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(v)));

  // A fresh view object on every change: the song is mutated in place.
  const view = $derived.by(() => {
    void project.rev;
    const p = prog();
    const i = Math.min(si, p.chords.length - 1);
    const c = p.chords[i];
    const voiced = voiceProgression(p)[i];
    return {
      i, c, parts: splitSymbol(c.symbol), pitches: voiced ? voiced.pitches : [],
      chords: p.chords.map((x) => ({ symbol: x.symbol, beats: x.beats ?? 4 })),
      text: progressionToText(p.chords),
      voiceLead: !!p.voiceLead, strum: p.strumMs ?? 0, velocity: p.velocity ?? 90,
      auto: !!p.voiceLead && c.inversion === undefined && c.octave === undefined,
      inv: c.inversion ?? (voiced && p.voiceLead && c.inversion === undefined && c.octave === undefined ? "auto" : 0),
      oct: c.octave ?? 4, beats: c.beats ?? 4, drop: c.drop ?? 0, spread: !!c.spread, bass: !!c.bass,
    };
  });

  const sounds = () => { const v = voiceProgression(prog())[view.i]; if (v) project.sound(v.pitches); };
  const edit = (fn: () => void, sound = false) => { project.change(fn); if (sound) sounds(); };

  function setSymbol(next: string) {
    try { parseChord(next); } catch (e) { err = e instanceof Error ? e.message : String(e); return; }
    err = "";
    edit(() => { prog().chords[view.i].symbol = next; }, true);
  }
  function setText(value: string) {
    try {
      const chords = progressionFromText(value);
      if (!chords.length) throw new Error("Write at least one chord.");
      err = "";
      edit(() => { prog().chords = chords.map((c, i) => ({ ...(prog().chords[i] || {}), ...c })); si = Math.min(si, chords.length - 1); });
    } catch (e) { err = e instanceof Error ? e.message : String(e); }
  }
  function step(field: "inversion" | "octave" | "beats", d: number) {
    const c = prog().chords[view.i];
    if (field === "inversion") edit(() => { c.inversion = clampInt((c.inversion ?? 0) + d, -4, 4); }, true);
    else if (field === "octave") edit(() => { c.octave = clampInt((c.octave ?? 4) + d, 1, 7); }, true);
    else edit(() => { c.beats = Math.max(0.5, Math.min(32, (c.beats ?? 4) + d * 0.5)); });
  }
  function remove(i: number) {
    if (prog().chords.length < 2) { toast("A progression needs at least one chord."); return; }
    project.removing("Chord deleted.", () => { prog().chords.splice(i, 1); si = Math.max(0, Math.min(si, prog().chords.length - 1)); });
  }

  // Hold a chord to delete it.
  let holdTimer: ReturnType<typeof setTimeout> | 0 = 0, held = false;
  function down(e: PointerEvent, i: number) {
    held = false; clearTimeout(holdTimer);
    const x0 = e.clientX, y0 = e.clientY;
    const cancel = (ev: PointerEvent) => { if (ev.type === "pointermove" && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) <= 6) return; clearTimeout(holdTimer); off(); };
    const off = () => { for (const t of ["pointerup", "pointercancel", "pointermove"]) removeEventListener(t, cancel as EventListener); };
    for (const t of ["pointerup", "pointercancel", "pointermove"]) addEventListener(t, cancel as EventListener);
    holdTimer = setTimeout(() => { held = true; off(); navigator.vibrate?.(12); remove(i); }, 520);
  }
  function more(e: MouseEvent) {
    const last = view.chords.length - 1;
    showMenu([
      { group: `${view.c.symbol}, the picked chord` },
      { label: "Add a chord after it", icon: "plus", run: () => edit(() => { si = addChordAfter(prog(), view.i); }, true) },
      { label: "Move earlier", icon: "arrow-left", disabled: view.i === 0, run: () => edit(() => { si = moveChord(prog(), view.i, -1); }) },
      { label: "Move later", icon: "arrow-right", disabled: view.i >= last, run: () => edit(() => { si = moveChord(prog(), view.i, 1); }) },
      { divider: true },
      { label: "Delete", icon: "trash", id: "delchord", danger: true, hint: "hold it, or Delete", disabled: last < 1, run: () => remove(view.i) },
    ], { anchor: e.currentTarget as Element });
  }
  function pick(i: number) { if (held) { held = false; return; } si = i; sounds(); }
  function onkey(e: KeyboardEvent) {
    if (e.key === "Delete" && (e.target as HTMLElement).closest(".strip")) { e.preventDefault(); remove(view.i); }
  }

  function hear() {
    if (hearing) { project.stopNotes(); hearing = false; return; }
    hearing = true;
    project.hearNotes(progressionToNotes(prog(), { bpm: project.song.bpm }), () => { hearing = false; });
  }
  function toMidi() {
    const rev = project.rev;
    project.chordsToMidi(progressionToNotes(prog(), { bpm: project.song.bpm }), target);
    if (project.rev !== rev) close?.();   // written: let the Roll show the notes
  }

  // ---- the little keyboard --------------------------------------------------------------
  const BLACK = [1, 3, 6, 8, 10];
  let geom: { lo: number; white: number[]; w: number; H: number } | null = null;
  let width = $state(0);
  function drawKeys(cv: HTMLCanvasElement, pitches: number[]) {
    const lo = pitches.length ? Math.floor(Math.min(...pitches) / 12) * 12 : 48;
    const hi = Math.max(lo + 24, Math.ceil((Math.max(...pitches, lo) + 1) / 12) * 12);
    const d = devicePixelRatio || 1, W = Math.max(width, 200), H = 72;
    cv.width = W * d; cv.height = H * d;
    const g = cv.getContext("2d"); if (!g) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    const css = getComputedStyle(cv);
    const acc = css.getPropertyValue("--accent").trim() || "#FAA8B8", fg = css.getPropertyValue("--text").trim() || "#fff", line = css.getPropertyValue("--line").trim() || "#555";
    const white: number[] = []; for (let p = lo; p < hi; p++) if (!BLACK.includes(p % 12)) white.push(p);
    const w = W / white.length;
    white.forEach((p, i) => { g.fillStyle = pitches.includes(p) ? acc : fg; g.globalAlpha = pitches.includes(p) ? 1 : 0.16; g.fillRect(i * w + 1, 0, w - 2, H); });
    g.globalAlpha = 1;
    for (let p = lo; p < hi; p++) {
      if (!BLACK.includes(p % 12)) continue;
      const i = white.indexOf(p - 1);
      g.fillStyle = pitches.includes(p) ? acc : "#0b0b0e"; g.fillRect((i + 1) * w - w * 0.3, 0, w * 0.6, H * 0.6);
      g.strokeStyle = line; g.strokeRect((i + 1) * w - w * 0.3, 0, w * 0.6, H * 0.6);
    }
    geom = { lo, white, w, H };
  }
  $effect(() => { const p = view.pitches; void width; void project.rev; if (canvas) drawKeys(canvas, p); });
  function keyAt(e: MouseEvent): number | null {
    if (!geom || !canvas) return null;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const wi = Math.min(geom.white.length - 1, Math.max(0, Math.floor(x / geom.w)));
    if (y < geom.H * 0.6) {
      for (const off of [-1, 1]) {
        const p = geom.white[wi] + off;
        if (BLACK.includes(p % 12)) { const i = geom.white.indexOf(p - 1), cx = (i + 1) * geom.w; if (Math.abs(x - cx) < geom.w * 0.3) return p; }
      }
    }
    return geom.white[wi];
  }
  const tapKey = (e: MouseEvent) => { const p = keyAt(e); if (p !== null) project.sound([p]); };

  const bassOptions = $derived(["", ...ROOT_NAMES.map(flatName)].map((b) => ({ value: b, label: b || "none" })));
  const drops = DROPS as [number, string][];
  const quality = QUALITY as [string, string][];
</script>

<svelte:window onkeydown={onkey} />

<div class="chords">
  <div class="capbar" role="toolbar" aria-label="Chords">
    <!-- In the dialog (SheetHost focuses [autofocus] first), focus starts on Hear: a field would raise a phone's keyboard. -->
    <!-- two halves, like the Roll's bar: too narrow for one row, they wrap as two tidy rows -->
    <div class="half">
    <span class="cp"><button class="play-btn" aria-pressed={hearing} data-daw="hear" {@attach (n) => n.setAttribute("autofocus", "")} onclick={hear}
            aria-label={hearing ? "Stop" : "Hear the progression"} data-tip={hearing ? "Stop" : "Hear the progression"}><Icon name={hearing ? "stop" : "play"} size={16} /></button><span class="cap" aria-hidden="true">{hearing ? "Stop" : "Hear"}</span></span>
    <span class="cp tgt"><Dropdown size="sm" label="Where the notes go" bind:value={target} options={[{ value: "new", label: "New track", sub: "A new track called Chords" }, { value: "selected", label: "Picked track", sub: "The track picked in the Roll" }]} /><span class="cap" aria-hidden="true">Into</span></span>
    </div>
    <div class="half rest">
    <span class="cp"><button class="btn primary" data-daw="tomidi" data-tip="Write the notes into the song and show them on the Roll. One way: they are plain notes afterwards, and the progression stays here" onclick={toMidi}>To MIDI</button><span class="cap" aria-hidden="true">Write</span></span>
    <span class="room"></span>
    <span class="cp"><button class="icon-btn" aria-haspopup="menu" aria-label="More for the picked chord" data-daw="chordmore" data-tip="Add, move or delete the picked chord" onclick={more}><Icon name="more" size={18} /></button><span class="cap" aria-hidden="true">More</span></span>
    </div>
  </div>

  <div class="strip" role="group" aria-label="The progression">
    {#each view.chords as x, i}
      <button class="cc" aria-pressed={i === view.i} data-daw="chord" onpointerdown={(e) => down(e, i)} onclick={() => pick(i)}>
        <b>{x.symbol}</b><small>{x.beats} beats</small>
      </button>
    {/each}
    <button class="cc add" aria-label="Add a chord" title="Add a chord" data-daw="addchord" onclick={() => edit(() => { si = addChordAfter(prog(), view.i); }, true)}><Icon name="plus" size={18} /></button>
  </div>
  <canvas class="keys" bind:this={canvas} bind:clientWidth={width} aria-label="The notes of this chord" onclick={tapKey}></canvas>
  <div class="err" role="alert" data-daw="chorderr">{err}</div>

  <span class="parts" data-daw="chordpanel">
    <Segmented size="sm" label="Chord editor part" bind:value={panel} options={PANELS.map((p) => ({ ...p }))} grow />
  </span>

  {#if panel === "chord"}
    <div class="line">
      <label class="lbl">Chord <input class="field sym" type="text" spellcheck="false" aria-label="Chord symbol" data-daw="symbol" value={view.c.symbol} onchange={(e) => setSymbol(e.currentTarget.value.trim())} /></label>
      <span class="lbl">Bass <Dropdown size="sm" label="Bass note" value={view.parts.bass} options={bassOptions} onchange={(b) => setSymbol(joinSymbol({ ...view.parts, bass: b }))} /></span>
    </div>
    <h3 class="h">Root</h3>
    <div class="chips">
      {#each ROOT_NAMES as r}
        <button class="btn sm" aria-pressed={flatName(r) === view.parts.root || r === view.parts.root} data-daw="root" onclick={() => setSymbol(joinSymbol({ ...view.parts, root: flatName(r) }))}>{flatName(r)}</button>
      {/each}
    </div>
    <h3 class="h">Type</h3>
    <div class="chips">
      {#each quality as [label, v]}
        <button class="btn sm" aria-pressed={v === view.parts.base} data-daw="quality" onclick={() => setSymbol(joinSymbol({ ...view.parts, base: v }))}>{label}</button>
      {/each}
    </div>
    <h3 class="h">Extensions and alterations</h3>
    <div class="chips">
      {#each ALTER as a}
        <button class="btn sm" aria-pressed={view.parts.alts.includes(a)} data-daw="alt"
                onclick={() => setSymbol(joinSymbol({ ...view.parts, alts: view.parts.alts.includes(a) ? view.parts.alts.filter((x) => x !== a) : [...view.parts.alts, a] }))}>{a}</button>
      {/each}
    </div>
  {:else if panel === "voicing"}
    <div class="line">
      <span class="step">Inversion
        <button class="icon-btn sm" aria-label="Inversion down" onclick={() => step("inversion", -1)}><Icon name="minus" size={14} /></button>
        <output data-daw="inv">{view.inv}</output>
        <button class="icon-btn sm" aria-label="Inversion up" onclick={() => step("inversion", 1)}><Icon name="plus" size={14} /></button></span>
      <span class="step">Octave
        <button class="icon-btn sm" aria-label="Octave down" onclick={() => step("octave", -1)}><Icon name="minus" size={14} /></button>
        <output>{view.oct}</output>
        <button class="icon-btn sm" aria-label="Octave up" onclick={() => step("octave", 1)}><Icon name="plus" size={14} /></button></span>
      <span class="step">Beats
        <button class="icon-btn sm" aria-label="Beats down" onclick={() => step("beats", -1)}><Icon name="minus" size={14} /></button>
        <output data-daw="beats">{view.beats}</output>
        <button class="icon-btn sm" aria-label="Beats up" onclick={() => step("beats", 1)}><Icon name="plus" size={14} /></button></span>
      <button class="btn sm" aria-pressed={view.auto} disabled={!view.voiceLead} onclick={() => edit(() => { const c = prog().chords[view.i]; delete c.inversion; delete c.octave; }, true)}>Auto</button>
    </div>
    <div class="chips">
      {#each drops as [v, label]}
        <button class="btn sm" aria-pressed={view.drop === v} onclick={() => edit(() => { prog().chords[view.i].drop = v; }, true)}>{label}</button>
      {/each}
      <button class="btn sm" aria-pressed={view.spread} onclick={() => edit(() => { const c = prog().chords[view.i]; c.spread = !c.spread; }, true)}>Spread</button>
      <button class="btn sm" aria-pressed={view.bass} onclick={() => edit(() => { const c = prog().chords[view.i]; c.bass = !c.bass; }, true)}>Bass note</button>
    </div>
    <div class="line">
      <button class="btn sm" aria-pressed={view.voiceLead} data-daw="lead" onclick={() => edit(() => { prog().voiceLead = !prog().voiceLead; })}>Voice leading</button>
      <label class="lbl">Strum <input class="field num" type="number" min="0" max="80" step="5" value={view.strum} aria-label="Strum in milliseconds" onchange={(e) => edit(() => { prog().strumMs = clampInt(+e.currentTarget.value || 0, 0, 80); })} /> ms</label>
      <label class="lbl">Velocity <input class="field num" type="number" min="1" max="127" value={view.velocity} aria-label="Velocity" onchange={(e) => edit(() => { prog().velocity = clampInt(+e.currentTarget.value || 90, 1, 127); })} /></label>
    </div>
  {:else}
    <label class="lbl col">The whole progression as text, beats after a colon (Cmaj9:2)
      <input class="field text" bind:this={textBox} type="text" spellcheck="false" aria-label="Progression as text" data-daw="progtext" value={view.text} onchange={(e) => setText(e.currentTarget.value)} /></label>
  {/if}
</div>

<style>
  .chords { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .h { margin: var(--s2) 0 0; font-size: var(--t-sm); font-weight: 600; color: var(--text-3); }
  .h:first-child { margin-top: 0; }
  .strip, .chips, .line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .strip { gap: var(--s2); }
  .cc {
    display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 64px; padding: var(--s2) var(--s3);
    border-radius: var(--r-sm, 8px); color: var(--text); touch-action: manipulation;
    border: 1px solid var(--line, color-mix(in srgb, var(--text) 16%, transparent));
    background: color-mix(in srgb, var(--text) 6%, transparent);
  }
  .cc small { color: var(--text-3); font-size: 11px; }
  .cc[aria-pressed="true"] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .cc.add { min-width: 44px; justify-content: center; }
  .text { width: 100%; min-width: 0; height: 32px; padding: 0 var(--s2); }
  .lbl.col { flex-direction: column; align-items: stretch; }
  .sym { width: 120px; height: 32px; padding: 0 var(--s2); }
  .num { width: 72px; height: 32px; padding: 0 var(--s2); text-align: center; }
  .lbl { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); font-size: var(--t-sm); }
  .parts { display: flex; }
  /* the target is sized to its words and cut short before the bar wraps */
  .half { display: flex; align-items: flex-start; gap: var(--s2); min-width: 0; }
  .half:first-child { flex: 0 1 auto; }
  .half.rest { flex: 1 1 auto; }
  .tgt { flex: 1 1 auto; min-width: 110px; max-width: 170px; }
  .chords { container: chords / inline-size; }
  @container chords (max-width: 340px) { .capbar .cp > .btn { padding-inline: var(--s3); } }
  .tgt :global(.dropdown-field) { width: 100%; min-width: 0; }
  .err { min-height: 1.2em; margin-top: calc(var(--s2) * -1); color: var(--bad, #e5484d); font-size: var(--t-sm); }
  .err:empty { display: none; }
  .btn[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
  .step { display: inline-flex; align-items: center; gap: var(--s1); color: var(--text-3); font-size: var(--t-sm); }
  .step output { min-width: 3ch; text-align: center; color: var(--text); font-variant-numeric: tabular-nums; }
  .keys { width: 100%; height: 72px; cursor: pointer; border-radius: var(--r-sm, 8px); }
  @media (prefers-reduced-motion: no-preference) { .cc { transition: background-color 0.12s, border-color 0.12s; } }
</style>
