<!-- The first-run welcome and "This PC settings": where the FL Studio projects and the one-shots
     live, and what to do with them. One component for both (welcome = two steps, settings = both
     at once). Folders are chosen in a picker on this PC (the tray app opens it). -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import { desktop, refresh, call } from "$lib/desktop.svelte";
  import { tray, copySamples } from "$lib/desktopActions";
  let { welcome = false, close }: { welcome?: boolean; close?: (value?: unknown) => void } = $props();

  const saved = desktop.state?.setup;
  // Prefilled with what is saved, else a guess at where FL keeps things on this PC.
  let flPath = $state(saved?.fl_projects || saved?.guess_fl || "");
  let flMode = $state(saved?.fl_mode || "watch");
  let smpPath = $state(saved?.samples_dir || saved?.guess_packs || "");
  let smpMode = $state(saved?.samples_mode || "copy");
  let step = $state(1);
  let busy = $state(false);
  let problem = $state("");

  const FL = [
    { value: "watch", label: "Watch", icon: "refresh", title: "New renders are sent to your Inbox" },
    { value: "demand", label: "On demand", icon: "flp", title: "Only when you ask" },
    { value: "leave", label: "Leave alone", icon: "close", title: "Do nothing with them" },
  ];
  const FL_SAYS: Record<string, string> = {
    watch: "New renders in this folder go to your Inbox by themselves.",
    demand: "Nothing is watched. Render an .flp and Plugins of a project open here.",
    leave: "JRITER does not touch this folder.",
  };
  const SMP = [
    { value: "copy", label: "Copy", icon: "plus", title: "Copy new sounds into My one-shots" },
    { value: "link", label: "Link", icon: "link", title: "Use them from this PC, nothing is uploaded" },
    { value: "leave", label: "Leave alone", icon: "close", title: "Do nothing with them" },
  ];
  const SMP_SAYS: Record<string, string> = {
    copy: "New sounds here are copied into My one-shots in the DAW, in folders named after theirs. Your files stay where they are.",
    link: "The DAW's Browser shows this folder under This PC. The sounds stay on this PC; one is copied into My one-shots only when you add it to a song.",
    leave: "JRITER does not touch this folder.",
  };

  async function choose(which: "fl" | "samples") {
    busy = true;
    const said = await tray<{ path: string | null }>("/setup/pick", { for: which });
    busy = false;
    if (said?.path) { if (which === "fl") flPath = said.path; else smpPath = said.path; problem = ""; }
  }

  async function save(skip = false) {
    busy = true; problem = "";
    const body = skip
      ? { fl_projects: "", fl_mode: "leave", samples_dir: "", samples_mode: "leave" }
      : { fl_projects: flPath, fl_mode: flMode, samples_dir: smpPath, samples_mode: smpMode };
    try {
      await call("/setup", body);
    } catch (e: any) { busy = false; problem = e?.message && e.message !== "forbidden" ? String(e.message) : "The tray app did not answer."; return; }
    await refresh();
    busy = false;
    close?.(true);
    if (!skip && smpMode === "copy" && smpPath) copySamples();
  }
</script>

{#snippet pathRow(which: "fl" | "samples", path: string)}
  <div class="path">
    <Icon name="folder" size={16} />
    <span class="grow truncate" class:none={!path} title={path}>{path || "Not chosen yet"}</span>
    <button class="btn ghost" onclick={() => choose(which)} disabled={busy}><span>{path ? "Change…" : "Choose…"}</span></button>
  </div>
{/snippet}

{#if !welcome || step === 1}
  <section class="block">
    {#if welcome}<p class="step">Step 1 of 2</p>{/if}
    <h3>Where do your FL Studio projects live?</h3>
    {@render pathRow("fl", flPath)}
    <Segmented size="sm" label="What to do with the projects" options={FL} bind:value={flMode} grow />
    <p class="says">{FL_SAYS[flMode]}</p>
  </section>
{/if}

{#if !welcome || step === 2}
  <section class="block">
    {#if welcome}<p class="step">Step 2 of 2</p>{/if}
    <h3>Where do your one-shots and samples live?</h3>
    {@render pathRow("samples", smpPath)}
    <Segmented size="sm" label="What to do with the sounds" options={SMP} bind:value={smpMode} grow />
    <p class="says">{SMP_SAYS[smpMode]}</p>
  </section>
{/if}

{#if problem}<p class="bad" role="alert">{problem}</p>{/if}

<div class="actions">
  {#if welcome}
    <button class="btn ghost" onclick={() => save(true)} disabled={busy}><span>Skip for now</span></button>
    <span class="grow"></span>
    {#if step === 2}<button class="btn ghost" onclick={() => (step = 1)} disabled={busy}><span>Back</span></button>{/if}
    {#if step === 1}
      <button class="btn" onclick={() => (step = 2)} disabled={busy}><span>Next</span></button>
    {:else}
      <button class="btn" onclick={() => save()} disabled={busy}><span>Finish</span></button>
    {/if}
  {:else}
    <span class="grow"></span>
    <button class="btn ghost" onclick={() => close?.()} disabled={busy}><span>Close</span></button>
    <button class="btn" onclick={() => save()} disabled={busy}><span>Save</span></button>
  {/if}
</div>

<style>
  .block { display: flex; flex-direction: column; gap: var(--s3); margin-bottom: var(--s5); }
  h3 { margin: 0; font: 600 var(--t-md)/1.3 var(--font); color: var(--text); }
  .step { margin: 0; font-size: var(--t-xs); color: var(--text-3); }
  .path { display: flex; align-items: center; gap: var(--s3); min-height: 38px; padding: 0 var(--s2) 0 var(--s3); border-radius: var(--r-md); background: var(--well, color-mix(in srgb, var(--text) 6%, transparent)); color: var(--text-2); font-size: var(--t-sm); }
  .path .none { color: var(--text-3); }
  .says { margin: 0; font-size: var(--t-sm); color: var(--text-3); }
  .bad { margin: 0 0 var(--s3); font-size: var(--t-sm); color: var(--bad, #e5645a); }
  .actions { display: flex; align-items: center; gap: var(--s2); }
</style>
