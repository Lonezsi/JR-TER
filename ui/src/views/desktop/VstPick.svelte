<!-- Which installed VST to play a file through. Picking one closes the sheet with its name. -->
<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import { peek } from "$lib/desktop.svelte";
  let { close }: { close?: (value?: unknown) => void } = $props();

  let vsts = $state<{ name: string; path: string }[] | null>(null);
  let failed = $state(false);
  onMount(async () => { try { vsts = (await peek("/vsts")).vsts; } catch { failed = true; } });
</script>

{#if failed}<p class="none">The tray app did not answer.</p>
{:else if !vsts}<p class="none">Looking…</p>
{:else}
  <div class="list">
    {#each vsts as v (v.path)}
      <button class="row" onclick={() => close?.(v.name)} title={v.path}><Icon name="plug" size={16} /><span class="grow truncate">{v.name}</span></button>
    {:else}
      <p class="none">No VST plugins found in the usual folders.</p>
    {/each}
  </div>
{/if}

<style>
  .list { display: flex; flex-direction: column; gap: 2px; max-height: 50vh; overflow: auto; }
  .row { display: flex; align-items: center; gap: var(--s3); min-height: 38px; padding: 0 var(--s3); border-radius: var(--r-md); color: var(--text-2); font-size: var(--t-sm); text-align: left; }
  @media (hover: hover) { .row:hover { background: var(--hover); color: var(--text); } }
  .none { color: var(--text-3); font-size: var(--t-sm); }
</style>
