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
       <SoundPicker {project} track={i} compact />   an icon chip, for narrow rows -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { toast } from "$lib/toast.svelte";
  import { showMenu, contextMenu, type MenuItem } from "$lib/menu.svelte";
  import { dropTarget } from "$lib/dragdrop.svelte";
  import { SYNTHS, JSYNTHS, soundOf, songSounds } from "../../../../web/daw/soundops.js";
  import { sampleOf } from "../../../../web/daw/samplerops.js";
  import type { DawProject } from "./project.svelte";
  import { zoneTarget } from "./drops";
  import { libraryMenu } from "./soundMenu";

  let { project, track, compact = false }: { project: DawProject; track: number; compact?: boolean } = $props();

  const now = $derived.by(() => {
    void project.rev;
    const t = project.song.tracks[track];
    return { name: t ? String(t.name) : "Track", sound: soundOf(t) };
  });
  const icon = $derived(now.sound.kind === "jsynth" ? "eq" : now.sound.kind === "synth" ? (now.sound.name === "drums" ? "grid" : "piano") : "wave");

  /** The replace menu's entries. Built when it opens; the library parts load when their branch does. */
  function items(): MenuItem[] {
    const cur = soundOf(project.song.tracks[track]);
    const inSong = songSounds(project.song, track);
    return [
      { group: "Synth" },
      ...SYNTHS.map((x) => ({ label: x.label, icon: x.name === "drums" ? "grid" : "piano", checked: cur.kind === "synth" && cur.name === x.name,
        run: () => project.setSound(track, { kind: "synth", name: x.name }) })),
      { group: "JR!TER synth" },
      ...JSYNTHS.map((x) => ({ label: x.label, icon: "eq", checked: cur.kind === "jsynth" && cur.label === x.label,
        run: () => project.setSound(track, { kind: "jsynth", preset: x.preset }) })),
      inSong.length > 0 && { group: "Sounds in this song" },
      ...inSong.map((x) => ({ label: x.label, icon: "wave", checked: cur.kind === "sample" && cur.label === x.label,
        run: () => project.setSound(track, { kind: "sample", sample: x.sample }) })),
      { divider: true },
      ...libraryMenu((x) => { if (sampleOf(x)) project.replaceWith(track, x); }, { share: project.share }),
      { label: "Pick from the Browser…", icon: "folder", sub: "The next sound you add there",
        run: () => { project.swapTo = track; project.sel = track; toast("Tap a sound in the Browser (the sidebar) to put it on this track."); } },
    ];
  }
  function menuAt(e: MouseEvent) { e.stopPropagation(); showMenu(items(), { anchor: e.currentTarget as Element }); }
  // Tap: the sampler or synth window. A built-in synth (or no sound yet) has none: the menu.
  function tap(e: MouseEvent) {
    const t = project.song.tracks[track];
    if (t && (t.instrument === "sampler" ? !!t.sample : t.instrument === "jsynth")) { e.stopPropagation(); project.openInstrument(track); }
    else menuAt(e);
  }
  function key(e: KeyboardEvent) {
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); showMenu(items(), { anchor: e.currentTarget as Element }); }
  }
  const target = $derived(zoneTarget(project, "chip", track));
</script>

{#if compact}
  <button type="button" class="icon-btn sm pick chip" aria-haspopup="menu" data-daw="sound" use:contextMenu={() => items()} use:dropTarget={target}
          aria-label="Instrument of {now.name}: {now.sound.label}" title="{now.sound.label}: tap to open, hold for other sounds, drop a sound here to replace it"
          onclick={tap} onkeydown={key}>
    <Icon name={icon} size={14} />
  </button>
{:else}
  <button type="button" class="field dropdown-field sm pick chip wide" aria-haspopup="menu" data-daw="sound" use:contextMenu={() => items()} use:dropTarget={target}
          aria-label="Instrument of {now.name}: {now.sound.label}" title="{now.sound.label}: tap to open, hold for other sounds, drop a sound here to replace it"
          onclick={tap} onkeydown={key}>
    <Icon name={icon} size={13} /><span class="truncate">{now.sound.label}</span><Icon name="chev-down" size={13} />
  </button>
{/if}

<style>
  .wide { display: inline-flex; align-items: center; gap: var(--s2); min-width: 0; width: auto; max-width: 9rem; text-align: left; cursor: pointer; }
  .wide .truncate { min-width: 0; }
  .wide :global(svg) { flex: none; color: var(--text-3); }
  .pick { flex: none; }
  /* An instrument chip is a pill with an accent edge, so it reads as the instrument wherever it sits. */
  .chip { border-radius: 999px; box-shadow: inset 0 0 0 1px var(--accent-line, var(--line-2)); }
</style>
