<!-- The DAW, inside the app (#/daw, #/daw/ID for a library song's own project, and
     #/shared/SHARE/daw/ID for a friend working on the owner's song through that share).

     The transport (play, tempo, where you are, pattern or song, loop), the view tabs, the Mixer, the
     Layout (Layout.svelte: clips, the loop range, the playhead), the Roll (Roll.svelte) and the
     Render tab (Render.svelte: the project as audio), on the same
     project and sound engine (web/daw). The Roll holds the drum grid too (Rack.svelte, the switch at
     its top right) and, beside it, the icons that open the chord editor (Chords.svelte, chordSheet.ts)
     and the note scripts (Script.svelte, scriptSheet.ts) in the app's dialog; ?v=chords and ?v=script
     open the Roll with them, and a new empty project opens on the Roll with the Chords open.
     New (starts an empty project, keeping the old one), Undo and Redo (Ctrl+Z, Ctrl+Y), Bounce (Ctrl+R) and More (open and save .mid and .json,
     From the song) sit in the transport; the sounds, the song's bounces and the friends in it
     are in the app's sidebar (DawRail.svelte). On a desktop, the Keys switch beside the tempo plays the
     picked track from the computer keyboard (and the sound in an open Add or instrument window) and shows the key map (KeyPlay.svelte). -->
<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import Mark from "$ui/Mark.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import Switch from "$ui/Switch.svelte";
  import { get, uFor } from "$lib/api";
  import { on } from "$lib/bus";
  import { href, replace } from "$lib/router.svelte";
  import { showMenu } from "$lib/menu.svelte";
  import { useCommands } from "$lib/commands";
  import Mixer from "./Mixer.svelte";
  import Layout from "./Layout.svelte";
  import Roll from "./Roll.svelte";
  import Render from "./Render.svelte";
  import KeyPlay from "./KeyPlay.svelte";
  import SoundDialogs from "./SoundDialogs.svelte";
  import DragGhost from "./DragGhost.svelte";
  import { openScript, closeScript } from "./scriptSheet";
  import { openChords, closeChords } from "./chordSheet";
  import { openProjects, closeProjects } from "./projectsSheet";
  import { DawProject, VIEWS, isView, barBeat, dawNow, type DawView } from "./project.svelte";
  import { rollViewOf } from "../../../../web/daw/rackops.js";

  let { params }: { params: Record<string, string> } = $props();

  const songId = $derived(params.id);
  // A friend in the owner's song: it comes through the share, as the song page does.
  const share = $derived(params.id ? params.share : undefined);
  // Shell keys this screen by id and share, so a different song is a fresh screen: one project each.
  const project = new DawProject(untrack(() => params.id), untrack(() => params.share));
  $effect(() => () => project.close());
  $effect(() => () => closeScript(project));
  // The tab wears the DAW's mark and name while it is open, and JR!TER's again after.
  $effect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
    const was = document.title;
    if (icon) icon.href = "/img/daw-mark.svg";
    document.title = "DAW · JR!TER";
    return () => { if (icon) icon.href = "/img/jriter-mark.svg"; document.title = was; };
  });
  $effect(() => () => closeChords(project));
  $effect(() => () => closeProjects(project));
  // The app's sidebar shows this project's sounds, bounces and friends while it is open.
  $effect(() => { dawNow.project = project; return () => { if (dawNow.project === project) dawNow.project = null; }; });
  project.start(untrack(() => ({ version: params.version, from: params.from })));
  const loose = !params.id;
  const showProjects = () => openProjects(project, () => fileInput?.click());
  useCommands(() => share ? [] : [
    { id: "daw.new", group: "DAW", title: "New DAW project", sub: songId ? "starts empty, the old one is kept" : "a new empty project beside the others", icon: "plus", keywords: "empty fresh start blank", run: () => project.newProject() },
    ...(loose ? [{ id: "daw.projects", group: "DAW", title: "DAW projects", sub: "open, duplicate or delete a project", icon: "folder", keywords: "open list save projects rename", run: showProjects }] : []),
  ]);
  $effect(() => on("daw:toggle", () => project.toggle()));
  $effect(() => { project.onview = (v) => { if (isView(v)) pickView(v); }; return () => { project.onview = null; }; });

  // A wide window with a mouse opens on the playlist, a phone on the Roll; a new empty project
  // (as this browser has it when the screen opens) on the Roll with the Chords open.
  const wide = matchMedia("(min-width: 1100px) and (not (pointer: coarse))").matches;
  const fresh = untrack(() => !params.v && project.isEmpty());
  // The Drumroll tab is gone: an old ?v=rack link opens the Roll on the first drum channel.
  if (params.v === "rack") { const i = project.song.tracks.findIndex((t) => rollViewOf(t) === "drums"); if (i >= 0) project.sel = i; }
  const view = $derived<DawView>(params.v === "rack" || params.v === "script" || params.v === "chords" || params.v === "sampler" ? "roll" : isView(params.v) ? params.v : fresh || !wide ? "roll" : "song");
  const viewLabel = $derived(VIEWS.find((v) => v.value === view)?.label ?? "");
  function pickView(v: DawView) { replace(`${share && songId ? href.guestDaw(share, songId) : href.daw(songId)}?v=${v}`); }
  $effect(() => { project.view = view; });
  // The Script and Chords tabs are gone: an old ?v=script or ?v=chords link opens the Roll with that dialog over it.
  $effect(() => { if (params.v === "script") untrack(() => { openScript(project); pickView("roll"); }); });
  $effect(() => { if (params.v === "chords") untrack(() => { openChords(project); pickView("roll"); }); });
  // The Browser tab is gone (the sounds are in the sidebar): an old ?v=sampler link opens the Roll with the instrument dialog over it.
  $effect(() => { if (params.v === "sampler") untrack(() => { project.openInstrument(project.sel); pickView("roll"); }); });
  if (fresh) queueMicrotask(() => openChords(project));

  let fileInput: HTMLInputElement | undefined = $state();
  async function opened(e: Event) {
    const input = e.currentTarget as HTMLInputElement, f = input.files?.[0];
    input.value = "";
    if (f) project.openFile(f.name, new Uint8Array(await f.arrayBuffer()));
  }
  function more(e: MouseEvent) {
    showMenu([
      { label: loose ? "Import a project" : "Open a song file", sub: ".txt, .json or .mid", icon: "upload", run: () => fileInput?.click() },
      { label: "Save as .mid", icon: "download", run: () => project.saveMid() },
      { label: "Export .txt", sub: "the whole project, as plain text", icon: "doc", run: () => project.exportText() },
      songId && !share ? { divider: true } : null,
      songId && !share ? { label: "From the song", sub: "its arrangement as clips, each vocal take a track", icon: "songs", run: () => project.fromSong() } : null,
    ], { anchor: e.currentTarget as Element });
  }
  // FL's keys for the whole project. Not while typing; the views keep their own keys.
  function onkey(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if ((e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
    const k = e.key.toLowerCase();
    if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); project.redo(); }
    else if (k === "z") { e.preventDefault(); project.undo(); }
    else if (k === "r" && !e.shiftKey) { e.preventDefault(); project.bounce(); }
  }

  // Space always plays and pauses here, whatever has focus (a button, the Roll, a sheet or a menu);
  // only text entry keeps it. Capture phase, so nothing underneath presses or toggles first.
  const TEXTY = new Set(["", "text", "search", "password", "email", "url"]);
  function spaceKey(e: KeyboardEvent) {
    if (e.key !== " " || e.ctrlKey || e.metaKey || e.altKey) return false;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("textarea, [contenteditable]:not([contenteditable=false])")) return false;
    if (t instanceof HTMLInputElement && TEXTY.has(t.type)) return false;
    return true;
  }
  function space(e: KeyboardEvent) {
    if (!spaceKey(e)) return;
    e.preventDefault(); e.stopPropagation();
    if (e.target instanceof HTMLInputElement) e.target.blur();
    if (!e.repeat) project.toggle();
  }
  function spaceUp(e: KeyboardEvent) { if (spaceKey(e)) { e.preventDefault(); e.stopPropagation(); } }

  // The computer keyboard as a piano: desktop only, off until switched on, remembered.
  const fine = !matchMedia("(pointer: coarse)").matches;
  let keysOn = $state(localStorage.getItem("jriter-daw:keys") === "1");
  function toggleKeys() {
    keysOn = !keysOn;
    try { localStorage.setItem("jriter-daw:keys", keysOn ? "1" : "0"); } catch { /* storage off: it stays for this visit */ }
  }

  let title = $state("");
  $effect(() => {
    // Guest mode (api.ts) starts in App's onMount, after this effect: name the share here.
    const id = songId, sh = share;
    title = "";
    if (!id) return;
    get<{ song?: { title?: string } }>(uFor(sh, `/api/songs/${id}`)).then((j) => { if (songId === id) title = j.song?.title || ""; }).catch(() => {});
  });

  let bpmText = $state(String(project.bpm));
  $effect(() => { bpmText = String(project.bpm); });
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const facts = $derived(`${plural(project.tracks, "track")} · ${plural(project.bars, "bar")}${project.clips ? ` · ${plural(project.clips, "clip")} on the layout` : ""}`);
</script>

