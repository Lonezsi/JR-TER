<!-- The one pattern picker, the same in the Roll and the Layout: says it is "Pattern", shows the
     pattern's colour and name, and its menu lists every pattern with New and Duplicate at the end.
     The Layout passes `extra` (its audio clips, which it paints with too) and picks its brush; the
     Roll picks the pattern it edits.

       <PatternPicker {project} value={k} onpick={(k) => …} /> -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { showMenu } from "$lib/menu.svelte";
  import { addPattern } from "../../../../web/daw/pattern.js";
  import type { DawProject } from "./project.svelte";

  interface Extra { value: string; label: string; icon?: string }
  let { project, value, onpick, extra = [], label = "Pattern" }: {
    project: DawProject; value: number | string; onpick: (v: number | string) => void;
    extra?: Extra[]; label?: string;
  } = $props();

  const pats = $derived.by(() => {
    void project.rev;
    const list = ((project.song as unknown as { patterns?: { name?: string }[] }).patterns) || [];
    return (list.length ? list : [{ name: "Pattern 1" }]).map((p, k) => ({ k, name: p.name || `Pattern ${k + 1}` }));
  });
  const cur = $derived(typeof value === "number" ? pats[value] : null);
  const ext = $derived(typeof value === "string" ? extra.find((x) => x.value === value) : null);

  function make(dup: boolean) {
    let made = 0;
    // addPattern puts it after the current one and opens it
    project.change((s) => { addPattern(s as never, dup); made = (s as unknown as { pattern: number }).pattern; });
    onpick(made);
  }

  function open(e: MouseEvent) {
    showMenu([
      ...pats.map((p) => ({ label: `${p.k + 1}. ${p.name}`, checked: value === p.k, run: () => onpick(p.k) })),
      ...(extra.length ? [{ divider: true as const }, ...extra.map((x) => ({ label: x.label, icon: x.icon, checked: value === x.value, run: () => onpick(x.value) }))] : []),
      { divider: true as const },
      { label: "New pattern", icon: "plus", run: () => make(false) },
      typeof value === "number" ? { label: "Duplicate this pattern", icon: "copy", run: () => make(true) } : null,
    ], { anchor: e.currentTarget as Element });
  }
</script>

<button type="button" class="field dropdown-field sm patpick" aria-haspopup="menu" data-daw="patpick" onclick={open}
        aria-label="{label}: {cur ? cur.name : ext ? ext.label : ''}" data-tip="{label}: pick one, or make a new one">
  <span class="sw" style:--h={cur ? patternHue(cur.k) : 0} class:audio={!cur}>
    {#if cur}{cur.k + 1}{:else}<Icon name={ext?.icon || "wave"} size={12} />{/if}
  </span>
  <span class="txt"><span class="what">{label}</span><span class="truncate">{cur ? cur.name : ext ? ext.label : ""}</span></span>
  <Icon name="chev-down" size={13} />
</button>

<script lang="ts" module>
  /** A pattern's colour: the hue the Layout paints its clips with. */
  export const patternHue = (k: number) => (k * 67) % 360;
</script>

<style>
  .patpick {
    display: inline-flex; align-items: center; gap: var(--s2); width: auto; min-width: 118px; max-width: 100%; flex: none;
    padding-left: var(--s1); text-align: left; cursor: pointer;
  }
  .patpick :global(svg) { flex: none; color: var(--text-3); }
  .sw {
    flex: none; display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 4px; border-radius: 6px;
    font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; color: #fff;
    background: hsl(var(--h) 55% 42%);
  }
  .sw.audio { background: var(--hover); color: var(--text-2); }
  /* the word "Pattern" small over the name: it says what this is without taking a line of its own */
  .txt { display: flex; flex-direction: column; min-width: 0; line-height: 1.1; }
  .what { color: var(--text-3); font-size: 10px; font-weight: 600; }
  .truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--t-sm); }
</style>
