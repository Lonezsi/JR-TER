<!-- The verse's rhyme score, at the top right of the lyric sheet: a small seal in the colours of
     the verse's commonest end vowels, with the number inside. It never shows a ceiling (no ring
     filling up, no "of 100"): every score reads as something earned. The better the verse, the
     more rays the seal grows; a score that goes up gives it a small pop, and from 80 it carries
     a faint glow of its own colours. The breakdown is its tooltip. Worked out in RhymeLines. -->
<script lang="ts" module>
  export type RhymeScoreInfo = { value: number; lines: number; ended: number; inline: number; colours: string[] };
</script>
<script lang="ts">
  import { Tween } from "svelte/motion";
  import { cubicOut } from "svelte/easing";

  let { info }: { info: RhymeScoreInfo } = $props();
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const shown = new Tween(0, { duration: reduce ? 0 : 700, easing: cubicOut });

  /* A pop when the score goes up, never when it goes down. */
  let last = -1, popping = $state(false), timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const v = info.value;
    shown.target = v;
    if (last >= 0 && v > last && !reduce) {
      popping = false; clearTimeout(timer);
      requestAnimationFrame(() => { popping = true; timer = setTimeout(() => (popping = false), 450); });
    }
    last = v;
  });

  const uid = Math.random().toString(36).slice(2, 8);
  const cols = $derived(info.colours.length ? (info.colours.length === 1 ? [info.colours[0], info.colours[0]] : info.colours) : ["var(--accent)", "var(--accent)"]);
  /* Rays: one more for every 8 points, so the seal keeps growing as the verse gets better. */
  const rays = $derived.by(() => {
    const n = 6 + Math.floor(Math.max(0, shown.current) / 8);
    return Array.from({ length: n }, (_, k) => (360 * k) / n);
  });
  const tip = $derived(`Rhyme score ${info.value}: ${info.ended} of ${info.lines} lines rhyme at the end`
    + `${info.inline ? `, ${info.inline} inline rhyme${info.inline === 1 ? "" : "s"}` : ""}.`);
</script>

<span class="score" class:glow={info.value >= 80} class:pop={popping} title={tip} role="img" aria-label={tip}
      style:--sc1={cols[0]} style:--sc2={cols[cols.length - 1]}>
  <svg viewBox="0 0 36 36" aria-hidden="true">
    <defs>
      <linearGradient id="sc-{uid}" x1="0" y1="0" x2="1" y2="1">
        {#each cols as c, k (k)}<stop offset={k / (cols.length - 1)} style:stop-color={c} />{/each}
      </linearGradient>
    </defs>
    {#each rays as deg (deg)}
      <line class="ray" x1="18" y1="2.2" x2="18" y2="4.6" stroke="url(#sc-{uid})" transform="rotate({deg} 18 18)" />
    {/each}
    <circle class="seal" cx="18" cy="18" r="11.5" fill="url(#sc-{uid})" />
    <circle class="rim" cx="18" cy="18" r="11.5" stroke="url(#sc-{uid})" />
  </svg>
  <b>{Math.round(shown.current)}</b>
</span>

<style>
  .score { position: relative; width: 36px; height: 36px; display: inline-grid; place-items: center; flex: none; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .ray { stroke-width: 1.6; stroke-linecap: round; opacity: 0.8; }
  .seal { opacity: 0.22; }
  .rim { fill: none; stroke-width: 1.8; }
  b { position: relative; font: 700 11px/1 var(--font); color: var(--text); letter-spacing: -0.02em; }
  .glow svg { filter: drop-shadow(0 0 3px color-mix(in oklab, var(--sc1) 55%, transparent)) drop-shadow(0 0 6px color-mix(in oklab, var(--sc2) 30%, transparent)); }
  .pop { animation: sc-pop 450ms cubic-bezier(0.3, 1.6, 0.5, 1); }
  @keyframes sc-pop { 0% { transform: scale(1); } 40% { transform: scale(1.14); } 100% { transform: scale(1); } }
</style>
