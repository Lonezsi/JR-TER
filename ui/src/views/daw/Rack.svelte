<!-- The DAW's drum grid (channel rack) and patterns, inside the Roll (#/daw?v=roll, the switch at its top right), on the one project;
     the rules (what a tap, a drag and an arrow key do to a step) are web/daw/rackops.js.

     A 16th grid over the channel's notes (song format 12 has no steps: the Roll's notes are the one
     source of truth). One row per channel set to the drum grid (track.roll, rackops.rollViewOf), a cell for every sixteenth of the pattern (a bar is 16).
     Under the picked channel a velocity lane shows a bar per lit step: drag across it to paint velocities.
     A cell with one note that starts on it and is a sixteenth long shows that note: tap to turn it on
     or off; drag a lit one up or down for its velocity (or its pitch, in the Pitch lane); the right
     button clears it. A cell whose notes can't be one step (several notes, a start off the grid,
     another length) shows a jumbled-note mark and is left alone: tapping it offers the piano roll, and
     copy, clear and paste skip it. Above the rows: the patterns (pick, New, Duplicate, Delete with
     Undo), the pattern's name, swing (a playback rule on notes on odd sixteenths), and the buttons
     that add a channel, a kick-snare-hat kit, or one of your one-shots.

     Keys, as FL's channel rack (the picked channel): Ctrl+C, X, V copy, cut and paste its step notes;
     Delete clears them; Ctrl+B clones the channel; Left and Right shift the notes a sixteenth round
     the pattern; Up and Down pick another channel. On a cell: Up and Down change it, Left and Right
     move along. Velocity and pitch drag with a mouse or a finger. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { dropTarget } from "$lib/dragdrop.svelte";
  import { zoneTarget } from "./drops";
  import Slider from "$ui/Slider.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import { toast } from "$lib/toast.svelte";
  import { cloneTrack } from "../../../../web/daw/pattern.js";
  import { showMenu } from "$lib/menu.svelte";
  import { noteName, stepFill, dragStep, nudgeStep, newTrack, addDrumKit, cellCount, cellsOf, toggleCell, gridNotes, clearGrid, pasteGrid, rotateNotes, rollViewOf, laneVelocity, type RackNote, type RackCell } from "../../../../web/daw/rackops.js";
  import SoundPicker from "./SoundPicker.svelte";
  import type { DawProject, DawView } from "./project.svelte";

  let { project, onedit }: { project: DawProject; onedit: (view: DawView) => void } = $props();

  type Step = RackNote | null;
  type Lane = "velocity" | "pitch";
  let lane = $state<Lane>("velocity");
  let board: RackNote[] | null = null; // a channel's copied step notes
  type Tr = { name: string; key: number; notes: RackNote[] };
  const tracks = () => project.song.tracks as unknown as Tr[];
  const count = () => cellCount(project.song);
  const noteOf = (c: RackCell | null): Step => c?.note ?? null;
  const jumbledOf = (c: RackCell | null) => c?.jumbled !== undefined;
  const noteAt = (ti: number, i: number): Step => noteOf(cellsOf(tracks()[ti], count())[i]);

  // A fresh view object on every change: the song is mutated in place.
  const view = $derived.by(() => {
    void project.rev;
    const song = project.song as unknown as { patterns?: { name: string }[]; pattern?: number; swing?: number };
    const pats = song.patterns?.length ? song.patterns : [{ name: "Pattern 1" }];
    const k = song.pattern || 0;
    return {
      pats: pats.map((p) => p.name),
      k,
      name: pats[k]?.name || "Pattern 1",
      swing: Math.round((song.swing || 0) * 100),
      // Only the channels set to the grid; each keeps its real track number.
      rows: tracks().map((t, ti) => ({ ti, name: t.name, drum: rollViewOf(t) === "drums", cells: cellsOf(t, cellCount(song)) })).filter((r) => r.drum),
    };
  });

  const touched = () => { project.rev++; };

  // ---- patterns ----
  function swing(v: number) { (project.song as unknown as { swing: number }).swing = v / 100; touched(); }

  // ---- adding channels ----
  const addChannel = () => project.change((s) => { const i = newTrack(s); (s.tracks[i] as unknown as { roll?: string }).roll = "drums"; project.sel = i; });
  const addDrums = () => project.change((s) => { project.sel = addDrumKit(s); });
  function addMenu(e: MouseEvent) {
    showMenu([
      { group: "Add to the drum grid" },
      { label: "Channel", sub: "An empty row with a drum sound", icon: "inst-drums", run: addChannel },
      { label: "Drum kit", sub: "Kick, snare and hat with a beat", icon: "sparkle", run: addDrums },
      { label: "Your one-shot", sub: "A sound from the Browser, as a channel", icon: "inst-sample", run: addSample },
    ], { anchor: e.currentTarget as Element });
  }
  function addSample() {
    project.pendingRack = true;
    toast("Tap a sound in the Browser (the sidebar), or drag it onto the drum grid.");
  }

  // ---- steps ----
  type Drag = { ti: number; i: number; el: HTMLElement; y0: number; moved: boolean; before: string; v0: number; lit: boolean; id: number };
  let drag: Drag | null = null;
  const hit = (ti: number, i: number) => project.preview(tracks()[ti], noteAt(ti, i));

  function toggle(ti: number, i: number) {
    if (jumbledOf(cellsOf(tracks()[ti], count())[i])) {
      toast("Those notes don't fit one step. Edit them in the piano roll.", "", { label: "Piano roll", run: () => { project.sel = ti; project.change((s) => { (s.tracks[ti] as unknown as { roll?: string }).roll = "piano"; }); } });
      return;
    }
    let now: Step = null;
    project.change(() => { const r = toggleCell(tracks()[ti], i, count()); now = r === "jumbled" ? null : r; });
    if (now) hit(ti, i);
  }
  function down(e: PointerEvent, ti: number, i: number) {
    const s = noteAt(ti, i);
    if (e.button === 2) { e.preventDefault(); if (s) toggle(ti, i); return; }
    if (e.button !== 0) return;
    project.sel = ti;
    drag = { ti, i, el: e.currentTarget as HTMLElement, y0: e.clientY, moved: false, before: project.snap(), v0: s ? (lane === "velocity" ? s.velocity : s.pitch) : 0, lit: !!s, id: e.pointerId };
    try { drag.el.setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
  }
  function move(e: PointerEvent) {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    const dy = d.y0 - e.clientY;
    if (!d.lit || (!d.moved && Math.abs(dy) < (e.pointerType === "mouse" ? 3 : 6))) return;
    d.moved = true;
    const s = noteAt(d.ti, d.i);
    if (!s) return;
    const v = dragStep(lane, d.v0, dy);
    if (lane === "velocity") s.velocity = v;
    else { if (v !== s.pitch) project.preview(tracks()[d.ti], { ...s, pitch: v }); s.pitch = v; }
    touched();
  }
  function up(e: PointerEvent, cancelled: boolean) {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    drag = null;
    if (d.moved) { project.change(() => {}); return; }
    if (!cancelled) { e.preventDefault(); toggle(d.ti, d.i); }
  }
  // ---- the velocity lane under the picked channel: paint a bar's height across its steps ----
  let paint: { ti: number; id: number; changed: boolean; el: HTMLElement } | null = null;
  let hot = $state<{ i: number; v: number } | null>(null);
  function paintAt(e: PointerEvent) {
    const p = paint;
    if (!p) return;
    const lane = p.el.getBoundingClientRect();
    const cell = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-vi]");
    if (!cell || !p.el.contains(cell)) return;
    const i = Number(cell.dataset.vi), s = noteAt(p.ti, i);
    if (!s) return;
    const v = laneVelocity(e.clientY - lane.top, lane.height);
    if (s.velocity !== v) { s.velocity = v; p.changed = true; touched(); }
    hot = { i, v };
  }
  function laneDown(e: PointerEvent, ti: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    paint = { ti, id: e.pointerId, changed: false, el };
    try { el.setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
    paintAt(e);
  }
  function laneMove(e: PointerEvent) { if (paint && e.pointerId === paint.id) paintAt(e); }
  function laneUp(e: PointerEvent) {
    const p = paint;
    if (!p || e.pointerId !== p.id) return;
    paint = null; hot = null;
    if (p.changed) project.change(() => {});
  }
  // The lane lines up with the steps: how far in from the row's left the first row's steps start (name and sound picker).
  function lead(node: HTMLElement) {
    const m = () => {
      const row = document.querySelector<HTMLElement>(".rack .row:not(.lanerow)"), s = row?.querySelector<HTMLElement>(".steps");
      if (row && s) node.style.setProperty("--lead", s.getBoundingClientRect().left - row.getBoundingClientRect().left + "px");
    };
    m(); requestAnimationFrame(m);
    const ro = new ResizeObserver(m), first = document.querySelector(".rack .row");
    if (first) ro.observe(first);
    return { destroy: () => ro.disconnect() };
  }
  function focusStep(ti: number, i: number) {
    (document.querySelector(`.rack [data-t="${ti}"][data-i="${i}"]`) as HTMLElement | null)?.focus();
  }
  function stepKey(e: KeyboardEvent, ti: number, i: number) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault(); e.stopPropagation();
      const s = noteAt(ti, i);
      if (!s) return;
      project.change(() => nudgeStep(s, lane, e.key === "ArrowUp" ? 1 : -1));
      hit(ti, i);
      focusStep(ti, i);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault(); e.stopPropagation();
      focusStep(ti, Math.min(count() - 1, Math.max(0, i + (e.key === "ArrowRight" ? 1 : -1))));
    }
  }

  // ---- FL's keys on the picked channel ----
  function onkey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (e.defaultPrevented || t.closest("input, textarea, [contenteditable], [role=dialog]")) return;
    const tr = tracks()[project.sel];
    if (!tr) return;
    const k = e.key, lk = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    const n = count();
    let done = true;
    if (ctrl && !e.altKey && !e.shiftKey) {
      if (lk === "c") board = gridNotes(tr, n);
      else if (lk === "v") { if (!board) return; const b = board; project.change(() => pasteGrid(tr, b, n)); }
      else if (lk === "x" || lk === "b") {
        if (lk === "b") { let at = -1; project.change((s) => { at = cloneTrack(s, project.sel); }); if (at >= 0) { project.sel = at; toast("Channel cloned."); } }
        else if (!gridNotes(tr, n).length) return;
        else { board = gridNotes(tr, n); project.removing("Steps cleared.", () => { clearGrid(tr, n); }); }
      } else return;
    } else if (ctrl || e.altKey) return;
    else if (k === "Delete" || k === "Backspace") {
      if (!gridNotes(tr, n).length) return;
      project.removing("Steps cleared.", () => { clearGrid(tr, n); });
    } else if (k === "ArrowLeft" || k === "ArrowRight") project.change(() => rotateNotes(tr, k === "ArrowRight" ? 1 : -1, n));
    else if (k === "ArrowUp" || k === "ArrowDown") {
      const at = view.rows.findIndex((r) => r.ti === project.sel), to = view.rows[Math.max(0, Math.min(view.rows.length - 1, at + (k === "ArrowDown" ? 1 : -1)))];
      if (to) project.sel = to.ti;
    }
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="rack" role="group" aria-label="Drum grid" data-daw="rack" onkeydown={onkey} use:dropTarget={zoneTarget(project, "rack")}>
  <!-- The pattern (pick, new, rename, colour, delete) is the Roll's Pattern picker above. Here: what a drag on a lit
       step changes, the swing, and one Add for channels, a drum kit, or a one-shot of your own. -->
  <div class="gbar" role="toolbar" aria-label="Drum grid tools">
    <span class="lane"><Segmented size="sm" captions label="A drag on a lit step changes" value={lane} options={[
      { value: "velocity", label: "Velocity", icon: "velocity", title: "Drag a lit step up or down to set how hard it hits" },
      { value: "pitch", label: "Pitch", icon: "pitch", title: "Drag a lit step up or down to set its note" },
    ]} tips={{ velocity: "Velocity: drag a lit step up or down to set how hard it hits.", pitch: "Pitch: drag a lit step up or down to set its note." }} onchange={(v) => (lane = v as Lane)} /></span>
    <span class="swing" data-tip="Swing: notes on the off sixteenths come this much late">
      <Icon name="swing" size={16} />
      <span class="sw"><Slider value={view.swing} min={0} max={100} step={1} reset={0} label="Swing" oninput={swing} onchange={() => project.change(() => {})} /></span>
      <output aria-hidden="true"><small>Swing</small>{view.swing}%</output>
    </span>
    <button class="icon-btn sm add" aria-haspopup="menu" aria-label="Add a channel" data-daw="rackadd" onclick={addMenu} data-tip="Add a channel, a drum kit or one of your one-shots">
      <Icon name="plus" size={18} />
    </button>
  </div>

  {#if view.rows.length}
    <div class="rows">
      {#each view.rows as r (r.ti)}
        {@const ti = r.ti}
        <div class="row" class:sel={ti === project.sel}>
          <button class="name" aria-pressed={ti === project.sel} data-daw="chname" onclick={() => (project.sel = ti)}>{r.name}</button>
          <SoundPicker {project} track={ti} compact />
          <div class="steps" style:--n={r.cells.length}>
            {#each r.cells as c, i (i)}
              {@const s = noteOf(c)}
              {@const jam = jumbledOf(c)}
              <button class="step" class:beat={i % 4 === 0} class:bar={i > 0 && i % 16 === 0} class:jumble={jam} class:now={project.step === i} data-daw="step" data-t={ti} data-i={i}
                      aria-pressed={!!s} aria-label={jam ? `${r.name} step ${i + 1}: notes that don't fit one step, edit them in the Roll` : `${r.name} step ${i + 1}`}
                      style:--fill={stepFill(s, lane).toFixed(3)}
                      onpointerdown={(e) => down(e, ti, i)} onpointermove={move} onpointerup={(e) => up(e, false)} onpointercancel={(e) => up(e, true)}
                      oncontextmenu={(e) => e.preventDefault()} onkeydown={(e) => stepKey(e, ti, i)}
                      onclick={(e) => { if (e.detail === 0) toggle(ti, i); }}>
                {#if jam}<span><Icon name="shuffle" size={14} /></span>{:else if s && lane === "pitch"}<span>{noteName(s.pitch)}</span>{/if}
              </button>
            {/each}
          </div>
        </div>
      {/each}
      {#each view.rows.filter((r) => r.ti === project.sel) as r (r.ti)}
        <!-- The velocity lane for the picked channel: its own row under the others, so picking a channel never moves a step. -->
        <div class="lanerow" use:lead>
          <span class="name" aria-hidden="true">Velocity</span>
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="vlane steps" style:--n={r.cells.length} data-daw="vlane" data-tip="Velocity: drag across the lit steps to set how hard each one hits"
               onpointerdown={(e) => laneDown(e, r.ti)} onpointermove={laneMove} onpointerup={laneUp} onpointercancel={laneUp}>
            {#each r.cells as c, i (i)}
              {@const s = noteOf(c)}
              <div class="vc" class:bar={i > 0 && i % 16 === 0} data-vi={i}>
                {#if s}<i style:height="{(s.velocity / 127 * 100).toFixed(1)}%"></i>{/if}
                {#if s && hot && hot.i === i}<output>{s.velocity}</output>{/if}
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <p class="none">No drum channels yet. Add a channel, or a drum kit with a beat.</p>
  {/if}
</div>

<style>
  .rack { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .gbar { display: flex; align-items: center; gap: var(--s3); min-width: 0; }
  .lane { display: inline-flex; }
  .swing { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); flex: 1 1 auto; min-width: 0; max-width: 260px; }
  .swing :global(svg) { flex: none; }
  .sw { display: inline-flex; flex: 1 1 auto; min-width: 60px; }
  .swing output { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.1; min-width: 4ch; font-size: var(--t-sm); font-variant-numeric: tabular-nums; color: var(--text-2); }
  .swing output small { font-size: 10px; font-weight: 600; color: var(--text-3); }
  .add { margin-left: auto; flex: none; }
  .rows { display: flex; flex-direction: column; gap: var(--s1); overflow-x: auto; padding-bottom: var(--s1); }
  .lanerow { display: flex; align-items: center; gap: var(--s2); min-width: max-content; margin-top: var(--s2); }
  .lanerow .name { color: var(--text-3); }
  .lanerow .vlane { margin-left: calc(var(--lead, 0px) - 110px - var(--s2)); }
  .vlane { height: 48px; touch-action: none; cursor: ns-resize; }
  .vc { position: relative; border-radius: var(--r-sm, 8px); background: color-mix(in srgb, var(--text) 4%, transparent); border: 1px solid var(--line, color-mix(in srgb, var(--text) 16%, transparent)); overflow: hidden; box-sizing: border-box; }
  .vc.bar { margin-left: var(--s2); }
  .vc i { position: absolute; left: 3px; right: 3px; bottom: 0; background: var(--accent); border-radius: 3px 3px 0 0; }
  .vc output { position: absolute; inset: 0 0 auto 0; text-align: center; font-size: 10px; color: var(--text); text-shadow: 0 0 2px var(--bg, transparent); }
  .row { display: flex; align-items: center; gap: var(--s2); min-width: max-content; }
  .name {
    position: sticky; left: 0; z-index: 1; width: 110px; flex: none; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    padding: var(--s1) var(--s2); border-radius: var(--r-sm, 8px); font-size: var(--t-sm); color: var(--text-2);
    background: var(--surface, transparent); border: 1px solid transparent;
  }
  .row.sel .name { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 45%, transparent); }
  .steps { display: grid; grid-template-columns: repeat(var(--n, 16), 30px); gap: var(--s1); }
  .step.bar { margin-left: var(--s2); }
  /* The channel's sound picker stays beside its name while the steps scroll. */
  .row :global([data-daw="sound"]) { position: sticky; left: calc(110px + var(--s2)); z-index: 1; background: var(--surface, transparent); }
  .step {
    position: relative; height: 34px; padding: 0; border-radius: var(--r-sm, 8px); overflow: hidden;
    border: 1px solid var(--line, color-mix(in srgb, var(--text) 16%, transparent));
    background: color-mix(in srgb, var(--text) 5%, transparent); touch-action: none;
    font-size: 10px; color: var(--text);
  }
  .step.beat { background: color-mix(in srgb, var(--text) 11%, transparent); }
  .step[aria-pressed="true"] {
    background: linear-gradient(to top, var(--accent) calc(var(--fill) * 100%), color-mix(in srgb, var(--accent) 22%, transparent) 0);
    border-color: var(--accent);
  }
  .step span { position: absolute; inset: 0; display: grid; place-items: center; mix-blend-mode: normal; text-shadow: 0 0 2px var(--bg, transparent); }
  /* Notes that can't be one step: dashed, with a mark, and left alone. */
  .step.jumble { border: 1px dashed var(--accent); color: var(--accent); }
  .step.now { outline: 2px solid var(--text); outline-offset: -2px; }
  .none { color: var(--text-3); font-size: var(--t-sm); margin: 0; }
  @media (pointer: coarse) { .step { height: 40px; } .steps { grid-template-columns: repeat(var(--n, 16), 34px); } }
  @media (prefers-reduced-motion: no-preference) { .step { transition: background-color 0.12s; } }
</style>
