<!-- The two windows a tap opens in the DAW, both over the room (Mixer.svelte's plugin window is the third kind).

     Add: a tap on a sound, a synth preset, a MIDI file or an effect in the Browser (project.adding).
     A sound shows its waveform: tap to hear from a point, drag the ends to trim, hold to cut
     (SampleWave.svelte); the trim goes with it onto the new track. Then "Add as instrument" or
     "Add to layout" (a MIDI file: "Make a pattern", an effect: "Add to <the picked track>").
     A sound or preset is tried on the computer keyboard meanwhile.
     Instrument: a tap on a track's instrument chip (SoundPicker.svelte, project.editing) opens that
     track's sampler or JR!TER synth editor; the keyboard plays the track.
     Both carry data-keyplay, so KeyPlay.svelte keeps playing notes while they are open (the Keys
     switch beside the tempo has to be on). Escape or a press outside closes them.

     Both are glass, the same as sheets (SheetHost.svelte): a dim layer that fades, and the window
     itself rising (never an ancestor fading, or the blur has nothing to see). On a phone they are
     bottom sheets with their buttons at the foot. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Instrument from "./Instrument.svelte";
  import Jsynth from "./Jsynth.svelte";
  import SampleWave from "./SampleWave.svelte";
  import { overlay } from "$lib/glass/glass.svelte";
  import LensLight from "$lib/glass/LensLight.svelte";
  import { fade } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { FX } from "../../../../web/daw/mixer.js";
  import { reads } from "$lib/audio/soundreads.svelte";
  import { keyName } from "$lib/audio/soundread.ts";
  import type { Sample } from "../../../../web/daw/sampler.js";
  import type { DawProject, DawView } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  const p = $derived(project.adding);
  const ed = $derived(project.editing);
  const track = $derived.by(() => { void project.rev; return ed === null ? null : project.song.tracks[ed] ?? null; });
  const synth = $derived(track?.instrument === "jsynth");
  const picked = $derived.by(() => { void project.rev; return String(project.song.tracks[project.sel]?.name ?? "the picked track"); });
  const fine = !matchMedia("(pointer: coarse)").matches;
  const name = $derived(!p ? "" : p.kind === "jsynth" ? p.preset : p.kind === "fx" ? (p.name || FX[p.type]?.label || (p.type === "wam" ? "Plugin" : p.type)) : p.sound.name);
  const kindWords = $derived(!p ? "" : p.kind === "jsynth" ? "JR!TER synth" : p.kind === "fx" ? (p.type === "wam" ? "Plugin" : p.type === "dsp" ? "Sound script" : "Effect") : p.kind === "midi" ? "MIDI file" : "Sound");

  const heard = $derived.by(() => {
    if (p?.kind !== "sound") return "";
    const r = reads.get(p.sound.src);
    if (!r) return "Reading…";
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

  let first = $state<HTMLButtonElement | null>(null);
  $effect(() => { if ((p || track) && first) first.focus({ preventScroll: true }); });
  $effect(() => { if (ed !== null && !track) project.editing = null; });

  function shut() { project.closeAdd(); project.editing = null; }
  const onview = (v: DawView) => { project.editing = null; project.onview?.(v); };
  function asInstrument() {
    if (!p) return;
    const x = p, d = project.draft;
    shut();
    if (x.kind === "sound") project.addSampler(x.sound, { draft: d });
    else if (x.kind === "jsynth") project.addJsynth(x.preset);
  }
  function toLayout() { if (!p) return; const x = p, d = project.draft; shut(); project.addToLayout(x, d); }
  function pattern() { if (p?.kind !== "midi") return; const x = p.sound; shut(); project.midiToPattern(x); }
  function addFx() { if (p?.kind !== "fx") return; const x = p; shut(); project.addEffect("t" + project.sel, x); }

  // Rises on a phone, scales in on a desktop (as sheets do).
  function arrive(_node: Element, { out = false } = {}) {
    const narrow = matchMedia("(max-width: 640px)").matches;
    return {
      duration: out ? 160 : 300,
      easing: cubicOut,
      css: (t: number) => narrow
        ? `transform: translateY(${(1 - t) * 100}%);`
        : `transform: translateY(${(1 - t) * 12}px) scale(${0.97 + t * 0.03}); opacity: ${t};`,
    };
  }
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && (p || ed !== null)) { e.preventDefault(); shut(); } }} />

