<!-- An effects chain: the one way JR!TER shows and edits effects (a song's Effects tab, a
     vocal take, a DAW track). The sound comes in at the top, goes through each effect in turn
     and leaves at the bottom. An effect opens where it sits; drag (or its menu) reorders it.
     On a touch screen an open effect is locked until you press Edit (or hold it for half a second),
     so a swipe over a curve or a slider scrolls the page instead of changing the sound. A locked
     effect says so: dashed outline, dimmed, a lock and "Hold to edit"; editing it gets a solid outline.

     It draws and asks; whoever holds the effects does the work, through `ops` (SoundEditor
     for a song's preset, VocalEdit for a vocal take, fxops.js for a DAW strip). `data` carries
     the equaliser's bands and the bypass. `readonly` shows the same chain with nothing to change
     (a take somebody else recorded). -->
<script lang="ts" module>
  import type { RackUnit, SoundData, UnitKind, LimiterSettings } from "$lib/types";
  /** What a chain's owner does when the chain is edited. */
  export interface FxOps {
    addUnit(kind: UnitKind): string | null;
    removeUnit(id: string): void;
    moveUnit(id: string, by: -1 | 1): void;
    moveUnitTo(id: string, at: number): void;
    toggleUnit(id: string): void;
    /** A knob (a number) or a pick (a number or a word, as the pick's options hold it). */
    setUnit(id: string, key: string, value: number | string): void;
    editUnit(id: string, fn: (u: RackUnit) => void): void;
    applyToUnit(id: string, values: Record<string, unknown>, label: string): void;
    /** Change the shared data (the equaliser's bands live there). */
    edit(fn: (d: SoundData) => void, opts?: { wake?: string; undo?: string }): void;
  }
</script>

<script lang="ts">
  import { deleteSoon } from "$lib/later.svelte";
  import Icon from "$ui/Icon.svelte";
  import Slider from "$ui/Slider.svelte";
  import Dropdown from "$ui/Dropdown.svelte";
  import { showMenu, contextMenu, type MenuItem } from "$lib/menu.svelte";
  import { prompt } from "$lib/dialog.svelte";
  import { toast } from "$lib/toast.svelte";
  import type { Slot } from "$lib/audio/engine";
  import { RANGES, DEFAULT_RANGE } from "$lib/audio/eq";
  import { ADDABLE, UNITS, FAMILIES, familyOf, rackOf, summary, valueOf, type Family } from "$lib/audio/rack";
  import { presetsFor, valuesOf, matching, saveMine, deleteMine } from "$lib/audio/fxpresets";
  import { store } from "$lib/util";
  import { MAX_BANDS, bandOfType } from "../../views/song/sound/editor.svelte";
  import EqCanvas from "../../views/song/sound/EqCanvas.svelte";
  import LimiterCanvas from "../../views/song/sound/LimiterCanvas.svelte";
  import BandCard from "../../views/song/sound/BandCard.svelte";

  let { data, ops, slot, live = false, reduction = 0, focusKey, addable = ADDABLE, readonly = false, more, keys = [] }: {
    data: SoundData; ops: FxOps; slot: Slot; live?: boolean; reduction?: number;
    /** Look, don't touch: no adding, moving, switching or turning. */
    readonly?: boolean;
    /** Where the open effect is remembered (per browser). */
    focusKey: string;
    addable?: UnitKind[];
    /** More things to add, listed under the effects in the Add menu (the DAW's plugins and sound scripts). */
    more?: (anchor: HTMLElement) => MenuItem[];
    /** The strips a sidechain effect may listen to (the DAW's mixer): { value: "t0", label: "1. Kick" }. */
    keys?: { value: string; label: string }[];
  } = $props();

  const RANGE_KEY = "jriter.sound.range";
  // Which effect is open, kept per browser.
  // svelte-ignore state_referenced_locally
  let focus = $state<string>(store.get<string>(focusKey, "") || "");
  // Touch screens edit an effect only after asking to: the page has to scroll.
  const coarse = typeof matchMedia === "function" ? matchMedia("(pointer: coarse)") : null;
  let touch = $state(!!coarse?.matches);
  $effect(() => {
    if (!coarse) return;
    const on = () => (touch = coarse.matches);
    coarse.addEventListener("change", on);
    return () => coarse.removeEventListener("change", on);
  });
  let editing = $state<string | null>(null);
  const keptRange = store.get<number>(RANGE_KEY, DEFAULT_RANGE);
  let range = $state(RANGES.includes(keptRange) ? keptRange : DEFAULT_RANGE);
  let selected = $state<string | number | null>(null);
  const pick = (which: string) => { focus = which; store.set(focusKey, which); };
  const setRange = (r: number) => { range = r; store.set(RANGE_KEY, r); };

  // A press held on a locked effect (touch) starts editing it: 480 ms, still, like every long press in the app.
  function hold(node: HTMLElement, p: { on: boolean; go: () => void }) {
    let opts = p, timer: ReturnType<typeof setTimeout> | undefined, x0 = 0, y0 = 0;
    const move = (e: PointerEvent) => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 8) off(); };
    const off = () => {
      clearTimeout(timer);
      node.removeEventListener("pointermove", move); node.removeEventListener("pointerup", off); node.removeEventListener("pointercancel", off);
    };
    const down = (e: PointerEvent) => {
      if (!opts.on || e.button !== 0) return;
      x0 = e.clientX; y0 = e.clientY;
      node.addEventListener("pointermove", move); node.addEventListener("pointerup", off); node.addEventListener("pointercancel", off);
      timer = setTimeout(() => { off(); navigator.vibrate?.(10); opts.go(); }, 480);
    };
    node.addEventListener("pointerdown", down);
    return { update(next: { on: boolean; go: () => void }) { opts = next; }, destroy() { off(); node.removeEventListener("pointerdown", down); } };
  }

  const lockedFor = (id: string) => touch && !readonly && editing !== id;

  const bands = $derived(data?.bands ?? []);
  const rack = $derived(rackOf(data));
  const shown = $derived(rack.some((u) => u.id === focus) ? focus : "");
  const unit = $derived(rack.find((u) => u.id === shown) ?? null);

  $effect(() => { if (selected !== null && !bands.some((b) => b.id === selected)) selected = null; });
  // Closing an effect ends its edit.
  $effect(() => { if (editing !== null && editing !== shown) editing = null; });

  const fmtKnob = (v: number, step: number, u: string) =>
    `${step < 1 ? v.toFixed(1) : v.toFixed(0)}${u === ":1" || u === "%" ? u : ` ${u}`}`;
  /* LimiterCanvas writes d.limiter's lines; here that "d.limiter" is the effect itself. */
  const limiterEdit = (id: string) => (fn: (d: { limiter: LimiterSettings }) => void) =>
    ops.editUnit(id, (u) => fn({ limiter: u as unknown as LimiterSettings }));

  // ── the chain ─────────────────────────────────────────────────────────────
  let dragId = $state<string | null>(null);
  let dropAt = $state<number | null>(null);
  function dragStart(e: DragEvent, id: string) {
    dragId = id;
    e.dataTransfer?.setData("text/plain", id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  }
  function dragOver(e: DragEvent, i: number) {
    if (!dragId) return;
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    dropAt = e.clientY < box.top + box.height / 2 ? i : i + 1;
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    if (dragId !== null && dropAt !== null) ops.moveUnitTo(dragId, dropAt);
    dragId = null; dropAt = null;
  }
  function addEffect(e: MouseEvent) {
    const anchor = e.currentTarget as HTMLElement, extra = more ? more(anchor) : [];
    showMenu([
      // grouped by what they do (rack.js FAMILIES), the same families the cards are tinted by
      ...(Object.keys(FAMILIES) as Family[]).flatMap((f) => {
        const kinds = addable.filter((k) => familyOf(k) === f);
        return kinds.length ? [{ group: FAMILIES[f].label }, ...kinds.map((kind) => ({
          label: UNITS[kind].name, sub: UNITS[kind].blurb, icon: "plus",
          disabled: kind === "eq" && rack.some((u) => u.kind === "eq"),
          run: () => { const id = ops.addUnit(kind); if (id) pick(id); },
        }))] : [];
      }),
      ...(extra.length ? [{ divider: true as const }, ...extra] : []),
    ], { anchor });
  }
  function unitMenu(u: RackUnit, i: number): MenuItem[] {
    return [
      { group: UNITS[u.kind].name },
      { label: u.on ? "Turn off" : "Turn on", icon: "eq", run: () => ops.toggleUnit(u.id) },
      { label: "Move up", icon: "chev-up", disabled: i === 0, run: () => ops.moveUnit(u.id, -1) },
      { label: "Move down", icon: "chev-down", disabled: i === rack.length - 1, run: () => ops.moveUnit(u.id, 1) },
      { divider: true },
      { label: "Remove", icon: "trash", danger: true, run: () => ops.removeUnit(u.id) },
    ];
  }

  // ── an effect's own presets ───────────────────────────────────────────────
  const fxName = $derived(unit && data ? matching(unit, data) : null);
  function fxMenu(e: MouseEvent) {
    if (!unit || !data) return;
    const u = unit, d = data, name = UNITS[u.kind].name;
    const list = presetsFor(u.kind);
    const mine = list.filter((p) => p.mine);
    showMenu([
      { group: `${name} presets` },
      ...list.map((p) => ({
        label: p.name, checked: fxName === p.name, sub: p.mine ? "saved by you" : undefined,
        run: () => ops.applyToUnit(u.id, p.values, p.name),
      })),
      { divider: true },
      { label: "Save current as a preset…", icon: "plus", run: async () => {
          const named = await prompt({ title: `Name this ${name.toLowerCase()} preset`, placeholder: "Vocal, Room, Tape…", confirm: "Save" });
          if (!named) return;
          await saveMine(u.kind, named.trim(), valuesOf(u, d));
          toast(`Saved “${named.trim()}”. It's in every song now.`);
        } },
      ...(mine.length ? [{ divider: true as const }, ...mine.map((p) => ({
        label: `Delete “${p.name}”`, icon: "trash", danger: true,
        run: async () => {
          deleteSoon(`fx:${u.kind}:${p.name}`, `Deleted “${p.name}” from every song`, () => deleteMine(u.kind, p.name).then(() => true));
        },
      }))] : []),
    ], { anchor: e.currentTarget as HTMLElement });
  }

  // ── the equaliser ─────────────────────────────────────────────────────────
  function add(type: BiquadFilterType) {
    if (bands.length >= MAX_BANDS) { toast(`${MAX_BANDS} bands max.`); return; }
    const made = bandOfType(type);
    selected = made.id;
    ops.edit((d) => { d.bands.push(made); d.bands.sort((a, b) => a.freq - b.freq); }, { wake: "eq" });
  }
  function patchBand(id: string | number, fn: (b: (typeof bands)[number]) => void) {
    ops.edit((d) => { const b = d.bands.find((x) => x.id === id); if (b) fn(b); }, { wake: "eq" });
  }
  function removeBand(id: string | number) {
    if (selected === id) selected = null;
    ops.edit((d) => { d.bands = d.bands.filter((b) => b.id !== id); }, { undo: "Band removed" });
  }
  const ADD: [BiquadFilterType, string][] = [
    ["peaking", "Bell"], ["highpass", "Low cut"], ["lowpass", "High cut"], ["lowshelf", "Low shelf"], ["highshelf", "High shelf"],
  ];

</script>

    <!-- The chain. In at the top, out at the bottom. -->
    {#if rack.length}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <ol class="chain" aria-label="Effects, in the order the sound goes through them"
          ondragover={(e) => { if (dragId) e.preventDefault(); }} ondrop={drop}>
        {#each rack as u, i (u.id)}
          {@const open = shown === u.id}
          {@const kind = UNITS[u.kind]}
          {#if dropAt === i && dragId}<li class="drop" aria-hidden="true"></li>{/if}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <li class="glass fx" class:open class:off={!u.on || data.bypass} class:dragging={dragId === u.id}
              style:--fh={FAMILIES[familyOf(u.kind)].hue} data-family={familyOf(u.kind)}
              ondragover={(e) => { if (!readonly) dragOver(e, i); }}>
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="fxhead" draggable={!touch && !readonly}
                 ondragstart={(e) => dragStart(e, u.id)} ondragend={() => { dragId = null; dropAt = null; }}
                 use:contextMenu={() => (readonly ? [] : unitMenu(u, i))}>
              <button class="power" type="button" aria-label={u.on ? `Turn ${kind.name} off` : `Turn ${kind.name} on`}
                      aria-pressed={u.on} title={u.on ? "On" : "Off"} disabled={readonly} onclick={() => ops.toggleUnit(u.id)}>
                <span class="bead"><Icon name="power" size={14} /></span></button>
              <button class="fxname" type="button" aria-expanded={open} onclick={() => pick(open ? "" : u.id)}
                      data-tip="{FAMILIES[familyOf(u.kind)].label}: {kind.blurb}">
                <span class="name">{kind.name}</span>
                <span class="what num truncate">{summary(u, data)}</span>
              </button>
              {#if !readonly}
                <button class="icon-btn sm" type="button" aria-label={`More for ${kind.name}`} aria-haspopup="menu"
                        title="Move or remove" onclick={(e) => showMenu(unitMenu(u, i), { anchor: e.currentTarget })}>
                  <Icon name="more" size={16} /></button>
              {/if}
            </div>

            {#if open}
              <div class="fxbody">
                <div class="fxbar">
                  <button class="fxpick" type="button" aria-haspopup="menu" onclick={fxMenu} title="{kind.name} presets" disabled={readonly}>
                    <span class="truncate">{fxName ?? "Custom"}</span><Icon name="chev-down" size={13} />
                  </button>
                  {#if u.kind === "limiter" || u.kind === "comp"}<span class="gr num faint" title="Gain reduction right now">gr <b>{reduction.toFixed(1)}</b> dB</span>{/if}
                  <span class="grow"></span>
                  {#if touch && !readonly}
                    <button class="chip editfx" class:on={editing === u.id} type="button" aria-pressed={editing === u.id}
                            onclick={() => (editing = editing === u.id ? null : u.id)}>
                      <Icon name={editing === u.id ? "check" : "edit"} size={14} />{editing === u.id ? "Done" : "Edit"}</button>
                  {/if}
                </div>

                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div class="fxlock" class:locked={lockedFor(u.id)} class:editing={touch && !readonly && editing === u.id}
                     use:hold={{ on: lockedFor(u.id), go: () => (editing = u.id) }} oncontextmenu={(e) => { if (lockedFor(u.id)) e.preventDefault(); }}>
                {#if lockedFor(u.id)}<span class="lockbadge" aria-hidden="true"><Icon name="lock" size={14} />Hold to edit</span>{/if}
                <div class="fxwork" class:locked={readonly || (touch && editing !== u.id)} inert={readonly || (touch && editing !== u.id)}>
                  {#if u.kind === "eq"}
                    <EqCanvas {data} {slot} {live} {range} bind:selected onedit={ops.edit} />
                    <div class="toolbar">
                      <!-- One add button and a menu of the kinds: a row of five read as a choice
                           already made (the first was filled), and wrapped on a phone. -->
                      <button class="btn sm" type="button" aria-haspopup="menu"
                              onclick={(e) => showMenu(ADD.map(([type, label]) => ({ label, run: () => add(type) })), { anchor: e.currentTarget })}>
                        <Icon name="plus" size={14} />Band</button>
                      <button class="chip" type="button" aria-haspopup="menu" title="How far up and down the curve reaches"
                              onclick={(e) => showMenu([{ group: "Range" }, ...RANGES.map((r) => ({ label: `±${r} dB`, checked: range === r, run: () => setRange(r) }))], { anchor: e.currentTarget })}>
                        ±{range} dB<Icon name="chev-down" size={12} /></button>
                    </div>
                    {#if bands.length}
                      <div class="bands">
                        {#each bands as band (band.id)}
                          <BandCard {band} selected={selected === band.id} onselect={() => (selected = band.id)}
                                    onpatch={(fn) => patchBand(band.id, fn)} onremove={() => removeBand(band.id)} />
                        {/each}
                      </div>
                    {:else}
                      <p class="faint flat">Flat. <span class="if-mouse">Click</span><span class="if-touch">Tap</span> the curve to add a band.</p>
                    {/if}
                  {:else}
                    {#if u.kind === "limiter"}
                      <LimiterCanvas limiter={u as unknown as LimiterSettings} {slot} {live} onedit={limiterEdit(u.id) as never} />
                    {/if}
                    {#if (u.kind === "sc" || u.kind === "scmb") && keys.length}
                      <label class="pick">
                        <span>Key from</span>
                        <Dropdown size="sm" label="Key from" value={String(u.src ?? "")}
                                  options={[{ value: "", label: "No strip yet" }, ...keys]}
                                  onchange={(v) => ops.setUnit(u.id, "src", v)} />
                      </label>
                    {/if}
                    {#if kind.picks?.length}
                      <div class="picks">
                        {#each kind.picks as p (p.key)}
                          <label class="pick">
                            <span>{p.label}</span>
                            <Dropdown size="sm" label={p.label} value={String(u[p.key] ?? p.value)}
                                      options={p.options.map(([v, text]) => ({ value: String(v), label: text }))}
                                      onchange={(v) => ops.setUnit(u.id, p.key, typeof p.value === "number" ? Number(v) : v)} />
                          </label>
                        {/each}
                      </div>
                    {/if}
                    <div class="knobs">
                      {#each kind.knobs as k (k.key)}
                        {@const value = valueOf(u, k.key)}
                        <div class="knob">
                          <div class="lab"><span>{k.label}</span><b class="num">{fmtKnob(value, k.step, k.unit)}</b></div>
                          <Slider {value} min={k.min} max={k.max} step={k.step} label={k.label} accent={u.on && !data.bypass} reset={k.value}
                                  oninput={(n) => ops.setUnit(u.id, k.key, n)} />
                        </div>
                      {/each}
                    </div>
                  {/if}
                </div>
                </div>
              </div>
            {/if}
          </li>
        {/each}
        {#if dropAt === rack.length && dragId}<li class="drop" aria-hidden="true"></li>{/if}
      </ol>
    {/if}
    {#if !readonly}
      <button class="addfx" class:lone={!rack.length} type="button" onclick={addEffect} aria-haspopup="menu">
        <Icon name="plus" size={16} />{#if rack.length}<span>Add an effect</span>{:else}<span class="none"><span>No effects yet</span><small>The sound plays as it is. Tap to add one.</small></span>{/if}
      </button>
    {:else if !rack.length}
      <p class="faint flat">No effects. The sound plays as it is.</p>
    {/if}


<style>
  .name { font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }
  .chain { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
  .fx { border-radius: var(--r-lg); min-width: 0; transition: opacity var(--fast); }
  .fx.dragging { opacity: 0.4; }
  /* Its family's colour, very faint: a wash from the left edge and a thin mark by the name.
     Off, it goes grey like the rest of the card. */
  /* the family's colour, faint, across the whole card: the head, and the body when it's open (the
     gradient runs sideways, so the two halves meet without a seam) */
  .fxhead, .fxbody { background: linear-gradient(90deg, hsl(var(--fh) 70% 60% / 0.08), transparent 45%); }
  .fxhead { border-radius: var(--r-lg); }
  .fx.open .fxhead { border-radius: var(--r-lg) var(--r-lg) 0 0; }
  .fxbody { border-radius: 0 0 var(--r-lg) var(--r-lg); }
  .fx.off .fxhead, .fx.off .fxbody { background: none; }
  /* as far from the last effect as the effects are from each other */
  .chain + .addfx { margin-top: var(--s2); }
  .fxhead { display: flex; align-items: center; gap: var(--s2); min-height: 52px; padding: 0 var(--s2) 0 var(--s3); }
  .fxhead[draggable="true"] { cursor: grab; }
  .fxname {
    flex: 1 1 auto; min-width: 0; display: flex; align-items: baseline; gap: var(--s3); align-self: stretch;
    padding: 0 var(--s2); text-align: left; color: var(--text); border-radius: var(--r-md);
  }
  .fxname .name { font: 600 var(--t-sm)/52px var(--font); white-space: nowrap; }
  .what { font-size: var(--t-xs); color: var(--text-2); min-width: 0; }
  .fx.off .name, .fx.off .what { color: var(--text-3); }
  @media (hover: hover) { .fxname:hover .name { color: var(--accent-text); } }
  /* The power switch: a small bead of the play button's glass. Off, it is clear and the
     mark is dim; on, the accent fills it from below and the mark lights. 40px to touch. */
  .power { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; }
  @media (pointer: coarse) { .power { width: 40px; height: 40px; } }
  .bead {
    position: relative; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%;
    color: var(--text-3);
    background:
      radial-gradient(120% 70% at 50% 0%, rgb(255 255 255 / 0.16), rgb(255 255 255 / 0) 60%),
      rgb(0 0 0 / 0.3);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.18), inset 0 -4px 8px rgb(0 0 0 / 0.25), 0 2px 6px rgb(0 0 0 / 0.3);
    transition: color var(--fast), background var(--fast), box-shadow var(--fast), transform var(--fast);
  }
  .bead::after {
    content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none;
    background: var(--edge-line);
    -webkit-mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
    mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  }
  .power[aria-pressed="true"] .bead {
    color: var(--text);
    background:
      radial-gradient(120% 70% at 50% 0%, rgb(255 255 255 / 0.28), rgb(255 255 255 / 0) 60%),
      radial-gradient(90% 60% at 50% 110%, color-mix(in srgb, var(--accent) 60%, transparent), transparent 70%),
      color-mix(in srgb, var(--accent) 34%, rgb(30 31 36 / 0.5));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.3), inset 0 -4px 8px rgb(0 0 0 / 0.2), 0 0 14px color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .power:active .bead { transform: scale(0.92); }
  :global(html[data-theme="light"]) .bead { background: var(--bg); box-shadow: var(--neu-out-sm); }
  :global(html[data-theme="light"]) .bead::after { display: none; }
  :global(html[data-theme="light"]) .power[aria-pressed="true"] .bead { color: var(--accent-text); box-shadow: var(--neu-in-sm, var(--neu-out-sm)); }
  .drop { height: 3px; border-radius: 2px; background: var(--accent); list-style: none; }

  .fxbody { display: flex; flex-direction: column; gap: var(--s4); padding: 0 var(--s4) var(--s4); min-width: 0; }
  .fx.off .fxwork { opacity: 0.5; }
  .fx.off .knob b { color: var(--text-3); }
  .fxbar { display: flex; align-items: center; gap: var(--s2); min-width: 0; }
  .fxwork { display: flex; flex-direction: column; gap: var(--s4); min-width: 0; transition: opacity var(--fast), filter var(--fast); }
  /* Locked (touch, not editing): it reads, it scrolls, it doesn't take a touch. */
  .fxwork.locked { pointer-events: none; touch-action: pan-y; opacity: 0.55; filter: saturate(0.4); }
  .fxlock { position: relative; border-radius: var(--r-md); }
  .fxlock.locked { touch-action: pan-y; outline: 1px dashed var(--line-2); outline-offset: 6px; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .fxlock.editing { outline: 1px solid var(--accent-line); outline-offset: 6px; }
  .lockbadge {
    position: absolute; z-index: 1; left: 50%; top: 50%; translate: -50% -50%; display: inline-flex; align-items: center; gap: var(--s1);
    padding: 6px 12px; border-radius: 999px; background: var(--well-2); border: 1px solid var(--line-2);
    font: 600 var(--t-xs)/1 var(--font); color: var(--text); pointer-events: none; white-space: nowrap;
  }
  @media (prefers-reduced-motion: no-preference) { .lockbadge { animation: lb-in 200ms var(--pop, ease-out); } }
  @keyframes lb-in { from { opacity: 0; } }
  .editfx { gap: var(--s1); }
  .addfx {
    display: flex; width: 100%; box-sizing: border-box; align-items: center; justify-content: center; gap: var(--s2); height: 44px; border-radius: var(--r-lg);
    border: 1px dashed var(--line-2); color: var(--text-2); font-size: var(--t-sm);
    transition: color var(--fast), border-color var(--fast), background var(--fast);
  }
  .addfx.lone { height: auto; min-height: 72px; padding: var(--s3) var(--s4); justify-content: flex-start; gap: var(--s3); text-align: left; }
  .addfx .none { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .addfx .none small { font-size: var(--t-xs, 11px); color: var(--text-3); font-weight: 400; }
  @media (hover: hover) { .addfx:hover { color: var(--text); border-color: var(--accent-line); background: var(--hover); } }
  .fxpick {
    display: inline-flex; align-items: center; gap: var(--s1); height: 30px; padding: 0 var(--s2) 0 var(--s3); border-radius: 999px;
    background: rgba(0, 0, 0, 0.3); border: 1px solid var(--line); font-size: var(--t-sm); font-weight: 600; color: var(--text-2);
    max-width: 200px; min-width: 0; flex-shrink: 1;
  }
  @media (hover: hover) {
    .fxpick:hover { color: var(--text); border-color: var(--line-2); }
  }
  .gr { font-size: var(--t-xs); }
  .gr b { color: var(--text-2); }
  .toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2); justify-content: space-between; }
  .bands { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: var(--s2); }
  .flat { font-size: var(--t-sm); }
  .picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--s3) var(--s5); }
  .pick { display: flex; flex-direction: column; gap: var(--s1); font-size: var(--t-sm); color: var(--text-2); min-width: 0; }
  .knobs { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--s3) var(--s5); }
  .knob { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .lab { display: flex; justify-content: space-between; align-items: baseline; font-size: var(--t-sm); color: var(--text-2); }
  .lab b { color: var(--text); font-weight: 600; }
</style>
