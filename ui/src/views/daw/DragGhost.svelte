<!-- The chip that follows the pointer while a sound or an effect is carried (lib/dragdrop.svelte.ts),
     and the places that take it: a soft glow on each, a stronger one under the pointer with a label
     saying what a drop there does. They are drawn here, on one layer above the page, from the
     boxes dragdrop measured, so a clipping parent can never cut an outline off.
     Mounted once, in Daw.svelte. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { overlay } from "$lib/glass/glass.svelte";
  import { carrying } from "$lib/dragdrop.svelte";
</script>

{#each carrying.zones as z, i (i)}
  <div class="zone" class:over={z.over} aria-hidden="true"
       style:left="{z.x}px" style:top="{z.y}px" style:width="{z.w}px" style:height="{z.h}px" style:border-radius={z.r}>
    {#if z.over && z.label}<span class="tag glass-2" use:overlay>{z.label}</span>{/if}
  </div>
{/each}
{#if carrying.now}
  <div class="ghost glass-2" use:overlay style:left="{carrying.x}px" style:top="{carrying.y}px" aria-hidden="true">
    <Icon name={carrying.now.icon} size={14} /><span>{carrying.over || carrying.now.label}</span>
  </div>
{/if}

<style>
  .ghost {
    position: fixed; z-index: 900; pointer-events: none; display: inline-flex; align-items: center; gap: var(--s2);
    max-width: 14rem; padding: var(--s1) var(--s3); border-radius: 999px; font-size: var(--t-sm); font-weight: 600;
    transform: translate(-50%, calc(-100% - 14px)) scale(1.04); box-shadow: 0 6px 20px rgb(0 0 0 / 0.35);
  }
  .ghost span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .zone {
    position: fixed; z-index: 899; pointer-events: none; box-sizing: border-box; display: flex; justify-content: center; align-items: flex-start;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 45%, transparent);
    background: color-mix(in srgb, var(--accent) 6%, transparent);
    animation: zin 120ms var(--ease) both;
    transition: background 120ms, box-shadow 120ms;
  }
  .zone.over { box-shadow: inset 0 0 0 2px var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .tag { margin-top: var(--s2); padding: 2px var(--s3); border-radius: 999px; font-size: var(--t-xs); font-weight: 600; white-space: nowrap; max-width: 90%; overflow: hidden; text-overflow: ellipsis; }
  :global(html[data-carrying]) { user-select: none; -webkit-user-select: none; cursor: grabbing; }
  :global([data-held]) { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  @keyframes zin { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .ghost { transform: translate(-50%, calc(-100% - 14px)); } .zone { animation: none; transition: none; } }
</style>
