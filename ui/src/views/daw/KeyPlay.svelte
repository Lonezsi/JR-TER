<!-- The computer keyboard as a piano, on the picked track's sound (web/daw/keyplay.js has the map).
     Shown under the DAW's transport while the header's Keys switch is on (desktop only). Two rows:
     Z to M with their black keys on the row above, and Q to P an octave higher with theirs on the
     digits. Comma and Period move the octave, the square brackets the velocity. A held key holds its
     note; with Rec on and the music playing, a released key leaves a note in the pattern at the
     playhead, snapped to the Roll's grid. While it is on, these keys win over the Roll's single
     letter tools; anything with Ctrl, Alt or Cmd, typing in a field and an open dialog pass by. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import type { DawProject } from "./project.svelte";
  import { ROWS, LABELS, pitchOf, octaveName, nextOctave, nextVelocity } from "../../../../web/daw/keyplay.js";

  let { project }: { project: DawProject } = $props();

  let octave = $state(0);
  let velocity = $state(100);
  let lit = $state<Record<string, boolean>>({});
  let labels = $state<Record<string, string>>({ ...LABELS });
  const held = new Map<string, { pitch: number; vel: number; from: number; release: () => void }>();

  // The letters as this keyboard prints them (a QWERTZ keyboard shows Y where QWERTY has Z).
  type LayoutMap = { get(code: string): string | undefined };
  (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<LayoutMap> } }).keyboard?.getLayoutMap?.()
    .then((m) => { const next = { ...labels }; for (const c of Object.keys(next)) { const k = m.get(c); if (k) next[c] = k.toUpperCase(); } labels = next; })
    .catch(() => {});

  function busy(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return true;
    const t = e.target as HTMLElement | null;
    // A dialog that says data-keyplay (the Add and instrument windows, the plugin window) is one to play in.
    if (t?.closest?.("input, textarea, select, [contenteditable], [role=dialog]:not([data-keyplay])")) return true;
    return !!document.querySelector("[role=dialog][aria-modal=true]:not([data-keyplay]), .palette");
  }
  function down(e: KeyboardEvent) {
    if (busy(e)) return;
    const c = e.code;
    if (c === "Comma" || c === "Period") { if (!e.repeat) octave = nextOctave(octave, c === "Period" ? 1 : -1); }
    else if (c === "BracketLeft" || c === "BracketRight") { if (!e.repeat) velocity = nextVelocity(velocity, c === "BracketRight" ? 1 : -1); }
    else {
      const pitch = pitchOf(c, octave);
      if (pitch === null) return;
      if (!e.repeat && !held.has(c)) {
        held.set(c, { pitch, vel: velocity, from: project.beat, release: project.keyOn(pitch, velocity) });
        lit = { ...lit, [c]: true };
        if (project.recording && project.playing) project.held = [...project.held, { pitch, from: project.beat, track: project.sel }];
      }
    }
    e.preventDefault(); e.stopPropagation();
  }
  function release(c: string, record: boolean) {
    const h = held.get(c);
    if (!h) return;
    held.delete(c);
    h.release();
    project.held = project.held.filter((x) => !(x.pitch === h.pitch && x.from === h.from));
    const { [c]: _, ...rest } = lit; lit = rest;
    if (record && project.recording && project.playing && h.from >= 0) project.keyRecord(h.pitch, h.vel, h.from, project.beat);
  }
  function up(e: KeyboardEvent) {
    if (!held.has(e.code)) return;
    release(e.code, true);
    e.preventDefault(); e.stopPropagation();
  }
  const releaseAll = () => { for (const c of [...held.keys()]) release(c, false); };
  $effect(() => () => releaseAll());

  // Where each key sits: white keys side by side, a black key over the gap after its white one.
  const layout = ROWS.map((row) => {
    let w = 0;
    return row.map((k) => (k.black ? { ...k, x: w - 0.3 } : { ...k, x: w++ }));
  });
  const whites = (row: (typeof layout)[number]) => row.filter((k) => !k.black).length;
</script>

<svelte:window onkeydowncapture={down} onkeyupcapture={up} onblur={releaseAll} />

<section class="card keymap" aria-label="Keyboard piano" data-daw="keymap">
  {#each layout as row, r (r)}
    <div class="kb" style:--n={whites(row)} aria-label={r ? "Upper row, an octave up" : "Lower row"} role="group">
      {#each row as k (k.code)}
        <span class="key" class:black={k.black} class:on={lit[k.code]} data-key={k.code} data-held={lit[k.code] ? "" : undefined}
              style:--x={k.x} aria-hidden="true">{labels[k.code]}</span>
      {/each}
    </div>
  {/each}
  <div class="reads">
    <span class="read">{project.recording ? "Recording: play Z to M and Q to P" : "Play with Z to M and Q to P"}</span>
    <span class="read" title="Octave of the lower row: , down, . up" data-daw="octave">
      <kbd>{labels.Comma}</kbd><kbd>{labels.Period}</kbd> Octave {octaveName(octave)}
    </span>
    <span class="read" title="How hard the keys play: [ softer, ] harder" data-daw="velocity">
      <kbd>{labels.BracketLeft}</kbd><kbd>{labels.BracketRight}</kbd> Velocity {velocity}
    </span>
  </div>
  <button class="icon-btn rec" class:on={project.recording} aria-pressed={project.recording} data-daw="rec"
          onclick={() => project.setRecording(!project.recording)}
          title={project.recording ? "Stop recording" : "Record: keys you play go into the pattern at the playhead"}
          aria-label="Record"><Icon name="record" size={18} /></button>
</section>

<style>
  .keymap {
    display: flex; align-items: center; flex-wrap: wrap; gap: var(--s3) var(--s4);
    padding: var(--s2) var(--s4); font-size: var(--t-sm); color: var(--text-3);
  }
  .kb { --w: 22px; position: relative; width: calc(var(--n) * var(--w)); height: 44px; flex: none; }
  .key {
    position: absolute; left: calc(var(--x) * var(--w)); bottom: 0; width: calc(var(--w) - 2px); height: 44px;
    display: flex; align-items: flex-end; justify-content: center; padding-bottom: 3px; box-sizing: border-box;
    border: 1px solid var(--line); border-radius: 0 0 4px 4px; background: #eceae6;
    color: #3a3640; font: 600 10px/1 var(--mono);
    transition: background-color 0.08s ease, color 0.08s ease;
  }
  .key.black {
    top: 0; bottom: auto; height: 26px; width: calc(var(--w) * 0.6); z-index: 1; padding-bottom: 2px;
    background: #1d1b20; color: #d8d4dc; border-color: #1d1b20;
  }
  .key.on { background: var(--accent); color: #1d1b20; border-color: var(--accent); }
  .reads { display: flex; flex-wrap: wrap; gap: var(--s2) var(--s4); }
  .read { display: inline-flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  kbd {
    display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 3px; box-sizing: border-box;
    border: 1px solid var(--line); border-radius: 4px; font: 600 10px/1 var(--mono); color: var(--text);
  }
  .rec { margin-left: auto; }
  .rec.on { color: var(--bad); background: var(--bad-soft); }
  @media (prefers-reduced-motion: no-preference) { .rec.on { animation: recpulse 1.2s ease-in-out infinite; } }
  @keyframes recpulse { 50% { opacity: 0.55; } }
  @media (prefers-reduced-motion: reduce) { .key { transition: none; } }
</style>
