<!-- Words that rhyme with the one that was clicked, from both word lists, best first:
     echoes on their own shelf (3+ syllables agree from the end: the whole word first, then the
     ones that reach into the words before it on its line; the matched part is in colour, a dot
     per syllable), then
     perfect rhymes, near ones (the same vowel family, a similar ending), and ones whose
     vowels agree (asszonánc). The language filter starts at the clicked word's own; the
     same number of syllables comes first within each kind. Picking one puts it in the
     words in place of the clicked one. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { fly } from "svelte/transition";
  import { closesOnBack } from "$lib/back.svelte";
  import { findRhymes, tailText, type Candidate, type Word } from "$lib/lyrics/rhyme";
  import { tailOf, type Lang } from "$lib/lyrics/phon";

  let { word, before = [], top, left, onpick, onclose, onoutside, into = "" }: {
    word: Word; top: number; left: number;
    /** The words before it on its line: a rhyme can echo them too. */
    before?: Word[];
    onpick: (to: string) => void; onclose: () => void;
    /** A click outside: return true to keep the picker open (it took the click). */
    onoutside?: (e: MouseEvent) => boolean;
    /** Where a pick goes, said under the word ("replaces “x”"). */
    into?: string;
  } = $props();

  // svelte-ignore state_referenced_locally
  let langs = $state<"both" | Lang>(word.lang);
  let list = $state<Candidate[] | null>(null);
  const tail = $derived(tailOf(word.syls, word.lang));
  closesOnBack(() => true, () => onclose());

  $effect(() => {
    const which: Lang[] = langs === "both" ? ["hu", "en"] : [langs];
    const t = tail;
    list = null;
    // The first search in a language builds its index (a second or so for Hungarian), so
    // it waits a frame to let the panel show it is looking.
    const id = setTimeout(() => {
      list = findRhymes(t, { langs: which, exclude: word.text, syllables: word.syls.length, limit: 200, word: word.text,
        syls: word.syls, before: before.flatMap((w) => w.syls) });
    }, 16);
    return () => clearTimeout(id);
  });

  /* Echoes first, on their own shelf: the whole word, then the ones that reach into the words
     before it. Then rhymes on the word itself by how close they are, and last the ones made on
     its ending (házban: fában, ágban), which Hungarian always has plenty of. */
  type Group = { k: string; name: string; icon?: string; quote?: { before: string; word: string } | null; items: Candidate[] };
  const NAMES = { perfect: "Rhymes", near: "Close enough", vowels: "Same vowels (asszonánc)" };
  const split = $derived.by(() => {
    if (!list) return { echo: [] as Group[], rest: [] as Group[] };
    const echoes = list.filter((c) => c.echo && !c.suffix);
    const own = list.filter((c) => !c.suffix && !c.echo);
    const made = list.filter((c) => c.suffix).slice(0, 60);
    const byDepth = (a: Candidate, b: Candidate) => (b.depth ?? 0) - (a.depth ?? 0);
    const line = echoes.filter((c) => c.echo === "line").sort(byDepth);
    const echo: Group[] = [
      { k: "word", name: "Whole word", icon: "rhyme", items: echoes.filter((c) => c.echo === "word").sort(byDepth) },
      { k: "line", name: "Reaches into the line", icon: "link", quote: quoteOf(line), items: line },
    ];
    const rest: Group[] = (["perfect", "near", "vowels"] as const)
      .map((k) => ({ k: k as string, name: NAMES[k], items: own.filter((c) => c.kind === k) }));
    if (made.length) rest.push({ k: "suffix", name: `Same ending (-${made[0].suffix})`, items: made });
    return { echo: echo.filter((g) => g.items.length), rest: rest.filter((g) => g.items.length) };
  });
  const empty = $derived(!split.echo.length && !split.rest.length);
  /* What the deepest line echo reaches back to: "…forget her". */
  function quoteOf(items: Candidate[]): { before: string; word: string } | null {
    const d = items[0]?.depth ?? 0;
    if (!d) return null;
    let n = d - word.syls.length;
    const words: string[] = [];
    for (let k = before.length - 1; k >= 0 && n > 0; k--) { words.unshift(before[k].text); n -= before[k].syls.length; }
    return words.length ? { before: words.join(" "), word: word.text } : null;
  }</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") { e.preventDefault(); onclose(); } }} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onclick={(e) => { if (!onoutside?.(e)) onclose(); }}></div>
