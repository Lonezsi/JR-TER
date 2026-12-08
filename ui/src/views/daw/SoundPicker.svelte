<!-- A track's instrument, as one chip wherever it shows: the Roll, the drum grid, the Mixer's strips and the
     Layout. Same look and same handling in all of them:
       drop a sound or a synth on it   replaces the instrument (notes, steps and the mixer strip stay)
       tap                             opens the instrument: the sampler or the JR!TER synth, in a window
                                       (a built-in synth has no window, so the menu opens instead)
       hold, or right click            the replace menu: the synths, the JR!TER synth's presets, the
                                       sounds already in the song, then your one-shots, This PC and the
                                       samples as trees that load as you open them (soundMenu.ts)
     "Pick from the Browser" makes the next sound added there this track's. Undo (the toast's, or
     Ctrl+Z) brings the old sound back (web/daw/soundops.js).

       <SoundPicker {project} track={i} />           a chip with the sound's name
       <SoundPicker {project} track={i} compact />   only the instrument mark, for narrow rows
     Both wear the instrument mark (InstrumentMark.svelte): the track's hue and a glyph for its kind of sound. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import InstrumentMark from "./InstrumentMark.svelte";
  import { showMenu, contextMenu, type MenuItem } from "$lib/menu.svelte";
  import { dropTarget } from "$lib/dragdrop.svelte";
  import { soundOf, trackHue, instrumentGlyph } from "../../../../web/daw/soundops.js";
  import type { DawProject } from "./project.svelte";
  import { zoneTarget } from "./drops";
  import { instrumentMenu } from "./soundMenu";

  let { project, track, compact = false }: { project: DawProject; track: number; compact?: boolean } = $props();

  const now = $derived.by(() => {
    void project.rev;
    const t = project.song.tracks[track];
    return { name: t ? String(t.name) : "Track", sound: soundOf(t) };
  });
  const hue = $derived(trackHue(track));
  const glyph = $derived(instrumentGlyph(now.sound));

  const items = (): MenuItem[] => instrumentMenu(project, track);
  function menuAt(e: MouseEvent) { e.stopPropagation(); showMenu(items(), { anchor: e.currentTarget as Element }); }
  // Tap: the sampler or synth window. A built-in synth (or no sound yet) has none: the menu.
  function tap(e: MouseEvent) {
    const t = project.song.tracks[track];
    if (t && (t.instrument === "sampler" || t.instrument === "jsynth")) { e.stopPropagation(); project.openInstrument(track); }
    else menuAt(e);
  }
  function key(e: KeyboardEvent) {
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); showMenu(items(), { anchor: e.currentTarget as Element }); }
  }
  const target = $derived(zoneTarget(project, "chip", track));
</script>

{#if compact}
  <button type="button" class="icon-btn sm pick chip round" style:--h={hue} aria-haspopup="menu" data-daw="sound" use:contextMenu={() => items()} use:dropTarget={target}
          aria-label="Instrument of {now.name}: {now.sound.label}" title="{now.sound.label}: tap to open, hold for other sounds, drop a sound here to replace it"
          onclick={tap} onkeydown={key}>
    <InstrumentMark {hue} {glyph} />
  </button>
{:else}
  <button type="button" class="field dropdown-field sm pick chip wide" style:--h={hue} aria-haspopup="menu" data-daw="sound" use:contextMenu={() => items()} use:dropTarget={target}
          aria-label="Instrument of {now.name}: {now.sound.label}" title="{now.sound.label}: tap to open, hold for other sounds, drop a sound here to replace it"
          onclick={tap} onkeydown={key}>
    <InstrumentMark {hue} {glyph} /><span class="truncate">{now.sound.label}</span><Icon name="chev-down" size={13} />
  </button>
{/if}

<style>
  .wide { display: inline-flex; align-items: center; gap: var(--s2); min-width: 0; width: auto; max-width: 9rem; text-align: left; cursor: pointer; }
  .wide .truncate { min-width: 0; }
  .wide { padding-left: 3px; }
  .wide > :global(svg) { flex: none; color: var(--text-3); }
  .pick { flex: none; }
  /* An instrument chip is a pill edged in its track's hue, so it reads as that instrument wherever it sits. */
  .chip { border-radius: 999px; box-shadow: inset 0 0 0 1px hsl(var(--h, 200) 60% 55% / 0.6); }
  .round { padding: 0; justify-content: center; }  /* the global .chip is inline-flex: keep the mark in the middle of the round button */
</style>
