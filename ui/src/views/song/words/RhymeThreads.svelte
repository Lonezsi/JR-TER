<!-- The threads between rhyming words (worked out in RhymeLines), drawn BEHIND the sheet's
     glass: WordsTab puts this layer in the words section just before the card, clipped to the
     card's shape, so they only ever show through the glass. They blur themselves: the card's
     backdrop blur can't be counted on to catch them (Brave drew them sharp through it), so the
     layer carries its own, about what the glass would give. A new one draws itself in slowly. -->
<script lang="ts" module>
  export type ThreadPath = { id: string; d: string; x1: number; y1: number; x2: number; y2: number; cols: string[] };
</script>
<script lang="ts">
  let { paths, clip = "" }: { paths: ThreadPath[]; clip?: string } = $props();
  const uid = Math.random().toString(36).slice(2, 8);
  const safe = (id: string) => id.replace(/[^a-z0-9]/gi, "_");
</script>

{#if paths.length}
  <svg class="threads" aria-hidden="true" style:clip-path={clip || undefined}>
    <defs>
      {#each paths as p (p.id)}
        <linearGradient id="th-{uid}-{safe(p.id)}" gradientUnits="userSpaceOnUse" x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2}>
          {#each p.cols as c, k (k)}<stop offset={p.cols.length > 1 ? k / (p.cols.length - 1) : 0} style:stop-color={c} />{/each}
        </linearGradient>
      {/each}
    </defs>
    {#each paths as p (p.id)}
      <path d={p.d} pathLength="1" stroke="url(#th-{uid}-{safe(p.id)})" />
    {/each}
  </svg>
{/if}

<style>
  .threads { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; z-index: 0;
             filter: blur(9px); }
  path { fill: none; stroke-width: 7; stroke-linecap: round; opacity: 0.49;
         stroke-dasharray: 1; stroke-dashoffset: 0;
         animation: thread-in 2.4s cubic-bezier(0.3, 0, 0.2, 1) both; }
  @keyframes thread-in { from { stroke-dashoffset: 1; } }
  @media (prefers-reduced-motion: reduce) { path { animation-duration: 0.01s; } }
</style>
