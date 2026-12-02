<script lang="ts">
  import { overlay } from "$lib/glass/glass.svelte";
  import { toasts, dismiss } from "$lib/toast.svelte";
  import { fly, fade } from "svelte/transition";
  import { flip } from "svelte/animate";
</script>

<div class="stack" aria-live="polite">
  {#each toasts.list as t (t.id)}
    <div class="toast glass-2" use:overlay class:bad={t.kind === "bad"} role="status"
         in:fly={{ y: 16, duration: 280 }} out:fade={{ duration: 160 }} animate:flip={{ duration: 220 }}>
      <span class="msg">{t.message}{#if t.times > 1}<span class="times"> ({t.times})</span>{/if}</span>
      {#if t.action}
        <button class="act" onclick={() => { t.action?.run(); dismiss(t.id); }}>{t.action.label}</button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .stack {
    position: fixed; z-index: 900; left: 50%; transform: translateX(-50%);
    bottom: calc(var(--bar-h) + var(--tab-h) + var(--gap) * 3 + var(--safe-b));
    display: flex; flex-direction: column; align-items: center; gap: var(--s2);
    pointer-events: none; width: min(92vw, 520px);
  }
  .toast {
    pointer-events: auto; display: flex; align-items: center; gap: var(--s4);
    padding: var(--s3) var(--s4); border-radius: var(--r-pill); max-width: 100%;
    font-size: var(--t-sm); font-weight: 600;
  }
  .toast.bad { border-color: color-mix(in srgb, var(--bad) 55%, transparent); color: #FFD9D9; }
  /* Light: a crisp white slip with a soft shadow, not a pressed-in neumorphic blob; a bad
     one is tinted red with dark red text instead of the dark theme's pale pink. */
  :global(html[data-theme="light"]) .toast {
    background: #fff; color: var(--text);
    box-shadow: 0 8px 24px rgb(70 50 80 / 0.16), 0 1px 3px rgb(70 50 80 / 0.10);
  }
  :global(html[data-theme="light"]) .toast.bad {
    background: color-mix(in srgb, var(--bad) 10%, #fff);
    color: color-mix(in srgb, var(--bad) 70%, #000);
    box-shadow: 0 8px 24px rgb(120 30 30 / 0.16), inset 0 0 0 1px color-mix(in srgb, var(--bad) 30%, transparent);
  }
  .msg { min-width: 0; overflow-wrap: anywhere; }
  .times { color: var(--text-3); }
  .act { color: var(--accent-text); font-weight: 600; flex: none; padding: 2px var(--s1); border-radius: var(--r-sm); }
  @media (hover: hover) {
    .act:hover { text-decoration: underline; }
  }
</style>
