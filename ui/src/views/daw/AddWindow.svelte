<!-- The body of the Add sheet (instrumentSheet.ts opens it, SoundDialogs.svelte decides when): what a tap on a
     sound, a synth preset, a MIDI file or an effect in the Browser offers (project.adding).
     A sound shows its waveform: tap to hear from a point, drag the ends to trim, hold to cut
     (SampleWave.svelte); the trim goes with it onto the new track. Then "Add as instrument" or
     "Add to layout" (a MIDI file: "Make a pattern", an effect: "Add to <the picked track>").
     A sound or preset is tried on the computer keyboard meanwhile. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import SampleWave from "./SampleWave.svelte";
  import { FX } from "../../../../web/daw/mixer.js";
  import { reads } from "$lib/audio/soundreads.svelte";
  import { keyName } from "$lib/audio/soundread.ts";
  import type { Sample } from "../../../../web/daw/sampler.js";
  import type { DawProject } from "./project.svelte";

  let { project, close }: { project: DawProject; close: (v?: unknown) => void } = $props();

  const p = $derived(project.adding);
  const picked = $derived.by(() => { void project.rev; return String(project.song.tracks[project.sel]?.name ?? "the picked track"); });
  const fine = !matchMedia("(pointer: coarse)").matches;
  const name = $derived(!p ? "" : p.kind === "jsynth" ? p.preset : p.kind === "fx" ? (p.name || FX[p.type]?.label || (p.type === "wam" ? "Plugin" : p.type)) : p.sound.name);

  const heard = $derived.by(() => {
    if (p?.kind !== "sound") return "";
    const r = reads.get(p.sound.src);
    if (!r) return project.draft ? "" : "Reading…";
    if (r.type === "oneshot") {
      const c = Math.abs(r.cents) < 5 ? "in tune" : `${Math.abs(r.cents)} cents ${r.cents > 0 ? "sharp" : "flat"}`;
      return `One-shot. Sounds like ${r.name}, ${c}.`;
    }
    return `Loop in ${keyName(r.key, r.minor).replace(/m$/, " minor")}${r.minor ? "" : " major"}, about ${r.bpm} BPM.`;
  });

  // The sound being added, as a fresh object after every trim (the draft itself is edited in place).
  const draft = $derived.by(() => { void project.rev; const x = project.draft; return x ? ({ ...x, slices: [...x.slices] } as Sample) : null; });
  function turn(fn: (x: Sample) => void) { const x = project.draft; if (x) { fn(x); project.rev++; } }
  const keep = () => {};

  function asInstrument() {
    if (!p) return;
    const x = p, d = project.draft;
    close();
    if (x.kind === "sound") project.addSampler(x.sound, { draft: d });
    else if (x.kind === "jsynth") project.addJsynth(x.preset);
  }
  function toLayout() { if (!p) return; const x = p, d = project.draft; close(); project.addToLayout(x, d); }
  function pattern() { if (p?.kind !== "midi") return; const x = p.sound; close(); project.midiToPattern(x); }
  function addFx() { if (p?.kind !== "fx") return; const x = p; close(); project.addEffect("t" + project.sel, x); }
</script>

{#if p}
  <!-- svelte-ignore a11y_autofocus -->
  <div class="add" tabindex="-1" autofocus data-daw="add-dialog" aria-label="Add {name}">
    {#if p.kind === "sound"}
      <SampleWave id="add-wave" sample={draft} label={name} load={(src) => project.tp.bufferOf(src)} {turn} {keep} edit={turn}
                  hear={(a, b) => project.hearDraft(a, b)} />
    {/if}
    {#if p.kind === "sound" || p.kind === "jsynth"}
      {#if heard}<p class="doc" role="status" data-daw="add-heard">{heard}</p>{/if}
      <div class="row">
        <button class="btn sm" onclick={() => project.hearAdding()} data-daw="add-hear"><Icon name="play" size={14} /> Hear it</button>
        {#if fine}<span class="doc">Or play it on your keyboard (Keys switch beside the tempo).</span>{/if}
      </div>
    {:else if p.kind === "midi"}
      <p class="doc">A new pattern with these notes, on {picked}.</p>
    {:else}
      <p class="doc">{p.type === "wam" ? "An empty plugin slot: paste its address in the Mixer." : "On the picked track's strip, in the Mixer."}</p>
    {/if}
    <div class="row end foot">
      {#if p.kind === "sound" || p.kind === "jsynth"}
        <button class="btn" onclick={asInstrument} data-daw="add-inst" title="A new instrument track you can draw notes for">Add as instrument</button>
        <button class="btn" onclick={toLayout} data-daw="add-layout" title="An instrument, then onto the Layout">Add to layout</button>
      {:else if p.kind === "midi"}
        <button class="btn" onclick={pattern} data-daw="add-pattern">Make a pattern</button>
      {:else}
        <button class="btn" onclick={addFx} data-daw="add-effect">Add to {picked}</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .add { display: flex; flex-direction: column; gap: var(--s3); outline: none; min-width: 0; }
  .row { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
  .row.end { justify-content: flex-end; }
  .doc { margin: 0; color: var(--text-3); font-size: var(--t-sm); }
  @media (max-width: 640px) {
    .foot { flex-direction: column-reverse; align-items: stretch; }
    .foot .btn { width: 100%; height: 46px; }
  }
</style>
