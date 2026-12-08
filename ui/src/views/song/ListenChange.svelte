<!-- Body of the "Change how long" sheet. -->
<script lang="ts">
  import ListenFor from "./ListenFor.svelte";
  import { listenExpiry } from "./listenFor";
  import { toast } from "$lib/toast.svelte";

  let { close }: { close: (value?: unknown) => void } = $props();
  let choice = $state("week");
  let date = $state("");

  function save() {
    const at = listenExpiry(choice, date);
    if (at === null) { toast("Pick a day after today.", "bad"); return; }
    close({ expires_at: at });
  }
</script>

<div class="col">
  <ListenFor bind:choice bind:date />
  <div class="foot">
    <button class="btn ghost" onclick={() => close(null)}>Cancel</button>
    <button class="btn primary" onclick={save}>Save</button>
  </div>
</div>

<style>
  .foot { display: flex; justify-content: flex-end; gap: var(--s2); }
</style>
