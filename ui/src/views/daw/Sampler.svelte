<!-- The Browser view in #/daw: the sounds on one side, the picked instrument on the other.

     SoundBrowser.svelte lists and adds sounds. Beside the list, Instrument.svelte edits the picked
     sampler, or Jsynth.svelte the picked JR!TER synth track (every knob of it). Wide: side by side.
     Narrow: one above the other. -->
<script lang="ts">
  import SoundBrowser from "./SoundBrowser.svelte";
  import Instrument from "./Instrument.svelte";
  import Jsynth from "./Jsynth.svelte";
  import type { DawProject, DawView } from "./project.svelte";

  let { project, onedit }: { project: DawProject; onedit: (view: DawView) => void } = $props();
  const synth = $derived.by(() => { void project.rev; return project.song.tracks[project.sel]?.instrument === "jsynth"; });
</script>

<div class="sampler" data-daw="sampler">
  <SoundBrowser {project} />
  {#if synth}<Jsynth {project} />{:else}<Instrument {project} {onedit} />{/if}
</div>

<style>
  .sampler { display: grid; grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); gap: var(--s5); align-items: start; }
  @media (max-width: 800px) { .sampler { grid-template-columns: minmax(0, 1fr); gap: var(--s4); } }
</style>
