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
  import { get, uFor } from "$lib/api";
  import { on } from "$lib/bus";
  import { href, replace } from "$lib/router.svelte";
  import { showMenu, contextMenu } from "$lib/menu.svelte";
  import { historyItems, showHistory, showBin, buriedOf } from "./histMenu";
  import { lift, overlay } from "$lib/glass/glass.svelte";
  import { springOpen } from "$lib/dragdrop.svelte";
  import LensLight from "$lib/glass/LensLight.svelte";
  import { shell, topBar } from "../../shell/state.svelte";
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
    document.title = "D^W · JR!TER";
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
    { id: "daw.new", group: "D^W", title: "New D^W project", sub: songId ? "starts empty, the old one is kept" : "a new empty project beside the others", icon: "plus", keywords: "empty fresh start blank", run: () => project.newProject() },
    ...(loose ? [{ id: "daw.projects", group: "D^W", title: "D^W projects", sub: "open, duplicate or delete a project", icon: "projects", keywords: "open list save projects rename", run: showProjects }] : []),
  ]);
  // Everything the transport and the view tabs do, typed instead of clicked (the palette is the front door).
  useCommands(() => [
    ...VIEWS.map((v, i) => ({ id: `daw.view.${v.value}`, group: "D^W", title: `Go to ${v.label}`, icon: v.icon, keywords: "view tab open switch", hint: matchMedia("(pointer: coarse)").matches ? undefined : `Alt+${i + 1}`, run: () => pickView(v.value) })),
    { id: "daw.play", group: "D^W", title: project.playing ? "Stop" : "Play", sub: project.mode === "song" ? "the Layout" : "the pattern", icon: project.playing ? "stop" : "play", hint: fine ? "Space" : undefined, keywords: "start pause transport", run: () => project.toggle() },
    ...(fine ? [{ id: "daw.rec", group: "D^W", title: project.recording ? "Stop recording" : "Record from the keyboard", icon: "record", keywords: "capture notes keys", run: toggleRec },
      { id: "daw.keys", group: "D^W", title: keysOn ? "Stop playing notes from the keyboard" : "Play notes from the keyboard", icon: "keyboard", keywords: "computer keyboard typing", run: toggleKeys }] : []),
    { id: "daw.loop", group: "D^W", title: project.looping ? "Turn the loop off" : "Turn the loop on", icon: "repeat", keywords: "repeat cycle", run: () => project.setLooping(!project.looping) },
    { id: "daw.mode", group: "D^W", title: project.mode === "song" ? "Play the pattern" : "Play the whole Layout", sub: "what Play plays", icon: project.mode === "song" ? "pattern" : "timeline", keywords: "pattern song mode", run: () => project.setMode(project.mode === "song" ? "pattern" : "song") },
    ...(share ? [] : [
      { id: "daw.render", group: "D^W", title: "Render", sub: "to the Inbox or a file, as the Render view is set", icon: "render", hint: fine ? "Ctrl+R" : undefined, keywords: "bounce export audio wav mixdown", run: () => project.bounce() },
      { id: "daw.chords", group: "D^W", title: "Chords", sub: "write a progression into the pattern", icon: "chords", keywords: "progression harmony", run: () => openChords(project) },
      { id: "daw.script", group: "D^W", title: "Script", sub: "make notes with a few lines of code", icon: "script", keywords: "code generate program", run: () => openScript(project) },
      { id: "daw.instrument", group: "D^W", title: "Instrument settings", sub: String(project.song.tracks[project.sel]?.name ?? ""), icon: "settings", keywords: "sound synth sampler edit", run: () => project.openInstrument(project.sel) },
    ]),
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
    const anchor = e.currentTarget as Element;
    showMenu([
      !share ? { label: "New project", sub: "the old one is kept", icon: "plus", run: () => project.newProject() } : null,
      loose ? { label: "Projects", sub: "open, duplicate or delete", icon: "projects", run: showProjects } : null,
      !share || loose ? { divider: true } : null,
      { label: loose ? "Import a project" : "Open a song file", sub: ".txt, .json or .mid", icon: "upload", run: () => fileInput?.click() },
      { label: "Save as .mid", icon: "download", run: () => project.saveMid() },
      { label: "Export .txt", sub: "the whole project, as plain text", icon: "doc", run: () => project.exportText() },
      songId && !share ? { divider: true } : null,
      songId && !share ? { label: "From the song", sub: "its arrangement as clips, each vocal take a track", icon: "songs", run: () => project.fromSong() } : null,
      { divider: true },
      // the project's past and what was thrown away (histMenu.ts): a second menu from the same place
      { label: "History", sub: "every step back, and forward", icon: "history", run: () => setTimeout(() => showHistory(project, anchor), 0) },
      { label: "Bin", sub: buriedOf(project).length ? `${buriedOf(project).length} deleted ${buriedOf(project).length === 1 ? "pattern" : "patterns"}` : "deleted patterns wait here", icon: "trash",
        run: () => setTimeout(() => showBin(project, anchor), 0) },
    ], { anchor });
  }
  // FL's keys for the whole project. Not while typing; the views keep their own keys.
  function onkey(e: KeyboardEvent) {
    // Alt+1..4: the views in their order (bare digits are piano keys when the keyboard plays)
    const n = e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey ? /^Digit([1-9])$/.exec(e.code) : null;
    if (n && VIEWS[+n[1] - 1]) { e.preventDefault(); pickView(VIEWS[+n[1] - 1].value); return; }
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
  function setKeys(on: boolean) {
    keysOn = on;
    try { localStorage.setItem("jriter-daw:keys", on ? "1" : "0"); } catch { /* storage off: it stays for this visit */ }
  }
  const toggleKeys = () => setKeys(!keysOn);
  // Rec in the transport: it needs the keyboard on, so it switches that on too.
  function toggleRec() {
    const on = !project.recording;
    if (on && !keysOn) setKeys(true);
    project.setRecording(on);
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
  // A narrow transport keeps play, where and what Play plays; tempo and loop go behind a "more" button.
  let tw = $state(999);
  const narrow = $derived(tw < 400);
  let tmore = $state(false);
  let tpopAt = $state({ right: 8, top: 0 });
  function outside(e: PointerEvent) { if (tmore && !(e.target as Element).closest?.(".tmore, .tpop")) tmore = false; }
  // The name and the project's buttons live in the app's top bar: between the menu and New on a phone,
  // beside the search box on a PC.
  $effect(() => {
    topBar.content = head;
    return () => { if (topBar.content === head) topBar.content = null; };
  });
  const facts = $derived(`${plural(project.tracks, "track")} · ${plural(project.bars, "bar")}${project.clips ? ` · ${plural(project.clips, "clip")} on the layout` : ""}`);
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && tmore) { tmore = false; return; } onkey(e); }} onkeydowncapture={space} onkeyupcapture={spaceUp}
               onpointerdown={outside} />

