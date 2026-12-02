<!-- The words, read for sound (lib/lyrics).

     Every vowel has a mark under it: its colour is the vowel's family (a, e, i, o, ö, u, ü,
     and the English diphthongs as a blend of the two they glide between), its shape is its
     length (a dot short, a bar long). The end of each line that rhymes is tinted in its
     rhyme's colour, with the letter it has in its stanza's scheme in the gutter beside the
     syllable count and the line's language. A stanza says what shape it rhymes in; a line
     that breaks that shape says so under itself, with words that would mend it.

     Threads: a soft line, in the rhyme's colours, between words that rhyme well and sit in the
     same place on their lines (scored, see `threads`). They are
     worked out and measured here, and handed up (onthreads) to be drawn behind the sheet's
     glass by RhymeThreads, measured against `origin`, the element that layer sits in.

     "marks" draws only the marks, with the text itself invisible, so it can sit exactly
     under the editor's textarea and decorate what is being typed. -->
<script lang="ts">
  import { overlay } from "$lib/glass/glass.svelte";
  import Icon from "$ui/Icon.svelte";
  import { analyse, asides, exactRun, famColours, findRhymes, lexicon, score, vowelRun, type Analysis, type Line } from "$lib/lyrics/rhyme";
  import type { Syl } from "$lib/lyrics/phon";
  import { slide, fly } from "svelte/transition";
  import { VOWELS, type Lang } from "$lib/lyrics/phon";
  import type { ThreadPath } from "./RhymeThreads.svelte";
  import type { RhymeScoreInfo } from "./RhymeScore.svelte";
  import { store } from "$lib/util";
  import { toast } from "$lib/toast.svelte";

  let {
    text, mode = "read", skipFirst = false, forced = {}, ready = 0,
    show = { marks: true, highlight: false, structure: true, warnings: true }, langs = false,
    onword, onreplace, onforce, target = null, origin = null, onthreads, onscore,
  }: {
    /** The verse's rhyme score (RhymeScore draws it), worked out from what is drawn here. */
    onscore?: (score: RhymeScoreInfo | null) => void;
    /** Where the threads are drawn (the box they are measured against), and who draws them. */
    origin?: HTMLElement | null;
    onthreads?: (paths: ThreadPath[]) => void;
    /** The word the rhyme picker is rhyming with: lit up so you can see what it went for. */
    target?: { line: number; word: number } | null;
    /** What to draw: vowel marks (underlined, or highlighted behind the letters), each
     *  stanza's structure (its head and the gutter), the warnings. */
    show?: { marks: boolean; highlight: boolean; structure: boolean; warnings: boolean; spellcheck?: boolean; threads?: boolean };
    /** Show each line's language (held or pinned from the toolbar). */
    langs?: boolean;
    text: string;
    /** read: on its own. edit: under a text field, every line in place (nothing inserted
     *  between them), the gutter beside the text, warnings behind a "!" there. marks: the
     *  marks only, text invisible. */
    mode?: "read" | "edit" | "marks";
    /** The first line is the set's title, not a lyric. */
    skipFirst?: boolean;
    forced?: Record<string, Lang>;
    /** Bumped when the word lists arrive, so the reading is done again with them. */
    ready?: number;
    onword?: (line: Line, word: number, el: HTMLElement) => void;
    onreplace?: (line: number, at: number, from: string, to: string) => void;
    onforce?: (lineText: string, lang: Lang | null) => void;
  } = $props();

  const source = $derived(skipFirst ? text.split("\n").map((l, i) => (i === 0 ? "" : l)).join("\n") : text);
  const result = $derived.by<Analysis>(() => { void ready; return analyse(source, { forced }); });
  const raw = $derived(text.split("\n"));
  /* Warnings can be put away: a line's warning, once hidden, stays hidden while the line reads
     the same (kept per browser, by the line's text and what the warning said). Undo is in the
     toast; editing the line brings a new warning back if it still applies. */
  const HIDDEN_KEY = "jriter.words.hidden-warnings";
  let hidden = $state<string[]>(store.get<string[]>(HIDDEN_KEY, []) || []);
  const hideKey = (lineText: string, says: string) => lineText.trim() + "\u0001" + says;
  function hideWarning(index: number) {
    const f = findings.get(index), line = result.byIndex.get(index);
    if (!f || !line) return;
    const key = hideKey(line.text, f.says);
    const before = hidden;
    hidden = [...hidden.filter((k) => k !== key), key].slice(-400);
    store.set(HIDDEN_KEY, hidden);
    openFinding = null;
    toast("Warning hidden", "", { label: "Undo", run: () => { hidden = before; store.set(HIDDEN_KEY, before); } });
  }
  const findings = $derived(new Map(result.stanzas.flatMap((s) => s.findings)
    .filter((f) => !hidden.includes(hideKey(result.byIndex.get(f.line)?.text ?? "", f.says)))
    .map((f) => [f.line, f])));
  const stanzaAt = $derived(new Map(result.stanzas.map((s) => [s.lines[0].index, s])));
  const rhymed = $derived(new Set(result.lines.filter((l) => l.partners.length).map((l) => l.index)));
  /* A heading line ([Verse 1], # Chorus) whose stanza head already shows its title: the
     head says it once, so the raw line is not drawn as well. Only while reading: under
     the editor every line has to be there, or the marks drift off their letters. */
  let openFinding = $state<number | null>(null);
  const stanzaOf = $derived(new Map(result.stanzas.flatMap((s) => s.lines.map((l) => [l.index, s] as const))));
  const titled = $derived(new Set(mode === "read" ? result.stanzas.filter((s) => s.title).map((s) => {
    let k = s.lines[0].index - 1;
    while (k >= 0 && !raw[k].trim()) k--;
    return k;
  }) : []));

  /* A line cut into pieces: plain text, vowel letters (with their family and length), and
     whether a piece is inside the rhyming tail. */
  interface Piece { t: string; fam?: string; long?: boolean; diph?: [string, string]; tail?: boolean; word?: number; aside?: string }
  /** Cut plain text at its asides, so they can be drawn dimmer. */
  function plain(t: string): Piece[] {
    const out: Piece[] = [];
    let i = 0;
    for (const a of asides(t)) {
      if (a.from > i) out.push({ t: t.slice(i, a.from) });
      out.push({ t: t.slice(a.from, a.to), aside: a.kind });
      i = a.to;
    }
    if (i < t.length || !out.length) out.push({ t: t.slice(i) });
    return out;
  }
  function pieces(line: Line | undefined, t: string): Piece[] {
    if (!line) return plain(t);
    const ranges = asides(t);
    const asideAt = (i: number) => ranges.find((r) => i >= r.from && i < r.to)?.kind;
    const marks: { from: number; to: number; fam: string; long: boolean; diph?: [string, string]; word: number }[] = [];
    let tailFrom = -1;
    line.words.forEach((w, wi) => {
      for (const s of w.syls) {
        const v = VOWELS[s.v];
        if (!v) continue;
        const diph = v.family.length === 2 ? [v.family[0], v.family[1]] as [string, string] : undefined;
        marks.push({ from: w.at + s.at[0], to: w.at + s.at[1], fam: v.family, long: v.long, diph, word: wi });
      }
      if (w === line.end && line.tail.length && rhymed.has(line.index)) tailFrom = w.at + line.tail[0].at[0];
    });
    const wordAt = (i: number) => line.words.findIndex((w) => i >= w.at && i < w.at + w.text.length);
    const out: Piece[] = [];
    let i = 0;
    const tailEnd = line.end ? line.end.at + line.end.text.length : -1;
    const push = (from: number, to: number, extra: Partial<Piece> = {}) => {
      if (to <= from) return;
      // Split at the tail's start and end so the tint is exact.
      // Also at every word's edges, so a word's own pieces never share one with a space.
      const edges = [...ranges.flatMap((r) => [r.from, r.to]), ...line.words.flatMap((w) => [w.at, w.at + w.text.length])];
      const cuts = [from, to, tailFrom, tailEnd, ...edges].filter((c) => c > from && c < to).sort((a, b) => a - b);
      let a = from;
      for (const c of [...cuts, to]) {
        const wi = wordAt(a);
        out.push({ t: t.slice(a, c), ...extra, tail: tailFrom >= 0 && a >= tailFrom && a < tailEnd, word: wi >= 0 ? wi : undefined, aside: asideAt(a) });
        a = c;
      }
    };
    for (const m of marks.sort((a, b) => a.from - b.from)) {
      if (m.from < i) continue;
      push(i, m.from);
      push(m.from, m.to, { fam: m.fam, long: m.long, diph: m.diph });
      i = m.to;
    }
    push(i, t.length);
    return out;
  }

  // ── threads ─────────────────────────────────────────────────────────────────

  /* Which words are tied. Every pair of rhyming words in a stanza, on the same line or up to
     two lines apart, gets a score, and only the best are drawn, so a verse shows a few calm
     threads rather than a web:
       - how well they rhyme: score() on the last three syllables that end at each word
         (across the words before it), and at least the last two vowels must match;
       - where they sit: the same number of words from the start of their lines, or from the
         end, scores most, one off a little, further off counts against it;
       - two lines apart counts a little less than the next line;
       - on the same line, only an exact rhyme of three syllables or more counts at all.
     Then, best first, each word takes at most one thread in and one out. Only words of two
     syllables or more, and each line's last word, take part. */
  type End = { l: number; w: number; n: number; id: string; rim: Syl[]; fams: string[] };
  type Thread = { id: string; a: End; b: End };
  const THREAD_MIN = 9.5;
  const allThreads = $derived.by<Thread[]>(() => {
    const out: Thread[] = [];
    for (const st of result.stanzas) {
      const ends: End[] = [];
      for (const line of st.lines) {
        let flat: Syl[] = [];
        const seen = new Map<string, number>();
        line.words.forEach((w, wi) => {
          flat = flat.concat(w.syls);
          const nth = (seen.get(w.text) ?? 0) + 1;
          seen.set(w.text, nth);
          if (flat.length < 2 || !(w.syls.length >= 2 || w === line.end)) return;
          const rim = flat.slice(-3);
          if (rim.slice(-2).some((x) => !VOWELS[x.v])) return;
          ends.push({ l: line.index, w: wi, n: line.words.length, id: `${line.index}:${w.text.toLowerCase()}#${nth}`, rim,
                      fams: rim.slice(-2).flatMap((x) => famColours(VOWELS[x.v].family)) });
        });
      }
      const pairs: { a: End; b: End; s: number }[] = [];
      for (const a of ends) for (const b of ends) {
        const gap = b.l - a.l;
        if (gap < 0 || gap > 2 || (gap === 0 && b.w <= a.w)) continue;
        const run = vowelRun(a.rim, b.rim);
        if (run < 2) continue;
        let s = score(a.rim, b.rim) + (run >= 3 ? 1 : 0);
        if (gap === 0) {
          if (exactRun(a.rim, b.rim) < 3) continue;
        } else {
          const off = Math.min(Math.abs(a.w - b.w), Math.abs((a.n - a.w) - (b.n - b.w)));
          s += off === 0 ? 3 : off === 1 ? 1.5 : off === 2 ? 0 : -2;
          if (gap === 2) s -= 1;
        }
        if (s >= THREAD_MIN) pairs.push({ a, b, s });
      }
      pairs.sort((x, y) => y.s - x.s);
      const from = new Set<string>(), into = new Set<string>();
      for (const { a, b } of pairs) {
        if (from.has(a.id) || into.has(b.id)) continue;
        from.add(a.id); into.add(b.id);
        out.push({ id: `${a.id}>${b.id}`, a, b });
      }
    }
    return out;
  });

  const threads = $derived(show.threads ? allThreads : []);

  /* THE SCORE. Each line of a verse (a stanza of two lines or more) earns up to 1: three
     quarters for how its end rhymes (perfect 1, close 0.8, the vowels only 0.55, nothing 0),
     a quarter for an inline rhyme (a thread to or from a word that isn't its last). The
     score is the average, out of 100. It counts threads whether they're shown or not. */
  const scoreInfo = $derived.by<RhymeScoreInfo | null>(() => {
    const lines = result.stanzas.flatMap((s) => (s.lines.length >= 2 ? s.lines : [])).filter((l) => l.words.length);
    if (lines.length < 2) return null;
    const W: Record<string, number> = { perfect: 1, near: 0.8, vowels: 0.55 };
    const inline = new Map<number, number>();
    for (const t of allThreads) for (const e of [t.a, t.b]) if (e.w !== e.n - 1) inline.set(e.l, (inline.get(e.l) ?? 0) + 1);
    let sum = 0, ended = 0;
    for (const l of lines) {
      const end = Math.max(0, ...l.partners.map((p) => W[p.kind] ?? 0));
      if (end) ended++;
      sum += 0.75 * end + 0.25 * Math.min(1, inline.get(l.index) ?? 0);
    }
    const fams = lines.flatMap((l) => l.rim.slice(-1)).map((x) => VOWELS[x.v]?.family).filter(Boolean) as string[];
    const top = [...fams.reduce((m, f) => m.set(f, (m.get(f) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return { value: Math.round((100 * sum) / lines.length), lines: lines.length, ended,
             inline: allThreads.filter((t) => t.a.w !== t.a.n - 1 || t.b.w !== t.b.n - 1).length,
             colours: top.flatMap(([f]) => famColours(f)) };
  });
  $effect(() => { onscore?.(scoreInfo); });

  /* Where each thread runs, measured off the drawn words once they are on screen: from under
     one word to under the other, as an S. */
  let rl = $state<HTMLElement>();
  let size = $state(0);
  function spot(l: number, w: number, box: DOMRect) {
    const spans = [...rl!.querySelectorAll<HTMLElement>(`.row[data-l="${l}"] .text [data-w="${w}"]`)];
    if (!spans.length) return null;
    const rects = spans.map((s) => s.getBoundingClientRect());
    const last = rects[rects.length - 1];
    const row = rects.filter((r) => Math.abs(r.top - last.top) < 2);
    const left = Math.min(...row.map((r) => r.left)), right = Math.max(...row.map((r) => r.right));
    return { x: (left + right) / 2 - box.left, y: last.bottom - box.top - last.height * 0.18 };
  }
  $effect(() => {
    void size; void raw;
    const list = threads;
    if (!rl || !onthreads) return;
    const id = requestAnimationFrame(() => {
      const box = (origin ?? rl!).getBoundingClientRect();
      const next: ThreadPath[] = [];
      for (const t of list) {
        const a = spot(t.a.l, t.a.w, box), b = spot(t.b.l, t.b.w, box);
        if (!a || !b) continue;
        const flat = Math.abs(b.y - a.y) < 4;
        const dy = flat ? 0 : (b.y - a.y) * 0.55;
        const sag = flat ? Math.min(18, Math.abs(b.x - a.x) * 0.2) : 0;
        next.push({ id: t.id, x1: a.x, y1: a.y, x2: b.x, y2: b.y, cols: t.a.fams,
                    d: `M${a.x.toFixed(1)} ${a.y.toFixed(1)} C${a.x.toFixed(1)} ${(a.y + dy + sag).toFixed(1)} ${b.x.toFixed(1)} ${(b.y - dy + sag).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}` });
      }
      onthreads!(next);
    });
    return () => cancelAnimationFrame(id);
  });
  $effect(() => {
    if (!rl) return;
    const ro = new ResizeObserver(() => size++);
    ro.observe(rl);
    if (origin) ro.observe(origin);
    return () => ro.disconnect();
  });
  $effect(() => () => onthreads?.([]));

  const hueOf = (g: number) => (g * 137.508 + 20) % 360;
  /* Each family's colour, spelled out (the tokens are defined in the style below). */
  const FAM: Record<string, string> = {
    a: "var(--fam-a)", e: "var(--fam-e)", i: "var(--fam-i)", o: "var(--fam-o)",
    ö: "var(--fam-oe)", u: "var(--fam-u)", ü: "var(--fam-ue)",
  };
  const langLabel = (l: Line) => (l.lang === "mixed" ? "HU+EN" : l.lang ? l.lang.toUpperCase() : "?");
  function cycle(l: Line) {
    const now = forced[l.text.trim()];
    onforce?.(l.text.trim(), now === undefined ? "hu" : now === "hu" ? "en" : null);
  }
  function fixes(index: number): { word: string }[] {
    const f = findings.get(index);
    const line = result.byIndex.get(index);
    const partner = f?.partner !== undefined ? result.byIndex.get(f.partner) : undefined;
    if (!f || !line || !partner || !lexicon) return [];
    const lang = line.end?.lang ?? "hu";
    return findRhymes(partner.rim.slice(-2), { langs: [lang], n: Math.min(2, partner.rim.length), exclude: line.end?.text, limit: 8 });
  }
</script>

<div class="rl" bind:this={rl} class:marks={mode === "marks"} class:edit={mode === "edit"} class:nomarks={!show.marks} class:hl={show.marks && show.highlight}>
  {#each raw as t, index (index)}
    {@const line = result.byIndex.get(index)}
    {@const st = mode === "read" ? stanzaAt.get(index) : undefined}
    {#if st}
      {#if show.structure}
      <div class="stanza-head" aria-label="Stanza shape" transition:slide={{ duration: 200 }}>
        {#if st.title}<span class="title">{st.title}</span>{/if}
        <span class="scheme num">{#each [...st.scheme] as ch, k (k)}<b style:--h={hueOf(st.lines[k].group)}>{ch}</b>{/each}</span>
        {#if st.pattern}<span class="faint">{st.pattern.name}</span>{/if}
        {#if st.syllables.median}<span class="faint">· ~{st.syllables.median} syllables per line</span>{/if}
      </div>
      {/if}
    {/if}
    {#if !titled.has(index)}
    <div class="row" data-l={index} class:blank={!t.trim()} class:flagged={mode !== "marks" && show.warnings && findings.has(index)}>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="text" style:--h={line ? hueOf(line.group) : 0}
           onclick={(e) => {
             const el = (e.target as HTMLElement).closest<HTMLElement>("[data-w]");
             if (!el || !line || mode !== "read") return;
             e.stopPropagation();
             onword?.(line, Number(el.dataset.w), el);
           }}>{#each pieces(line, t) as p, k (k)}<span
            class:v={!!p.fam} class:long={p.long} class:tail={p.tail} data-w={p.word} data-aside={p.aside} class:target={!!target && target.line === index && target.word === p.word && p.word !== undefined}
            style:--f={p.fam && !p.diph ? FAM[p.fam] : undefined}
            style:--f1={p.diph ? FAM[p.diph[0]] : undefined}
            style:--f2={p.diph ? FAM[p.diph[1]] : undefined}
            class:diph={!!p.diph}>{p.t}</span>{/each}{#if !t}&#8203;{/if}</div>
      {#if mode === "edit"}
        <!-- Every row has its gutter, even blank ones, so each keeps the text's own height. -->
        <div class="gutter fixed">
          {#if line && langs}
            <button class="lang" type="button" title="Language of this line: click to choose (automatic, Hungarian, English)"
                    class:forced={forced[line.text.trim()] !== undefined} onclick={(e) => { e.stopPropagation(); cycle(line); }}
                    transition:fly={{ x: 6, duration: 160 }}>{langLabel(line)}</button>
          {/if}
          {#if line && show.structure}
            {@const st = stanzaOf.get(index)}
            <span class="syl num" title="Syllables">{line.syllables}</span>
            <span class="letter" style:--h={hueOf(line.group)} class:alone={!line.partners.length}
                  title={`${st ? `${st.scheme}${st.pattern ? ` (${st.pattern.name})` : ""}. ` : ""}${line.partners.length ? `Rhymes with line${line.partners.length > 1 ? "s" : ""} ${line.partners.map((p) => p.line + 1).join(", ")}` : "Doesn't rhyme with anything here"}`}>{line.letter}</span>
          {/if}
          {#if line && show.warnings && findings.has(index)}
            <button class="flag" type="button" class:meter={findings.get(index)?.severity === "meter"} aria-expanded={openFinding === index}
                    title={findings.get(index)?.says} onclick={(e) => { e.stopPropagation(); openFinding = openFinding === index ? null : index; }}
                    aria-label={findings.get(index)?.says}><Icon name="warning" size={14} /></button>
          {:else if line && show.warnings && mode === "edit"}
            <!-- The warning's room, kept on every line, so the numbers and letters line up. -->
            <span class="flag" aria-hidden="true"></span>
          {/if}
        </div>
        {#if openFinding === index && findings.has(index)}
          {@const f = findings.get(index)!}
          <div class="pop glass-2" use:overlay transition:fly={{ y: -6, duration: 180 }}>
            <div class="pophead">
              <span class="says">{f.says}</span>
              <button type="button" class="icon-btn sm hide" title="Hide this warning" aria-label="Hide this warning"
                      onclick={(e) => { e.stopPropagation(); hideWarning(index); }}><Icon name="close" size={13} /></button>
            </div>
            {#if f.severity === "break" && line?.end}
              {@const list = fixes(index)}
              {#if list.length}
                <span class="try">try
                  {#each list as c, k (c.word)}<button type="button" class="alt" onclick={(e) => { e.stopPropagation(); openFinding = null; onreplace?.(index, line.end!.at, line.end!.text, c.word); }}>{c.word}</button>{#if k < list.length - 1}<span class="sep">·</span>{/if}{/each}
                </span>
              {/if}
            {/if}
          </div>
        {/if}
      {:else if mode === "read" && line && (show.structure || langs)}
        <div class="gutter" class:held={langs} transition:fly={{ x: 8, duration: 180 }}>
          {#if langs}
            <button class="lang" type="button" title="Language of this line: click to choose (automatic, Hungarian, English)"
                    class:forced={forced[line.text.trim()] !== undefined} onclick={(e) => { e.stopPropagation(); cycle(line); }}
                    transition:fly={{ x: 6, duration: 160 }}>{langLabel(line)}</button>
          {/if}
          {#if show.structure}
          <span class="syl num" title="Syllables">{line.syllables}</span>
          <span class="letter" style:--h={hueOf(line.group)} class:alone={!line.partners.length}
                title={line.partners.length ? `Rhymes with line${line.partners.length > 1 ? "s" : ""} ${line.partners.map((p) => p.line + 1).join(", ")}` : "Doesn't rhyme with anything here"}>{line.letter}</span>
          {/if}
        </div>
      {/if}
    </div>
    {/if}
    {#if mode === "read" && show.warnings && findings.has(index)}
      {@const f = findings.get(index)!}
      <div class="finding" class:meter={f.severity === "meter"} transition:slide={{ duration: 200 }}>
        <span class="says">{f.says}</span>
        {#if f.severity === "break" && line?.end}
          {@const list = fixes(index)}
          {#if list.length}
            <span class="try">try
              {#each list as c, k (c.word)}<button type="button" class="alt" onclick={(e) => { e.stopPropagation(); onreplace?.(index, line.end!.at, line.end!.text, c.word); }}>{c.word}</button>{#if k < list.length - 1}<span class="sep">·</span>{/if}{/each}
            </span>
          {/if}
        {/if}
      </div>
    {/if}
  {/each}
</div>

<style>
  /* The vowel families' colours (--fam-*) live in styles/base.css: they are drawn here and in the rhyme popup. */
  .rl {
    font-size: var(--t-lg); line-height: 1.85;
  }
  .row { display: flex; align-items: baseline; gap: var(--s4); }
  .row.blank { min-height: 1.4em; }
  .text { flex: 1 1 auto; min-width: 0; white-space: pre-wrap; overflow-wrap: break-word; }
  /* A vowel's mark sits under its letters: a dot when short, a bar the letters' width
     when long; a diphthong's bar runs from one family's colour into the other's. */
  .v { position: relative; }
  .v::after {
    content: ""; position: absolute; left: 50%; bottom: -0.08em; width: 5px; height: 5px; border-radius: 50%;
    transform: translateX(-50%); background: var(--f);
  }
  .v.long::after { left: 8%; width: 84%; height: 3px; border-radius: 2px; transform: none; }
  .v.diph::after { background: linear-gradient(90deg, var(--f1), var(--f2)); }
  /* Marks off: no vowel marks and no rhyme tint. Highlight: the vowel's colour fills the
     background behind its letters, long vowels stronger, instead of a mark underneath. */
  .nomarks .v::after { display: none; }
  .nomarks .tail { background: none; }
  .hl .v::after { display: none; }
  .hl .v { background: color-mix(in srgb, var(--f) 30%, transparent); border-radius: 3px; }
  .hl .v.long { background: color-mix(in srgb, var(--f) 50%, transparent); }
  .hl .v.diph { background: linear-gradient(90deg, color-mix(in srgb, var(--f1) 45%, transparent), color-mix(in srgb, var(--f2) 45%, transparent)); }
  .tail { background: hsl(var(--h) 70% 55% / 0.2); box-shadow: 0 0.12em 0 hsl(var(--h) 70% 60% / 0.0); border-radius: 4px; }
  span[data-w] { cursor: pointer; }
  .marks span[data-w] { cursor: auto; }
  @media (hover: hover) {
    .text :global(span[data-w]:hover) { text-decoration: underline; text-decoration-color: var(--text-3); text-underline-offset: 0.35em; }
  }

  /* The gutter stays quiet until you look at a line. */
  .gutter { flex: none; display: flex; align-items: center; gap: var(--s3); font-size: var(--t-xs); opacity: 0.45; transition: opacity var(--fast); }
  @media (hover: hover) {
    .row:hover .gutter { opacity: 1; }
  }
  .syl { width: 2.2ch; text-align: right; color: var(--text-3); }
  .lang {
    font: 600 var(--t-xs)/1 var(--font); letter-spacing: 0.06em; color: var(--text-3); padding: var(--s1); border-radius: var(--r-sm);
    border: 1px solid transparent; min-width: 26px;
  }
  @media (hover: hover) {
    .lang:hover { border-color: var(--line-2); color: var(--text); }
  }
  .lang.forced { color: var(--accent-text); border-color: var(--accent-line); }
  .letter {
    width: 18px; height: 18px; display: grid; place-items: center; border-radius: var(--r-sm);
    font: 800 var(--t-xs)/1 var(--display); color: hsl(var(--h) 70% 72%); background: hsl(var(--h) 70% 62% / 0.2);
  }
  .letter.alone { background: transparent; color: var(--text-3); box-shadow: inset 0 0 0 1px var(--line-2); }

  .stanza-head { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; margin: 1.6em 0 0.35em; font-size: var(--t-xs); opacity: 0.55; transition: opacity var(--fast); }
  @media (hover: hover) {
    .stanza-head:hover { opacity: 1; }
  }
  .stanza-head:first-child { margin-top: 0; }
  .title { font-weight: 600; color: var(--text-2); }
  .scheme { display: inline-flex; gap: 1px; }
  .scheme b { display: grid; place-items: center; width: 14px; height: 14px; border-radius: var(--r-sm); font: 800 var(--t-xs)/1 var(--display); color: hsl(var(--h) 70% 70%); background: hsl(var(--h) 70% 62% / 0.18); }
  /* A line that breaks the scheme: a thin amber mark at its left, and one quiet line of
     text under it. The fixes are plain words, not buttons. */
  .row.flagged .text { box-shadow: -10px 0 0 -8px hsl(38 90% 60% / 0.7); }
  .finding {
    display: flex; align-items: baseline; gap: var(--s2) var(--s3); flex-wrap: wrap; margin: -0.2em 0 0.6em;
    color: var(--text-3); font-size: var(--t-xs); line-height: 1.5;
  }
  .finding:not(.meter) .says { color: hsl(38 70% 66% / 0.85); }
  .try { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 2px var(--s1); color: var(--text-3); }
  .alt { color: var(--text-2); font-weight: 600; padding: 0 2px; border-radius: 4px; }
  @media (hover: hover) {
    .alt:hover { color: var(--accent-text); background: var(--hover); }
  }
  .sep { color: var(--text-3); opacity: 0.6; }

  /* Under the editor: the same lines and the same wrapping, the letters invisible, so only
     the marks and tints show through the textarea above. */
  .marks .text { color: transparent; }
  /* Under the text field: the text is drawn here (the field's own letters are invisible),
     after a gutter of fixed width on the LEFT that the field leaves room for, like an
     editor's line numbers: a line's syllables, letter and warning sit right against it
     however long or short the line is. */
  .edit .row { position: relative; gap: 0; flex-direction: row-reverse; justify-content: flex-end; }
  .edit .text { width: calc(100% - var(--gw, calc(var(--s8) + var(--s7)))); flex: none; }
  .gutter.fixed { width: var(--gw, calc(var(--s8) + var(--s7))); justify-content: flex-end; padding-right: var(--s3); gap: var(--s2); pointer-events: auto; opacity: 0.55; }
  .gutter.fixed:focus-within { opacity: 1; }
  @media (hover: hover) {
    .edit .row:hover .gutter.fixed { opacity: 1; }
  }
  /* The warning is the app's own warning icon, in amber; a meter note is the same icon, quieter. */
  .flag { width: 22px; height: 22px; display: grid; place-items: center; border-radius: var(--r-sm); color: hsl(38 90% 62%); }
  .flag[aria-expanded="true"] { background: var(--hover); }
  @media (hover: hover) {
    .flag:hover { background: var(--hover); }
  }
  .flag.meter { color: var(--text-3); }
  .pop {
    position: absolute; left: var(--gw, calc(var(--s8) + var(--s7))); top: 100%; z-index: 5; width: min(420px, 92%); pointer-events: auto;
    display: flex; flex-direction: column; gap: var(--s2); padding: var(--s3) var(--s4); border-radius: var(--r-md);
    font-size: var(--t-xs); line-height: 1.5; background: rgb(20 21 25 / 0.96); color: var(--text-2);
  }
  .pop .says { color: hsl(38 70% 70%); flex: 1 1 auto; min-width: 0; }
  .pophead { display: flex; align-items: flex-start; gap: var(--s2); }
  .pophead .hide { width: 24px; height: 24px; margin: -4px -8px -4px 0; flex: none; }
  /* Asides: (background vocals) quieter and slanted; <notes>, {instructions} and [tags]
     quieter still. */
  .text [data-aside] { opacity: 0.5; }
  .text [data-aside="paren"] { opacity: 0.6; }
  /* "//" at the end: leave this line alone. Dimmer than any aside. */
  .text [data-aside="quiet"] { opacity: 0.25; }
  .marks .text [data-aside] { opacity: 1; }
  .gutter.held { opacity: 1; }
  .marks .tail { background: hsl(var(--h) 70% 55% / 0.16); }
  /* What the rhyme picker is rhyming with. */
  .text .target { background: var(--accent-soft); box-shadow: 0 0 0 2px var(--accent-soft); border-radius: 3px; color: var(--text); }
</style>
