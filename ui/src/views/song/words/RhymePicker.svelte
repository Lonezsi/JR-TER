<!-- Every word whose vowels match what was picked, counted back from the end. The target is
     the clicked word, or more: tap a word before it on the line and the target reaches back to
     it. The dots under the target are its syllables; the lit ones are how many must match
     (tap a dot, or use - and +). Only the vowels decide (anya, apa, kalap); consonants that
     agree as well only move a word up its group. Groups go deepest match first, all of them,
     a page at a time. Picking one puts it in the words in place of the clicked one.

     Each chip wears its rhyme: a gradient (in oklab) of the vowel colours the lyrics use for the
     same sounds, brighter the closer the match. A long press (or a right click, or Shift+F10 on a
     focused chip) shows what the word means, from Wiktionary through the server, in a sheet that
     comes up from the bottom of the popup, with a Use button. A long press never picks. -->
<script lang="ts">
  import { overlay } from "$lib/glass/glass.svelte";
  import Icon from "$ui/Icon.svelte";
  import { untrack } from "svelte";
  import { fly } from "svelte/transition";
  import { closesOnBack } from "$lib/back.svelte";
  import { get } from "$lib/api";
  import { famColours, findRhymes, rhymeColours, type Candidate, type Word } from "$lib/lyrics/rhyme";
  import { VOWELS, rhymeVowel, sounds, type Lang } from "$lib/lyrics/phon";

  let { word, before = [], top, left, onpick, onclose, onoutside, into = "" }: {
    word: Word; top: number; left: number;
    /** The words before it on its line: the target can reach back into them. */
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
  /* The target: the clicked word and `reach` words before it. `n`: how many of its syllables,
     from the end, must match; it starts at two (or one, for a one-syllable word). */
  let reach = $state(0);
  const words = $derived([...before.slice(before.length - reach), word]);
  const target = $derived(words.flatMap((w) => w.syls));
  // svelte-ignore state_referenced_locally
  let n = $state(Math.min(2, Math.max(1, word.syls.length)));
  const need = $derived(Math.max(1, Math.min(n, target.length)));
  const shown = $state<Record<string, number>>({});
  const PAGE = 48;
  closesOnBack(() => true, () => onclose());

  $effect(() => {
    const which: Lang[] = langs === "both" ? ["hu", "en"] : [langs];
    const t = target, k = need;
    list = null;
    // untrack: reading `shown` here made the More button rerun the search and reset it.
    untrack(() => { for (const key of Object.keys(shown)) delete shown[key]; });
    // The first search in a language builds its index (a second or so for Hungarian), so
    // it waits a frame to let the panel show it is looking.
    const id = setTimeout(() => {
      list = findRhymes(t, { langs: which, n: k, exclude: word.text, word: word.text });
    }, 16);
    return () => clearTimeout(id);
  });

  /* One group per depth, deepest first: every vowel, then one fewer, down to the asked-for
     count. Then the ones made on the word's ending (házban: fában, ágban), which Hungarian
     always has plenty of. */
  type Group = { k: string; name: string; items: Candidate[] };
  const groups = $derived.by(() => {
    if (!list) return [] as Group[];
    const by = new Map<number, Candidate[]>();
    for (const c of list) if (!c.suffix) { const d = c.depth ?? 0; const g = by.get(d); if (g) g.push(c); else by.set(d, [c]); }
    const out: Group[] = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([d, items]) => ({
      k: "d" + d, items,
      name: d >= target.length ? "Every vowel" : `The last ${d} vowel${d === 1 ? "" : "s"}`,
    }));
    const made = list.filter((c) => c.suffix);
    if (made.length) out.push({ k: "suffix", name: `Same ending (-${made[0].suffix})`, items: made });
    return out;
  });
  const empty = $derived(!!list && !groups.length);
  /** The target's syllables, each as its vowel's colours, for the dots. */
  const dots = $derived(target.map((x) => famColours(VOWELS[x.v]?.family ?? "")));
  const vowelsOf = (syls: { v: string }[]) => syls.map((x) => rhymeVowel(x.v)).join("–");
  const dotFill = (cols: string[]) =>
    !cols.length ? "var(--text-3)" : `linear-gradient(in oklab 90deg, ${(cols.length === 1 ? [cols[0], cols[0]] : cols).join(", ")})`;

  // ── colour ────────────────────────────────────────────────────────────────

  /* A chip's colours: the vowel colours of its rhyme as an oklab gradient. How well it matches
     (t: 0 for a vowels-only match, 1 for an echo) sets how much of each colour shows: the fill
     is a faint tint at 8% and a clear one at 32%, the rim is 35% to full. */
  type Paint = { cols: string[]; fill: string; rim: string; line: string; t: number };
  const paints = new Map<string, Paint | null>();
  function paint(c: Candidate): Paint | null {
    const key = c.lang + ":" + c.word + ":" + (c.depth ?? 0);
    if (paints.has(key)) return paints.get(key)!;
    const cols = rhymeColours(c.word, c.lang, c.depth ?? 0);
    const t = Math.min(1, Math.max(0, (c.score - 4) / 6));
    const p = cols.length < 2 ? null : {
      cols, t,
      fill: cols.map((x) => `color-mix(in oklab, ${x} ${Math.round(8 + 24 * t)}%, var(--chip-ground))`).join(", "),
      rim: cols.map((x) => `color-mix(in oklab, ${x} ${Math.round(35 + 65 * t)}%, transparent)`).join(", "),
      line: cols.join(", "),
    };
    paints.set(key, p);
    return p;
  }
  const tip = (c: Candidate) =>
    `${vowelsOf(sounds(c.word, c.lang).slice(-(c.depth ?? 1)))} · the last ${c.depth} vowel${c.depth === 1 ? "" : "s"} match · ${c.syllables} syllable${c.syllables === 1 ? "" : "s"}`
    + `${langs === "both" ? ", " + (c.lang === "hu" ? "Hungarian" : "English") : ""} · hold for its meaning`;

  // ── meaning, on long press ────────────────────────────────────────────────

  type Sense = { pos: string; defs: string[] };
  type Source = { name: string; url: string; senses: Sense[] };
  type Meaning = { senses: Sense[]; url: string; sources?: Source[] };
  let defining = $state<{ c: Candidate; paint: Paint | null } | null>(null);
  let meaning = $state<Meaning | "loading" | "error">("loading");
  const meanings = new Map<string, Meaning>();
  let suppress = false;                    // the press that opened the sheet must not also pick
  let asked = 0;                           // which lookup is the latest, so a slow old one can't overwrite it
  let openedAt = 0;                      // a phone's own long-press "contextmenu" follows ours: ignore it

  async function define(c: Candidate) {
    suppress = true;
    openedAt = Date.now();
    navigator.vibrate?.(10);
    const mine = ++asked;                  // a counter, not the object: $state hands back a proxy of it
    defining = { c, paint: paint(c) };
    const key = c.lang + ":" + c.word;
    const hit = meanings.get(key);
    if (hit) { meaning = hit; return; }
    meaning = "loading";
    try {
      const m = await get<Meaning>(`/api/define?word=${encodeURIComponent(c.word)}&lang=${c.lang}`);
      meanings.set(key, m);
      if (mine === asked && defining) meaning = m;
    } catch {
      if (mine === asked && defining) meaning = "error";
    }
  }

  const HOLD = 450, SLOP = 8;
  let hold: { id: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
  function down(e: PointerEvent, c: Candidate) {
    if (e.button > 0) return;
    cancel();
    suppress = false;
    hold = { x: e.clientX, y: e.clientY, id: setTimeout(() => { hold = null; define(c); }, HOLD) };
  }
  function move(e: PointerEvent) {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > SLOP) cancel();
  }
  function cancel() { if (hold) { clearTimeout(hold.id); hold = null; } }
  /* The chip's press handling, as native listeners: this popup sits inside the sheet card, which
     has its own long-press and right-click menu (lib/menu), and that one hears a press as it
     bubbles up. Svelte's delegated handlers run after it, too late, so a press on a chip is
     claimed here, at the chip, first. */
  function holdable(node: HTMLElement, c: Candidate) {
    let cand = c;
    const onDown = (e: PointerEvent) => { e.stopPropagation(); down(e, cand); };
    const onContext = (e: MouseEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (Date.now() - openedAt > 1000) define(cand);
    };
    node.addEventListener("pointerdown", onDown);
    node.addEventListener("contextmenu", onContext);
    node.addEventListener("pointermove", move);
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) node.addEventListener(t, cancel);
    return {
      update(next: Candidate) { cand = next; },
      destroy() {
        node.removeEventListener("pointerdown", onDown);
        node.removeEventListener("contextmenu", onContext);
        node.removeEventListener("pointermove", move);
        for (const t of ["pointerup", "pointercancel", "pointerleave"]) node.removeEventListener(t, cancel);
      },
    };
  }
  function chipKey(e: KeyboardEvent, c: Candidate) {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); define(c); }
  }
  function chipClick(c: Candidate) {
    if (suppress) { suppress = false; return; }
    if (defining) { defining = null; return; }        // a tap on the list puts the sheet away
    onpick(c.word);
  }
