<!-- The DAW's note scripts, in the app's dialog (scriptSheet.ts), opened from the script icon at the Roll's
     top right (an old #/daw?v=script link opens it too): pick a note script, set its sliders, run it
     on the picked track, or edit it. The rules are
     web/daw/scriptops.js. Running is one Undo. Tab in the code box inserts two spaces. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Dropdown from "$ui/Dropdown.svelte";
  import Slider from "$ui/Slider.svelte";
  import { paramsOf, newScript, copyScript, type DawScript } from "../../../../web/daw/scriptops.js";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  let at = $state(0);
  let message = $state("");
  let live = $state<string | null>(null); // the code as typed, before it is saved
  const list = () => project.song.scripts as DawScript[];

  const view = $derived.by(() => {
    void project.rev;
    const l = list();
    const i = Math.max(0, Math.min(at, l.length - 1));
    const s = l[i];
    const track = project.song.tracks[project.sel];
    return {
      i, s, track: track ? track.name : "no track",
      names: l.map((x, k) => ({ value: k, label: x.name })),
      ...(s ? paramsOf(live ?? s.code) : { params: [], error: "" }),
    };
  });
  const shown = $derived(message || view.error);

  function run() {
    const r = project.runScript(view.s);
    message = r.ok ? "" : r.message ?? "";
  }
  function slide(name: string, v: number) { view.s.values[name] = v; project.rev++; }
  const valueOf = (name: string, dflt: number) => (Number.isFinite(view.s.values[name]) ? view.s.values[name] : dflt);
  function saveCode(code: string) { live = null; message = ""; project.change(() => { view.s.code = code; }); }
  function tab(e: KeyboardEvent) {
    if (e.key !== "Tab") return;
    e.preventDefault();
    const t = e.currentTarget as HTMLTextAreaElement;
    t.setRangeText("  ", t.selectionStart, t.selectionEnd, "end");
    live = t.value;
  }
</script>

<div class="script">
  {#if !view.s}
    <div class="line"><button class="btn sm" data-daw="newscript" onclick={() => project.change(() => { at = newScript(list()); })}><Icon name="plus" size={14} /> New script</button></div>
  {:else}
    <h3 class="h">Script for “{view.track}”</h3>
    <div class="line">
      <Dropdown size="sm" label="Script" value={view.i} options={view.names} onchange={(k) => { at = k; live = null; message = ""; }} />
      <button class="btn sm" aria-label="New script" title="New script" data-daw="newscript" onclick={() => project.change(() => { at = newScript(list()); live = null; })}><Icon name="plus" size={14} /> New</button>
      <button class="btn sm" aria-label="Duplicate this script" title="Duplicate this script" onclick={() => project.change(() => { at = copyScript(list(), view.i); live = null; })}><Icon name="copy" size={14} /> Duplicate</button>
      <button class="btn sm" aria-label="Delete this script" title="Delete this script" data-daw="delscript" disabled={list().length < 2}
              onclick={() => project.removing("Script deleted.", () => { list().splice(view.i, 1); at = Math.max(0, Math.min(at, list().length - 1)); live = null; })}><Icon name="trash" size={14} /> Delete</button>
    </div>
    <label class="lbl">Name <input class="field" type="text" aria-label="Script name" data-daw="scriptname" value={view.s.name} onchange={(e) => project.change(() => { view.s.name = e.currentTarget.value || "Script"; })} /></label>
    {#each view.params as p (p.name)}
      <div class="param">
        <span>{p.name}</span>
        <Slider label={p.name} min={p.min} max={p.max} step={p.max - p.min > 20 ? 1 : 0.1} value={valueOf(p.name, p.value)}
                oninput={(v) => slide(p.name, v)} onchange={(v) => { view.s.values[p.name] = v; project.change(() => {}); }} />
        <output>{valueOf(p.name, p.value)}</output>
      </div>
    {/each}
    <!-- In the dialog (SheetHost focuses [autofocus] first), focus starts on Run, not the name field, which would raise a phone's keyboard. Svelte's own autofocus never writes the attribute. -->
    <div class="line"><button class="btn sm accent" data-daw="runscript" {@attach (n) => n.setAttribute("autofocus", "")} title="One undo takes it back" onclick={run}>Run on the track</button></div>
    <div class="err" role="alert" data-daw="scripterr">{shown}</div>
    <textarea class="code field" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Script code" data-daw="scriptcode"
              value={view.s.code} oninput={(e) => (live = e.currentTarget.value)} onchange={(e) => saveCode(e.currentTarget.value)} onkeydown={tab}></textarea>
    <p class="doc">Lines under <code>each note:</code> run once per note; under <code>each chord:</code> once per chord.
      Fields: pitch, start, length (beats), velocity. <code>1/16n</code> is a sixteenth. Functions: rand, round, floor, ceil, abs, min, max, clamp, choose.
      Also: <code>if x: …</code>, <code>delete</code>, <code>arp up step 1/16n octaves 2</code>, <code>strum 0.05</code>. The full list is at the top of web/daw/script.js.</p>
  {/if}
</div>

<style>
  .script { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .h { margin: 0; font-size: var(--t-sm); font-weight: 600; color: var(--text-3); }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .lbl { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); font-size: var(--t-sm); }
  .lbl .field { width: 200px; max-width: 100%; height: 32px; padding: 0 var(--s2); }
  .param { display: grid; grid-template-columns: minmax(70px, 120px) 1fr 5ch; align-items: center; gap: var(--s3); font-size: var(--t-sm); color: var(--text-2); }
  .param output { font-variant-numeric: tabular-nums; text-align: right; color: var(--text); }
  .err { min-height: 1.2em; color: var(--bad, #e5484d); font-size: var(--t-sm); }
  .code { width: 100%; min-height: 220px; padding: var(--s3); resize: vertical; font-family: ui-monospace, Consolas, monospace; font-size: var(--t-sm); line-height: 1.5; white-space: pre; overflow: auto; }
  .doc { margin: 0; color: var(--text-3); font-size: var(--t-sm); }
  .doc code { color: var(--text-2); }
</style>
