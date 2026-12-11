<!-- The Render tab in #/daw: turn the project into audio. What to render (the pattern, the song, or
     the song's loop range), the tail after the end, Normalize, Stems (one file per track), and where
     the result goes (the song as a new version / the Inbox, or only a download). The transport's
     Bounce button and Ctrl+R render with these same settings. After a render: its length, peak,
     a small waveform, and a way to hear it and keep the file. The engine is web/daw/bouncer.js. -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import { showMenu } from "$lib/menu.svelte";
  import type { DawProject, RenderResult } from "./project.svelte";

  let { project }: { project: DawProject } = $props();
  const fine = !matchMedia("(pointer: coarse)").matches;

  const r = $derived(project.render);
  const hasLoop = $derived.by(() => { void project.rev; return !!project.song.loop; });
  const whatOptions = $derived([
    { value: "pattern", label: "Pattern", icon: "pattern", title: "Render the pattern" },
    { value: "song", label: "Song", icon: "timeline", title: "Render the whole layout" },
    ...(hasLoop ? [{ value: "loop", label: "Loop", icon: "repeat", title: "Render only the loop range of the layout" }] : []),
  ]);
  // A loop that was removed since the choice was made falls back to the song.
  const what = $derived(r.what === "loop" && !hasLoop ? "song" : r.what);
  $effect(() => { if (r.what !== what) project.setRender({ what }); });

  const whereOptions = $derived([
    { value: "keep", label: project.songId ? "Song" : "Inbox", icon: project.songId ? "songs" : "inbox", title: project.songId ? "Keep it as a new version of the song" : "Keep it in the Inbox, to give to a song later" },
    { value: "download", label: "File", icon: "download", title: "Only download the .wav" },
  ]);

  const db = (p: number) => (Number.isFinite(p) ? `${p.toFixed(1)} dB` : "silent");
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const renders = $derived(project.renders);
  const last = $derived(renders[0] ?? null);
  const WHAT: Record<string, string> = { pattern: "Pattern", song: "Song", loop: "Loop" };
  const when = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  // Hearing a render: one plays at a time, so going from one to the next is A/B.
  let audio: HTMLAudioElement | null = null, url = "";
  let playing = $state<number | null>(null); // the `at` of the one playing
  function drop() { audio?.pause(); audio = null; playing = null; if (url) URL.revokeObjectURL(url); url = ""; }
  onDestroy(drop);
  function hear(x: RenderResult) {
    const same = playing === x.at;
    drop();
    if (same) return;
    url = URL.createObjectURL(new Blob([x.bytes as BlobPart], { type: "audio/wav" }));
    audio = new Audio(url);
    audio.onended = () => { playing = null; };
    project.stop();
    audio.play().then(() => { playing = x.at; }).catch(() => { playing = null; });
  }
  function save(x: RenderResult) {
    const u = URL.createObjectURL(new Blob([x.bytes as BlobPart], { type: "audio/wav" }));
    const a = document.createElement("a");
    a.href = u; a.download = (project.name || "daw-render") + ".wav";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
  }
  // Narrow (a phone): What, Where and Tail fold into the shared one-button capsules (controls.css .foldcap),
  // so the settings stay one row, and Render becomes the full-width action under them.
  let w = $state(0);
  const narrow = $derived(w > 0 && w < (matchMedia("(pointer: coarse)").matches ? 570 : 520));
  const pickFrom = <T extends string>(head: string, opts: { value: string; label: string; icon: string; title: string }[], cur: string, set: (v: T) => void) =>
    (e: MouseEvent) => showMenu([{ group: head }, ...opts.map((o) => ({ label: o.label, sub: o.title, icon: o.icon, checked: o.value === cur, run: () => set(o.value as T) }))], { anchor: e.currentTarget as HTMLElement });
  const TAILS = [0, 0.5, 1, 2, 3, 4, 6, 8];
  function tailMenu(e: MouseEvent) {
    showMenu([{ group: "Tail: room after the end" }, ...TAILS.map((t) => ({ label: `${t} s`, checked: r.tail === t, run: () => setTail(t) }))], { anchor: e.currentTarget as HTMLElement });
  }
  function setTail(v: number) { if (Number.isFinite(v)) project.setRender({ tail: Math.max(0, Math.min(8, Math.round(v * 2) / 2)) }); }
