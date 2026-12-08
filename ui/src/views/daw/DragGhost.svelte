<!-- The chip that follows the pointer while a sound or an effect is carried (lib/dragdrop.svelte.ts),
     and the outlines of the places that take it: dashed where it can go, solid under the pointer.
     Mounted once, in Daw.svelte. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { carrying } from "$lib/dragdrop.svelte";
</script>

{#if carrying.now}
  <div class="ghost glass-2" style:left="{carrying.x}px" style:top="{carrying.y}px" aria-hidden="true">
    <Icon name={carrying.now.icon} size={14} /><span>{carrying.now.label}</span>
  </div>
{/if}

<style>
  .ghost {
    position: fixed; z-index: 900; pointer-events: none; display: inline-flex; align-items: center; gap: var(--s2);
    max-width: 14rem; padding: var(--s1) var(--s3); border-radius: 999px; font-size: var(--t-sm); font-weight: 600;
    transform: translate(-50%, calc(-100% - 14px)) scale(1.04); box-shadow: 0 6px 20px rgb(0 0 0 / 0.35);
  }
  .ghost span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  :global([data-drop-ok]) { outline: 2px dashed var(--accent-line, var(--accent)); outline-offset: 2px; }
  :global([data-drop-over]) { outline-style: solid; outline-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  :global(html[data-carrying]) { user-select: none; -webkit-user-select: none; cursor: grabbing; }
  :global([data-held]) { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  @media (prefers-reduced-motion: reduce) { .ghost { transform: translate(-50%, calc(-100% - 14px)); } }
</style>
