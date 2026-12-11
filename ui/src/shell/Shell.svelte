<!-- The shell: the ground, the sidebar, the bar across the top, whichever screen is open,
     and the player. Everything floats: each pane is glass sitting a gap off the edges and
     off its neighbours, and the screen scrolls underneath the top bar and the player.

     On a phone the sidebar is a drawer and its places move to a tab bar at the bottom,
     under the player, where a thumb already is. -->
<script lang="ts">
  import type { Component } from "svelte";
  import { tick, untrack } from "svelte";
  import { fade, fly } from "svelte/transition";
  import { cubicOut } from "svelte/easing";

  import Ground from "./Ground.svelte";
  import Sidebar from "./Sidebar.svelte";
  import EdgeDrawer from "./EdgeDrawer.svelte";
  import PlayerBar from "./PlayerBar.svelte";
  import NowPlaying from "./NowPlaying.svelte";
  import Palette from "./Palette.svelte";
  import KeysSheet from "./KeysSheet.svelte";
  import DesktopFrame from "./DesktopFrame.svelte";
  import { desktop } from "$lib/desktop.svelte";
  import { openFolders, checkNow, renderFlp, pluginsOfProject, vstRender, openLog, setLogon, openSetup, copySamples } from "$lib/desktopActions";
  import SheetHost from "$ui/SheetHost.svelte";
  import MenuHost from "$ui/MenuHost.svelte";
  import Toasts from "$ui/Toasts.svelte";
  import TooltipHost from "$ui/TooltipHost.svelte";
  import Icon from "$ui/Icon.svelte";

  // ---- the sidebar's width: wider than it was by default, dragged at its right edge, kept per browser ----
  const RAIL_KEY = "jriter.rail.width", RAIL_MIN = 220, RAIL_MAX = 520, RAIL_DEFAULT = 288;
  let railW = $state<number | null>((() => { try { const v = Number(localStorage.getItem(RAIL_KEY)); return v >= RAIL_MIN && v <= RAIL_MAX ? v : null; } catch { return null; } })());
  function setRailW(v: number | null) {
    railW = v == null ? null : Math.round(Math.max(RAIL_MIN, Math.min(RAIL_MAX, v)));
    try { if (railW == null) localStorage.removeItem(RAIL_KEY); else localStorage.setItem(RAIL_KEY, String(railW)); } catch { /* storage off: it lasts until reload */ }
  }
  $effect(() => {
    const root = document.documentElement;
    if (railW == null) root.style.removeProperty("--rail-w"); else root.style.setProperty("--rail-w", `min(${railW}px, max(${RAIL_MIN}px, 100vw - 640px))`); /* the page keeps 640px: a wide sidebar on a small window gives way */
  });
  function gripDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement, x0 = e.clientX, w0 = railW ?? (el.parentElement?.getBoundingClientRect().width || RAIL_DEFAULT);
    el.setPointerCapture(e.pointerId);
    document.documentElement.classList.add("rail-resizing");
    const move = (m: PointerEvent) => setRailW(w0 + m.clientX - x0);
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); document.documentElement.classList.remove("rail-resizing"); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  }

  import Library from "../views/Library.svelte";
  import Song from "../views/Song.svelte";
  import Album from "../views/Album.svelte";
  import Playlist from "../views/Playlist.svelte";
  import Inbox from "../views/Inbox.svelte";
  import Settings from "../views/Settings.svelte";
  import Share from "../views/Share.svelte";
  import Join from "../views/Join.svelte";
  import Listen from "../views/Listen.svelte";
  import Orarend from "../views/Orarend.svelte";
  import OwnServer from "../views/OwnServer.svelte";
  import Grave from "../views/Grave.svelte";
  import Daw from "../views/daw/Daw.svelte";

  import { app, has, ownsTheMachine } from "$lib/app.svelte";
  import { router, go, href, type View } from "$lib/router.svelte";
  import { arriving } from "$lib/look.svelte";
  import { on, emit } from "$lib/bus";
  import { layerPop } from "$lib/back.svelte";
  import { get } from "$lib/api";
  import { sheet, sheets, anySheetOpen } from "$lib/dialog.svelte";
  import { menu, showMenu } from "$lib/menu.svelte";
  import { addCommands } from "$lib/commands";
  import { newSong, newAlbum, newPlaylist, updateNow } from "$lib/actions";
  import { toast } from "$lib/toast.svelte";
  import {
    player, toggle, swap, next, previous, seekTo, seek, now, toggleMute, cycleRepeat, REPEAT_SAYS, stopAndClear,
  } from "$lib/player.svelte";
  import { pane, glass } from "$lib/glass/glass.svelte";
  import { shell, topBar, watchNarrow, toggleRail, openPalette, refreshWaiting, refreshMessages, refreshAlbums, refreshSongs, refreshPlaylists } from "./state.svelte";

  const VIEWS: Partial<Record<View, Component<{ params: Record<string, string> }>>> = {
    library: Library, song: Song, album: Album, playlist: Playlist, inbox: Inbox,
    settings: Settings, share: Share, join: Join, listen: Listen, orarend: Orarend, own: OwnServer, grave: Grave, daw: Daw,
  };
  // Screens that want the whole width and nothing beside them.
  const ROOMY: View[] = ["orarend", "join", "listen"];

  const route = $derived(router.route);
  const Screen = $derived(VIEWS[route.view]);
  // The same screen with a different tab or filter is the same screen: it must not be
  // torn down and rebuilt, or every keystroke in a search box would blink the list.
  const key = $derived(`${route.view}:${route.params.id || route.params.token || ""}:${route.params.share || ""}`);
  const roomy = $derived(ROOMY.includes(route.view));
  const railShown = $derived(!shell.narrow && !shell.railShut && !roomy);

  // ── scroll: top on arrival, where you were on the way back ─────────────────
  let scroller = $state<HTMLElement>();
  const places = new Map<string, number>();
  let viaHistory = false;
  let lastKey = "";
  let lastHash = "";

  $effect(() => {
    // A layer closing on Back (lib/back) is not navigation.
    const onpop = () => { if (!layerPop()) viaHistory = true; };
    window.addEventListener("popstate", onpop);
    return () => window.removeEventListener("popstate", onpop);
  });

  $effect.pre(() => {
    // Before the DOM changes: remember where the screen being left had got to.
    void key;
    if (scroller && lastHash) places.set(lastHash, scroller.scrollTop);
  });

  $effect(() => {
    const view = route.view;
    const hash = route.hash;
    const arrivingKey = key;
    arriving(view);
    if (shell.narrow) shell.drawer = false;
    if (arrivingKey === lastKey) { lastHash = hash; return; }
    lastKey = arrivingKey;
    lastHash = hash;
    const back = viaHistory;
    viaHistory = false;
    const target = back ? places.get(hash) || 0 : 0;
    tick().then(() => {
      if (!scroller) return;
      scroller.scrollTop = target;
      if (!target) return;
      // The screen fills in as its fetches land, so the place somebody was at may not
      // exist yet. Keep trying for a moment, and stop the instant they scroll themselves.
      let tries = 0;
      let mine = true;
      const stop = () => { mine = false; };
      scroller.addEventListener("wheel", stop, { once: true, passive: true });
      scroller.addEventListener("touchstart", stop, { once: true, passive: true });
      const again = () => {
        if (!mine || !scroller || lastKey !== arrivingKey) return;
        if (Math.abs(scroller.scrollTop - target) > 2) scroller.scrollTop = target;
        if (++tries < 90 && scroller.scrollHeight - scroller.clientHeight < target) requestAnimationFrame(again);
      };
      requestAnimationFrame(again);
    });
  });

  // ── what the sidebar shows ────────────────────────────────────────────────
  $effect(() => {
    refreshWaiting(); refreshMessages(); refreshAlbums(); refreshPlaylists(); refreshSongs();
    const stops = [
      on("renders:changed", refreshWaiting),
      on("songs:changed", refreshMessages),
      on("albums:changed", refreshAlbums),
      on("playlists:changed", refreshPlaylists),
      on("songs:changed", () => { refreshAlbums(); refreshSongs(); }),
      on("versions:changed", refreshSongs),
    ];
    // The desktop agent adds to the inbox by itself, so look again whenever the tab
    // comes back to the front rather than only when this page changed something.
    const onshow = () => { if (!document.hidden) { refreshWaiting(); refreshMessages(); } };
    document.addEventListener("visibilitychange", onshow);
    return () => { stops.forEach((stop) => stop()); document.removeEventListener("visibilitychange", onshow); };
  });

  $effect(() => watchNarrow());

  // The desktop window: greet on the very first open, and pick up new one-shots on later ones.
  let greeted = false;
  $effect(() => {
    const st = desktop.on ? desktop.state : null;
    if (!st || greeted) return;
    greeted = true;
    if (!st.welcomed) openSetup(true);
    else if (st.setup.samples_mode === "copy" && st.setup.samples_dir) copySamples(true);
  });

  // A quiet check on startup. Nothing interrupts: it puts a small "Update ready" in the
  // top bar and says nothing otherwise. Only for the owner, the one person the server
  // lets press it.
  $effect(() => {
    if (!has("updater") || app.settings.auto_update === false || !ownsTheMachine()) return;
    const timer = setTimeout(async () => {
      try {
        const info = await get("/api/update/check");
        // Only when it can actually be applied: a checkout with local changes can't pull,
        // and a banner for an update that will refuse is just noise on every start.
        if (info.update_available && info.can_update) { shell.updateReady = true; shell.updateNote = info.message || ""; }
      } catch { /* offline is not worth a toast on every start */ }
    }, 2500);
    return () => clearTimeout(timer);
  });

  let updating = $state(false);
  async function update() {
    if (updating) return;
    updating = true;
    const result = await updateNow();
    updating = false;
    if (result === "current") shell.updateReady = false;
  }

  function showKeys() {
    if (anySheetOpen()) return;
    shell.keys = true;
  }
  $effect(() => {
    if (!shell.keys) return;
    // untrack: opening the sheet reads the sheet stack, and tracking that looped the effect.
    untrack(() => sheet({ title: "Keyboard", sub: "Anywhere that is not a text field.", confirm: "", cancel: "Close", wide: true, body: KeysSheet }))
      .then(() => { shell.keys = false; });
  });

  const newDaw = () => (route.view === "daw" ? emit("daw:new") : go(href.daw() + "?from=new"));
  function newMenu(e: MouseEvent) {
    showMenu([
      { label: "New song", icon: "songs", hint: "N", run: newSong },
      has("albums") ? { label: "New album", icon: "album", run: newAlbum } : null,
      has("playlists") ? { label: "New playlist", icon: "playlist", run: newPlaylist } : null,
      // a new DAW project: in place on the DAW (the old one is kept), or the DAW opened on a new one
      { label: "New DAW project", icon: "wave", run: newDaw },
      has("renders") ? { divider: true } : null,
      has("renders") ? { label: "Upload renders…", icon: "upload", run: () => go(href.inbox() + "?upload=1") } : null,
    ], { anchor: e.currentTarget as Element });
  }

  // ── commands the palette always has ───────────────────────────────────────
  $effect(() => addCommands(() => {
    const out = [
      { id: "go.library", group: "Go to", title: "Library", icon: "library", hint: "G L", run: () => go(href.library()) },
      has("albums") ? { id: "go.albums", group: "Go to", title: "Albums", icon: "album", run: () => go(href.library("albums")) } : null,
      has("playlists") ? { id: "go.playlists", group: "Go to", title: "Playlists", icon: "playlist", run: () => go(href.library("playlists")) } : null,
      has("renders") || has("sync") ? { id: "go.inbox", group: "Go to", title: "Inbox", sub: shell.waiting ? `${shell.waiting} waiting` : undefined, icon: "inbox", hint: "G I", keywords: "renders bounces waiting", run: () => go(href.inbox()) } : null,
      has("sync") && ownsTheMachine() ? { id: "go.sources", group: "Go to", title: "Watched folders", icon: "folder", keywords: "sync sources folders", run: () => go(href.inbox("sources")) } : null,
      has("sharing") ? { id: "go.shared", group: "Go to", title: "Shared with me", icon: "share", run: () => go(href.library("shared")) } : null,
      has("grave") ? { id: "go.grave", group: "Go to", title: "Bin", sub: "what you deleted, kept for a while", icon: "trash", keywords: "grave trash bin deleted restore undo", run: () => go(href.grave()) } : null,
      { id: "go.settings", group: "Go to", title: "Settings", icon: "settings", hint: "G S", keywords: "preferences account appearance", run: () => go(href.settings()) },
      has("orarend") ? { id: "go.orarend", group: "Go to", title: "Órarend", sub: "the timetable", icon: "calendar", keywords: "timetable week classes", run: () => go("/orarend") } : null,
      player.song && player.song.kind !== "render" ? { id: "go.playing", group: "Go to", title: "The song that is playing", sub: player.song.title, icon: "songs", hint: "G P", run: () => go(href.song(player.song!.id)) } : null,

      { id: "new.song", group: "Create", title: "New song", icon: "plus", hint: "N", run: newSong },
      has("albums") ? { id: "new.album", group: "Create", title: "New album", icon: "plus", run: newAlbum } : null,
      has("playlists") ? { id: "new.playlist", group: "Create", title: "New playlist", icon: "plus", run: newPlaylist } : null,
      route.view === "daw" ? null : { id: "new.daw", group: "Create", title: "New DAW project", icon: "wave", keywords: "midi daw bounce sequencer beat open", run: newDaw },
      has("renders") ? { id: "new.upload", group: "Create", title: "Upload renders", icon: "upload", keywords: "bounce audio file add", run: () => go(href.inbox() + "?upload=1") } : null,

      player.song ? { id: "p.toggle", group: "Player", title: player.playing ? "Pause" : "Play", icon: player.playing ? "pause" : "play", hint: "Space", run: toggle } : null,
      player.song ? { id: "p.next", group: "Player", title: "Next", icon: "next", hint: "Shift →", run: () => next() } : null,
      player.song ? { id: "p.prev", group: "Player", title: "Previous", icon: "prev", hint: "Shift ←", run: () => previous() } : null,
      player.song ? { id: "p.swap", group: "Player", title: "Swap A and B", icon: "compare", hint: "X", run: swap } : null,
      player.song ? { id: "p.queue", group: "Player", title: "Show the queue", icon: "queue", hint: "Q", run: () => { shell.nowPlaying = true; } } : null,
      { id: "p.repeat", group: "Player", title: "Change repeat", sub: REPEAT_SAYS[player.repeat].toLowerCase(), icon: "repeat", hint: "R", run: () => { toast(REPEAT_SAYS[cycleRepeat()] + "."); } },
      player.song ? { id: "p.clear", group: "Player", title: "Stop and clear the player", icon: "close", run: stopAndClear } : null,

      ...(desktop.on ? [
        { id: "pc.folders", group: "This PC", title: "Watched folders", icon: "folder", keywords: "sync sources", run: openFolders },
        { id: "pc.check", group: "This PC", title: "Check the folders now", icon: "refresh", keywords: "scan watch", run: checkNow },
        { id: "pc.render", group: "This PC", title: "Render an .flp", icon: "flp", keywords: "fl studio project bounce", run: renderFlp },
        { id: "pc.plugins", group: "This PC", title: "Plugins of a project", icon: "plug", keywords: "vst fl studio missing", run: pluginsOfProject },
        { id: "pc.vst", group: "This PC", title: "VST render", icon: "piano", keywords: "plugin midi play", run: vstRender },
        { id: "pc.setup", group: "This PC", title: "This PC settings", icon: "settings", keywords: "welcome fl studio projects one-shots samples folders", run: () => openSetup() },
        { id: "pc.samples", group: "This PC", title: "Copy new one-shots from this PC", icon: "plus", keywords: "samples sounds packs", run: () => copySamples() },
        { id: "pc.log", group: "This PC", title: "Open the log", icon: "log", keywords: "watch.log", run: openLog },
        { id: "pc.logon", group: "This PC", title: desktop.state?.logon ? "Stop starting at logon" : "Start at logon", icon: "power", keywords: "autostart boot", run: () => setLogon(!desktop.state?.logon) },
      ] : []),
      { id: "app.sidebar", group: "App", title: shell.railShut ? "Show the sidebar" : "Hide the sidebar", icon: "sidebar", hint: "[", run: toggleRail },
      { id: "app.keys", group: "App", title: "Keyboard shortcuts", icon: "command", hint: "?", run: showKeys },
      shell.updateReady ? { id: "app.update", group: "App", title: "Update now", sub: shell.updateNote, icon: "download", run: update } : null,
      { id: "app.foyer", group: "App", title: "Back to Foyer", sub: "the front door of this server", icon: "door", run: () => { location.assign("/foyer"); } },
    ];
    return out.filter(Boolean) as NonNullable<(typeof out)[number]>[];
  }));

  // ── the keyboard ──────────────────────────────────────────────────────────
  let chord = 0;      // when G was pressed, for the two key "go to" shortcuts

  /** The rows j and k move through: the items of any list on the page ([data-rows]). */
  const rowsHere = () => [...document.querySelectorAll<HTMLElement>("#scroller [data-rows] > *")]
    .filter((r) => r.offsetParent !== null);
  const currentRow = () => rowsHere().find((r) => r.contains(document.activeElement)) ?? null;
  function stepRow(by: number) {
    const rows = rowsHere();
    if (!rows.length) return;
    const at = rows.findIndex((r) => r.contains(document.activeElement));
    const next = rows[at < 0 ? (by > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + by))];
    const into = next.matches("a, button, [tabindex]") ? next : next.querySelector<HTMLElement>("a, button, [tabindex]:not([tabindex='-1'])");
    const el = into ?? next;
    if (!into) el.tabIndex = -1;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function onkey(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const typing = !!target.closest?.("input, textarea, select, [contenteditable]");

    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (shell.palette) shell.palette = false; else openPalette();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    // A key does one thing, and the thing nearest the hand wins. With a dialog, a menu
    // or the palette open, the page behind is not listening.
    if (menu.open || anySheetOpen() || shell.palette) return;
    if (e.defaultPrevented) return;

    const k = e.key;
    if (k === "/") { e.preventDefault(); openPalette(); return; }
    if (k === "?") { e.preventDefault(); showKeys(); return; }

    if (chord && performance.now() - chord < 900) {
      chord = 0;
      const to = ({ l: href.library(), i: href.inbox(), s: href.settings(),
                    p: player.song && player.song.kind !== "render" ? href.song(player.song.id) : "" } as Record<string, string>)[k.toLowerCase()];
      if (to) { e.preventDefault(); go(to); return; }
    }
    if (chord && k === "g") { chord = 0; e.preventDefault(); scroller?.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (k === "g") { chord = performance.now(); return; }
    // Vim-style, so the keyboard alone gets everywhere: j and k move down and up a list,
    // l (or Enter) opens the row you're on, h goes back, gg to the top, G to the bottom.
    if (k === "G") { e.preventDefault(); scroller?.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" }); return; }
    if (k === "j" || k === "k") { e.preventDefault(); stepRow(k === "j" ? 1 : -1); return; }
    if (k === "l") { const row = currentRow(); if (row) { e.preventDefault(); (row.matches("a, button") ? row : row.querySelector<HTMLElement>("a, button"))?.click(); } return; }
    // h goes up a level where the page says what that is (its ‹ link), else back.
    if (k === "h") { e.preventDefault(); const up = document.querySelector<HTMLAnchorElement>("#scroller [data-up]"); if (up) up.click(); else history.back(); return; }

    // Space on something that has its own answer for Space belongs to that thing.
    const pressable = !!target.closest?.("button, a, [role=button], [role=slider], [role=option], [role=radio], [role=switch], [tabindex]:not([tabindex='-1'])");
    if (k === " ") {
      if (pressable) return;
      e.preventDefault();
      if (route.view === "daw") emit("daw:toggle"); else toggle();
      return;
    }
    if (k === "x" || k === "X") { e.preventDefault(); swap(); return; }
    if (k === "m" || k === "M") { e.preventDefault(); toggleMute(); return; }
    if (k === "q" || k === "Q") { if (player.song) { e.preventDefault(); shell.nowPlaying = !shell.nowPlaying; } return; }
    if (k === "r" || k === "R") { e.preventDefault(); toast(REPEAT_SAYS[cycleRepeat()] + "."); return; }
    if (k === "n" || k === "N") { e.preventDefault(); newSong(); return; }
    if (k === "[") { e.preventDefault(); toggleRail(); return; }

    if (k === "ArrowRight" && e.shiftKey) { e.preventDefault(); next(); return; }
    if (k === "ArrowLeft" && e.shiftKey) { e.preventDefault(); previous(); return; }
    // Plain arrows and digits move through the song, unless focus is somewhere that
    // uses them itself: a row in a list, a slider, a tab.
    if (pressable || !player.song) return;
    if (k === "ArrowRight") { e.preventDefault(); seekTo(Math.min(player.duration, now() + 5)); return; }
    if (k === "ArrowLeft") { e.preventDefault(); seekTo(Math.max(0, now() - 5)); return; }
    if (/^[0-9]$/.test(k)) { e.preventDefault(); seek(Number(k) / 10); }
  }

  const tabs = $derived([
    { key: "library", label: "Library", icon: "library", to: href.library(), on: route.view === "library" || route.view === "album" || route.view === "playlist" || route.view === "song" },
    { key: "inbox", label: "Inbox", icon: "inbox", to: href.inbox(), on: route.view === "inbox", badge: shell.fresh + shell.news },
    { key: "search", label: "Search", icon: "search", to: "", on: false },
    { key: "settings", label: "Settings", icon: "settings", to: href.settings(), on: route.view === "settings" },
  ].filter(Boolean) as { key: string; label: string; icon: string; to: string; on: boolean; badge?: number }[]);
</script>

<svelte:window onkeydown={onkey} />

<Ground />
{#if desktop.on}<DesktopFrame />{/if}

<div id="shell" class:rail-shown={railShown} class:narrow={shell.narrow} class:playing={!!player.song} class:roomy
     class:behind={shell.palette || shell.drawer || sheets.stack.length > 0 || glass.held} class:drawer-open={shell.drawer}>
  {#if !shell.narrow}
    <aside class="rail" inert={!railShown}>
      <Sidebar />
      {#if !shell.narrow}
        <!-- the rail's right edge: drag it (or arrow keys) to make the sidebar wider or narrower; a double click resets it -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable separator is the ARIA window splitter) -->
        <div class="railgrip" role="separator" aria-orientation="vertical" aria-label="Sidebar width" tabindex="0"
             aria-valuemin={RAIL_MIN} aria-valuemax={RAIL_MAX} aria-valuenow={railW ?? RAIL_DEFAULT} data-tip="Drag to resize the sidebar"
             onpointerdown={gripDown} ondblclick={() => setRailW(null)}
             onkeydown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setRailW((railW ?? RAIL_DEFAULT) + (e.key === "ArrowRight" ? 16 : -16)); } }}></div>
      {/if}
    </aside>
  {/if}

  <main class="main">
    {#if !roomy}
      <header class="top">
        <button use:pane class="icon-btn glass round" onclick={toggleRail} title="{shell.narrow ? 'Menu' : railShown ? 'Hide the sidebar' : 'Show the sidebar'} ([)"
                aria-label="Sidebar" aria-pressed={shell.narrow ? shell.drawer : railShown}>
          <Icon name={shell.narrow ? "menu" : "sidebar"} size={18} />
        </button>
        <!-- On a phone the Search tab down in thumb reach is the search; up here it would be
             the same thing twice. -->
        {#if !shell.narrow}
        <button use:pane data-clear class="search glass" onclick={() => openPalette()} aria-label="Search and commands">
          <Icon name="search" size={16} />
          <span class="grow truncate">Search, or jump to anything</span>
          <span class="combo"><kbd>Ctrl</kbd><kbd>K</kbd></span>
        </button>
        {#if topBar.content}<div class="pagetop pcbar glass" use:pane>{@render topBar.content()}</div>{/if}
        {:else if topBar.content}<div class="pagetop glass" use:pane>{@render topBar.content()}</div>
        {:else}<span class="grow"></span>{/if}
        {#if shell.updateReady}
          <button class="btn tint sm" onclick={update} disabled={updating} title={shell.updateNote || "Update now"} transition:fade={{ duration: 200 }}>
            {#if updating}<span class="spinner"></span>{:else}<Icon name="download" size={14} />{/if}
            <span>{updating ? "Updating" : "Update ready"}</span>
          </button>
        {/if}
        <button use:pane class="icon-btn glass round" onclick={newMenu} title="New…" aria-label="New"><Icon name="plus" size={18} /></button>
      </header>
    {/if}

    <div class="scroll" bind:this={scroller} id="scroller">
      {#key key}
        <div class="screen enter">
          {#if Screen}
            <svelte:boundary>
              <Screen params={route.params} />
              {#snippet failed(error, reset)}
                <div class="page"><div class="empty">
                  <Icon name="warning" size={30} />
                  <h3>This screen didn't load</h3>
                  <p>{(error as Error)?.message || String(error)}</p>
                  <button class="btn" onclick={reset}>Try again</button>
                </div></div>
              {/snippet}
            </svelte:boundary>
          {:else}
            <div class="page"><div class="empty">
              <h3>Nothing here</h3>
              <p>That page doesn't exist here. It might belong to a module that's turned off.</p>
              <a class="btn primary" href={href.library()}>Back to the library</a>
            </div></div>
          {/if}
        </div>
      {/key}
    </div>
  </main>

  <div class="dock">
    <PlayerBar />
    {#if shell.narrow && !roomy}
      <nav class="tabs glass" aria-label="Main" use:pane>
        {#each tabs as tab (tab.key)}
          {#if tab.key === "search"}
            <button class="tab tabsearch" onclick={() => openPalette()}><Icon name={tab.icon} size={21} /><span>{tab.label}</span></button>
          {:else}
            <a class="tab" class:on={tab.on} href={tab.to} aria-current={tab.on ? "page" : undefined}>
              <span class="tico"><Icon name={tab.icon} size={21} />{#if tab.badge}<span class="badge hot">{tab.badge}</span>{/if}</span>
              <span>{tab.label}</span>
            </a>
          {/if}
        {/each}
      </nav>
    {/if}
  </div>
</div>

<EdgeDrawer />

{#if shell.nowPlaying}<NowPlaying />{/if}
<Palette />
<SheetHost />
<MenuHost />
<Toasts />
<TooltipHost />

<style>
  /* No filter or opacity on #shell, ever: it is the ancestor of the sidebar's and the top
     bar's glass, and a filter on an ancestor cuts off what their blur can see for as long as
     it is there, transitions included (closing the search left the sidebar unblurred for a
     moment). The app behind the search, a sheet or the phone's sidebar is blurred by those
     overlays' own dim layer instead (a backdrop blur that fades itself). */
  #shell { position: fixed; inset: 0; z-index: 1; }
  /* The JRITER.exe window (lib/desktop.svelte.ts): a slim strip on top of everything the
     shell draws, so the shell starts below it; and a hairline round the whole window. */
  :global(html[data-desktop]) { --frame-h: 30px; }
  :global(html[data-desktop]) #shell { top: var(--frame-h); }
  :global(html[data-desktop])::after {
    content: ""; position: fixed; inset: 0; z-index: 2147483000; pointer-events: none;
    border: 1px solid var(--accent-line, color-mix(in srgb, var(--text) 25%, transparent));
  }

  .rail {
    position: absolute; z-index: 20;
    left: calc(var(--gap) + var(--safe-l)); top: calc(var(--gap) + var(--safe-t)); bottom: calc(var(--gap) + var(--safe-b));
    width: var(--rail-w);
    /* Slides, never fades: this wrapper is an ancestor of the sidebar's glass, and an
       ancestor's opacity below 1 cuts the blur off until it is back to 1. Hidden once it
       has slid out, so it is not tabbable or drawn off screen. */
    transform: translateX(calc(-100% - var(--gap) * 2)); visibility: hidden;
    transition: transform var(--sheet), visibility 0s linear 460ms;
  }
  .rail-shown .rail { transform: none; visibility: visible; transition: transform var(--sheet), visibility 0s; }
  .railgrip {
    position: absolute; top: 12px; bottom: 12px; right: calc(var(--gap) / -2 - 4px); width: 8px; z-index: 2;
    cursor: col-resize; touch-action: none; border-radius: 4px;
  }
  .railgrip::after { content: ""; position: absolute; inset: 0 3px; border-radius: 2px; background: transparent; transition: background var(--fast); }
  .railgrip:focus-visible::after, :global(html.rail-resizing) .railgrip::after { background: var(--accent-line, var(--line-2)); }
  @media (hover: hover) {
    .railgrip:hover::after { background: var(--accent-line, var(--line-2)); }
  }
  .railgrip:focus-visible { outline: none; }
  /* while dragging, the page follows the edge straight away and nothing gets selected */
  :global(html.rail-resizing) { cursor: col-resize; user-select: none; }
  :global(html.rail-resizing) .rail, :global(html.rail-resizing) .main, :global(html.rail-resizing) .dock { transition: none !important; }

  .main {
    position: absolute; inset: 0; left: 0;
    transition: left var(--sheet);
  }
  .rail-shown .main { left: calc(var(--rail-w) + var(--gap) + var(--safe-l)); }
  /* With the phone's sidebar, a sheet or the search open, the app behind goes out of focus.
     A plain filter on the page, not a backdrop blur: it blurs a still picture once instead of
     re-reading whatever moves under it, so it cannot flicker, and the glass on top then has
     something soft behind it in every blur mode. */
  .main { transition: left var(--sheet), filter 240ms var(--ease); }
  /* The overlay's own glass does the real blurring; the page only steps back a little. */
  /* Nothing here is filtered: the overlay's dim blurs everything under it, page, bar and the
     still canvas, as one picture (.under-glass in base.css). */
  /* Under the sidebar's backdrop blur nothing may move, or it flickers: animations wait. */
  .behind :is(.main, .dock) :global(*) { animation-play-state: paused !important; }
  /* The bar is not filtered: a filter would blur its icons but not the glass the shader draws
     under it. The overlay's one blur covers both. */
  @media (prefers-reduced-motion: reduce) { .main { transition: left var(--sheet); } #shell .dock { transition: left var(--sheet); } }

  /* The bar across the top is not a bar: three pieces of glass floating over the screen,
     which scrolls underneath them and fades out as it goes. */
  .top {
    position: absolute; z-index: 15; left: 0; right: 0; top: 0;
    display: flex; align-items: center; gap: var(--s2);
    padding: calc(var(--gap) + var(--safe-t)) calc(var(--gap) + var(--safe-r)) 0 var(--gap);
    height: calc(var(--top-h) + var(--safe-t)); pointer-events: none;
  }
  .top > :global(*) { pointer-events: auto; }
  /* Everything on the bar is the same glass as everything else (.glass in base.css); only
     the size and the pill shape are said here. The search takes all the room that is left. */
  .round { width: 40px; height: 40px; color: var(--text); }
  @media (hover: hover) {
    .round:hover { background: var(--glass-hover); }
  }
  .search {
    /* The right padding is more than the keys need: the end of a pill curves in, and keys
       set as close to it as the left icon is to its end look jammed against the curve. */
    display: flex; align-items: center; gap: var(--s3); height: 40px; padding: 0 var(--s3) 0 var(--s4);
    flex: 1 1 0; min-width: 0;
    border-radius: var(--r-pill); color: var(--text-2); font-weight: 500; text-align: left;
    transition: background var(--fast), color var(--fast);
  }
  @media (hover: hover) {
    .search:hover { color: var(--text); background: var(--glass-hover); }
  }
  .combo { display: flex; gap: var(--s1); flex: none; }
  /* a page's own bit of the top bar (phone): it takes the room between the menu and New */
  .pagetop { flex: 1 1 0; min-width: 0; display: flex; align-items: center; border-radius: var(--r-pill); }
  /* on a PC it sits beside the search box, which keeps most of the room */
  .pagetop.pcbar { flex: 0 1 380px; }

  /* The page scrolls BETWEEN the floating bars, never under them. Every pane of glass then
     has only the ground behind it, which the shader blurs and splits for real; page content
     passing under a pane could not be blurred without a backdrop-filter, and that is what
     flickered. The edges are soft so the content runs out rather than being cut. */
  .scroll {
    position: absolute; left: 0; right: 0; overflow-y: auto; overflow-x: hidden;
    /* The scrollbar's room is kept whether or not a screen is long enough to need it, so
       a short screen is not 7px wider than a long one and nothing shifts between them. */
    scrollbar-gutter: stable;
    /* Vertical panning is the browser's; a sideways drag is left to the page, which is
       how the phone drawer can follow a thumb (EdgeDrawer) instead of the browser taking
       the gesture and cancelling it. */
    touch-action: pan-y;
    top: calc(var(--top-h) + var(--gap) + var(--safe-t));
    bottom: calc(var(--gap) * 2 + var(--safe-b) + var(--tab-h) + var(--dock-extra, 0px));
    padding-top: 0; padding-bottom: var(--s4);
    scroll-padding-top: var(--gap);
    mask-image: linear-gradient(to bottom, transparent 0, #000 14px, #000 calc(100% - 14px), transparent 100%);
    overscroll-behavior: contain;
    transition: opacity 200ms var(--ease);
  }
  .roomy .scroll { top: var(--safe-t); mask-image: none; }
  .playing { --dock-extra: calc(var(--bar-h) + var(--gap)); }
  .screen { min-height: 100%; display: flex; flex-direction: column; }

  .dock {
    position: absolute; z-index: 25; pointer-events: none;
    left: var(--gap); right: calc(var(--gap) + var(--safe-r)); bottom: calc(var(--gap) + var(--safe-b));
    display: flex; flex-direction: column; gap: var(--gap);
    transition: left var(--sheet), filter 240ms var(--ease);
  }
  .dock > :global(*) { pointer-events: auto; }
  .rail-shown .dock { left: calc(var(--rail-w) + var(--gap) * 2 + var(--safe-l)); }

  .tabs {
    height: var(--tab-h); display: flex; align-items: stretch; padding: var(--s1); border-radius: var(--r-xl);
  }
  .tab {
    flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    border-radius: var(--r-lg); font: 600 var(--t-xs)/1 var(--font); color: var(--text-3);
    transition: color var(--fast), background var(--fast), box-shadow var(--fast), transform var(--fast);
  }
  /* Pressed in: a groove in the glass, darker at the top where its wall shades it. */
  .tab:active, .tab.on {
    box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.34), inset 0 -1px 0 rgb(255 255 255 / 0.07);
  }
  @media (hover: hover) {
    .tab:hover { color: var(--text-2); background: rgb(0 0 0 / 0.12);
                 box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.30), inset 0 -1px 0 rgb(255 255 255 / 0.06); }
  }
  .tab:active { transform: scale(0.97); background: rgb(0 0 0 / 0.16); }
  /* The one you're on: the same groove, with the accent's light pooled at its floor. */
  .tab.on {
    color: var(--accent-text);
    background:
      radial-gradient(120% 90% at 50% 110%, color-mix(in srgb, var(--accent) 30%, transparent), transparent 70%),
      rgb(0 0 0 / 0.18);
  }
  .tab.on :global(svg) { filter: drop-shadow(0 0 6px color-mix(in srgb, var(--accent) 55%, transparent)); }
  :global(html[data-theme="light"]) .tab.on, :global(html[data-theme="light"]) .tab:active { background: var(--bg); box-shadow: var(--neu-in-sm); }
  @media (prefers-reduced-motion: reduce) { .tab { transition: none; } .tab:active { transform: none; } }
  .tico { position: relative; }
  .tico .badge { position: absolute; top: -5px; left: 14px; min-width: 16px; height: 16px; font-size: var(--t-xs); padding: 0 var(--s1); }


  @media (max-width: 900px) {
    .search .combo { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    .rail, .main, .dock { transition: none; }
  }
</style>
