<!-- The DAW's note scripts, in the app's dialog (scriptSheet.ts), opened from the Roll's More menu (an
     old #/daw?v=script link opens it too). The rules are web/daw/scriptops.js; running is one Undo.

     Few things in sight, like the Roll's bar: which script, Run, and one More (⋯) for New,
     Duplicate, Rename and Delete. Rename turns the picker into its name field in place. Under the
     bar: the script's sliders, then its code (Tab inserts two spaces), and how scripts work one
     click away. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Dropdown from "$ui/Dropdown.svelte";
  import Slider from "$ui/Slider.svelte";
  import { showMenu } from "$lib/menu.svelte";
  import { tick } from "svelte";
  import { paramsOf, newScript, copyScript, type DawScript } from "../../../../web/daw/scriptops.js";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  let at = $state(0);
  let message = $state("");
  let live = $state<string | null>(null); // the code as typed, before it is saved
  let naming = $state(false);
  let nameEl = $state<HTMLInputElement>();
  const list = () => project.song.scripts as DawScript[];

  const view = $derived.by(() => {
    void project.rev;
    const l = list();
    const i = Math.max(0, Math.min(at, l.length - 1));
    const s = l[i];
    const track = project.song.tracks[project.sel];
    return {
      i, s, track: track ? String(track.name) : "",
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
  const fresh = (k: number) => { at = k; live = null; message = ""; };

  async function rename() { naming = true; await tick(); nameEl?.focus(); nameEl?.select(); }
  function named(keep: boolean) {
    if (!naming) return;
    naming = false;
    const v = nameEl?.value.trim();
    if (keep && v && v !== view.s.name) project.change(() => { view.s.name = v.slice(0, 60); });
  }

  function more(e: MouseEvent) {
    showMenu([
      { label: "New script", icon: "plus", id: "newscript", run: () => project.change(() => fresh(newScript(list()))) },
      { label: "Duplicate", icon: "copy", run: () => project.change(() => fresh(copyScript(list(), view.i))) },
      { label: "Rename", icon: "edit", run: rename },
      { divider: true },
      { label: "Delete", icon: "trash", id: "delscript", danger: true, disabled: list().length < 2,
        run: () => project.removing("Script deleted.", () => { list().splice(view.i, 1); fresh(Math.max(0, Math.min(at, list().length - 1))); }) },
    ], { anchor: e.currentTarget as Element });
  }
</script>

<div class="script">
  {#if !view.s}
    <div class="capbar"><span class="cp"><button class="btn" data-daw="newscript" onclick={() => project.change(() => fresh(newScript(list())))}><Icon name="plus" size={14} /> New script</button></span></div>
  {:else}
    <div class="capbar" role="toolbar" aria-label="Script">
      <span class="cp pick">
        {#if naming}
          <input class="field" bind:this={nameEl} type="text" aria-label="Script name" data-daw="scriptname" value={view.s.name}
                 onkeydown={(e) => { if (e.key === "Enter") named(true); else if (e.key === "Escape") { e.stopPropagation(); named(false); } }} onblur={() => named(true)} />
        {:else}
          <Dropdown size="sm" label="Script" value={view.i} options={view.names} onchange={(k) => fresh(k)} />
        {/if}
        <span class="cap" aria-hidden="true">Script</span>
      </span>
      <!-- In the dialog (SheetHost focuses [autofocus] first), focus starts on Run: a field would raise a phone's keyboard. -->
      <span class="cp"><button class="play-btn accent" data-daw="runscript" {@attach (n) => n.setAttribute("autofocus", "")} onclick={run}
              aria-label={view.track ? `Run on ${view.track}` : "Run"} data-tip={view.track ? `Run it on ${view.track}; one Undo takes it back` : "Pick a track first"}><Icon name="play" size={16} /></button><span class="cap" aria-hidden="true">Run</span></span>
      <span class="room">{#if view.track}<span class="facts">on {view.track}</span>{/if}</span>
      <span class="cp"><button class="icon-btn" aria-haspopup="menu" aria-label="More for the script" data-daw="scriptmore" data-tip="New, duplicate, rename, delete" onclick={more}><Icon name="more" size={18} /></button><span class="cap" aria-hidden="true">More</span></span>
    </div>

    {#if view.params.length}
      <div class="params">
        {#each view.params as p (p.name)}
          <span class="pn">{p.name}</span>
          <Slider label={p.name} min={p.min} max={p.max} step={p.max - p.min > 20 ? 1 : 0.1} value={valueOf(p.name, p.value)}
                  oninput={(v) => slide(p.name, v)} onchange={(v) => { view.s.values[p.name] = v; project.change(() => {}); }} />
          <output>{valueOf(p.name, p.value)}</output>
        {/each}
      </div>
    {/if}
    <textarea class="code field" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Script code" data-daw="scriptcode"
              value={view.s.code} oninput={(e) => (live = e.currentTarget.value)} onchange={(e) => saveCode(e.currentTarget.value)} onkeydown={tab}></textarea>
    <div class="err" role="alert" data-daw="scripterr">{shown}</div>
    <details class="doc">
      <summary>How scripts work</summary>
      <p>Lines under <code>each note:</code> run once per note; under <code>each chord:</code> once per chord.
        Fields: pitch, start, length (beats), velocity. <code>1/16n</code> is a sixteenth. Functions: rand, round, floor, ceil, abs, min, max, clamp, choose.
        Also: <code>if x: …</code>, <code>delete</code>, <code>arp up step 1/16n octaves 2</code>, <code>strum 0.05</code>.
        <code>param amount = 25 [0..100]</code> makes a slider. The full list is at the top of web/daw/script.js.</p>
    </details>
  {/if}
</div>

<style>
  .script { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  /* the picker sized to its names, never stretched across the bar */
  .pick { flex: 0 1 auto; min-width: 96px; max-width: 240px; }
  .pick :global(.dropdown-field), .pick .field { width: 100%; min-width: 0; }
  .pick .field { padding: 0 var(--s3); }
  .params { display: grid; grid-template-columns: minmax(56px, max-content) 1fr 5ch; align-items: center; column-gap: var(--s3); row-gap: var(--s2); font-size: var(--t-sm); color: var(--text-2); }
  .params output { font-variant-numeric: tabular-nums; text-align: right; color: var(--text); }
  .err { min-height: 1.2em; margin-top: calc(var(--s2) * -1); color: var(--bad, #e5484d); font-size: var(--t-sm); }
  .err:empty { display: none; }
  .code { width: 100%; min-height: 220px; padding: var(--s3); resize: vertical; font-family: ui-monospace, Consolas, monospace; font-size: var(--t-sm); line-height: 1.5; white-space: pre; overflow: auto; }
  .doc { color: var(--text-3); font-size: var(--t-sm); }
  .doc summary { cursor: pointer; width: max-content; font-weight: 600; }
  .doc p { margin: var(--s2) 0 0; }
  .doc code { color: var(--text-2); }
</style>
