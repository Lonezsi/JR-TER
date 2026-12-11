<!-- The sampler instrument in #/daw: the sound of one track (the `track` prop; empty when it has none), its trim and cuts, how it plays.

     It opens in a dialog over the Roll (SoundDialogs.svelte, project.openInstrument).
     Everything edits the sample in place and goes through the
     project, so it is saved and reaches the sound engine. Drag the ends of the waveform to trim
     (a tap hears from there, a long press adds or takes away a cut; , and . move the start,
     with Shift the end, with Alt ten times as far). The four sliders and the drawn curve are the
     same envelope. A slider (or a drag) changes the sound as it plays and is kept on release. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import Slider from "$ui/Slider.svelte";
  import Switch from "$ui/Switch.svelte";
  import Dropdown from "$ui/Dropdown.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import SampleWave from "./SampleWave.svelte";
  import { showMenu } from "$lib/menu.svelte";
  import { instrumentMenu } from "./soundMenu";
  import { toast } from "$lib/toast.svelte";
  import { chop, sampleEnd, guessBpm, clipRate, ENV, type Sample } from "../../../../web/daw/sampler.js";
  import type { DawProject, DawView } from "./project.svelte";

  let { project, track: ti, onedit }: { project: DawProject; track: number; onedit: (view: DawView) => void } = $props();

  const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const noteName = (m: number) => NOTE[m % 12] + (Math.floor(m / 12) - 1);
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const sec = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
  const ENV_WORDS = { a: "Attack", d: "Decay", s: "Sustain", r: "Release" } as const;
  const KEYS = ["a", "d", "s", "r"] as const;
  const envWords = (k: "a" | "d" | "s" | "r", v: number) => (k === "s" ? `${Math.round(v * 100)}%` : sec(v));

  // The picked track's sample, as a fresh object after every change (the song is edited in place).
  const s = $derived.by(() => {
    const x = project.sampleOf(ti);
    return x ? { ...x, slices: [...x.slices], env: { ...(x.env || { a: 0, d: 0, s: 1, r: 0.01 }) } } : null;
  });
  const track = $derived.by(() => { void project.rev; return project.song.tracks[ti]; });
  const samplers = $derived.by(() => { void project.rev; return project.song.tracks.map((t, i) => ({ value: i, label: String(t.name), sampler: !!t.sample })).filter((t) => t.sampler); });
  const live = () => project.song.tracks[ti]?.sample as Sample | undefined;

  /** Edit the sample and keep it (a press, a key). */
  function edit(fn: (x: Sample) => void) { project.change(() => { const x = live(); if (x) fn(x); }); }
  /** Change it as a slider or drag moves (the sound follows); keep it on release with keep(). */
  function turn(fn: (x: Sample) => void) { const x = live(); if (x) { fn(x); project.rev++; } }
  function keep() { project.change(() => {}); }

  const css = (el: Element, name: string, fallback: string) => getComputedStyle(el).getPropertyValue(name).trim() || fallback;

  // ---- which part is open ---------------------------------------------------------------------
  type Tab = "trim" | "play" | "env";
  const TABS = [{ value: "trim" as Tab, label: "Trim" }, { value: "play" as Tab, label: "Play" }, { value: "env" as Tab, label: "Envelope" }];
  let tab = $state<Tab>((localStorage.getItem("jriter.daw.instTab") as Tab) || "trim");
  $effect(() => { if (!TABS.some((t) => t.value === tab)) tab = "trim"; localStorage.setItem("jriter.daw.instTab", tab); });
  function tabKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
    const n = ["1", "2", "3"].indexOf(e.key);
    if (n >= 0) tab = TABS[n].value;
  }

  // ---- the envelope, drawn: drag a point (the sliders are the same four numbers) -----------------
  let ev: HTMLCanvasElement | undefined = $state();
  let ew = $state(0), eh = $state(0);
  let envDrag: { id: number; k: (typeof KEYS)[number]; total: number } | null = null;
  const HOLD = 0.5, PAD = 6;
  function geom(total?: number) {
    const e = s!.env, own = e.a + e.d + HOLD + e.r, T = total ?? (own || 1);
    const X = (t: number) => PAD + (t / T) * (ew - PAD * 2), Y = (lv: number) => eh - PAD - lv * (eh - PAD * 2);
    return { e, T, X, Y, pts: { a: [X(e.a), Y(1)], d: [X(e.a + e.d), Y(e.s)], s: [X(e.a + e.d + HOLD), Y(e.s)], r: [X(own), Y(0)] } as Record<string, number[]> };
  }
  $effect(() => {
    const x = s, c = ev;
    if (!x || !c || ew < 2 || eh < 2) return;
    const d = devicePixelRatio || 1;
    c.width = Math.round(ew * d); c.height = Math.round(eh * d);
    const g = c.getContext("2d"); if (!g) return;
    g.setTransform(d, 0, 0, d, 0, 0);
    const acc = css(c, "--accent", "#FAA8B8"), { X, Y, pts } = geom(envDrag?.total);
    g.clearRect(0, 0, ew, eh);
    g.beginPath(); g.moveTo(X(0), Y(0));
    for (const k of KEYS) g.lineTo(pts[k][0], pts[k][1]);
    g.strokeStyle = acc; g.lineWidth = 2; g.lineJoin = "round"; g.stroke();
    g.lineTo(X(0), Y(0)); g.globalAlpha = 0.15; g.fillStyle = acc; g.fill(); g.globalAlpha = 1;
    g.fillStyle = acc;
    for (const k of KEYS) { g.beginPath(); g.arc(pts[k][0], pts[k][1], envDrag && envDrag.k === k ? 4.5 : 3, 0, Math.PI * 2); g.fill(); }
  });
  function envDown(e: PointerEvent) {
    if (!s || e.button > 0) return;
    const r = ev!.getBoundingClientRect(), g = geom(), px = e.clientX - r.left, py = e.clientY - r.top;
    let k: (typeof KEYS)[number] = "a", best = Infinity;
    for (const n of KEYS) { const dd = Math.hypot(g.pts[n][0] - px, g.pts[n][1] - py); if (dd < best) { best = dd; k = n; } }
    e.preventDefault();
    envDrag = { id: e.pointerId, k, total: g.T };
    try { ev!.setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
    envMove(e);
  }
  function envMove(e: PointerEvent) {
    if (!envDrag || e.pointerId !== envDrag.id || !s) return;
    const r = ev!.getBoundingClientRect(), T = envDrag.total, k = envDrag.k;
    const t = ((e.clientX - r.left - PAD) / (ew - PAD * 2)) * T, lv = clamp((eh - PAD - (e.clientY - r.top)) / (eh - PAD * 2), 0, 1);
    turn((x) => {
      const env = x.env!, set = (n: (typeof KEYS)[number], v: number) => { env[n] = Math.round(clamp(v, ENV[n][0], ENV[n][1]) * 1000) / 1000; };
      if (k === "a") set("a", t);
      else if (k === "d") { set("d", t - env.a); set("s", lv); }
      else if (k === "s") set("s", lv);
      else set("r", t - (env.a + env.d + HOLD));
    });
  }
  function envUp(e: PointerEvent) {
    if (!envDrag || e.pointerId !== envDrag.id) return;
    envDrag = null; keep();
  }

  // ---- the rest ----------------------------------------------------------------------------
  let resampling = $state(false);
  async function resample() { resampling = true; try { await project.resample(ti); } finally { resampling = false; } }
  function guess() {
    const x = live(); if (!x) return;
    const g = guessBpm(x);
    if (!g) return void toast("Trim it to whole bars first.");
    edit((y) => { y.bpm = g; });
  }
  function place() { project.paintWith = `t${ti}`; onedit("song"); }
  const sign = (n: number) => (n > 0 ? "+" : "") + n;
</script>

<svelte:window onkeydown={tabKey} />

<section class="inst" aria-label="Sampler instrument" data-daw="instrument">
  {#if !s}
    <div class="wavebox empty" data-daw="inst-empty">
      <span class="hint"><Icon name="wave" size={22} /> No sound yet</span>
    </div>
    <div class="line" role="group" aria-label="Give it a sound">
      <button class="btn sm tint" onclick={(e) => showMenu(instrumentMenu(project, ti, () => { project.editing = null; }), { anchor: e.currentTarget as Element })} aria-haspopup="menu" data-daw="inst-pick"><Icon name="plus" size={14} /> Pick a sound</button>
      <button class="btn sm" onclick={() => { project.swapTo = ti; project.sel = ti; project.editing = null; toast("Tap a sound in the Browser (the sidebar) to put it on this track."); }} data-daw="inst-browser"><Icon name="sidebar" size={14} /> From the Browser</button>
      {#if samplers.length}<Dropdown size="sm" label="Sampler instruments in this song" value={ti} options={samplers} placeholder="Other samplers" onchange={(v) => project.openInstrument(v)} />{/if}
    </div>
    <p class="doc">Pick a sound, or hold one in the sidebar and drop it on this track's instrument chip. It becomes an instrument you can play, chop and shape here.</p>
  {:else}
    <header class="top">
      <span class="sname">{s.name}</span>
      <span class="gap"></span>
      {#if samplers.length > 1}<Dropdown size="sm" label="Sampler instruments in this song" value={ti} options={samplers} onchange={(v) => project.openInstrument(v)} />{/if}
      <button class="icon-btn sm" onclick={() => project.audition(ti, s.start, sampleEnd(s as Sample))} title="Hear the whole sound" aria-label="Hear the sound" data-daw="inst-hear"><Icon name="play" size={16} /></button>
    </header>

    <SampleWave sample={s as Sample} load={(src) => project.tp.bufferOf(src)} {turn} {keep} {edit} hear={(a, b) => project.audition(ti, a, b)} />

    <Segmented options={TABS} bind:value={tab} label="Part of the sampler" grow size="sm" />

    <div class="panel" data-daw="inst-{tab}">
      {#if tab === "trim"}
        <div class="line" role="group" aria-label="Cuts">
          {#each [4, 8, 16] as n (n)}<button class="btn sm" onclick={() => edit((x) => chop(x, n))} title="Cut into {n} equal pieces" data-daw="chop{n}">Chop {n}</button>{/each}
          <button class="btn sm" disabled={!s.slices.length} onclick={() => edit((x) => chop(x, 1))} title="Remove every cut">Clear cuts</button>
        </div>
        <div class="line" role="group" aria-label="Keys and tempo">
          <label class="num">Root
            <input class="field" type="number" min="0" max="127" step="1" value={s.root} aria-label="Root key"
                   onchange={(e) => edit((x) => { x.root = clamp(Math.round(+e.currentTarget.value) || 60, 0, 127); })} />
            <output>{noteName(s.root)}</output></label>
          <label class="num">Tempo
            <input class="field" type="number" min="0" max="400" step="0.01" value={s.bpm || ""} placeholder="off" aria-label="Tempo of the sound in BPM"
                   onchange={(e) => { const v = +e.currentTarget.value; edit((x) => { x.bpm = v >= 20 && v <= 400 ? Math.round(v * 100) / 100 : 0; }); }} /></label>
          <button class="btn sm" onclick={guess} title="Guess the tempo from the trim, as whole bars" aria-label="Guess the tempo">Guess</button>
        </div>
        <label class="sw" title="Keep the pitch when audio clips stretch to the song tempo. Off: like tape">
          <Switch checked={s.warp !== "pitch"} disabled={!s.bpm} label="Keep pitch" onchange={() => edit((x) => { x.warp = x.warp === "pitch" ? "time" : "pitch"; })} /> Keep pitch</label>
      {:else if tab === "play"}
        <label class="sw" title="Every note plays the whole sound, however short">
          <Switch checked={s.oneshot} label="One-shot" onchange={() => edit((x) => { x.oneshot = !x.oneshot; if (x.oneshot) x.loop = false; })} /> One-shot</label>
        <label class="sw" title="A held note loops the sound until you let go">
          <Switch checked={s.loop} disabled={s.oneshot} label="Loop" onchange={() => edit((x) => { x.loop = !x.loop; })} /> Loop</label>
        <label class="sw" title="A new note stops the one still sounding">
          <Switch checked={s.cut} label="Cut itself" onchange={() => edit((x) => { x.cut = !x.cut; })} /> Cut itself</label>
        <div class="knob"><span>Pitch</span>
          <Slider value={s.pitch} min={-24} max={24} step={1} reset={0} label="Pitch in semitones" oninput={(v) => turn((x) => { x.pitch = v; })} onchange={keep} />
          <output>{sign(s.pitch)} st</output></div>
        <div class="knob"><span>Stretch</span>
          <Slider value={s.stretch} min={0.25} max={4} step={0.05} reset={1} label="Stretch, keeping the pitch" oninput={(v) => turn((x) => { x.stretch = v; })} onchange={() => { keep(); project.prepare(ti); }} />
          <output>{s.stretch.toFixed(2)}x</output></div>
        <button class="btn sm" disabled={resampling} onclick={resample} title="Render the sound as you have set it into a new one-shot, and play that" aria-label="Resample">{resampling ? "Resampling…" : "Resample"}</button>
      {:else}
        <div class="adsrbox" bind:clientWidth={ew} bind:clientHeight={eh}>
          <canvas class="adsr" bind:this={ev} title="Drag the points to shape the envelope" aria-hidden="true"
                  onpointerdown={envDown} onpointermove={envMove} onpointerup={envUp} onpointercancel={envUp}></canvas>
        </div>
        {#each KEYS as k (k)}
          <div class="knob"><span>{ENV_WORDS[k]}</span>
            <Slider value={s.env[k]} min={ENV[k][0]} max={ENV[k][1]} step={0.005} reset={ENV[k][2]} label={ENV_WORDS[k]} oninput={(v) => turn((x) => { x.env![k] = v; })} onchange={keep} />
            <output>{envWords(k, s.env[k])}</output></div>
        {/each}
      {/if}
    </div>

    <p class="doc">{s.oneshot ? "One-shot: every hit plays the whole sound." : s.slices.length ? `Chopped in ${s.slices.length + 1}: ${noteName(s.root)} plays piece 1, ${noteName(s.root + 1)} piece 2.` : `Every key plays it, ${noteName(s.root)} at its own speed.`}{s.bpm ? ` Audio clips play it at ${project.bpm} BPM (x${clipRate(s as Sample, project.bpm).toFixed(2)}).` : ""}</p>

    <footer class="foot">
      <button class="btn sm tint" onclick={place} title="Put it on the Layout as an audio clip" aria-label="Place on the layout" data-daw="place"><Icon name="timeline" size={14} /> Place on the Layout</button>
    </footer>
  {/if}
</section>

<style>
  .inst { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .wavebox.empty { display: grid; place-items: center; height: clamp(96px, 22vh, 150px); border: 1px dashed var(--line-2); border-radius: var(--r-md); background: var(--well); }
  .hint { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); font-size: var(--t-sm); }
  .top { display: flex; align-items: center; gap: var(--s2); min-width: 0; }
  .sname { color: var(--text-3); font-size: var(--t-sm); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gap { flex: 1; }
  .panel { display: flex; flex-direction: column; gap: var(--s3); min-height: 11rem; min-width: 0; }
  .line { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s2) var(--s3); }
  .num { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); font-size: var(--t-sm); }
  .num .field { width: 72px; height: 30px; padding: 0 var(--s2); text-align: center; font-variant-numeric: tabular-nums; }
  .num output { min-width: 3ch; color: var(--text-2); }
  .sw { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-2); font-size: var(--t-sm); cursor: pointer; }
  .panel > .btn { align-self: flex-start; }
  .knob { display: grid; grid-template-columns: 5.5rem 1fr 4.5rem; align-items: center; gap: var(--s2); font-size: var(--t-sm); color: var(--text-2); }
  .knob output { text-align: right; color: var(--text); font-variant-numeric: tabular-nums; }
  .adsrbox { position: relative; height: clamp(88px, 18vh, 130px); border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--well); }
  .adsr { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: pointer; }
  .doc { margin: 0; color: var(--text-3); font-size: var(--t-sm); }
  .foot { display: flex; }
  @media (pointer: coarse) {
    .btn.sm, .num .field { min-height: 40px; }
    .num .field { width: 84px; }
    .line { gap: var(--s3); }
    .sw { min-height: 40px; }
  }
</style>
