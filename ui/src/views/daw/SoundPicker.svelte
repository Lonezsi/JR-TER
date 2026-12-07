<!-- The one place a track's sound is picked, on the track's row wherever it shows: the Roll, the
     drum grid, the Mixer's strips and the Layout. It lists the synth's sounds, the JR!TER synth's presets, the sounds already in
     the song and your one-shots; "Pick from the Browser" makes the next Inst there this track's
     sound. Swapping keeps the notes, steps and the mixer strip (web/daw/soundops.js), and Undo
     (the toast's, or Ctrl+Z) brings the old sound back.

       <SoundPicker {project} track={i} />           a field with the sound's name
       <SoundPicker {project} track={i} compact />   an icon button, for narrow rows -->
<script lang="ts" module>
  import { mySamples, type LibSound } from "../../../../web/daw/library.js";
  // Your one-shots, read once a page (a new sound added in the Browser shows after a reload there).
  let shots: Promise<LibSound[]> | null = null;
  const oneShots = () => (shots ??= mySamples().catch(() => { shots = null; return []; }));
</script>

<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { showMenu, type MenuItem } from "$lib/menu.svelte";
  import { SYNTHS, JSYNTHS, soundOf, songSounds } from "../../../../web/daw/soundops.js";
  import { sampleOf } from "../../../../web/daw/samplerops.js";
  import type { DawProject } from "./project.svelte";

  let { project, track, compact = false }: { project: DawProject; track: number; compact?: boolean } = $props();

  const now = $derived.by(() => {
    void project.rev;
    const t = project.song.tracks[track];
    return { name: t ? String(t.name) : "Track", sound: soundOf(t) };
  });
  const icon = $derived(now.sound.kind === "jsynth" ? "eq" : now.sound.kind === "synth" ? (now.sound.name === "drums" ? "grid" : "piano") : "wave");

  async function open(e: MouseEvent) {
    e.stopPropagation();
    const anchor = e.currentTarget as Element;
    const cur = soundOf(project.song.tracks[track]);
    const inSong = songSounds(project.song, track);
    const mine = await Promise.race([oneShots(), new Promise<LibSound[]>((r) => setTimeout(() => r([]), 1500))]);
    const shotItems: MenuItem[] = [];
    let folder: string | null = null;
    for (const x of mine.slice(0, 60)) {
      const f = x.folder || "";
      if (f !== folder) { folder = f; if (f) shotItems.push({ group: f }); }
      shotItems.push({ label: x.name, icon: "wave", run: () => { const s = sampleOf(x); if (s) project.setSound(track, { kind: "sample", sample: s }); } });
    }
    showMenu([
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
      shotItems.length > 0 && { label: "Your one-shots", icon: "folder", items: shotItems },
      { label: "Pick from the Browser…", icon: "folder", sub: "The next sound you add there",
        run: () => { project.swapTo = track; project.sel = track; project.onview?.("sampler"); } },
    ], { anchor });
  }
</script>

{#if compact}
  <button type="button" class="icon-btn sm pick" aria-haspopup="menu" data-daw="sound"
          aria-label="Sound of {now.name}: {now.sound.label}" title="Sound: {now.sound.label}" onclick={open}>
    <Icon name={icon} size={14} />
  </button>
{:else}
  <button type="button" class="field dropdown-field sm pick wide" aria-haspopup="menu" data-daw="sound"
          aria-label="Sound of {now.name}: {now.sound.label}" title="Sound: {now.sound.label}" onclick={open}>
    <Icon name={icon} size={13} /><span class="truncate">{now.sound.label}</span><Icon name="chev-down" size={13} />
  </button>
{/if}

<style>
  .wide { display: inline-flex; align-items: center; gap: var(--s2); min-width: 0; width: auto; max-width: 9rem; text-align: left; cursor: pointer; }
  .wide .truncate { min-width: 0; }
  .wide :global(svg) { flex: none; color: var(--text-3); }
  .pick { flex: none; }
</style>
