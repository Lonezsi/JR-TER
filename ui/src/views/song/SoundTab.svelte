<!-- Effects: what a song goes through while you listen. Never written into the file.

     The slots (A and B, which take each holds) and the preset (a named chain, picked from
     one menu that also renames, copies, bypasses and deletes) sit on top. Under them is the
     chain itself, empty until you add something: the sound comes in at the top, goes
     through each effect in turn and leaves at the bottom. An effect opens where it sits.
     On a touch screen an open effect is locked until you press Edit, so a swipe over a
     curve or a slider scrolls the page instead of changing the sound. -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { deleteSoon } from "$lib/later.svelte";
  import Icon from "$ui/Icon.svelte";
  import Slider from "$ui/Slider.svelte";
  import { on as onEvent } from "$lib/bus";
  import { useCommands } from "$lib/commands";
  import { contextMenu, showMenu, type MenuItem } from "$lib/menu.svelte";
  import { prompt, confirm } from "$lib/dialog.svelte";
  import { toast } from "$lib/toast.svelte";
  import { engine, SLOTS, type Slot } from "$lib/audio/engine";
  import { RANGES, DEFAULT_RANGE } from "$lib/audio/eq";
  import { ADDABLE, UNITS, FAMILIES, familyOf, rackOf, summary, valueOf } from "$lib/audio/rack";
  import { presetsFor, valuesOf, matching, saveMine, deleteMine } from "$lib/audio/fxpresets";
  import { store } from "$lib/util";
  import type { Preset, RackUnit, LimiterSettings } from "$lib/types";
  import { useSong } from "./song.svelte";
  import { MAX_BANDS, SoundEditor, bandOfType } from "./sound/editor.svelte";
  import FxChain from "$lib/fx/FxChain.svelte";

  const song = useSong();
  const editor = new SoundEditor(song);
  onDestroy(() => editor.destroy());


  const slot = $derived(editor.slot);
  const preset = $derived(editor.preset);
  const data = $derived(preset?.data ?? null);
  const live = $derived(song.playing && !!song.versionOf(slot));


  // A limiter's live reading, while it can be heard.
  let reduction = $state(0);
  $effect(() => {
    if (!live) { reduction = 0; return; }
    const timer = setInterval(() => {
      const now = Math.round(engine.reductionOf(slot) * 10) / 10;
      if (now !== reduction) reduction = now;
    }, 140);
    return () => clearInterval(timer);
  });

  $effect(() => onEvent("sound:changed", (detail) => {
    if (editor.quiet || editor.busy) return;
    if (detail?.songId !== undefined && String(detail.songId) !== song.id) return;
    void song.refresh("presets");
  }));

  // ── the preset ────────────────────────────────────────────────────────────
  function presetMenu(e: MouseEvent) {
    if (!preset) return;
    const p = preset;
    showMenu([
      { group: `Slot ${slot} plays through` },
      ...song.presets.map((x) => ({
        label: x.name, checked: x.id === p.id, hint: x.is_current ? "default" : undefined,
        run: () => editor.choose(x),
      })),
      { divider: true },
      { label: "New preset", icon: "plus", run: () => editor.create() },
      { label: "Duplicate", icon: "copy", run: () => editor.copy(p) },
      { label: "Rename", icon: "edit", run: () => editor.rename(p) },
      { label: p.is_current ? "This one opens by default" : "Open with this one by default", icon: "star",
        disabled: !!p.is_current, run: () => editor.makeCurrent(p) },
      { divider: true },
      { label: data?.bypass ? "Turn it back on" : "Bypass everything", icon: "eq", checked: !!data?.bypass, toggle: true, run: () => editor.toggleBypass() },
      { label: "Reset to flat", icon: "refresh", run: () => editor.flatten() },
      { divider: true },
      { label: "Delete preset", icon: "trash", danger: true, disabled: song.presets.length < 2, run: () => editor.remove(p) },
    ], { anchor: e.currentTarget as HTMLElement });
  }
  const presetItems = (p: Preset): MenuItem[] => [
    { group: p.name },
    { label: "Use on slot " + slot, icon: "play", disabled: p.id === preset?.id, run: () => editor.choose(p) },
    { label: "Duplicate", icon: "copy", run: () => editor.copy(p) },
    { label: "Rename", icon: "edit", run: () => editor.rename(p) },
  ];

  const deckTake = (s: Slot) => { const v = song.versionOf(s); return v ? `v${v.n}` : "empty"; };

  /* Which take a slot plays. A and B live here and nowhere else: this is where comparing
     happens. B starts empty; putting a take in it is what turns comparing on. */
  function takeMenu(s: Slot, e: MouseEvent | HTMLElement) {
    const holding = song.versionOf(s)?.id;
    const rows = [...song.versions].sort((a, b) => (b.n ?? 0) - (a.n ?? 0));
    showMenu([
      { group: `Slot ${s} plays` },
      ...rows.map((v) => ({
        label: `v${v.n}${v.label ? ` · ${v.label}` : ""}`, checked: holding === v.id,
        sub: v.filename || undefined,
        run: async () => { await song.setVersion(s, v); if (s === "B") await song.select("B"); },
      })),
      ...(s === "B" && holding ? [{ divider: true as const }, { label: "Empty B", icon: "close", run: async () => { await song.select("A"); await song.setVersion("B", null); } }] : []),
    ], { anchor: e instanceof HTMLElement ? e : e.currentTarget as HTMLElement });
  }

  /* A and B, out of the way until wanted: which one you are shaping, and which take each
     holds. Comparing starts by putting a take in B. */
  function slotsMenu(e: MouseEvent) {
    const at = e.currentTarget as HTMLElement;
    const b = song.versionOf("B");
    showMenu([
      { group: "Shaping" },
      ...SLOTS.map((s) => {
        const empty = s === "B" && !b;
        return {
          label: `${s} · ${deckTake(s)}`, checked: slot === s,
          sub: empty ? "put a render in B to compare" : song.presetOf(s)?.name || "no preset",
          run: () => (empty ? takeMenu(s, at) : song.select(s)),
        };
      }),
      { divider: true },
      { label: "Change the take in A", icon: "wave", run: () => takeMenu("A", at) },
      { label: b ? "Change the take in B" : "Compare with another take", icon: "compare", run: () => takeMenu("B", at) },
    ], { anchor: at });
  }

  useCommands(() => (preset ? [
    { id: "sound.new", title: "New preset", sub: "Effects", group: "Effects", icon: "plus", run: () => editor.create() },
    { id: "sound.flatten", title: "Reset the preset to flat", sub: "Effects", group: "Effects", icon: "eq", run: () => editor.flatten() },
    { id: "sound.bypass", title: data?.bypass ? "Turn the preset back on" : "Bypass the preset",
      sub: "Effects", group: "Effects", icon: "eq", keywords: "eq bypass rack effects", run: () => editor.toggleBypass() },
    { id: "sound.limiter", title: "Toggle the limiter", sub: "Effects", group: "Effects", icon: "eq", keywords: "limiter", run: () => editor.toggleLimiter() },
    ...ADDABLE.map((kind) => ({ id: `sound.add.${kind}`, title: `Add ${UNITS[kind].name.toLowerCase()}`, sub: `Effects · ${FAMILIES[familyOf(kind)].label}`,
      group: "Effects", icon: "plus", keywords: "effect rack", run: () => { editor.addUnit(kind); } })),
  ] : []));

  const saying = $derived(editor.state === "saving" ? "Saving…"
    : editor.state === "saved" ? "Saved" : editor.state === "failed" ? "Didn't save, retrying" : "");
  /* LimiterCanvas writes d.limiter's lines; here that "d.limiter" is the effect itself. */
