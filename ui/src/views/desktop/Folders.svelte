<!-- The folders the tray app watches. Adding opens a folder picker on this PC. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { desktop, refresh } from "$lib/desktop.svelte";
  import { tray, checkNow } from "$lib/desktopActions";
  let _: { close?: (value?: unknown) => void } = $props();

  const folders = $derived(desktop.state?.folders ?? []);
  let busy = $state(false);

  async function add() {
    busy = true;
    await tray("/folders/add", {});
    busy = false;
    refresh();
  }
  async function remove(path: string) {
    await tray("/folders/remove", { path });
    refresh();
  }
</script>

<div class="list">
  {#each folders as f (f.path)}
    <div class="row">
      <Icon name="folder" size={16} />
      <span class="grow truncate" title={f.path}>{f.path}</span>
      {#if f.missing}<span class="gone">not found</span>{/if}
      <button class="icon-btn sm" title="Stop watching this one" aria-label="Stop watching {f.path}" onclick={() => remove(f.path)}><Icon name="close" size={14} /></button>
    </div>
  {:else}
    <p class="none">Nothing is watched yet.</p>
  {/each}
</div>
<div class="actions">
  <button class="btn" onclick={add} disabled={busy}><Icon name="plus" size={14} /><span>{busy ? "Choose a folder on this PC" : "Add a folder"}</span></button>
  <button class="btn ghost" onclick={checkNow}><Icon name="refresh" size={14} /><span>Check now</span></button>
</div>

<style>
  .list { display: flex; flex-direction: column; gap: 2px; margin-bottom: var(--s4); }
  .row { display: flex; align-items: center; gap: var(--s3); min-height: 38px; padding: 0 var(--s2) 0 var(--s3); border-radius: var(--r-md); color: var(--text-2); font-size: var(--t-sm); }
  .gone { font-size: var(--t-xs); color: var(--bad, #e5645a); flex: none; }
  .none { color: var(--text-3); font-size: var(--t-sm); }
  .actions { display: flex; gap: var(--s2); }
</style>
