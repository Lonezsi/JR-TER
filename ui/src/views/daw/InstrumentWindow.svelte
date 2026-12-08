<!-- The body of the instrument sheet: the sampler or the JR!TER synth of one track (instrumentSheet.ts). -->
<script lang="ts">
  import { untrack } from "svelte";
  import Instrument from "./Instrument.svelte";
  import Jsynth from "./Jsynth.svelte";
  import type { DawProject, DawView } from "./project.svelte";

  let { project, track, close }: { project: DawProject; track: number; close: (v?: unknown) => void } = $props();
  const t = $derived.by(() => { void project.rev; return project.song.tracks[track]; });
  const synth = $derived(t?.instrument === "jsynth");
  // Swapping in a built-in synth (from the empty sampler's menu) leaves nothing to edit here.
  const first = untrack(() => t?.instrument);
  $effect(() => { const k = t?.instrument; if (k && k !== first && k !== "sampler" && k !== "jsynth") close(); });
  const onedit = (v: DawView) => { close(); project.onview?.(v); };
</script>

<!-- svelte-ignore a11y_autofocus -->
<div class="inw" tabindex="-1" autofocus data-daw="instrument-dialog" aria-label="Instrument: {t?.name}">
  {#if synth}<Jsynth {project} />{:else}<Instrument {project} {track} {onedit} />{/if}
</div>

<style>
  .inw { outline: none; min-width: 0; }
</style>
