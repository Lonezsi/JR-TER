<!-- The sidebar: where you are, and the short way to the things you keep going back to.
     The places are few on purpose. Albums and playlists are listed here as shortcuts;
     the lists themselves, with everything you can do to them, are scopes of the Library. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import DesktopTools from "./DesktopTools.svelte";
  import { desktop } from "$lib/desktop.svelte";
  import AlbumArt from "$ui/AlbumArt.svelte";
  import PlaylistArt from "$ui/PlaylistArt.svelte";
  import { behindOf } from "../views/library/kinds";
  import { hidden } from "$lib/later.svelte";
  import Cover from "$ui/Cover.svelte";
  import { app, has, me, isGuest, FOYER } from "$lib/app.svelte";
  import { router, href, go } from "$lib/router.svelte";
  import { contextMenu, showMenu, type MenuItem } from "$lib/menu.svelte";
  import { newSong, newAlbum, newPlaylist } from "$lib/actions";
  import { get, attempt } from "$lib/api";
  import { playSong, playRender, toggle, player } from "$lib/player.svelte";
  import { nameOf } from "../views/inbox/renders";
  import { renderMenu } from "../views/inbox/renderMenu";
  import { toast } from "$lib/toast.svelte";
  import { plural, store, time, when, hue } from "$lib/util";
  import { shell } from "./state.svelte";
  import { pins, pinItem, type PinKind } from "$lib/pins.svelte";
  import { rail, folders, filed, isFolder, keyOf, move, addFolder, renameFolder, pinFolder, removeFolder,
           isOpen, setOpen, visited, visitsOf, lastAt, type Folder, type Node, type Thing } from "$lib/rail.svelte";
  import { prompt } from "$lib/dialog.svelte";
  import { slide } from "svelte/transition";
  import { songMenu } from "../views/library/songMenu";
  import { songCover } from "../views/library/kinds";
  import { pane } from "$lib/glass/glass.svelte";
  import LensLight from "$lib/glass/LensLight.svelte";
  import type { Album, Playlist } from "$lib/types";
  import DawRail from "../views/daw/DawRail.svelte";
  import { dawNow } from "../views/daw/project.svelte";

  let { onnavigate, drawer = false }: { onnavigate?: () => void; drawer?: boolean } = $props();
  // A pane in both places: on a phone the page steps back while it is open (Shell.svelte),
  // so what is behind it is only the ground, which the shader blurs.
  // On a phone it is overlay glass (the browser's blur over the page, EdgeDrawer holds the
  // canvas still); beside the page it is a shader pane.
  const asPane = (node: HTMLElement) => (drawer ? undefined : pane(node));

  const route = $derived(router.route);
  const scope = $derived(route.view === "library" ? (route.params.scope || "songs") : "");

  const kinds = [
    { scope: "albums", label: "Albums", icon: "album" },
    { scope: "songs", label: "Songs", icon: "songs" },
    { scope: "playlists", label: "Playlists", icon: "playlist" },
    { scope: "shared", label: "Shared with me", icon: "people" },
  ].filter((k) => (k.scope === "albums" ? has("albums") : k.scope === "playlists" ? has("playlists") : true));

  const places = $derived([
    { key: "inbox", label: "Inbox", icon: "inbox", to: href.inbox(), on: route.view === "inbox", badge: shell.fresh + shell.news },
    // The DAW, inside the app; while it is open, its sounds take the lists' place below.
    ...(isGuest() ? [] : [{ key: "daw", label: "DAW", icon: "piano", to: href.daw(), on: route.view === "daw" }]),
  ] as { key: string; label: string; icon: string; to: string; on: boolean; badge?: number }[]);

  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* A row: one song, album, playlist or render, ready to draw. A thing whose row is gone
   * (deleted, or not loaded yet) simply isn't drawn. */
  type Row = { node: Thing; key: string; title: string; sub: string; href?: string; cover?: string | null; render?: any; album?: any; playlist?: any; song?: any };
  function resolve(n: Thing): Row | null {
    const key = n.kind + ":" + n.id;
    if (hidden(key)) return null;
    if (n.kind === "song") {
      const s = shell.songs.find((x) => x.id === n.id);
      return s ? { node: n, key, title: s.title, sub: "Song", href: href.song(s.id), cover: songCover(s), song: s } : null;
    }
    if (n.kind === "album") {
      const a = shell.albums.find((x) => x.id === n.id);
      return a ? { node: n, key, title: a.title, sub: "Album · " + plural(a.song_count || 0, "song"), href: href.album(a.id), cover: a.has_cover ? `/api/albums/${a.id}/cover` : null, album: a } : null;
    }
    if (n.kind === "playlist") {
      const p = shell.playlists.find((x) => x.id === n.id);
      return p ? { node: n, key, title: p.title, sub: "Playlist · " + plural(p.count || 0, "item"), href: href.playlist(p.id), playlist: p } : null;
    }
    const r = shell.renders.find((x) => x.id === n.id);
    return r ? { node: n, key, title: nameOf(r), sub: "Render", render: r } : null;
  }
  const rows = (list: Thing[]) => list.map(resolve).filter(Boolean) as Row[];

  // The page you are on, as a row key, so its row is lit wherever it shows up.
  const here = $derived(["song", "album", "playlist"].includes(route.view) && !route.params.share ? route.view + ":" + route.params.id : "");
  // Every visit to a song, album or playlist page counts towards Most visited.
  $effect(() => {
    if (!here) return;
    const [kind, id] = here.split(":");
    if (Number(id)) visited(kind as PinKind, Number(id));
  });

  const pinnedRows = $derived(rows(pins()));
  const pinnedFolders = $derived(rail().tree.filter((n): n is Folder => isFolder(n) && !!n.pin));
  const rootFolders = $derived(rail().tree.filter((n): n is Folder => isFolder(n) && !n.pin));
  const pinnedKeys = $derived(new Set(pins().map((p) => p.kind + ":" + p.id)));
  const everything = $derived<Thing[]>([
    ...shell.albums.map((a) => ({ kind: "album" as const, id: a.id as number })),
    ...shell.playlists.map((p) => ({ kind: "playlist" as const, id: p.id as number })),
    ...shell.songs.map((s) => ({ kind: "song" as const, id: s.id as number })),
  ]);
  // The last three pages you opened, newest first.
  const recent = $derived(rows(everything.filter((t) => lastAt(t.kind + ":" + t.id) > 0)
    .sort((a, b) => lastAt(b.kind + ":" + b.id) - lastAt(a.kind + ":" + a.id)).slice(0, 3)));
  /* Everything in no folder and not pinned, by how often you open it. Albums come first among
   * equals, then playlists, then songs. */
  const loose = $derived.by(() => {
    const inFolders = filed();
    const order = { album: 0, playlist: 1, song: 2, render: 3 };
    return rows(everything.filter((t) => !inFolders.has(t.kind + ":" + t.id) && !pinnedKeys.has(t.kind + ":" + t.id))
      .map((t, i) => ({ t, i, n: visitsOf(t.kind + ":" + t.id) }))
      .sort((a, b) => b.n - a.n || order[a.t.kind] - order[b.t.kind] || a.i - b.i)
      .map((x) => x.t));
  });
  let shown = $state(12);   // most visited: a short list, more on asking

  const countIn = (f: Folder): number => f.items.reduce((s, n) => s + (isFolder(n) ? countIn(n) : 1), 0);

  // ── folders, by menu ──
  async function makeFolder(into: string | null, first?: Node) {
    const name = await prompt({ title: into ? "A folder inside this one" : "A new folder", label: "Name", placeholder: "Live set", confirm: "Make it", maxlength: 80 });
    if (name) addFolder(name, into, first);
  }
  /** "Put in a folder", on every row's menu. */
  function folderItem(node: Node, inFolder: string | null): MenuItem {
    const all = folders().filter(({ f }) => !isFolder(node) || f.folder !== node.folder);
    return {
      label: inFolder ? "Move to another folder" : "Put in a folder", icon: "folder",
      items: [
        ...all.map(({ f, path }) => ({ label: path, icon: "folder", checked: f.folder === inFolder, run: () => move(node, f.folder) })),
        { label: "New folder…", icon: "plus", run: () => makeFolder(null, node) },
        inFolder ? { label: "Take it out of the folder", icon: "close", run: () => move(node, null) } : null,
      ],
    };
  }
  const folderMenu = (f: Folder, parent: string | null): MenuItem[] => [
    { group: f.name },
    { label: f.pin ? "Unpin from the top" : "Pin to the top", icon: "pin", run: () => pinFolder(f.folder) },
    { label: "Rename…", icon: "edit", run: async () => {
        const name = await prompt({ title: "Rename the folder", label: "Name", value: f.name, maxlength: 80 });
        if (name) renameFolder(f.folder, name);
      } },
    { label: "New folder inside…", icon: "plus", run: () => makeFolder(f.folder) },
    folderItem(f, parent),
    { label: "Remove the folder", sub: "What's in it stays in the sidebar", icon: "trash", danger: true, run: () => removeFolder(f.folder) },
  ];
  const newItems = (): MenuItem[] => [
    { label: "New folder", icon: "folder", run: () => makeFolder(null) },
    { label: "New song", icon: "songs", run: newSong },
    has("albums") ? { label: "New album", icon: "album", run: newAlbum } : null,
    has("playlists") ? { label: "New playlist", icon: "playlist", run: newPlaylist } : null,
  ];

  // ── folders, by dragging (a mouse; on a touch screen the menus do it) ──
  let dragging: Node | null = null;
  let dropKey = $state<string | null>(null);
  function drag(e: DragEvent, node: Node) {
    dragging = node;
    e.dataTransfer?.setData("text/plain", keyOf(node));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  }
  function dragEnd() { dragging = null; dropKey = null; }
  /** Over a folder's head (into it), a row (before it, in its folder) or Most visited (out). */
  function over(e: DragEvent, into: string | null, before: string | null, key?: string) {
    if (!dragging) return;
    if (before && before === keyOf(dragging)) return;
    e.preventDefault();
    e.stopPropagation();
    dropKey = key ?? before;
  }
  function drop(e: DragEvent, into: string | null, before: string | null) {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    // Dropped on a loose row: loose things are in no list, so that means "out of its folder".
    move(dragging, into, into ? before ?? undefined : undefined);
    dragEnd();
  }

  const who = $derived(me()?.name || app.name);
  let avatar = $state<string | null>(null);
  let channel = $state<string | null>(null);

  // The connected channel, if there is one: the big line is whoever you are to the
  // outside world, because that is the one you would check before posting something.
  $effect(() => {
    if (!has("youtube")) return;
    get("/api/youtube/account").then((said) => {
      const account = (said.accounts || []).find((a: any) => a.id === said.chosen) || (said.accounts || [])[0];
      if (!account) return;
      channel = account.name || null;
      if (account.has_avatar) {
        const picture = new Image();
        picture.onload = () => { avatar = "/api/youtube/avatar"; };
        picture.src = "/api/youtube/avatar";
      }
    }).catch(() => { /* not news worth a toast on the way in */ });
  });

  async function playAlbum(album: Album) {
    const data = await attempt(() => get(`/api/albums/${album.id}`));
    const list = data?.songs;
    if (!list?.length) { toast("That album has no songs in it yet."); return; }
    playSong(list[0], list);
  }
  const albumMenu = (album: Album) => () => [
    { group: album.title },
    pinItem("album", album.id as number),
    { label: "Open", icon: "album", run: () => go(href.album(album.id)) },
    { label: "Play it through", icon: "play", run: () => playAlbum(album) },
  ];
  const playlistMenu = (p: Playlist) => () => [
    { group: p.title },
    pinItem("playlist", p.id as number),
    { label: "Open", icon: "playlist", run: () => go(href.playlist(p.id)) },
  ];
