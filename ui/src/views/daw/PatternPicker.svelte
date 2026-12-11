<!-- The one pattern picker, the same in the Roll, the drum grid and the Layout: says it is "Pattern",
     shows the pattern's colour and name, and its menu lists every pattern, then New and Duplicate,
     then this pattern's own "Name and colour" and Delete.

     "Name and colour" opens a small card right under the picker: the name (Enter keeps it, Escape
     leaves it as it was) and a row of colour dots; a click outside closes it and keeps the name.
     Right click or a long press on the picker opens the same two straight away. Delete has Undo
     (project.removing), and the last pattern can't go. The colour is patterns[k].hue in the song
     file (pattern.js patternHue; the Layout paints clips with it).

     The Layout passes `extra` (its audio clips, which it paints with too) and picks its brush; the
     Roll and the drum grid pick the pattern they edit.

       <PatternPicker {project} value={k} onpick={(k) => …} compact />   only the number on its colour, for a narrow bar -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { lift, overlay } from "$lib/glass/glass.svelte";
  import LensLight from "$lib/glass/LensLight.svelte";
  import { showMenu, contextMenu, type MenuItem } from "$lib/menu.svelte";
  import { addPattern, removePattern, renamePattern, recolorPattern, patternHue, unburyPattern, forgetBuried, BURIED_DAYS } from "../../../../web/daw/pattern.js";
  import type { DawProject } from "./project.svelte";

  interface Extra { value: string; label: string; icon?: string }
  let { project, value, onpick, extra = [], label = "Pattern", compact = false }: {
    project: DawProject; value: number | string; onpick: (v: number | string) => void;
    extra?: Extra[]; label?: string;
    /** No name and no arrow, only the number on its colour (a narrow bar). */
    compact?: boolean;
  } = $props();

  const pats = $derived.by(() => {
    void project.rev;
    const list = ((project.song as unknown as { patterns?: { name?: string }[] }).patterns) || [];
    return (list.length ? list : [{ name: "Pattern 1" }]).map((p, k) => ({ k, name: p.name || `Pattern ${k + 1}`, hue: patternHue(project.song as never, k) }));
  });
  const cur = $derived(typeof value === "number" ? pats[value] : null);
  const ext = $derived(typeof value === "string" ? extra.find((x) => x.value === value) : null);

  // Who has notes in pattern k: the open one lives in the tracks, the others in song.patterns (pattern.js).
  function players(k: number): string {
    const song = project.song as unknown as { pattern?: number; tracks: { name?: string; notes?: unknown[] }[]; patterns?: { tracks?: { notes?: unknown[] }[] }[] };
    const open = (Number(song.pattern) || 0) === k;
    const names = song.tracks.filter((t, i) => ((open ? t.notes : song.patterns?.[k]?.tracks?.[i]?.notes) || []).length).map((t) => String(t.name));
    return names.length ? (names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ")) : "Empty";
  }

  let btn = $state<HTMLButtonElement>();
  function make(dup: boolean) {
    let made = 0;
    // addPattern puts it after the current one and opens it
    project.change((s) => { addPattern(s as never, dup); made = (s as unknown as { pattern: number }).pattern; });
    onpick(made);
  }
  function drop(k: number) {
    if (pats.length < 2) return;
    let now = 0;
    project.removing(`${pats[k]?.name || "Pattern"} is in the bin.`, (s) => { removePattern(s as never, k); now = (s as unknown as { pattern: number }).pattern; });
    onpick(now);
  }

  const own = (k: number): MenuItem[] => [
    { group: pats[k]?.name || "This pattern" },
    { label: "Name and colour", icon: "edit", run: () => edit(k) },
    { label: "Delete pattern", icon: "trash", danger: true, disabled: pats.length < 2, run: () => drop(k) },
  ];

  // ---- the song's bin (pattern.js): deleted patterns wait there BURIED_DAYS days ----
  type Buried = { at: number; pattern: { name?: string; hue?: number; tracks?: { notes?: unknown[] }[] } };
  const buried = $derived.by(() => { void project.rev; return ((project.song as unknown as { buried?: Buried[] }).buried) || []; });
  const ago = (t: number) => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
  const left = (t: number) => Math.max(1, BURIED_DAYS - Math.floor((Date.now() - t) / 864e5));
  function bin() {
    if (!btn) return;
    showMenu([
      { group: "Deleted patterns" },
      ...buried.map((b, j) => ({
        label: b.pattern.name || "Pattern", icon: "undo", sub: `Deleted ${ago(b.at)} · ${left(b.at)} days left`,
        tag: { text: "·", hue: Number.isFinite(b.pattern.hue) ? (b.pattern.hue as number) : 0, label: "its colour" },
        run: () => { let k = 0; project.change((s) => { unburyPattern(s as never, j); k = (s as unknown as { pattern: number }).pattern; }); onpick(k); },
      })),
      { divider: true as const },
      { label: "Empty the bin", icon: "trash", danger: true, run: () => project.removing("Bin emptied.", (s) => forgetBuried(s as never)) },
    ], { anchor: btn });
  }

  function open() {
    if (!btn) return;
    showMenu([
      // each pattern wears its badge and says who plays in it, so you can find the one with the bass
      ...pats.map((p) => ({ label: p.name, sub: players(p.k), tag: { text: String(p.k + 1), hue: p.hue, label: `Pattern ${p.k + 1}` },
        checked: value === p.k, run: () => onpick(p.k) })),
      ...(extra.length ? [{ divider: true as const }, ...extra.map((x) => ({ label: x.label, icon: x.icon, checked: value === x.value, run: () => onpick(x.value) }))] : []),
      { divider: true as const },
      { label: "New pattern", icon: "plus", run: () => make(false) },
      cur ? { label: "Duplicate this pattern", icon: "copy", run: () => make(true) } : null,
      ...(cur ? [{ divider: true as const }, ...own(cur.k)] : []),
      ...(buried.length ? [{ divider: true as const }, { label: "Deleted patterns", icon: "trash", sub: `${buried.length} in the bin`, faint: true, run: () => setTimeout(bin, 0) }] : []),
    ], { anchor: btn });
  }

  // ---- the little card under the picker ----------------------------------------------------------
  const HUES = [0, 28, 48, 95, 150, 185, 210, 250, 285, 325];
  const HUE_NAMES = ["Red", "Orange", "Yellow", "Lime", "Green", "Teal", "Sky", "Blue", "Purple", "Pink"];
  let editing = $state<number | null>(null);
  let at = $state({ x: 0, y: 0 });
  let card = $state<HTMLDivElement>();
  let nameEl = $state<HTMLInputElement>();
  function edit(k: number) {
    if (!btn) return;
    const r = btn.getBoundingClientRect(), w = Math.min(260, innerWidth - 16);
    at = { x: Math.max(8, Math.min(r.left, innerWidth - w - 8)), y: r.bottom + 6 };
    editing = k;
    setTimeout(() => { nameEl?.focus(); nameEl?.select(); }, 0);
  }
  function rename(v: string) {
    const k = editing;
    if (k == null || v.trim() === pats[k]?.name) return;
    project.change((s) => renamePattern(s as never, k, v));
  }
  function recolor(h: number | null) {
    const k = editing;
    if (k == null) return;
    project.change((s) => recolorPattern(s as never, k, h));
  }
  function close(keep = true) {
    if (keep && nameEl) rename(nameEl.value);
    editing = null;
    btn?.focus();
  }
  $effect(() => {
    if (editing == null) return;
    const out = (e: PointerEvent) => { if (card && !card.contains(e.target as Node)) close(); };
    const shut = () => close();
    document.addEventListener("pointerdown", out, true);
    addEventListener("resize", shut);
    return () => { document.removeEventListener("pointerdown", out, true); removeEventListener("resize", shut); };
  });
</script>

<button type="button" class="field dropdown-field sm patpick" class:compact aria-haspopup="menu" data-daw="patpick" bind:this={btn} onclick={open}
        use:contextMenu={() => (cur ? own(cur.k) : null)}
        aria-label="{label}: {cur ? cur.name : ext ? ext.label : ''}" data-tip="{label}: pick one or make one; right click to rename, recolour or delete">
  <span class="sw" style:--h={cur ? cur.hue : 0} class:audio={!cur}>
    {#if cur}{cur.k + 1}{:else}<Icon name={ext?.icon || "wave"} size={12} />{/if}
  </span>
  {#if !compact}<span class="txt"><span class="what">{label}</span><span class="truncate">{cur ? cur.name : ext ? ext.label : ""}</span></span>{/if}
  {#if !compact}<Icon name="chev-down" size={13} />{/if}
</button>

{#if editing != null && pats[editing]}
  {@const p = pats[editing]}
  <div class="patedit glass-2" use:lift use:overlay role="dialog" aria-label="Name and colour of {p.name}" data-daw="patedit" bind:this={card}
       style:left="{at.x}px" style:top="{at.y}px">
    <LensLight />
    <div class="nm">
      <span class="sw" style:--h={p.hue}>{p.k + 1}</span>
      <input class="field sm" type="text" value={p.name} maxlength="60" aria-label="Pattern name" bind:this={nameEl}
             onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); close(); } else if (e.key === "Escape") { e.preventDefault(); close(false); } }} />
    </div>
    <div class="dots" role="radiogroup" aria-label="Colour">
      {#each HUES as h, i}
        <button type="button" class="dot" role="radio" aria-checked={p.hue === h} style:--h={h} aria-label={HUE_NAMES[i]} data-tip={HUE_NAMES[i]} onclick={() => recolor(h)}></button>
      {/each}
    </div>
    <div class="foot">
      <button type="button" class="btn ghost sm" onclick={() => recolor(null)} data-tip="The colour it had by its number">
        <Icon name="undo" size={14} /> Default colour
      </button>
      <button type="button" class="icon-btn sm del" disabled={pats.length < 2} aria-label="Delete pattern"
              data-tip={pats.length < 2 ? "A song keeps at least one pattern" : "Delete this pattern (Undo brings it back)"}
              onclick={() => { const k = p.k; close(false); drop(k); }}><Icon name="trash" size={16} /></button>
    </div>
  </div>
{/if}

<style>
  .patpick {
    display: inline-flex; align-items: center; gap: var(--s2); width: auto; min-width: 118px; max-width: 100%; flex: none;
    /* the badge sits as far from the left edge as from the top and bottom, and the arrow as far from the
       right edge as from its top and bottom: (height - border - the thing) / 2. --ctl is the bar's height. */
    padding-left: calc((var(--ctl, 30px) - 2px - 22px) / 2); padding-right: calc((var(--ctl, 30px) - 2px - 13px) / 2);
    text-align: left; cursor: pointer;
  }
  .patpick.compact { min-width: 0; gap: 0; padding-right: var(--s1); }
  .patpick :global(svg) { flex: none; color: var(--text-3); }
  .sw {
    flex: none; display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 4px; border-radius: 6px;
    font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; color: #fff;
    background: hsl(var(--h) 55% 42%);
  }
  @media (prefers-reduced-motion: no-preference) { .sw { transition: background-color var(--fast); } }
  .sw.audio { background: var(--hover); color: var(--text-2); }
  /* the word "Pattern" small over the name: it says what this is without taking a line of its own */
  .txt { display: flex; flex-direction: column; min-width: 0; line-height: 1.1; }
  .what { color: var(--text-3); font-size: 10px; font-weight: 600; }
  .truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--t-sm); }

  .patedit {
    position: fixed; z-index: 60; width: min(260px, calc(100vw - 16px)); box-sizing: border-box;
    display: flex; flex-direction: column; gap: var(--s3); padding: var(--s3); border-radius: var(--r-lg);
  }
  @media (prefers-reduced-motion: no-preference) { .patedit { animation: pe-in 160ms var(--pop); } }
  @keyframes pe-in { from { opacity: 0; transform: translateY(-4px); } }
  .nm { display: flex; align-items: center; gap: var(--s2); }
  .nm .field { flex: 1 1 auto; min-width: 0; }
  .nm .sw { height: 30px; min-width: 30px; border-radius: 8px; }
  .dots { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--s2); justify-items: center; }
  .dot {
    width: 28px; height: 28px; border-radius: 50%; padding: 0; border: 2px solid transparent;
    background: hsl(var(--h) 55% 42%) content-box; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12);
  }
  .dot[aria-checked="true"] { border-color: var(--text); padding: 2px; }
  @media (hover: hover) { .dot:hover { transform: scale(1.08); } }
  @media (prefers-reduced-motion: no-preference) { .dot { transition: transform var(--fast); } }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: var(--s2); }
  .del:not(:disabled) { color: var(--danger, #e5484d); }
</style>