<!-- The name, undo and redo, More: in the app's top bar, between the menu and New on a phone and
     beside the search box on a PC. The project's own actions live in More. -->
{#snippet head()}
  <div class="dawhead" data-daw="mark">
    <span class="dawmark"><Mark kind="daw" size={22} label="D^W" /></span>
    {#if loose}
      <input class="projname" type="text" maxlength="80" bind:value={project.name} aria-label="Project name" data-tip="Rename this project" data-daw="name"
             onchange={() => project.renameTo(project.name)} onkeydown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    {:else if songId}<a class="dawname uplink" href={share ? href.guestSong(share, songId) : href.song(songId)} data-up data-tip="Open the song">{title || "Song"}</a>
  {:else}<span class="dawname">D^W</span>{/if}
    <div class="acts" role="group" aria-label="Project">
      <!-- a long press (or right click) on either opens the History list, as a browser's Back does -->
      <span class="histhold" use:contextMenu={() => historyItems(project)} data-hold>
        <button class="icon-btn" onclick={() => project.undo()} disabled={!project.canUndo} data-tip="Undo (Ctrl+Z), hold for history" aria-label="Undo" data-daw="undo"><Icon name="undo" size={18} /></button>
        <button class="icon-btn" onclick={() => project.redo()} disabled={!project.canRedo} data-tip="Redo (Ctrl+Y), hold for history" aria-label="Redo" data-daw="redo"><Icon name="redo" size={18} /></button>
      </span>
      <button class="icon-btn" onclick={more} data-tip="More: new, projects, open and save" aria-label="More" data-daw="more"><Icon name="more" size={18} /></button>
    </div>
  </div>
{/snippet}

<div class="page daw">
  <input bind:this={fileInput} type="file" accept=".mid,.midi,.json,.txt" hidden onchange={opened} data-daw="file" />

  <!-- The transport, one row: play, where, tempo, loop, then what Play plays (each part labelled). -->
  <section class="transport" class:narrow aria-label="Transport" bind:clientWidth={tw}>
    <!-- the playhead's bar:beat floats, tiny, just over Play: where you are sits on the thing that moves you -->
    <span class="playwrap">
      <output class="pos" aria-label="Song position, bar and beat" data-tip="Bar and beat" data-daw="pos">{barBeat(project.pos)}</output>
      <button class="play-btn accent" onclick={() => project.toggle()} data-daw="play"
              aria-label={project.playing ? "Stop" : "Play"} data-tip="{project.playing ? 'Stop' : 'Play'} (Space)">
        <Icon name={project.playing ? "stop" : "play"} size={18} />
      </button>
    </span>
    {#snippet tempoLoop()}
      <label class="bpm" data-tip="Tempo, beats a minute">
        <input class="field" type="number" min="20" max="300" step="1" inputmode="numeric" bind:value={bpmText}
               onchange={() => project.setBpm(Number(bpmText))} aria-label="Tempo" data-daw="bpm" />
        <span>bpm</span>
      </label>
      <button class="icon-btn" class:on={project.looping} aria-pressed={project.looping} onclick={() => project.setLooping(!project.looping)}
              data-tip="Loop" aria-label="Loop"><Icon name="repeat" size={18} /></button>
    {#if fine}
        <button class="icon-btn" class:on={keysOn} aria-pressed={keysOn} onclick={toggleKeys} data-daw="keys" aria-label="Play notes with the computer keyboard"
                data-tip="Play notes with the computer keyboard: the picked track, and the sound or instrument in an open window"><Icon name="keyboard" size={18} /></button>
      {/if}
    {/snippet}
    <!-- everything between Play and Pattern/Song is one tray of same-sized parts -->
    {#if fine || !narrow}
    <div class="tray ttray" role="group" aria-label="Recording, tempo and loop">
    {#if fine}
      <button class="icon-btn rec" class:on={project.recording} aria-pressed={project.recording} onclick={toggleRec} data-daw="recbtn"
              aria-label="Record" data-tip={project.recording ? "Stop recording" : "Record: play the computer keyboard (Z to M, Q to P) and the notes go into the pattern at the playhead"}>
        <Icon name="record" size={18} />
      </button>
    {/if}
    {#if !narrow}{@render tempoLoop()}{/if}
    </div>
    {/if}
    {#if !narrow}<span class="grow"></span>{/if}
    <Segmented size="sm" captions label="What Play plays" value={project.mode}
               options={[{ value: "pattern", label: "Pattern", icon: "pattern", title: "Play the pattern" }, { value: "song", label: "Song", icon: "timeline", title: "Play the layout" }]}
               tips={{ pattern: "Pattern: Play loops the pattern you are editing.", song: "Song: Play plays the whole Layout." }}
               onchange={(m) => project.setMode(m)} />
    {#if narrow}
      <span class="tmorewrap">
        <button class="tmore" class:on={tmore} aria-expanded={tmore} aria-label="Tempo and loop" data-tip="Tempo and loop" onclick={(e) => { const r = e.currentTarget.getBoundingClientRect(); tpopAt = { right: innerWidth - r.right, top: r.bottom + 6 }; tmore = !tmore; }}>
          <b class="num">{bpmText}</b><small>bpm</small>
        </button>
        {#if tmore}<div class="tpop glass-2" use:lift use:overlay style:right="{tpopAt.right}px" style:top="{tpopAt.top}px" role="group" aria-label="Tempo and loop"><LensLight />{@render tempoLoop()}</div>{/if}
      </span>
    {/if}
  </section>

  {#if fine && keysOn}<KeyPlay {project} />{/if}

  <nav class="views" aria-label="DAW views" use:springOpen={(v) => { if (isView(v) && v !== view) pickView(v); }}>
    <Segmented label="DAW views" value={view} options={VIEWS.map((v) => ({ ...v }))} onchange={pickView} stack={!wide} grow />
  </nav>

  <section class="card pane" aria-label={viewLabel} data-daw-view={view}>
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
  .rec.on { color: var(--bad); background: var(--bad-soft); }
  @media (prefers-reduced-motion: no-preference) { .rec.on { animation: recpulse 1.2s ease-in-out infinite; } }
  @keyframes recpulse { 50% { opacity: 0.55; } }
  /* :global, because on a phone the head renders inside the Shell's top bar */
  :global(.dawhead) { display: flex; align-items: center; gap: var(--s1); min-width: 0; height: 40px; flex: 1 1 0; }
  :global(.dawhead .dawmark) { display: inline-flex; flex: none; margin: 0 var(--s1); }
  :global(.dawhead .dawname) { font-size: var(--t-md); font-weight: 700; color: var(--text); flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  :global(.dawhead .projname) {
    flex: 1 1 auto; min-width: 0; height: 34px; padding: 0 var(--s2); border: 0; border-radius: var(--r-sm, 8px);
    background: transparent; color: var(--text); font: inherit; font-size: var(--t-md); font-weight: 700;
    text-overflow: ellipsis; transition: background var(--fast, .15s);
  }
  :global(.dawhead .projname:hover) { background: var(--hover); }
  :global(.dawhead .projname:focus) { outline: none; background: var(--hover); box-shadow: inset 0 -2px 0 var(--accent-line); }
  :global(.dawhead .acts) { display: flex; align-items: center; gap: 0; flex: none; }
  .histhold { display: contents; }
  /* in the top bar: one pane of glass like the buttons either side of it */
  :global(.pagetop .dawhead) { height: 40px; padding: 0 2px 0 var(--s1); }
  :global(.pagetop .dawhead .dawmark) { display: none; }
  /* the mark as far from the pill's left end as from its top and bottom: (40 - 22) / 2 */
  :global(.pagetop.pcbar .dawhead) { padding-left: 9px; }
  :global(.pagetop.pcbar .dawhead .dawmark) { display: inline-flex; margin: 0 var(--s1) 0 0; }
  :global(.pagetop .dawhead .acts .icon-btn) { width: 30px; height: 34px; }
  .transport { display: flex; align-items: center; gap: var(--s2) var(--s3); min-width: 0; }
  .transport .play-btn { width: 40px; height: 40px; flex: none; }
  /* the position: tiny text standing on top of Play, centred over it, taking no room in the row */
  .playwrap { position: relative; display: inline-flex; flex: none; }
  .playwrap .pos { position: absolute; bottom: calc(100% + 2px); left: 50%; translate: -50% 0; min-width: 0;
    font: 600 10px/1 var(--font); color: var(--text-2); white-space: nowrap; }
  /* in the tray: the tempo is a flat part of it, as tall as its buttons */
  .ttray .bpm .field { height: 36px; background: none; border-color: transparent; border-radius: var(--r-pill); }
  .ttray .bpm .field:focus-visible { background: var(--hover); }
  @media (hover: hover) {
    .ttray .bpm .field:hover { background: var(--hover); }
  }
  .pos { font-variant-numeric: tabular-nums; }
  .grow { flex: 1 1 auto; }
  .transport > :global(.seg) { flex: none; }
  .tmorewrap { position: relative; flex: none; }
  .tmore {
    display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px;
    height: 40px; min-width: 44px; padding: 0 var(--s1); border: 0; border-radius: var(--r-sm); background: transparent;
    color: var(--text-2); cursor: pointer;
  }
  /* the tempo button is the tempo: its number, "bpm" small under it; it opens tempo and loop */
  .tmore b { font: 600 var(--t-md)/1 var(--font); color: var(--text); }
  .transport.narrow { justify-content: space-between; }
  .tmore small { font-size: 10px; line-height: 1; color: var(--text-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tmore.on { background: var(--hover); color: var(--text); }
  @media (hover: hover) {
    .tmore:hover { background: var(--hover); color: var(--text); }
  }
  .tpop {
    position: fixed; z-index: 60; display: flex; align-items: center; gap: var(--s2);
    padding: var(--s2); border-radius: var(--r-lg);
    animation: tpop-in var(--fast, .15s) ease-out;
  }
  @keyframes tpop-in { from { opacity: 0; transform: translateY(-4px); } }
  @media (prefers-reduced-motion: reduce) { .tpop { animation: none; } }
  /* "bpm" sits beside the number, never inside the input's box (text over a control) */
  .bpm { display: inline-flex; align-items: center; gap: 2px; padding-right: var(--s2); color: var(--text-3); font-size: var(--t-xs, 11px); }
  .bpm .field { width: 52px; height: 32px; padding: 0 var(--s1) 0 var(--s2); text-align: right; font-variant-numeric: tabular-nums; }
  .bpm span { flex: none; pointer-events: none; }
  .views { min-width: 0; overflow-x: auto; }
  .pane { padding: var(--s4); min-height: 320px; display: flex; flex-direction: column; gap: var(--s3); }
  .pane .empty { flex: 1; }
  @media (max-width: 640px) {
    .pane { padding: var(--s3); }
    .transport { gap: 6px; }
    .transport > .icon-btn { width: 40px; height: 40px; }
  }
  /* A finger needs 40px; 16px text in the tempo box stops iOS zooming. */
  @media (pointer: coarse) {
    .bpm .field { height: 40px; font-size: 16px; width: 56px; }
  }
</style>