<div class="picker glass-2" style:top="{top}px" style:left="{left}px" role="dialog" aria-label="Rhymes for {word.text}"
     transition:fly={{ y: -8, duration: 200 }}>
  <div class="head">
    <button class="icon-btn sm backbtn" onclick={onclose} aria-label="Back"><Icon name="chev-left" size={18} /></button>
    <div class="what">
      <b>{word.text}</b>
      <span class="faint num">{tailText(word.text, tail)} · {word.syls.length} syllable{word.syls.length === 1 ? "" : "s"}{into ? ` · ${into}` : ""}</span>
    </div>
    <div class="langs" role="group" aria-label="Which words">
      {#each [["hu", "HU"], ["en", "EN"], ["both", "Both"]] as [v, label] (v)}
        <button type="button" class:on={langs === v} aria-pressed={langs === v} onclick={() => (langs = v as typeof langs)}>{label}</button>
      {/each}
    </div>
    <button class="icon-btn sm" aria-label="Close" onclick={onclose}><Icon name="close" size={14} /></button>
  </div>
  <div class="body">
    {#if !list}
      <p class="faint wait"><span class="spinner"></span> Finding rhymes…</p>
    {:else if empty}
      <p class="faint wait">Nothing in the list rhymes with this. Try the other language, or both.</p>
    {:else}
      {#if split.echo.length}
        <section class="echoes" aria-label="Echoes">
          {#each split.echo as g (g.k)}{@render block(g, true)}{/each}
        </section>
      {/if}
      {#each split.rest as g (g.k)}{@render block(g, false)}{/each}
    {/if}
  </div>
</div>

{#snippet block(g: Group, echo: boolean)}
  <div class="group">
    <div class="gname" class:egname={echo}>
      {#if g.icon}<Icon name={g.icon} size={12} />{/if}
      {g.name} <span class="faint num">{g.items.length}</span>
      {#if g.quote}<span class="quote">…<span class="dim">{g.quote.before}</span> <b>{g.quote.word}</b></span>{/if}
    </div>
    <div class="chips">
      {#each g.items as c (c.lang + c.word)}
        <button type="button" class="pick" class:same={c.syllables === word.syls.length} class:echo={!!c.echo} onclick={() => onpick(c.word)}
                aria-label={c.echo ? `${c.word}, matches the last ${c.depth} syllables` : undefined}
                title="{c.echo ? `Matches the last ${c.depth} syllables. ` : ''}{c.syllables} syllable{c.syllables === 1 ? '' : 's'}{langs === 'both' ? ', ' + (c.lang === 'hu' ? 'Hungarian' : 'English') : ''}">
          {#if c.echo && c.from != null}<span class="miss">{c.word.slice(0, c.from)}</span><span class="hit">{c.word.slice(c.from)}</span>{:else}{c.word}{/if}{#if langs === "both"}<i>{c.lang}</i>{/if}{#if c.echo}<span class="pips" aria-hidden="true">{#each Array(Math.min(c.depth ?? 0, 6)) as _, k (k)}<b></b>{/each}</span>{/if}
        </button>
      {/each}
    </div>
  </div>
{/snippet}
<style>
  .scrim { position: fixed; inset: 0; z-index: 640; }
  .picker {
    position: absolute; z-index: 650; width: min(440px, calc(100vw - 32px)); max-height: 380px;
    display: flex; flex-direction: column; border-radius: var(--r-lg); overflow: hidden;
    /* Nearly opaque: it opens over the very lines it is about, and a list of words read
       through other words is unreadable. */
    background: rgb(20 21 25 / 0.96);
  }
  .head { display: flex; align-items: center; gap: var(--s3); padding: var(--s3) var(--s3) var(--s2) var(--s4); border-bottom: 1px solid var(--line); }
  .what { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; }
  .what b { font-size: var(--t-md); }
  .what span { font-size: var(--t-xs); }
  .langs { display: flex; gap: 2px; padding: 2px; border-radius: 999px; background: rgba(0, 0, 0, 0.3); border: 1px solid var(--line); }
  .langs button { padding: 4px 9px; border-radius: 999px; font: 600 11px/1 var(--font); color: var(--text-3); }
  .langs button.on { background: var(--accent); color: var(--accent-ink); }
  .body { overflow-y: auto; padding: var(--s2) var(--s4) var(--s4); display: flex; flex-direction: column; gap: var(--s3); }
  .wait { display: flex; align-items: center; gap: var(--s2); padding: var(--s3) 0; font-size: var(--t-sm); }
  .gname { font: 600 var(--t-xs)/1 var(--font); color: var(--text-3); margin-bottom: var(--s2); }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .pick {
    padding: 4px 10px; border-radius: 999px; font-size: var(--t-sm); font-weight: 600; color: var(--text-2);
    background: var(--hover); border: 1px solid transparent;
    transition: background var(--fast), color var(--fast), transform var(--fast);
  }
  .pick.same { color: var(--text); }
  .pick:hover { background: var(--accent-soft); color: var(--text); }
  .pick:active { transform: scale(0.96); }
  .pick:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .pick i { font-style: normal; font-size: var(--t-xs); color: var(--text-3); margin-left: var(--s1); text-transform: uppercase; }

  /* Echoes: their own tinted shelf above the ordinary rhymes. */
  .echoes {
    display: flex; flex-direction: column; gap: var(--s3); padding: var(--s3); border-radius: 10px;
    background: color-mix(in srgb, var(--accent) 7%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
  }
  .gname.egname { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s1); color: var(--text-2); }
  .quote { font-weight: 500; font-size: var(--t-xs); margin-left: var(--s1); }
  .quote .dim { color: var(--text-3); }
  .quote b { color: var(--accent-text); font-weight: 600; }
  .pick.echo { border-color: color-mix(in srgb, var(--accent) 30%, transparent); color: var(--text-3); }
  .pick.echo:hover { border-color: var(--accent); }
  .hit { color: var(--accent-text); font-weight: 700; }
  .pips { display: inline-flex; align-items: center; gap: 2px; margin-left: 6px; vertical-align: middle; }
  .pips b { width: 3px; height: 3px; border-radius: 50%; background: color-mix(in srgb, var(--accent) 70%, transparent); }
  @media (prefers-reduced-motion: reduce) { .pick { transition: none; } .pick:active { transform: none; } }
  /* The back button: phones only, where a pop-out covers the page. */
  .backbtn { display: none; }
  :global(html[data-narrow]) .backbtn { display: inline-grid; }
</style>
