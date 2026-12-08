<!-- The two windows a tap opens in the DAW, both over the room (Mixer.svelte's plugin window is the third kind).

     Add: a tap on a sound, a synth preset, a MIDI file or an effect in the Browser (project.adding).
     Hear it, then "Add as instrument" or "Add to layout" (a MIDI file: "Make a pattern", an effect:
     "Add to <the picked track>"). A sound or preset is tried on the computer keyboard meanwhile.
     Instrument: a tap on a track's instrument chip (SoundPicker.svelte, project.editing) opens that
     track's sampler or JR!TER synth editor; the keyboard plays the track.
     Both carry data-keyplay, so KeyPlay.svelte keeps playing notes while they are open (the Keys
     switch beside the tempo has to be on). Escape or a press outside closes them. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Instrument from "./Instrument.svelte";
  import Jsynth from "./Jsynth.svelte";
  import { FX } from "../../../../web/daw/mixer.js";
  import { reads } from "$lib/audio/soundreads.svelte";
  import { keyName } from "$lib/audio/soundread.ts";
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

  let first = $state<HTMLButtonElement | null>(null);
  $effect(() => { if ((p || track) && first) first.focus({ preventScroll: true }); });
  $effect(() => { if (ed !== null && !track) project.editing = null; });

  function shut() { project.closeAdd(); project.editing = null; }
  const onview = (v: DawView) => { project.editing = null; project.onview?.(v); };
  function asInstrument() {
    if (!p) return;
    const x = p;
    shut();
    if (x.kind === "sound") project.addSampler(x.sound);
    else if (x.kind === "jsynth") project.addJsynth(x.preset);
  }
  function toLayout() { if (!p) return; const x = p; shut(); project.addToLayout(x); }
  function pattern() { if (p?.kind !== "midi") return; const x = p.sound; shut(); project.midiToPattern(x); }
  function addFx() { if (p?.kind !== "fx") return; const x = p; shut(); project.addEffect("t" + project.sel, x); }
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && (p || ed !== null)) { e.preventDefault(); shut(); } }} />

{#if p}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onpointerdown={(e) => { if (e.target === e.currentTarget) shut(); }}>
    <div class="card win" role="dialog" aria-modal="true" aria-label="Add {name}" tabindex="-1" data-keyplay data-daw="add-dialog">
      <header class="who"><span class="kind">{kindWords}</span><b class="truncate">{name}</b><span class="gap"></span>
        <button class="icon-btn sm" onclick={shut} aria-label="Close" title="Close (Escape)"><Icon name="close" size={16} /></button>
      </header>
      {#if p.kind === "sound" || p.kind === "jsynth"}
        {#if heard}<p class="doc" role="status" data-daw="add-heard">{heard}</p>{/if}
        <div class="row">
          <button class="btn sm" onclick={() => project.hearAdding()} data-daw="add-hear"><Icon name="play" size={14} /> Hear it</button>
          {#if fine}<span class="doc">Or play it on your keyboard (Keys switch beside the tempo).</span>{/if}
        </div>
        <div class="row end">
          <button class="btn" bind:this={first} onclick={asInstrument} data-daw="add-inst" title="A new instrument track you can draw notes for">Add as instrument</button>
          <button class="btn" onclick={toLayout} data-daw="add-layout" title="An instrument, then onto the Layout">Add to layout</button>
        </div>
      {:else if p.kind === "midi"}
        <p class="doc">A new pattern with these notes, on {picked}.</p>
        <div class="row end"><button class="btn" bind:this={first} onclick={pattern} data-daw="add-pattern">Make a pattern</button></div>
      {:else}
        <p class="doc">{p.type === "wam" ? "An empty plugin slot: paste its address in the Mixer." : "On the picked track's strip, in the Mixer."}</p>
        <div class="row end"><button class="btn" bind:this={first} onclick={addFx} data-daw="add-effect">Add to {picked}</button></div>
      {/if}
    </div>
  </div>
{:else if track && ed !== null}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onpointerdown={(e) => { if (e.target === e.currentTarget) shut(); }}>
    <div class="card win wide" role="dialog" aria-modal="true" aria-label="Instrument: {track.name}" tabindex="-1" data-keyplay data-daw="instrument-dialog">
      <header class="who"><span class="kind">Instrument</span><b class="truncate">{track.name}</b><span class="gap"></span>
        <button class="icon-btn sm" bind:this={first} onclick={shut} aria-label="Close" title="Close (Escape)"><Icon name="close" size={16} /></button>
      </header>
      {#if synth}<Jsynth {project} />{:else}<Instrument {project} onedit={onview} />{/if}
    </div>
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; background: rgba(0, 0, 0, 0.35); animation: fade 140ms var(--ease) both; }
  .win { width: min(92vw, 440px); max-height: 86vh; overflow: auto; padding: var(--s3) var(--s4); display: flex; flex-direction: column; gap: var(--s3); animation: rise 160ms var(--ease) both; }
  .win.wide { width: min(94vw, 920px); }
  .who { display: flex; align-items: center; gap: var(--s2); min-width: 0; }
  .kind { font-size: var(--t-xs); color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; flex: none; }
  .who b { min-width: 0; }
  .gap { flex: 1; }
  .row { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
  .row.end { justify-content: flex-end; }
  .doc { margin: 0; color: var(--text-3); font-size: var(--t-sm); }
  @keyframes fade { from { opacity: 0; } }
  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  @media (prefers-reduced-motion: reduce) { .scrim, .win { animation: none; } }
</style>
