<!-- The marks, drawn inline so they follow the app's theme rather than the system's.
     "jriter": the quarter rest and the "!" (ui/public/img/jriter-mark.svg, the tab icon).
     "daw": the same tile and rest with a mixer fader (its slot and a ^ caret cap, after the D^W name) for the "!" (img/daw-mark.svg).
     The paths are the files' paths; tests/daw/logo.test.mjs keeps them identical. -->
<script lang="ts">
  let { kind = "jriter", size = 28, label }: { kind?: "jriter" | "daw"; size?: number; label?: string } = $props();
</script>

<svg class="mark" viewBox="0 0 32 32" width={size} height={size} focusable="false"
     role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"} data-mark={kind}>
  <rect class="g" width="32" height="32" rx="7"/>
  <g class="r" transform="translate(4 3.2) scale(.85)" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M8.5 2 L3.5 9.5 L8.5 15 L3.5 21" fill="none" stroke-width="2.6"/>
    <path d="M3.5 21c3.2.6 4.9 2.4 4.9 4.6 0 1.6-1 2.6-2.4 2.6" fill="none" stroke-width="2.2"/>
  </g>
  {#if kind === "daw"}
    <g class="i"><rect x="20.2" y="4" width="1.6" height="9" rx=".8"/><path class="cap" d="M16.2 25.6 L21 19.8 L25.8 25.6" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g>
  {:else}
    <g class="i"><rect x="18.5" y="5" width="5" height="15" rx="2.5"/><circle cx="21" cy="25.5" r="2.8"/></g>
  {/if}
</svg>

<style>
  .mark { flex: none; display: block; }
  .g { fill: var(--accent); }
  .i { fill: var(--accent-ink, #1A0E12); }
  .cap { stroke: var(--accent-ink, #1A0E12); }
  .r { stroke: var(--accent-ink, #1A0E12); }
  :global([data-theme="dark"]) .g { fill: #1A0E12; stroke: var(--accent); stroke-width: 1; }
  :global([data-theme="dark"]) .i { fill: var(--accent); }
  :global([data-theme="dark"]) .cap { stroke: var(--accent); }
  :global([data-theme="dark"]) .r { stroke: var(--accent); }
</style>