</script>

<nav class="rail glass" aria-label="Main" use:asPane>
  {#if drawer}<LensLight />{/if}
  <div class="top">
    <a class="wordmark" href={href.library()} onclick={onnavigate} aria-label="Library">
      <!-- The quarter rest, drawn rather than typed: nothing in the display stack carries
           U+1D13D, least of all a face somebody uploaded themselves. -->
      <svg class="rest" viewBox="0 0 12 30" width="9" height="22" aria-hidden="true" focusable="false">
        <path d="M8.5 2 L3.5 9.5 L8.5 15 L3.5 21" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M3.5 21c3.2.6 4.9 2.4 4.9 4.6 0 1.6-1 2.6-2.4 2.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      </svg>
      <span class="truncate">{app.name}</span>
    </a>
  </div>

  <!-- The four kinds of list, each opening its page: albums first. Rows like the places
       under them, so each says its name. -->
  <div class="places" role="group" aria-label="Lists">
    {#each kinds as k (k.scope)}
      <a class="place" class:on={scope === k.scope} href={href.library(k.scope)} onclick={onnavigate}
         aria-current={scope === k.scope ? "page" : undefined}>
        <Icon name={k.icon} size={18} />
        <span class="grow truncate">{k.label}</span>
      </a>
    {/each}
  </div>

  <div class="places">
    {#each places as place (place.key)}
      <a class="place" class:on={place.on} class:docked={place.key === "inbox"} href={place.to} onclick={onnavigate} aria-current={place.on ? "page" : undefined}>
        <Icon name={place.icon} size={18} />
        <span class="grow truncate">{place.label}</span>
        {#if place.badge}<span class="badge hot">{place.badge}</span>{/if}
      </a>
    {/each}
  </div>

  <!-- The lists. The top level is never folded away: pinned, last visited, then everything by
       how often you open it. Folders are yours (lib/rail): make them from any row's menu or the
       folder button, drag rows into them, fold them, pin them to the top. -->
  {#snippet thing(row: Row, depth: number, inFolder: string | null)}
    {#if row.render}
      {@const sounding = player.song?.id === (`render:${row.render.id}` as unknown)}
      <button class="short render" class:on={sounding} type="button" onclick={() => (sounding ? toggle() : playRender(row.render))}
              style:--depth={depth} draggable="true" ondragstart={(e) => drag(e, row.node)} ondragend={dragEnd}
              ondragover={(e) => over(e, inFolder, row.key)} ondrop={(e) => drop(e, inFolder, row.key)}
              use:contextMenu={() => [...renderMenu(row.render), folderItem(row.node, inFolder)]}>
        <span class="wave" class:playing={sounding && player.playing} style:--wave-hue={hue(row.title)}><Icon name={sounding && player.playing ? "pause" : "wave"} size={15} /></span>
        <span class="truncate"><span class="t truncate" title={row.title}>{row.title}</span><span class="s truncate">{row.sub}</span></span>
      </button>
    {:else}
      <a class="short" href={row.href} onclick={onnavigate} style:--depth={depth}
         class:on={row.key === here} class:target={dropKey === row.key}
         ondragstart={(e) => drag(e, row.node)} ondragend={dragEnd}
         ondragover={(e) => over(e, inFolder, row.key)} ondrop={(e) => drop(e, inFolder, row.key)}
         use:contextMenu={() => [...(row.song ? songMenu(row.song) : row.album ? albumMenu(row.album)() : playlistMenu(row.playlist)()), folderItem(row.node, inFolder)]}>
        {#if row.playlist}<PlaylistArt title={row.title} behind={behindOf(row.playlist)} size={30} radius="var(--r-sm)" />
        {:else if row.album}<AlbumArt album={row.album} url={row.cover} title={row.title} size={30} small />
        {:else}<Cover url={row.cover} title={row.title} size={30} />{/if}
        <span class="truncate"><span class="t truncate" title={row.title}>{row.title}</span><span class="s truncate">{row.sub}</span></span>
      </a>
    {/if}
  {/snippet}

  {#snippet folderView(f: Folder, depth: number, parent: string | null)}
    {@const opened = isOpen(f.folder)}
    <div class="folder" role="group" aria-label={f.name}>
      <button class="fhead" type="button" style:--depth={depth} aria-expanded={opened}
              class:target={dropKey === "folder:" + f.folder}
              onclick={() => setOpen(f.folder, !opened)} draggable="true"
              ondragstart={(e) => drag(e, f)} ondragend={dragEnd}
              ondragover={(e) => over(e, f.folder, null, "folder:" + f.folder)} ondrop={(e) => drop(e, f.folder, null)}
              use:contextMenu={() => folderMenu(f, parent)}>
        <Icon name={opened ? "chev-down" : "chev-right"} size={12} stroke={2.4} />
        <Icon name="folder" size={15} />
        <span class="grow truncate">{f.name}</span>
        {#if f.pin}<Icon name="pin" size={11} />{/if}
        <span class="count">{countIn(f)}</span>
      </button>
      {#if opened}
        <div class="inner" transition:slide={{ duration: reduce ? 0 : 180 }}>
          {#each f.items as n (keyOf(n))}
            {#if isFolder(n)}{@render folderView(n, depth + 1, f.folder)}
            {:else}{@const row = resolve(n)}{#if row}{@render thing(row, depth + 1, f.folder)}{/if}{/if}
          {:else}
            <p class="none" style:--depth={depth + 1}>Empty. Drag something here, or use a row's menu.</p>
          {/each}
        </div>
      {/if}
    </div>
  {/snippet}

  <div class="lists">
  <div class="scroll">
    {#if route.view === "daw" && dawNow.project}
      <section><DawRail project={dawNow.project} /></section>
    {:else}
    {#if pinnedRows.length || pinnedFolders.length}
      <section>
        <div class="heading"><span class="fixed-head"><Icon name="pin" size={12} /><span>Pinned</span></span></div>
        {#each pinnedFolders as f (f.folder)}{@render folderView(f, 0, null)}{/each}
        {#each pinnedRows as row (row.key)}{@render thing(row, 0, null)}{/each}
      </section>
    {/if}

    {#if recent.length}
      <section>
        <div class="heading"><span class="fixed-head"><Icon name="history" size={12} /><span>Last visited</span></span></div>
        {#each recent as row (row.key)}{@render thing(row, 0, null)}{/each}
      </section>
    {/if}

    <section>
      <div class="heading" class:target={dropKey === "loose"}
           ondragover={(e) => over(e, null, null, "loose")} ondrop={(e) => drop(e, null, null)} role="presentation">
        <span class="fixed-head grow"><Icon name="star" size={12} /><span>Most visited</span></span>
        <button class="icon-btn sm" title="New folder" aria-label="New folder" onclick={() => makeFolder(null)}><Icon name="folder" size={14} /></button>
        <button class="icon-btn sm" title="New…" aria-label="New" onclick={(e) => showMenu(newItems(), { anchor: e.currentTarget })}><Icon name="plus" size={14} /></button>
      </div>
      {#each rootFolders as f (f.folder)}{@render folderView(f, 0, null)}{/each}
      {#each loose.slice(0, shown) as row (row.key)}{@render thing(row, 0, null)}{/each}
      {#if loose.length > shown}
        <button class="more" type="button" onclick={() => (shown += 12)}>{plural(loose.length - shown, "more")}</button>
      {:else if !loose.length && !rootFolders.length}
        <p class="none">Nothing here yet. Make a song, an album or a playlist and it shows up here.</p>
      {/if}
    </section>
    {/if}
  </div>
  </div>

  {#if desktop.on}<DesktopTools />{/if}

  <div class="foot">
    {#if isGuest()}
      <!-- A guest: the same row, with a dashed ring where a face would be (nobody is signed
           in), and the two ways to become somebody right under it. -->
      <a class="account" class:on={route.view === "settings"} href={href.settings("account")} onclick={onnavigate}
         title="Your guest library lives in this browser only">
        <span class="avatar guest" aria-hidden="true"><Icon name="user" size={15} /></span>
        <span class="grow truncate">
          <span class="t truncate">Guest</span>
          <span class="s truncate">Saved in this browser only</span>
        </span>
      </a>
      <div class="join">
        <a class="btn sm primary" href="/login">Sign in</a>
        <a class="btn sm ghost" href="/login?new">Make an account</a>
      </div>
      <!-- Or don't be a guest anywhere: JR!TER on a machine of your own. -->
      <a class="place ownlink" href={href.own()} onclick={onnavigate}>
        <Icon name="server" size={16} /><span class="grow truncate">Run your own JR!TER</span><Icon name="chev-right" size={14} />
      </a>
    {:else}
      <a class="account" class:on={route.view === "settings"} href={href.settings()} onclick={onnavigate} title="Settings and account">
        <span class="avatar" style:background-image={avatar ? `url("${avatar}")` : undefined}>
          {#if !avatar}{(channel || who || "?").trim()[0]?.toUpperCase()}{/if}
        </span>
        <span class="grow truncate">
          <span class="t truncate">{channel || who}</span>
          <span class="s truncate">{channel ? who : "Settings"}</span>
        </span>
      </a>
    {/if}
    <div class="meta">
      <a href={FOYER} title="Back to Foyer, the front door of this server">Foyer</a>
      <button class="keyslink" onclick={() => (shell.keys = true)} title="Keyboard shortcuts">Keys</button>
      <a href="/legal" target="_blank" rel="noopener" title="Terms and privacy">Terms</a>
      <span class="grow"></span>
      {#if app.version}
        <span class="version" title={app.summary.updater?.commit ? "commit " + app.summary.updater.commit : ""}>v{app.version}</span>
      {/if}
      {#if has("grave")}
        <a class="binlink" class:on={route.view === "grave"} href={href.grave()} onclick={onnavigate}
           title="Bin" aria-label="Bin" aria-current={route.view === "grave" ? "page" : undefined}><Icon name="trash" size={14} /></a>
      {/if}
    </div>
  </div>
</nav>

<style>
  .rail {
    width: var(--rail-w); height: 100%;
    display: flex; flex-direction: column; gap: var(--s2);
    padding: var(--s3); border-radius: var(--r-xl);
  }
  .top { padding: var(--s2) var(--s2) 2px; }
  .wordmark {
    display: flex; align-items: center; gap: var(--s2);
    font: 800 var(--t-xl)/1 var(--display); letter-spacing: 0.02em; color: var(--text);
  }
  .rest { color: var(--accent-text); flex: none; }

  .places { display: flex; flex-direction: column; gap: 2px; margin-top: var(--s2); }
  .place {
    display: flex; align-items: center; gap: var(--s3); height: 38px; padding: 0 var(--s3);
    border-radius: var(--r-md); color: var(--text-2); font-weight: 600;
    transition: background var(--fast), color var(--fast);
  }
  @media (hover: hover) {
    .place:hover { background: var(--hover); color: var(--text); }
  }
  .place.on {
    background: color-mix(in srgb, var(--text) 11%, transparent); color: var(--text);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }
  .place.on :global(svg) { color: var(--accent-text); }

  .lists { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; margin: 0 calc(var(--s3) * -1); }
  .scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--s3) var(--s3) var(--s5);
            mask-image: linear-gradient(to bottom, transparent 0, #000 22px, #000 calc(100% - 26px), transparent 100%); }
  section { margin-top: var(--s3); }
  .heading { display: flex; align-items: center; gap: 2px; height: 30px; padding-left: var(--s1); }
  .heading { border-radius: var(--r-sm); transition: background var(--fast); }
  .heading.target { background: color-mix(in srgb, var(--accent) 16%, transparent); }


  /* A folder: a head you fold and unfold, with what is in it one step in. */
  .fhead { display: flex; align-items: center; gap: var(--s2); width: 100%; height: 34px; text-align: left;
           padding: 0 var(--s2) 0 calc(var(--s2) + var(--depth, 0) * 14px); border-radius: var(--r-sm);
           font-size: var(--t-sm); font-weight: 600; color: var(--text-2); transition: background var(--fast), color var(--fast); }
  @media (hover: hover) { .fhead:hover { background: var(--hover); color: var(--text); } }
  .fhead .count { font-size: var(--t-xs); color: var(--text-3); font-variant-numeric: tabular-nums; }
  .fhead.target, .short.target { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .more { width: 100%; padding: var(--s2); border-radius: var(--r-sm); font-size: var(--t-xs); font-weight: 600; color: var(--text-3); text-align: left; }
  @media (hover: hover) { .more:hover { color: var(--text); background: var(--hover); } }
  .short {
    display: flex; align-items: center; gap: var(--s3); padding: var(--s1) var(--s2) var(--s1) calc(var(--s2) + var(--depth, 0) * 14px);
    border-radius: var(--r-sm); transition: background var(--fast);
  }
  @media (hover: hover) {
    .short:hover { background: var(--hover); }
  }
  .fixed-head { display: inline-flex; align-items: center; gap: var(--s2); }
  button.short { width: 100%; text-align: left; }
  /* A render has no cover: a waveform tile in its place, the size a cover would be. */
  /* Each render in its own colour, the hue hashed from its name: the same one its wave has
     in the inbox and on the Takes tab, so it is recognisable wherever it shows up. */
  .wave { width: 30px; height: 30px; flex: none; display: grid; place-items: center; border-radius: var(--r-sm);
          background: hsl(var(--wave-hue, 150) 40% 22%); color: hsl(var(--wave-hue, 150) 80% 72%);
          box-shadow: inset 0 0 0 1px hsl(var(--wave-hue, 150) 60% 50% / 0.25); }
  .wave.playing { background: hsl(var(--wave-hue, 150) 55% 34%); color: #fff; }
  .short.on { background: color-mix(in srgb, var(--text) 11%, transparent); }
  .short .t, .account .t { display: block; font-size: var(--t-sm); font-weight: 600; }
  .short .s, .account .s { display: block; font-size: var(--t-xs); color: var(--text-3); }
  .none { padding: var(--s1) var(--s2) var(--s2) calc(var(--s2) + var(--depth, 0) * 14px); font-size: var(--t-sm); color: var(--text-3); }

  .foot { display: flex; flex-direction: column; gap: var(--s2); }
  .account {
    display: flex; align-items: center; gap: var(--s3); padding: var(--s2) var(--s2); border-radius: var(--r-md);
    color: var(--text-2); transition: background var(--fast), color var(--fast);
  }
  .account.on { background: var(--hover); color: var(--text); }
  @media (hover: hover) {
    .account:hover { background: var(--hover); color: var(--text); }
  }
  .account .t { color: var(--text); }
  .avatar {
    width: 30px; height: 30px; border-radius: 50%; flex: none;
    display: grid; place-items: center; font: 600 var(--t-md)/1 var(--font);
    background: var(--accent-soft) center/cover; color: var(--accent-text);
    box-shadow: inset 0 0 0 1px var(--accent-line);
  }
  .avatar.guest { background: transparent; color: var(--text-3); box-shadow: none; border: 1.5px dashed color-mix(in srgb, var(--text) 32%, transparent); }
  .join { display: flex; gap: var(--s2); padding: 0 var(--s2); }
  .join .btn { flex: 1 1 auto; justify-content: center; white-space: nowrap; }
  .meta { display: flex; align-items: center; gap: var(--s3); padding: 0 var(--s2) 2px; font-size: var(--t-xs); color: var(--text-3); }
  @media (hover: hover) {
    .meta a:hover, .meta button:hover { color: var(--text); }
  }
  .meta button { font-size: inherit; color: inherit; }
  /* A 32px target that keeps the footer row its own height. */
  .keyslink { min-width: 32px; min-height: 32px; margin-block: -8px; padding: 0 var(--s1); display: inline-grid; place-items: center; }
  .binlink { display: grid; place-items: center; width: 22px; height: 22px; margin: -4px; border-radius: var(--r-sm); color: inherit; transition: background var(--fast), color var(--fast); }
  .binlink.on { color: var(--accent-text); background: var(--hover); }
  .version { font-variant-numeric: tabular-nums; }
  /* The phone drawer: the tab bar already has Library, Inbox and Settings, and "+" up top
     makes things, so the drawer keeps only what is its own (shared, pinned, songs,
     renders) plus who you are. No keyboard on a phone, so no "Keys". */
  :global(html[data-narrow]) .place.docked, :global(html[data-narrow]) .keyslink { display: none; }
  .ownlink { margin-top: var(--s1); color: var(--text-2); font-size: var(--t-sm); }
  /* Light: the place you are on stands up out of the pane. */
  :global(html[data-theme="light"]) .place.on { background: var(--bg); box-shadow: var(--neu-out-sm); }
  /* Light: no fading edge (it needs glass behind it). The lists sit in a groove pressed into
     the pane instead, rounded, and scroll inside it, so the edge says where they end. */
  :global(html[data-theme="light"]) .lists {
    margin: var(--s2) 0 var(--s2); border-radius: var(--r-lg); overflow: hidden;
    background: var(--bg); box-shadow: var(--neu-in);
  }
  :global(html[data-theme="light"]) .lists .scroll { padding: var(--s2) var(--s2) var(--s3); mask-image: none; }
</style>
