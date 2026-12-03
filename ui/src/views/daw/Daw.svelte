<!-- The DAW, inside the app (#/daw, #/daw/ID for a library song's own project).

     Being moved over from daw.html one view at a time. What is here so far: the transport
     (play, tempo, where you are, pattern or song, loop), the view tabs, the Mixer, the
     Layout (Layout.svelte: clips, the loop range, the playhead), the Roll (Roll.svelte) and the
     Browser (Sampler.svelte: the sounds, and the sampler instrument beside them) and the
     Drumroll (Rack.svelte: the channel rack and patterns), the Chords (Chords.svelte) and the
     Script view (Script.svelte), on the same
     project and the same sound engine as daw.html. A view that hasn't moved yet says so
     and opens in daw.html, at that view. -->
<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import { get } from "$lib/api";
  import { on } from "$lib/bus";
  import { href, replace } from "$lib/router.svelte";
  import Mixer from "./Mixer.svelte";
  import Layout from "./Layout.svelte";
  import Roll from "./Roll.svelte";
  import Sampler from "./Sampler.svelte";
  import Rack from "./Rack.svelte";
  import Chords from "./Chords.svelte";
  import Script from "./Script.svelte";
  import { DawProject, VIEWS, isView, barBeat, type DawView } from "./project.svelte";

  let { params }: { params: Record<string, string> } = $props();

  const songId = $derived(params.id);
  // Shell keys this screen by id, so a different song is a fresh screen: one project each.
  const project = new DawProject(untrack(() => params.id));
  $effect(() => () => project.close());
  $effect(() => on("daw:toggle", () => project.toggle()));
  $effect(() => { project.onview = (v) => { if (isView(v)) pickView(v); }; return () => { project.onview = null; }; });

  // A wide window with a mouse opens on the playlist, a phone on the chords, as daw.html does.
  const wide = matchMedia("(min-width: 1100px) and (not (pointer: coarse))").matches;
  const view = $derived<DawView>(isView(params.v) ? params.v : wide ? "song" : "chords");
  const viewLabel = $derived(VIEWS.find((v) => v.value === view)?.label ?? "");
  function pickView(v: DawView) { replace(`${href.daw(songId)}?v=${v}`); }

  let title = $state("");
  $effect(() => {
    const id = songId;
    title = "";
    if (!id) return;
    get<{ song?: { title?: string } }>(`/api/songs/${id}`).then((j) => { if (songId === id) title = j.song?.title || ""; }).catch(() => {});
  });

  const classic = $derived(`/daw.html?${songId ? `song=${songId}&` : ""}view=${view}`);
  let bpmText = $state(String(project.bpm));
  $effect(() => { bpmText = String(project.bpm); });
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
</script>

<div class="page daw">
  <a class="btn ghost sm uplink" href={songId ? href.song(songId) : href.library()} data-up>
    <Icon name="chev-left" size={16} /> {songId ? title || "Song" : "Library"}
  </a>

  <section class="card transport" aria-label="Transport">
    <button class="play-btn accent" onclick={() => project.toggle()} data-daw="play"
            aria-label={project.playing ? "Stop" : "Play"} title="{project.playing ? 'Stop' : 'Play'} (Space)">
      <Icon name={project.playing ? "stop" : "play"} size={20} />
    </button>
    <output class="pos" aria-label="Song position, bar and beat" data-daw="pos">{barBeat(project.pos)}</output>
    <label class="bpm" title="Tempo, beats a minute">
      <input class="field" type="number" min="20" max="300" step="1" inputmode="numeric" bind:value={bpmText}
             onchange={() => project.setBpm(Number(bpmText))} aria-label="Tempo" data-daw="bpm" />
      <span>BPM</span>
    </label>
    <Segmented size="sm" label="What Play plays" value={project.mode}
               options={[{ value: "pattern", label: "Pattern", icon: "grid", title: "Play the pattern" }, { value: "song", label: "Song", icon: "timeline", title: "Play the layout" }]}
               onchange={(m) => project.setMode(m)} />
    <button class="icon-btn" class:on={project.looping} aria-pressed={project.looping} onclick={() => project.setLooping(!project.looping)}
            title="Loop" aria-label="Loop"><Icon name="repeat" size={18} /></button>
  </section>

  <nav class="views" aria-label="DAW views">
    <Segmented label="DAW views" value={view} options={VIEWS.map((v) => ({ ...v }))} onchange={pickView} stack={!wide} grow />
  </nav>

  <section class="card pane" aria-label={viewLabel} data-daw-view={view}>
    <p class="facts" data-daw="facts">{plural(project.tracks, "track")} · {plural(project.bars, "bar")} · {project.bpm} BPM{project.clips ? ` · ${plural(project.clips, "clip")} on the layout` : ""}</p>
    {#if view === "mixer"}
      <Mixer {project} />
    {:else if view === "song"}
      <Layout {project} onedit={pickView} />
    {:else if view === "roll"}
      <Roll {project} />
    {:else if view === "sampler"}
      <Sampler {project} onedit={pickView} />
    {:else if view === "rack"}
      <Rack {project} onedit={pickView} />
    {:else if view === "chords"}
      <Chords {project} />
    {:else if view === "script"}
      <Script {project} />
    {:else}
      <div class="empty">
        <Icon name={VIEWS.find((v) => v.value === view)?.icon ?? "piano"} size={28} />
        <h3>{viewLabel} is still in the classic DAW</h3>
        <p>It's moving into the app one view at a time. The project is the same in both, so what you do there shows here.</p>
        <a class="btn sm tint" href={classic}><Icon name="external" size={14} /> Open {viewLabel}</a>
      </div>
    {/if}
  </section>
</div>

<style>
  .daw { gap: var(--s4); }
  .uplink { align-self: flex-start; }
  .transport {
    display: flex; align-items: center; flex-wrap: wrap; gap: var(--s3) var(--s4);
    padding: var(--s3) var(--s4);
  }
  .pos {
    min-width: 4.5ch; font-variant-numeric: tabular-nums; font-size: var(--t-lg); font-weight: 600;
    color: var(--text);
  }
  .bpm { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); font-size: var(--t-sm); }
  .bpm .field { width: 72px; height: 32px; padding: 0 var(--s2); text-align: center; font-variant-numeric: tabular-nums; }
  .views { min-width: 0; overflow-x: auto; }
  .pane { padding: var(--s4); min-height: 320px; display: flex; flex-direction: column; gap: var(--s3); }
  .facts { color: var(--text-3); font-size: var(--t-sm); margin: 0; }
  .pane .empty { flex: 1; }
  @media (max-width: 600px) {
    .transport { gap: var(--s2) var(--s3); padding: var(--s2) var(--s3); }
  }
</style>
