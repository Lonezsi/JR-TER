<!-- How long a listen link stays open: a list of lengths, or a date. Used when making a link
     and when changing one, so there is one way to say it. -->
<script lang="ts">
  import Dropdown from "$ui/Dropdown.svelte";
  import { LISTEN_CHOICES } from "./listenFor";

  let { choice = $bindable("week"), date = $bindable("") }: { choice?: string; date?: string } = $props();
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
</script>

<label class="label">For how long
  <Dropdown bind:value={choice} label="For how long" block
            options={LISTEN_CHOICES.map((c) => ({ value: c.value, label: c.label }))} />
</label>
{#if choice === "date"}
  <input class="field" type="date" bind:value={date} min={tomorrow} aria-label="Last day it opens" />
{/if}