</script>

<div class="render" class:narrow data-daw="render" bind:clientWidth={w}>
  <!-- One captioned bar, like the Roll's and the Layout's: what, where, the tail and the two options,
       then Render at the end. Each choice is the thing itself (a switch, a stepper, a toggle), not a form. -->
  <div class="capbar" role="toolbar" aria-label="Render settings">
    {#if narrow}
      {@const wo = whatOptions.find((o) => o.value === what) ?? whatOptions[0]}
      {@const wh = whereOptions.find((o) => o.value === r.where) ?? whereOptions[0]}
      <span class="cp"><button class="foldcap" aria-haspopup="menu" aria-label="What to render: {wo.label}" data-daw="render-what"
          onclick={pickFrom("What to render", whatOptions, what, (v: "pattern" | "song" | "loop") => project.setRender({ what: v }))}>
          <span class="knob"><Icon name={wo.icon} size={14} /></span><Icon name="chev-down" size={10} /></button><span class="cap" aria-hidden="true">{wo.label}</span></span>
      <span class="cp"><button class="foldcap" aria-haspopup="menu" aria-label="Where it goes: {wh.label}" data-daw="render-where"
          onclick={pickFrom("Where it goes", whereOptions, r.where, (v: "keep" | "download") => project.setRender({ where: v }))}>
          <span class="knob"><Icon name={wh.icon} size={14} /></span><Icon name="chev-down" size={10} /></button><span class="cap" aria-hidden="true">{wh.label}</span></span>
      <span class="cp"><button class="foldcap" aria-haspopup="menu" aria-label="Tail: {r.tail} seconds" data-daw="tail" onclick={tailMenu}>
          <span class="knob num">{r.tail}s</span><Icon name="chev-down" size={10} /></button><span class="cap" aria-hidden="true">Tail</span></span>
    {:else}
    <span class="tool"><Segmented size="sm" captions label="What to render" value={what} options={whatOptions}
               onchange={(v) => project.setRender({ what: v as "pattern" | "song" | "loop" })} /></span>
    <span class="tool"><Segmented size="sm" captions label="Where the render goes" value={r.where} options={whereOptions}
               onchange={(v) => project.setRender({ where: v as "keep" | "download" })} /></span>
    <span class="cp"><span class="tray tail" role="group" aria-label="Tail" data-tip="Room after the end for reverb and delay">
        <button class="icon-btn" onclick={() => setTail(r.tail - 0.5)} disabled={r.tail <= 0} aria-label="Shorter tail"><Icon name="minus" size={14} /></button>
        <output class="val" aria-label="Tail in seconds" data-daw="tail">{r.tail.toFixed(1)} s</output>
        <button class="icon-btn" onclick={() => setTail(r.tail + 0.5)} disabled={r.tail >= 8} aria-label="Longer tail"><Icon name="plus" size={14} /></button>
      </span><span class="cap" aria-hidden="true">Tail</span></span>
    {/if}
    <span class="cp"><button class="icon-btn" class:on={r.normalize} aria-pressed={r.normalize} aria-label="Normalize" data-tip="Normalize: the loudest point at −1 dB"
            onclick={() => project.setRender({ normalize: !r.normalize })}><Icon name="normalize" size={18} /></button><span class="cap" aria-hidden="true">Normalize</span></span>
    <span class="cp"><button class="icon-btn" class:on={r.stems} aria-pressed={r.stems} aria-label="Stems" data-tip="Stems: one file per track"
            onclick={() => project.setRender({ stems: !r.stems })}><Icon name="split" size={18} /></button><span class="cap" aria-hidden="true">Stems</span></span>
    {#if !narrow}<span class="room"></span>{/if}
    <span class="cp go"><button class="btn accent" onclick={() => project.bounce()} disabled={project.bouncing} data-daw="render-go" data-tip={fine ? "Render (Ctrl+R)" : undefined}>
        <Icon name="render" size={16} /> {project.bouncing ? "Rendering…" : r.stems ? "Render stems" : "Render"}
      </button></span>
  </div>

  {#if last}
    <section class="result card" aria-label="The last render" data-daw="render-result">
      <svg class="wave" viewBox="0 0 160 40" preserveAspectRatio="none" role="img" aria-label="Waveform of the render">
        {#each last.wave as p, i (i)}<rect x={i} y={20 - Math.max(0.5, p * 19)} width="0.7" height={Math.max(1, p * 38)} />{/each}
      </svg>
      <div class="meta">
        <span title="Length">{clock(last.secs)}</span>
        <span title="Loudest point">{db(last.peak)}</span>
        <span class="grow"></span>
        <button class="icon-btn" class:on={playing === last.at} onclick={() => hear(last)} aria-label={playing === last.at ? "Stop" : "Hear it"} title={playing === last.at ? "Stop" : "Hear the render"} data-daw="render-hear"><Icon name={playing === last.at ? "stop" : "play"} size={18} /></button>
        <button class="icon-btn" onclick={() => save(last)} aria-label="Download" title="Download the .wav" data-daw="render-save"><Icon name="download" size={18} /></button>
      </div>
      {#if renders.length > 1}
        <!-- the ones before, this visit only: hear one, then the newest, to compare two mixes -->
        <ul class="before" aria-label="Earlier renders" data-daw="render-before">
          {#each renders.slice(1) as x (x.at)}
            <li>
              <svg class="mini" viewBox="0 0 160 40" preserveAspectRatio="none" aria-hidden="true">
                {#each x.wave as p, i (i)}<rect x={i} y={20 - Math.max(0.5, p * 19)} width="0.7" height={Math.max(1, p * 38)} />{/each}
              </svg>
              <span class="what">{WHAT[x.what] ?? "Render"} · {when(x.at)}</span>
              <span class="num">{clock(x.secs)} · {db(x.peak)}</span>
              <button class="icon-btn sm" class:on={playing === x.at} onclick={() => hear(x)} aria-label={playing === x.at ? "Stop" : `Hear the ${when(x.at)} render`} title={playing === x.at ? "Stop" : "Hear it"}><Icon name={playing === x.at ? "stop" : "play"} size={14} /></button>
              <button class="icon-btn sm" onclick={() => save(x)} aria-label={`Download the ${when(x.at)} render`} title="Download the .wav"><Icon name="download" size={14} /></button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {:else}
    <!-- before the first render, the place it will land: a flat line and what will show there -->
    <section class="result card none" aria-label="No render yet">
      <div class="flat" aria-hidden="true"></div>
      <p>Your render lands here: its waveform, length and loudest point, to hear or download.</p>
    </section>
  {/if}
</div>

<style>
  .render { display: flex; flex-direction: column; gap: var(--s4); min-width: 0; }
  .tool { flex: none; }
  /* narrow: one row of settings spread evenly, then Render across the card */
  .narrow .capbar { justify-content: space-between; column-gap: var(--s1); }
  .narrow .go { flex: 1 0 100%; }
  .narrow .go > :global(.btn) { width: 100%; justify-content: center; }
  .knob.num { font: 600 10px/1 var(--font); font-variant-numeric: tabular-nums; }
  .tail { height: var(--ctl); }
  .tail .icon-btn { width: 32px; height: 32px; }
  .val { min-width: 5ch; text-align: center; font-variant-numeric: tabular-nums; font-weight: 600; font-size: var(--t-sm); }
  .before { list-style: none; margin: 0; padding: var(--s2) 0 0; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: var(--s1); }
  .before li { display: flex; align-items: center; gap: var(--s2); min-width: 0; font-size: var(--t-xs); color: var(--text-2); }
  .before .mini { width: 56px; height: 18px; flex: none; fill: var(--text-3); }
  .before .what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .before .num { font-variant-numeric: tabular-nums; color: var(--text-3); white-space: nowrap; }
  .result { display: flex; flex-direction: column; gap: var(--s2); padding: var(--s3); }
  .wave { width: 100%; height: 72px; display: block; fill: var(--accent, currentColor); opacity: 0.85; }
  .meta { display: flex; align-items: center; gap: var(--s3); font-variant-numeric: tabular-nums; font-size: var(--t-sm); color: var(--text-2); }
  .grow { flex: 1; }
  .none { align-items: center; justify-content: center; min-height: 132px; }
  .none .flat { width: 100%; height: 1px; background: var(--line-2); }
  .none p { margin: 0; font-size: var(--t-sm); color: var(--text-3); text-align: center; }
</style>