{#if p}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" onpointerdown={(e) => { if (e.target === e.currentTarget) shut(); }}>
    <div class="dim under-glass" transition:fade={{ duration: 160 }}></div>
    <div class="win glass-2" use:overlay role="dialog" aria-modal="true" aria-label="Add {name}" tabindex="-1" data-keyplay data-daw="add-dialog" in:arrive out:arrive={{ out: true }}>
      <LensLight />
      <div class="grab" aria-hidden="true"><span></span></div>
      <header class="who"><span class="kind">{kindWords}</span><b class="truncate">{name}</b><span class="gap"></span>
        <button class="icon-btn sm" onclick={shut} aria-label="Close" title="Close (Escape)"><Icon name="close" size={16} /></button>
      </header>
      <div class="body">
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
      </div>
      <div class="row end foot">
        {#if p.kind === "sound" || p.kind === "jsynth"}
          <button class="btn" bind:this={first} onclick={asInstrument} data-daw="add-inst" title="A new instrument track you can draw notes for">Add as instrument</button>
          <button class="btn" onclick={toLayout} data-daw="add-layout" title="An instrument, then onto the Layout">Add to layout</button>
        {:else if p.kind === "midi"}
          <button class="btn" bind:this={first} onclick={pattern} data-daw="add-pattern">Make a pattern</button>
        {:else}
          <button class="btn" bind:this={first} onclick={addFx} data-daw="add-effect">Add to {picked}</button>
        {/if}
      </div>
    </div>
  </div>
{:else if track && ed !== null}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" onpointerdown={(e) => { if (e.target === e.currentTarget) shut(); }}>
    <div class="dim under-glass" transition:fade={{ duration: 160 }}></div>
    <div class="win wide glass-2" use:overlay role="dialog" aria-modal="true" aria-label="Instrument: {track.name}" tabindex="-1" data-keyplay data-daw="instrument-dialog" in:arrive out:arrive={{ out: true }}>
      <LensLight />
      <div class="grab" aria-hidden="true"><span></span></div>
      <header class="who"><span class="kind">{synth ? "Synth" : "Sampler"}</span><b class="truncate">{track.name}</b><span class="gap"></span>
        <button class="icon-btn sm" bind:this={first} onclick={shut} aria-label="Close" title="Close (Escape)"><Icon name="close" size={16} /></button>
      </header>
      <div class="body">
        {#if synth}<Jsynth {project} />{:else}<Instrument {project} onedit={onview} />{/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: var(--s4); }
  .dim { position: absolute; inset: 0; pointer-events: none; }
  .win { width: min(100%, 440px); max-height: min(88dvh, 760px); display: flex; flex-direction: column; border-radius: var(--r-xl); }
  .win.wide { width: min(100%, 760px); }
  .grab { display: none; }
  .who { display: flex; align-items: center; gap: var(--s2); min-width: 0; padding: var(--s3) var(--s4) 0; }
  .body { display: flex; flex-direction: column; gap: var(--s3); padding: var(--s3) var(--s4); overflow-y: auto; min-height: 0; flex: 1 1 auto; }
  .foot { padding: 0 var(--s4) var(--s4); }
  .kind { font-size: var(--t-xs); color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; flex: none; }
  .who b { min-width: 0; }
  .gap { flex: 1; }
  .row { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
  .row.end { justify-content: flex-end; }
  .doc { margin: 0; color: var(--text-3); font-size: var(--t-sm); }
  @media (max-width: 640px) {
    .backdrop { place-items: end stretch; padding: 0; }
    .win, .win.wide { width: 100%; max-height: 92dvh; border-radius: var(--r-xl) var(--r-xl) 0 0; padding-bottom: var(--safe-b); }
    .grab { display: grid; place-items: center; padding: var(--s2) 0 0; }
    .grab span { width: 38px; height: 5px; border-radius: 999px; background: var(--line-2); }
    .foot { flex-direction: column-reverse; align-items: stretch; }
    .foot .btn { width: 100%; height: 46px; }
  }
</style>
