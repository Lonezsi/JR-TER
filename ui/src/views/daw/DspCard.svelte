<!-- One sound script on a mixer strip (web/daw/dsp.js; the language is described at its top).
     The name, an on switch, move and remove; the script text (saved when you leave the box, or with
     Ctrl+Enter, one undo step each); the first error with its line; a slider for each `param` line. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Slider from "$ui/Slider.svelte";
  import Switch from "$ui/Switch.svelte";
  import { parseDsp } from "../../../../web/daw/dsp.js";
  import type { MixFx } from "../../../../web/daw/mixer.js";

  let { f, n, count, problem = "", onedit, onmove, ondrop }: {
    f: MixFx; n: number; count: number; problem?: string;
    onedit: (fn: (f: MixFx) => void, said?: string) => void; onmove: (by: -1 | 1) => void; ondrop: () => void;
  } = $props();

  const code = $derived(typeof f.code === "string" ? f.code : "");
  const values = $derived((f.values || {}) as Record<string, number>);
  let draft = $state<string | null>(null);
  const parsed = $derived(parseDsp(draft ?? code));
  const error = $derived(parsed.errors[0]?.message || problem);
  const rows = $derived(Math.min(14, Math.max(4, (draft ?? code).split("\n").length + 1)));

  function keep(text: string) {
    draft = null;
    if (text !== code) onedit((x) => { x.code = text; }, "Script changed.");
  }
</script>

<li class="dsp" class:off={!f.on} data-daw="dsp">
  <div class="prow">
    <Switch checked={f.on} label="Script {n + 1} on or off" onchange={() => onedit((x) => { x.on = !x.on; })} />
    <input class="field sm name" type="text" value={String(f.name || "Script")} maxlength="80" spellcheck="false"
           aria-label="Name of script {n + 1}" onchange={(e) => { const v = e.currentTarget.value.trim().slice(0, 80) || "Script"; onedit((x) => { x.name = v; }); }} />
    <button class="icon-btn sm" onclick={() => onmove(-1)} disabled={n === 0} aria-label="Move up" title="Move up"><Icon name="arrow-up" size={15} /></button>
    <button class="icon-btn sm" onclick={() => onmove(1)} disabled={n === count - 1} aria-label="Move down" title="Move down"><Icon name="arrow-down" size={15} /></button>
    <button class="icon-btn sm" onclick={ondrop} aria-label="Remove the script" title="Remove"><Icon name="close" size={15} /></button>
  </div>
  <textarea class="field code" {rows} spellcheck="false" autocomplete="off" aria-label="Script {n + 1}" value={code}
            title="Saved when you leave the box, or with Ctrl+Enter"
            oninput={(e) => { draft = e.currentTarget.value; }}
            onchange={(e) => keep(e.currentTarget.value)}
            onkeydown={(e) => { e.stopPropagation(); if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); keep(e.currentTarget.value); } }}></textarea>
  {#if error}<p class="err" role="status">{error}</p>{/if}
  {#if parsed.params.length}
    <div class="params">
      {#each parsed.params as p (p.name)}
        <span class="pname">{p.name}</span>
        <Slider value={Math.min(p.max, Math.max(p.min, values[p.name] ?? p.value))} min={p.min} max={p.max}
                step={p.max - p.min > 20 ? 1 : (p.max - p.min) / 200} reset={p.value} label="{p.name}, script {n + 1}"
                oninput={(v) => onedit((x) => { x.values = { ...(x.values as Record<string, number> || {}), [p.name]: v }; })} />
      {/each}
    </div>
  {/if}
</li>

<style>
  .dsp { display: flex; flex-direction: column; gap: var(--s2); padding: var(--s2); border-radius: 10px;
         background: color-mix(in srgb, var(--accent) 5%, transparent); }
  .dsp.off { opacity: 0.6; }
  .prow { display: flex; align-items: center; gap: var(--s2); }
  .name { flex: 1; min-width: 0; height: 30px; }
  .code { width: 100%; box-sizing: border-box; resize: vertical; min-height: 72px; padding: var(--s2);
          font: 12px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace; tab-size: 2; white-space: pre; overflow: auto; }
  .err { margin: 0; font-size: var(--t-sm); color: var(--bad); }
  .params { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--s2) var(--s3); }
  .pname { font-size: var(--t-sm); color: var(--text-2); }
  /* A finger needs a taller target than the drawn track. */
  @media (pointer: coarse) { .params :global(input.range) { min-height: 32px; } }
</style>
