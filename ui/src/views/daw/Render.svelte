<!-- The Render tab in #/daw: turn the project into audio. What to render (the pattern, the song, or
     the song's loop range), the tail after the end, Normalize, Stems (one file per track), and where
     the result goes (the song as a new version / the Inbox, or only a download). The transport's
     Bounce button and Ctrl+R render with these same settings. After a render: its length, peak,
     a small waveform, and a way to hear it and keep the file. The engine is web/daw/bouncer.js. -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import Switch from "$ui/Switch.svelte";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  const r = $derived(project.render);
  const hasLoop = $derived.by(() => { void project.rev; return !!project.song.loop; });
  const whatOptions = $derived([
    { value: "pattern", label: "Pattern", icon: "grid", title: "Render the pattern" },
    { value: "song", label: "Song", icon: "timeline", title: "Render the whole layout" },
    ...(hasLoop ? [{ value: "loop", label: "Loop", icon: "repeat", title: "Render only the loop range of the layout" }] : []),
  ]);
  // A loop that was removed since the choice was made falls back to the song.
  const what = $derived(r.what === "loop" && !hasLoop ? "song" : r.what);
  $effect(() => { if (r.what !== what) project.setRender({ what }); });

  const whereOptions = $derived([
    { value: "keep", label: project.songId ? "Song" : "Inbox", icon: project.songId ? "songs" : "album", title: project.songId ? "Keep it as a new version of the song" : "Keep it in the Inbox, to give to a song later" },
    { value: "download", label: "File", icon: "download", title: "Only download the .wav" },
  ]);

  const db = (p: number) => (Number.isFinite(p) ? `${p.toFixed(1)} dB` : "silent");
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const last = $derived(project.last);

  // Hearing the last render.
  let audio: HTMLAudioElement | null = null, url = "";
  let playing = $state(false);
  function drop() { audio?.pause(); audio = null; playing = false; if (url) URL.revokeObjectURL(url); url = ""; }
  $effect(() => { void last; drop(); });
  onDestroy(drop);
  function hear() {
    if (!last) return;
    if (audio && playing) { audio.pause(); audio.currentTime = 0; playing = false; return; }
    if (!audio) {
      url = URL.createObjectURL(new Blob([last.bytes as BlobPart], { type: "audio/wav" }));
      audio = new Audio(url);
      audio.onended = () => { playing = false; };
    }
    project.stop();
    audio.play().then(() => { playing = true; }).catch(() => { playing = false; });
  }
  function save() {
    if (!last) return;
    const u = URL.createObjectURL(new Blob([last.bytes as BlobPart], { type: "audio/wav" }));
    const a = document.createElement("a");
    a.href = u; a.download = (project.name || "daw-render") + ".wav";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
  }
  function setTail(v: number) { if (Number.isFinite(v)) project.setRender({ tail: Math.max(0, Math.min(8, Math.round(v * 2) / 2)) }); }
</script>

<div class="render" data-daw="render">
  <div class="grid">
    <section class="opt full" aria-label="What to render">
      <h3>What</h3>
      <Segmented size="sm" label="What to render" value={what} options={whatOptions} grow
                 onchange={(v) => project.setRender({ what: v as "pattern" | "song" | "loop" })} />
    </section>
    <section class="opt full" aria-label="Where it goes">
      <h3>Where</h3>
      <Segmented size="sm" label="Where the render goes" value={r.where} options={whereOptions} grow
                 onchange={(v) => project.setRender({ where: v as "keep" | "download" })} />
    </section>
    <section class="opt" aria-label="Tail">
      <h3>Tail</h3>
      <div class="tail" title="Room after the end for reverb and delay">
        <button class="icon-btn" onclick={() => setTail(r.tail - 0.5)} disabled={r.tail <= 0} aria-label="Shorter tail" title="Shorter tail"><Icon name="minus" size={16} /></button>
        <output class="val" aria-label="Tail in seconds" data-daw="tail">{r.tail.toFixed(1)} s</output>
        <button class="icon-btn" onclick={() => setTail(r.tail + 0.5)} disabled={r.tail >= 8} aria-label="Longer tail" title="Longer tail"><Icon name="plus" size={16} /></button>
      </div>
    </section>
    <section class="opt" aria-label="Options">
      <h3>Options</h3>
      <label class="line"><Switch checked={r.normalize} label="Normalize" onchange={(c) => project.setRender({ normalize: c })} /><span>Normalize <small>peak to −1 dB</small></span></label>
      <label class="line"><Switch checked={r.stems} label="Stems" onchange={(c) => project.setRender({ stems: c })} /><span>Stems <small>one file per track</small></span></label>
    </section>
  </div>

  <div class="go">
    <button class="btn accent big" onclick={() => project.bounce()} disabled={project.bouncing} data-daw="render-go">
      <Icon name="wave" size={18} /> {project.bouncing ? "Rendering…" : r.stems ? "Render stems" : "Render"}
    </button>
    <span class="hint">Ctrl+R does the same.</span>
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
        <button class="icon-btn" class:on={playing} onclick={hear} aria-label={playing ? "Stop" : "Hear it"} title={playing ? "Stop" : "Hear the render"} data-daw="render-hear"><Icon name={playing ? "stop" : "play"} size={18} /></button>
        <button class="icon-btn" onclick={save} aria-label="Download" title="Download the .wav" data-daw="render-save"><Icon name="download" size={18} /></button>
      </div>
    </section>
  {/if}
</div>

<style>
  .render { display: flex; flex-direction: column; gap: var(--s4); min-width: 0; max-width: 760px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: var(--s4); }
  .full { grid-column: 1 / -1; }
  .opt { display: flex; flex-direction: column; gap: var(--s2); min-width: 0; }
  h3 { margin: 0; font-size: var(--t-xs); font-weight: 600; color: var(--text-2); }
  /* two choices don't need the card's width */
  .opt.full > :global(.seg) { width: min(100%, 340px); }
  .tail { display: flex; align-items: center; gap: var(--s2); }
  .val { min-width: 5ch; text-align: center; font-variant-numeric: tabular-nums; font-weight: 600; }
  .hint { margin: 0; font-size: var(--t-xs); color: var(--text-3); }
  @media (pointer: coarse) { .hint { display: none; } } /* no keyboard, no shortcut hint */
  .line { display: flex; align-items: center; gap: var(--s3); min-height: 40px; cursor: pointer; }
  .line span { display: flex; flex-direction: column; min-width: 0; }
  .line small { color: var(--text-3); font-size: var(--t-xs); }
  @media (hover: none) { .go .hint { display: none; } }
  .go { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
  .big { min-height: 44px; padding-inline: var(--s5); }
  .result { display: flex; flex-direction: column; gap: var(--s2); padding: var(--s3); }
  .wave { width: 100%; height: 72px; display: block; fill: var(--accent, currentColor); opacity: 0.85; }
  .meta { display: flex; align-items: center; gap: var(--s3); font-variant-numeric: tabular-nums; font-size: var(--t-sm); color: var(--text-2); }
  .grow { flex: 1; }
</style>
