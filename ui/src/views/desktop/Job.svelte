<!-- A render running on this PC: what it prints, as it prints it. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { peek } from "$lib/desktop.svelte";
  import { href } from "$lib/router.svelte";
  let { id, close }: { id: string; close?: (value?: unknown) => void } = $props();

  let lines = $state<string[]>([]);
  let done = $state(false);
  let code = $state(0);
  let lost = $state(false);
  let box = $state<HTMLElement>();

  onMount(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const j = await peek(`/jobs/${encodeURIComponent(id)}`);
        lines = j.lines; done = j.done; code = j.code; lost = false;
        queueMicrotask(() => box?.scrollTo({ top: box.scrollHeight }));
      } catch { lost = true; }
      if (!stopped && !done) timer = setTimeout(poll, 1000);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  });
  const sentToInbox = $derived(lines.some((l) => /waiting in Renders/.test(l)));
</script>

<div class="log" bind:this={box} aria-live="polite">
  {#each lines as l, i (i)}<div>{l || " "}</div>{:else}<div class="dim">Starting…</div>{/each}
</div>
<p class="state">
  {#if lost}The tray app stopped answering.
  {:else if !done}Still working. This can take a few minutes; you can close this and carry on.
  {:else if code === 0}Done.{:else}It stopped with a problem. The lines above say what.{/if}
  {#if done && sentToInbox}<a href={href.inbox()} onclick={() => close?.()}>Open the Inbox</a>{/if}
</p>

<style>
  .log { max-height: 46vh; overflow: auto; padding: var(--s3); border-radius: var(--r-md); background: color-mix(in srgb, var(--text) 6%, transparent);
         font: 12px/1.5 ui-monospace, Consolas, monospace; color: var(--text-2); white-space: pre-wrap; word-break: break-word; }
  .dim { color: var(--text-3); }
  .state { margin-top: var(--s3); font-size: var(--t-sm); color: var(--text-2); }
  .state a { color: var(--accent-text); margin-left: var(--s2); }
</style>