<svelte:window onkeydown={onkey} onkeydowncapture={space} onkeyupcapture={spaceUp} />

<div class="page daw">
  <header class="dawhead" data-daw="mark">
    <Mark kind="daw" size={28} label="JR!TER DAW" />
    {#if loose}
      <input class="field projname" type="text" maxlength="80" bind:value={project.name} aria-label="Project name" title="Rename this project" data-daw="name"
             onchange={() => project.renameTo(project.name)} onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      <button class="icon-btn" onclick={showProjects} title="Projects: open, duplicate or delete" aria-label="Projects" data-daw="projects"><Icon name="folder" size={18} /></button>
    {:else}<span class="dawname">DAW</span>{/if}
    <a class="btn ghost sm uplink" href={songId ? (share ? href.guestSong(share, songId) : href.song(songId)) : href.library()} data-up>
      <Icon name="chev-left" size={16} /> {songId ? title || "Song" : "Library"}
    </a>
  </header>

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
    {#if fine}
      <label class="keysw" title="Play notes with the computer keyboard: the picked track, and the sound or instrument in an open window" data-daw="keys">
        <Icon name="piano" size={16} />
        <Switch checked={keysOn} label="Play notes with the computer keyboard" onchange={toggleKeys} />
      </label>
    {/if}
    <button class="icon-btn" class:on={project.looping} aria-pressed={project.looping} onclick={() => project.setLooping(!project.looping)}
            title="Loop" aria-label="Loop"><Icon name="repeat" size={18} /></button>
    <span class="brk" aria-hidden="true"></span>
    <Segmented size="sm" compact label="What Play plays" value={project.mode}
               options={[{ value: "pattern", label: "Pattern", icon: "grid", title: "Play the pattern" }, { value: "song", label: "Song", icon: "timeline", title: "Play the layout" }]}
               onchange={(m) => project.setMode(m)} />
    <span class="grow"></span>
    <div class="acts tray" role="group" aria-label="Project">
      {#if !share}<button class="icon-btn" onclick={() => project.newProject()} title="New: start an empty project (the old one is kept)" aria-label="New project" data-daw="new"><Icon name="plus" size={18} /></button>{/if}
      <button class="icon-btn" onclick={() => project.undo()} disabled={!project.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" data-daw="undo"><Icon name="undo" size={18} /></button>
      <button class="icon-btn" onclick={() => project.redo()} disabled={!project.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" data-daw="redo"><Icon name="redo" size={18} /></button>
      <button class="icon-btn" onclick={() => project.bounce()} disabled={project.bouncing} title="Render to audio with the Render tab's settings (Ctrl+R)" aria-label="Render" data-daw="bounce"><Icon name="album" size={18} /></button>
      <button class="icon-btn" onclick={more} title="More: open and save files" aria-label="More" data-daw="more"><Icon name="more" size={18} /></button>
    </div>
    <input bind:this={fileInput} type="file" accept=".mid,.midi,.json,.txt" hidden onchange={opened} data-daw="file" />
  </section>

  {#if fine && keysOn}<KeyPlay {project} />{/if}

  <nav class="views" aria-label="DAW views">
    <Segmented label="DAW views" value={view} options={VIEWS.map((v) => ({ ...v }))} onchange={pickView} stack={!wide} grow />
  </nav>

  <section class="card pane" aria-label={viewLabel} data-daw-view={view}>
    <p class="facts" class:inroll={view === "roll"} data-daw="facts">{facts}</p>
    {#if view === "mixer"}
      <Mixer {project} />
    {:else if view === "song"}
      <Layout {project} onedit={pickView} />
    {:else if view === "roll"}
      <Roll {project} onedit={pickView} {facts} />
    {:else if view === "render"}
      <Render {project} />
    {/if}
  </section>
</div>

<SoundDialogs {project} />
<DragGhost />

<style>
  .daw { gap: var(--s4); }
  .dawhead { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); min-width: 0; }
  .dawname { font: 800 var(--t-lg)/1 var(--display); letter-spacing: 0.02em; color: var(--text); margin-right: var(--s2); }
  .uplink { flex: none; min-width: 0; max-width: 100%; overflow: hidden; }
  .projname { flex: 0 1 18ch; min-width: 8ch; font-weight: 700; }
  .transport {
    display: flex; align-items: center; flex-wrap: wrap; gap: var(--s3) var(--s4);
    padding: var(--s3) var(--s4);
  }
  .pos {
    min-width: 4.5ch; font-variant-numeric: tabular-nums; font-size: var(--t-lg); font-weight: 600;
    color: var(--text);
  }
  .grow { flex: 1 1 auto; }
  .brk { display: none; }
  .bpm { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); font-size: var(--t-sm); }
  .keysw { display: inline-flex; align-items: center; gap: var(--s2); color: var(--text-3); cursor: pointer; }
  .bpm .field { width: 72px; height: 32px; padding: 0 var(--s2); text-align: center; font-variant-numeric: tabular-nums; }
  .views { min-width: 0; overflow-x: auto; }
  .pane { padding: var(--s4); min-height: 320px; display: flex; flex-direction: column; gap: var(--s3); }
  .facts { color: var(--text-3); font-size: var(--t-sm); margin: 0; }
  .pane .empty { flex: 1; }
  @media (max-width: 640px) {
    .pane { padding: var(--s3); }
    .transport { gap: var(--s2) var(--s3); padding: var(--s2) var(--s3); }
    /* Two rows on a phone: play, where, tempo, loop; then what Play plays and the project tray. */
    .brk { display: block; flex-basis: 100%; height: 0; }
    .bpm span { display: none; }
    /* the view bar comes first in every pane; the facts line drops to the bottom (the Roll has its own) */
    .facts { order: 1; }
    .facts.inroll { display: none; }
    /* the spacer would take a gap of its own; a margin pushes the tray right without it */
    .grow { display: none; }
    .acts { margin-left: auto; }
  }
  /* A finger needs 40px: the tempo box grows on a touch screen (16px text stops iOS zooming). */
  @media (pointer: coarse) {
    .bpm .field { height: 40px; font-size: 16px; }
    /* 40px, not the usual 44: five of them and Pattern or Song still share a 375px row. */
    .acts .icon-btn { width: 40px; height: 40px; }
  }
</style>
