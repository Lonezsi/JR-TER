<!-- The DAW's project list, in the app's dialog (projectsSheet.ts): every named project the loose DAW has
     (on the account when signed in, in this browser for a guest), the open one marked. Click or Enter opens
     one, the icons duplicate or delete it (a delete goes to the Bin and has an Undo). New starts an empty
     one and Import takes a .txt (or .json) project file; the file is songToText's plain text, so it can
     leave the app and come back. Up and Down move between projects. -->
<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import { href } from "$lib/router.svelte";
  import type { DawProject } from "./project.svelte";

  let { project, importFile, close }: { project: DawProject; importFile?: () => void; close?: (value?: unknown) => void } = $props();

  onMount(() => { void project.refreshFiles(); });

  const ago = (ms: number) => {
    const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (m < 1) return "just now";
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.round(m / 60)} h ago`;
    return new Date(ms).toLocaleDateString();
  };

  async function pick(id: string) { await project.openProject(id); close?.(null); }
  async function make() { await project.newProject(); close?.(null); }
  function arrows(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-daw=openproject]")];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  }
</script>

<div class="projects">
  <div class="line">
    <button class="btn sm accent" data-daw="projectnew" onclick={make}><Icon name="plus" size={14} /> New</button>
    {#if importFile}<button class="btn sm" data-daw="projectimport" onclick={() => { close?.(null); importFile?.(); }}><Icon name="upload" size={14} /> Import .txt</button>{/if}
  </div>
  <ul class="list" aria-label="DAW projects" onkeydown={arrows} data-daw="projectlist">
    {#each project.files as f (f.id)}
      <li class="row" class:now={f.id === project.fileId} data-id={f.id}>
        <button class="open" data-daw="openproject" aria-current={f.id === project.fileId ? "true" : undefined} onclick={() => pick(f.id)}>
          <span class="nm">{f.name}</span>
          <small>{f.id === project.fileId ? "open now" : ago(f.updated)}</small>
        </button>
        <button class="icon-btn" aria-label="Duplicate {f.name}" title="Duplicate" data-daw="dupproject" onclick={() => project.duplicate(f.id)}><Icon name="copy" size={16} /></button>
        <button class="icon-btn" aria-label="Delete {f.name}" title="Delete (it goes to the Bin)" data-daw="delproject" onclick={() => project.removeProject(f.id)}><Icon name="trash" size={16} /></button>
      </li>
    {:else}
      <li class="none">No projects yet.</li>
    {/each}
  </ul>
  {#if project.bin.length}
    <h3 class="h">Deleted</h3>
    <ul class="list" aria-label="Deleted DAW projects">
      {#each project.bin as b (b.id)}
        <li class="row"><span class="nm dim">{b.name}</span>
          <button class="btn sm" data-daw="restoreproject" onclick={() => project.restoreDeleted(b.id)}>Restore</button></li>
      {/each}
    </ul>
  {/if}
  <p class="note">Signed in, these are kept on your account (deleted ones wait in the <a href={href.grave()} onclick={() => close?.(null)}>Bin</a>); signed out, in this browser.</p>
</div>

<style>
  .projects { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .line { display: flex; flex-wrap: wrap; gap: var(--s2); }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s1); max-height: 50vh; overflow: auto; }
  .row { display: flex; align-items: center; gap: var(--s1); }
  .row.now .open { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .open { flex: 1; min-width: 0; min-height: 36px; display: flex; align-items: baseline; justify-content: space-between; gap: var(--s3); text-align: left;
    padding: var(--s1) var(--s3); border: 1px solid var(--line, transparent); border-radius: var(--r2, 8px); background: transparent; color: inherit; cursor: pointer; }
  .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nm.dim { flex: 1; color: var(--text-3); padding: 0 var(--s3); }
  small { color: var(--text-3); font-size: 11px; flex: none; }
  .none, .note { color: var(--text-3); font-size: var(--t-sm); margin: 0; }
  .h { margin: var(--s2) 0 0; font-size: var(--t-sm); font-weight: 600; color: var(--text-3); }
  @media (pointer: coarse) { .open { min-height: 40px; } }
</style>
