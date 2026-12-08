<!-- The JR!TER synth's editor in #/daw: every setting of the picked jsynth track as a knob (a slider),
     in the instrument dialog, where Instrument.svelte shows a sampler.

     The settings are the track's `synth` (web/daw/jsynth.js says what each one is and its range) and
     the list of them is jsynth.js's PARAMS, so a new setting there shows up here by itself. A slider
     changes the sound as it moves (the song is edited in place and the next note reads it) and is
     kept on release; a pick or a switch is kept at once. The preset menu swaps the whole sound for
     one of the six starting ones, and Undo (the toast, or Ctrl+Z) brings the old one back. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Slider from "$ui/Slider.svelte";
  import Switch from "$ui/Switch.svelte";
  import Dropdown from "$ui/Dropdown.svelte";
  import { PARAMS, PRESETS, JSYNTH_DEFAULT, cleanJsynth, getAt, setAt, type Param } from "../../../../web/daw/jsynth.js";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  const track = $derived.by(() => { void project.rev; return project.song.tracks[project.sel]; });
  // The picked track's settings as a fresh object after every change (the song is edited in place).
  const s = $derived.by(() => { void project.rev; return cleanJsynth(project.song.tracks[project.sel]?.synth); });
  const synths = $derived.by(() => { void project.rev; return project.song.tracks.map((t, i) => ({ value: i, label: String(t.name), j: t.instrument === "jsynth" })).filter((t) => t.j); });
  const presets = PRESETS.map((p) => ({ value: p.name, label: p.name }));

  // The cards: oscillators one each, then the other groups as jsynth.js lists them.
  interface Card { title: string; params: { p: Param; label: string }[] }
  const cards: Card[] = [];
  for (const p of PARAMS) {
    const osc = p.path.match(/^osc\.(\d)\./);
    const title = osc ? `Oscillator ${+osc[1] + 1}` : p.group;
    let c = cards.find((x) => x.title === title);
    if (!c) cards.push((c = { title, params: [] }));
    c.params.push({ p, label: osc ? p.label.replace(/^Osc \d /, "") : p.label });
  }

  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const live = () => { const t = project.song.tracks[project.sel]; if (t) t.synth = cleanJsynth(t.synth); return t?.synth; };
  /** Move a slider: the sound follows, nothing is kept yet. */
  function turn(path: string, v: number) { const x = live(); if (x) { setAt(x, path, v); project.rev++; } }
  function keep() { project.change(() => {}); }
  /** A pick or a switch: kept at once. */
  function set(path: string, v: unknown) { project.change(() => { const x = live(); if (x) setAt(x, path, v); }); }

  // Log knobs (cutoff, LFO rate) move by ratio: the slider holds a place from 0 to 1.
  const toPos = (p: Param, v: number) => (p.log ? Math.log(v / p.min!) / Math.log(p.max! / p.min!) : v);
  const fromPos = (p: Param, x: number) => {
    const v = p.log ? p.min! * Math.pow(p.max! / p.min!, x) : x;
    const st = p.step || 0.01;
    return clamp(Math.round(v / st) * st, p.min!, p.max!);
  };
  function show(p: Param, v: number) {
    if (p.scale) return `${Math.round(v * p.scale)}%`;
    if (p.unit === "Hz") return v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${v < 100 ? v.toFixed(1) : Math.round(v)} Hz`;
    if (p.unit === "s") return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`;
    if (p.unit === "cents") return `${v > 0 ? "+" : ""}${Math.round(v)} ct`;
    if (p.path.endsWith(".oct")) return `${v > 0 ? "+" : ""}${v}`;
    return `${Math.round(v * 10) / 10}${p.unit ? " " + p.unit : ""}`;
  }
  const num = (path: string) => getAt(s, path) as number;
  const hear = () => { if (track) project.preview(track, { pitch: 60, velocity: 100 }); };
</script>

<section class="js" aria-label="JR!TER synth" data-daw="jsynth">
  <header class="top">
    <span class="kind">JR!TER synth</span>
    <b class="tname">{track?.name}</b>
    <span class="gap"></span>
    {#if synths.length > 1}<span class="dd"><Dropdown size="sm" label="JR!TER synth tracks in this song" value={project.sel} options={synths} onchange={(v) => (project.sel = v)} /></span>{/if}
    <span class="dd"><Dropdown size="sm" label="Load a preset" value="" options={presets} placeholder="Load a preset" onchange={(v) => project.setSound(project.sel, { kind: "jsynth", preset: v })} /></span>
    <button class="icon-btn sm" onclick={hear} title="Hear a middle C" aria-label="Hear the synth" data-daw="jsynth-hear"><Icon name="play" size={16} /></button>
  </header>

  <div class="grid">
    {#each cards as c (c.title)}
      <div class="sec" data-card={c.title}>
        <span class="title">{c.title}</span>
        {#each c.params as { p, label } (p.path)}
          {#if p.kind === "num"}
            {@const v = num(p.path)}
            <div class="knob" data-param={p.path}><span>{label}</span>
              <Slider value={toPos(p, v)} min={p.log ? 0 : p.min} max={p.log ? 1 : p.max} step={p.log ? 0.001 : p.step}
                      reset={toPos(p, getAt(JSYNTH_DEFAULT, p.path) as number)} label={p.label} oninput={(x) => turn(p.path, fromPos(p, x))} onchange={keep} />
              <output>{show(p, v)}</output></div>
          {:else if p.kind === "pick"}
            <div class="knob pick" data-param={p.path}><span>{label}</span>
              <Dropdown size="sm" label={p.label} value={getAt(s, p.path) as string} options={(p.options || []).map((o) => ({ value: o, label: o }))} onchange={(x) => set(p.path, x)} />
              <span></span></div>
          {:else}
            <label class="sw" data-param={p.path} title="One voice at a time, a new note cuts the old one. Off: chords">
              <Switch checked={getAt(s, p.path) === true} label={p.label} onchange={() => set(p.path, getAt(s, p.path) !== true)} /> {label}</label>
          {/if}
        {/each}
      </div>
    {/each}
  </div>
  <p class="doc">Every knob is saved in the song file as plain text (web/daw/jsynth.js explains each one). Double click a knob to put it back.</p>
</section>

<style>
  .js { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .top { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
  .kind { color: var(--accent-text); font-size: var(--t-xs); text-transform: uppercase; letter-spacing: 0.06em; }
  .tname { font-size: var(--t-md); }
  .gap { flex: 1; }
  .dd { flex: none; width: 10rem; max-width: 100%; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: var(--s4); }
  .sec { display: flex; flex-direction: column; gap: var(--s2); align-items: stretch; min-width: 0; }
  .title { color: var(--text-3); font-size: var(--t-xs); text-transform: uppercase; letter-spacing: 0.06em; }
  .knob { display: grid; grid-template-columns: 88px minmax(0, 1fr) 64px; align-items: center; gap: var(--s2); font-size: var(--t-sm); color: var(--text-2); }
  .knob > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .knob output { text-align: right; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sw { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-2); font-size: var(--t-sm); cursor: pointer; }
  .doc { margin: 0; color: var(--text-3); font-size: var(--t-sm); }
</style>