</script>

{#if !song.versions.length}
  <div class="card empty">
    <Icon name="eq" size={28} />
    <h3>No renders yet</h3>
    <p>Add a render first. Effects are only applied while you listen, never written into the file.</p>
  </div>
{:else if !preset || !data}
  <div class="col" aria-busy="true">
    <div class="sk" style="height: 60px"></div>
    <div class="sk" style="height: 320px"></div>
  </div>
{:else}
  <div class="sound">
    <!-- The preset the take plays through, and (in More) which take, A or B. -->
    <div class="top">
      <button class="presetpick" type="button" aria-haspopup="menu" onclick={presetMenu} use:contextMenu={() => presetItems(preset!)}>
        <span class="words">
          <span class="lbl">{song.versionOf("B") ? `Preset for ${slot} · ${deckTake(slot)}` : `Preset · ${deckTake("A")}`}</span>
          <span class="name truncate" title={preset.name}>{preset.name}{#if preset.is_current}<Icon name="star" size={11} />{/if}</span>
        </span>
        <Icon name="chev-down" size={15} />
      </button>
      {#if data.bypass}<button class="chip on warn" type="button" onclick={() => editor.toggleBypass()} title="Turn it back on">Bypassed</button>{/if}
      <span class="saying faint" aria-live="polite" class:bad={editor.state === "failed"}>{saying}</span>
      <button class="icon-btn sm" type="button" aria-label="Takes and comparing" title="Which take, and comparing A with B"
              aria-haspopup="menu" onclick={slotsMenu}><Icon name="more" size={16} /></button>
    </div>

    <FxChain {data} {slot} {live} {reduction} ops={editor} focusKey="jriter.sound.focus" />

    <p class="faint foot">Playback only. Your file never changes.</p>
  </div>
{/if}

<style>
  .sound { display: flex; flex-direction: column; gap: var(--s4); }
  .top { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
  .saying { margin-left: auto; font-size: var(--t-xs); min-height: 1em; }
  .saying.bad { color: var(--bad); }

  .words { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }

  .presetpick {
    display: flex; align-items: center; gap: var(--s3); height: 46px; padding: 0 var(--s3) 0 var(--s4); border-radius: var(--r-lg);
    background: var(--glass); box-shadow: var(--edge-top); color: var(--text); min-width: 0; max-width: 280px;
    transition: background var(--fast);
  }
  @media (hover: hover) {
    .presetpick:hover { background: var(--glass-hover); }
  }
  .lbl { font: 500 11px/1.2 var(--font); color: var(--text-3); }
  .name { font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }

  :global(html[data-narrow]) .presetpick { flex: 1 1 auto; max-width: none; }

  .foot { font-size: var(--t-sm); }
  @media (max-width: 720px) { .presetpick { flex: 1 1 auto; max-width: none; } }
</style>