</script>

<svelte:window onkeydown={(e) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  if (defining) defining = null; else onclose();
}} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" onclick={(e) => { if (!onoutside?.(e)) onclose(); }}></div>
<div class="picker glass-2" use:overlay style:top="{top}px" style:left="{left}px" role="dialog" aria-label="Rhymes for {word.text}"
     transition:fly={{ y: -8, duration: 200 }}>
  <div class="head">
    <button class="icon-btn sm backbtn" onclick={onclose} aria-label="Back"><Icon name="chev-left" size={18} /></button>
    <div class="what">
      <div class="target" role="group" aria-label="What to rhyme with: tap an earlier word to reach back to it">
        {#each before.slice(-4) as w, i (i)}
          {@const back = Math.min(4, before.length) - i}
          <button type="button" class="tw" class:on={reach >= back} aria-pressed={reach >= back}
                  title={reach >= back ? "Leave it out" : "Rhyme with this too"}
                  onclick={() => (reach = reach >= back ? back - 1 : back)}>{w.text}</button>
        {/each}
        <b class="tw on">{word.text}</b>
      </div>
      <div class="count">
        <button type="button" class="icon-btn sm" aria-label="One vowel fewer" title="One vowel fewer" disabled={need <= 1} onclick={() => (n = need - 1)}><Icon name="minus" size={12} /></button>
        <span class="dots" role="group" aria-label="Syllables that must match">
          {#each dots as cols, i (i)}
            {@const back = target.length - i}
            <button type="button" class="dot" class:lit={back <= need} aria-pressed={back <= need}
                    aria-label="Match the last {back}" title="Match the last {back} vowel{back === 1 ? '' : 's'}"
                    style:--dc={dotFill(cols)} onclick={() => (n = back)}></button>
          {/each}
        </span>
        <button type="button" class="icon-btn sm" aria-label="One vowel more" title="One vowel more" disabled={need >= target.length} onclick={() => (n = need + 1)}><Icon name="plus" size={12} /></button>
        <span class="faint num">{vowelsOf(target.slice(-need))}{into ? ` · ${into}` : ""}</span>
      </div>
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
      {#each groups as g (g.k)}{@render block(g)}{/each}
    {/if}
  </div>

  {#if defining}
    {@const d = defining}
    <div class="define" role="region" aria-label="Meaning of {d.c.word}" transition:fly={{ y: 16, duration: 180 }}
         style:--gl={d.paint?.line}>
      <div class="dhead">
        <div class="dword">
          <b>{d.c.word}</b>
          {#if d.paint}<span class="bar"></span>{/if}
        </div>
        <button type="button" class="icon-btn sm" title="Put it in" aria-label="Use {d.c.word}" onclick={() => onpick(d.c.word)}><Icon name="check" size={16} /></button>
        <button type="button" class="icon-btn sm" aria-label="Close the meaning" onclick={() => (defining = null)}><Icon name="close" size={14} /></button>
      </div>
      <div class="dbody">
        {#if meaning === "loading"}
          <span class="sk"></span><span class="sk"></span><span class="sk short"></span>
        {:else if meaning === "error"}
          <p class="faint">Couldn't reach the dictionary.</p>
        {:else if !meaning.senses.length}
          <p class="faint">No dictionary has this word.</p>
        {:else if meaning.sources?.length}
          {#each meaning.sources as src (src.name)}
            <section class="source">
              <a class="from faint" href={src.url} target="_blank" rel="noopener">{src.name} <Icon name="external" size={11} /></a>
              {#each src.senses as s, k (k)}
                <div class="sense">
                  {#if s.pos}<span class="pos">{s.pos}</span>{/if}
                  <ol>{#each s.defs as def, j (j)}<li>{def}</li>{/each}</ol>
                </div>
              {/each}
            </section>
          {/each}
        {:else}
          {#each meaning.senses as s, k (k)}
            <div class="sense">
              <span class="pos">{s.pos}</span>
              <ol>{#each s.defs as def, j (j)}<li>{def}</li>{/each}</ol>
            </div>
          {/each}
        {/if}
      </div>
      {#if meaning !== "loading" && meaning !== "error" && !meaning.sources?.length}
        <a class="src faint" href={meaning.url} target="_blank" rel="noopener">Wiktionary <Icon name="external" size={11} /></a>
      {/if}
    </div>
  {/if}
</div>

{#snippet block(g: Group)}
  {@const upto = shown[g.k] ?? PAGE}
  <div class="group">
    <div class="gname">{g.name} <span class="faint num">{g.items.length}</span></div>
    <div class="chips">
      {#each g.items.slice(0, upto) as c (c.lang + c.word)}
        {@const p = paint(c)}
        <button type="button" class="pick" class:same={c.syllables === word.syls.length}
                class:painted={!!p} class:strong={!!p && p.t >= 0.6}
                style:--gf={p?.fill} style:--gb={p?.rim}
                onclick={() => chipClick(c)}
                use:holdable={c}
                onkeydown={(e) => chipKey(e, c)}
                title={tip(c)}>
          {#if c.from != null && c.from > 0}<span class="miss">{c.word.slice(0, c.from)}</span>{c.word.slice(c.from)}{:else}{c.word}{/if}{#if langs === "both"}<i>{c.lang}</i>{/if}
        </button>
      {/each}
      {#if g.items.length > upto}
        <button type="button" class="more" onclick={() => (shown[g.k] = upto + PAGE * 4)}>{g.items.length - upto} more</button>
      {/if}
    </div>
  </div>
{/snippet}

<style>
  .scrim { position: fixed; inset: 0; z-index: 640; }
  /* What the chips' colour is mixed into: the dark glass, or the page in the light theme, so
     the text on them (--text) stays readable either way. */
  .picker { --chip-ground: rgb(20 21 25); }
  :global(html[data-theme="light"]) .picker { --chip-ground: var(--bg); }
  .picker {
    position: absolute; z-index: 650; width: min(440px, calc(100vw - 32px)); max-height: 380px;
    display: flex; flex-direction: column; border-radius: var(--r-lg); overflow: hidden;
    /* Nearly opaque: it opens over the very lines it is about, and a list of words read
       through other words is unreadable. */
    background: rgb(20 21 25 / 0.96);
  }
  .head { display: flex; align-items: center; gap: var(--s3); padding: var(--s3) var(--s3) var(--s2) var(--s4); border-bottom: 1px solid var(--line); }
  .what { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; }
  .langs { display: flex; gap: 2px; padding: 2px; border-radius: 999px; background: rgba(0, 0, 0, 0.3); border: 1px solid var(--line); }
  .langs button { padding: 4px 9px; border-radius: 999px; font: 600 11px/1 var(--font); color: var(--text-3); }
  .langs button.on { background: var(--accent); color: var(--accent-ink); }
  .body { overflow-y: auto; padding: var(--s2) var(--s4) var(--s4); display: flex; flex-direction: column; gap: var(--s3); }
  .wait { display: flex; align-items: center; gap: var(--s2); padding: var(--s3) 0; font-size: var(--t-sm); }
  .gname { font: 600 var(--t-xs)/1 var(--font); color: var(--text-3); margin-bottom: var(--s2); }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; }

  /* A chip: the vowel colours of its rhyme as a gradient fill and rim (--gf, --gb: set per chip). */
  .pick {
    padding: 3px 9px; border-radius: 999px; font-size: var(--t-sm); font-weight: 600; color: var(--text-2);
    background: var(--hover); border: 1.5px solid transparent;
    transition: background var(--fast), color var(--fast), transform var(--fast), filter var(--fast);
    /* A long press is how the meaning is asked for: no text selection or phone menu in the way. */
    -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; touch-action: manipulation;
  }
  @supports (background: linear-gradient(in oklab 90deg, red, blue)) {
    .pick.painted {
      background: linear-gradient(in oklab 90deg, var(--gf)) padding-box, linear-gradient(in oklab 90deg, var(--gb)) border-box;
    }
  }
  .pick.same, .pick.strong { color: var(--text); }
  @media (hover: hover) {
    .pick:not(.painted):hover { background: var(--accent-soft); }
    .pick:hover { color: var(--text); filter: brightness(1.15); }
  }
  .pick:active { transform: scale(0.96); }
  .pick:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .pick i { font-style: normal; font-size: var(--t-xs); color: var(--text-3); margin-left: var(--s1); text-transform: uppercase; }

  .miss { color: var(--text-3); font-weight: 500; }
  .more { padding: 3px 9px; border-radius: 999px; font-size: var(--t-xs); font-weight: 600; color: var(--text-3); border: 1px dashed var(--line); }
  @media (hover: hover) { .more:hover { color: var(--text); border-color: var(--text-3); } }

  /* The target: earlier words on the line are faint until tapped in. */
  .target { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; }
  .tw { font-size: var(--t-sm); color: var(--text-3); padding: 0 2px; border-radius: 4px; font-weight: 500; }
  .tw.on { color: var(--text); font-weight: 600; }
  b.tw { font-size: var(--t-md); }
  @media (hover: hover) { button.tw:hover { color: var(--text-2); background: var(--hover); } }
  button.tw:focus-visible, .dot:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .count { display: flex; align-items: center; gap: 2px; margin-top: 2px; min-width: 0; }
  .count .faint { font-size: var(--t-xs); margin-left: var(--s1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count .icon-btn { width: 24px; height: 24px; }
  /* A dot per syllable, in its vowel's colour: the lit ones must match. */
  .dots { display: inline-flex; align-items: center; gap: 2px; }
  .dot { width: 14px; height: 18px; padding: 0; display: grid; place-items: center; background: none; }
  .dot::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--dc); opacity: 0.25;
                 transition: opacity var(--fast), transform var(--fast); }
  .dot.lit::before { opacity: 1; transform: scale(1.2); }
  @media (hover: hover) { .dot:not(.lit):hover::before { opacity: 0.6; } }

  /* The meaning: a sheet from the bottom of the popup. */
  .define {
    position: absolute; left: 0; right: 0; bottom: 0; max-height: 62%; z-index: 2;
    display: flex; flex-direction: column; overflow: hidden;
    background: var(--chip-ground); border-top: 1px solid var(--line);
    border-radius: var(--r-lg) var(--r-lg) 0 0;
  }
  .dhead { display: flex; align-items: center; gap: var(--s2); padding: var(--s3) var(--s3) var(--s2) var(--s4); }
  .dword { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .dword b { font-size: var(--t-md); overflow-wrap: anywhere; }
  .bar { height: 2px; width: 56px; border-radius: 2px; background: linear-gradient(in oklab 90deg, var(--gl)); }
  .dbody { overflow-y: auto; padding: 0 var(--s4) var(--s2); display: flex; flex-direction: column; gap: var(--s3); font-size: var(--t-sm); line-height: 1.45; }
  .dbody p { margin: 0; }
  .pos { font: 600 var(--t-xs)/1 var(--font); letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-3); }
  .source { display: flex; flex-direction: column; gap: var(--s2); }
  .source + .source { padding-top: var(--s2); border-top: 1px solid var(--line); }
  .from { display: inline-flex; align-items: center; gap: 4px; align-self: flex-start; font-size: var(--t-xs); text-decoration: none; }
  @media (hover: hover) {
    .from:hover { color: var(--text-2); }
  }
  .sense ol { margin: var(--s1) 0 0; padding-left: 1.3em; color: var(--text-2); }
  .sense li + li { margin-top: 2px; }
  .sk { display: block; height: 10px; border-radius: 5px; background: var(--hover); }
  .sk.short { width: 55%; }
  .src { display: inline-flex; align-items: center; gap: 4px; align-self: flex-start; padding: var(--s1) var(--s4) var(--s3); font-size: var(--t-xs); text-decoration: none; }
  @media (hover: hover) {
    .src:hover { color: var(--text-2); }
  }

  @media (prefers-reduced-motion: reduce) { .pick, .dot::before { transition: none; } .pick:active { transform: none; } }
  /* The back button: phones only, where a pop-out covers the page. */
  .backbtn { display: none; }
  :global(html[data-narrow]) .backbtn { display: inline-grid; }
</style>
