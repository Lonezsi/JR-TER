<!-- The plugins an FL project uses, and which of the VSTs are not on this PC. -->
<script lang="ts">
  let { projects }: {
    projects: { project: string; plugins: { kind: string; name: string; vendor: string; uses: number; installed?: boolean }[] }[];
    close?: (value?: unknown) => void;
  } = $props();
</script>

{#each projects as p (p.project)}
  <section>
    <div class="eyebrow">{p.project}</div>
    {#each p.plugins as x, i (i)}
      <div class="line">
        <span class="kind">{x.kind.toUpperCase()}</span>
        <span class="grow truncate">{x.name}{#if x.vendor}<span class="vendor"> · {x.vendor}</span>{/if}{#if x.uses > 1} <span class="vendor">×{x.uses}</span>{/if}</span>
        {#if x.installed === false}<span class="gone">missing here</span>{/if}
      </div>
    {:else}
      <p class="none">No plugins found in it.</p>
    {/each}
  </section>
{:else}
  <p class="none">No .flp projects there.</p>
{/each}

<style>
  section { display: flex; flex-direction: column; gap: var(--s1); margin-bottom: var(--s4); }
  .line { display: flex; align-items: center; gap: var(--s3); font-size: var(--t-sm); color: var(--text-2); min-height: 28px; }
  .kind { flex: none; width: 40px; font-size: var(--t-xs); color: var(--text-3); font-weight: 600; }
  .vendor { color: var(--text-3); }
  .gone { flex: none; font-size: var(--t-xs); color: var(--bad, #e5645a); }
  .none { color: var(--text-3); font-size: var(--t-sm); }
</style>
