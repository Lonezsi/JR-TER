<!-- The Browser view in #/daw: the sounds on one side, the picked sampler instrument on the other.

     SoundBrowser.svelte lists and adds sounds, Instrument.svelte edits the picked sampler, beside
     the list. Wide: side by side. Narrow: one above the other. -->
<script lang="ts">
  import SoundBrowser from "./SoundBrowser.svelte";
  import Instrument from "./Instrument.svelte";
  import type { DawProject, DawView } from "./project.svelte";

  let { project, onedit }: { project: DawProject; onedit: (view: DawView) => void } = $props();
</script>

<div class="sampler" data-daw="sampler">
  <SoundBrowser {project} />
  <Instrument {project} {onedit} />
</div>

<style>
  .sampler { display: grid; grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); gap: var(--s5); align-items: start; }
  @media (max-width: 800px) { .sampler { grid-template-columns: minmax(0, 1fr); gap: var(--s4); } }
</style>
