<!-- The DAW's sound Browser, in #/daw: folders of sounds to hear and to turn into instruments.

     On the sources in web/daw
     (web/daw/library.js, thispc.js): One-shots (your own sounds, in the folders they came in),
     This PC (only in the JRITER desktop window: the folder you linked, nothing uploaded) and
     Samples (waiting renders, and each song's takes and vocals). A folder opens with a click and
     is fetched the first time; the filter looks through everything fetched. Add files or a folder
     (or drop them here), arrange your one-shots (rename, delete: Undo brings them back).

     A row is something to carry: hold it (a mouse: just drag) and drop it where it belongs, on the drum
     grid, the Roll, the Layout, an instrument chip (replaces its sound) or a mixer strip (an effect);
     lib/dragdrop.svelte.ts does the carrying. A tap opens the Add window (SoundDialogs.svelte):
     hear it, add it as an instrument or to the layout.

     JR!TER synth (always first, nothing to load) lists the six synth presets; Effects lists the
     mixer's effects, the sound scripts and an empty plugin slot. Jsynth.svelte edits a synth beside this list.

     A friend in the owner's song (project.share) sees only that song's takes and vocals, as
     "This song", and adds nothing: their own one-shots, renders and This PC are not part of it.

     Reads: each row that scrolls into view is heard once (lib/audio/soundread.ts): a one-shot shows its
     note, a loop its key and BPM, drawn fainter the less sure the read is (soundreads.svelte.ts keeps them).
     The search also takes note:C#3, key:Am, bpm:124 and type:loop.

     It only needs a DawProject, so the app's sidebar shows the same list.
     Not here yet: dragging a sound or folder onto a folder to move it (rename does the same by
     typing a path). -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import { toast } from "$lib/toast.svelte";
  import { librarySongs, soundsOf, waitingRenders, mySamples, uploadSamples, removeSample, restoreSample, changeSample, each, isSound, type LibSound, type LibSong } from "../../../../web/daw/library.js";
  import { desktopPair, pcSounds } from "../../../../web/daw/thispc.js";
  import { soundTree, matches, type SoundNode } from "../../../../web/daw/samplerops.js";
  import { apiPrefix } from "../../../../web/daw/together.js";
  import { PRESETS } from "../../../../web/daw/jsynth.js";
  import { FX } from "../../../../web/daw/mixer.js";
  import { DAW_ADDABLE } from "$lib/audio/rack";
  import { DSP_PRESETS } from "../../../../web/daw/dsp.js";
  import { dragSource, type Payload } from "$lib/dragdrop.svelte";
  import { reads, want, seen } from "$lib/audio/soundreads.svelte";
  import { opacityOf, readTerms, readMatches } from "$lib/audio/soundread.ts";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  // A friend in the owner's song: only that song, through the share.
  const share = project.share, shareSong = share ? project.songId : undefined;
  const OPEN = "jriter-daw-open"; // where the open folders are kept between visits
  function opened(): string[] {
    if (shareSong) return ["samples", `song:${shareSong}`];
    try { const v = JSON.parse(localStorage.getItem(OPEN) || "[\"oneshots\"]"); return Array.isArray(v) ? v.map(String) : ["oneshots"]; } catch { return ["oneshots"]; }
  }
  const hasPc = !share && !!desktopPair(localStorage);
  const mmss = (s: number) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "");
  const KIND_ICON: Record<string, string> = { take: "songs", vocal: "mic", render: "render", oneshot: "wave", midi: "pattern" };

  let open = $state<string[]>(opened());
  let query = $state("");
  let busy = $state("");
  let problem = $state("");
  let editing = $state(false);
  let renaming = $state<string | null>(null);   // "shot:Path/" of a folder, or "sound:ID"
  let shots = $state.raw<LibSound[] | null>(null);
  let pc = $state.raw<LibSound[] | null>(null);
  let songs = $state.raw<LibSong[] | null>(shareSong ? [{ id: shareSong, title: "This song" }] : null);
  let kids = $state.raw<Record<string, LibSound[]>>({});
  let asking = $state<string[]>([]);
  let over = $state(false);
  const coarse = matchMedia("(pointer: coarse)").matches;
  let heardKey = $state<string | number | null>(null);   // phone: the one-shot just heard, which shows its "+"
  // A phone tap on a one-shot plays it and leaves the drawer open; the "+" adds it. Everything else opens the Add window.
  function tapSound(x: LibSound, oneshot: boolean) {
    if (coarse && (x.kind === "oneshot" || oneshot)) { heardKey = x.id ?? null; project.hear(x.src); return; }
    project.tryOut(payloadOf(x));
  }
  let box: HTMLDivElement | undefined = $state();
  let fileInput: HTMLInputElement | undefined = $state();
  let dirInput: HTMLInputElement | undefined = $state();

  const parsed = $derived(readTerms(query));
  const q = $derived(parsed.text);
  const terms = $derived(parsed.terms);
  const isOpen = (k: string) => open.includes(k);
  function keep() { if (share) return; try { localStorage.setItem(OPEN, JSON.stringify(open)); } catch { /* fine */ } }
  const said = (e: unknown) => (e instanceof Error && e.message === "signin" ? "Sign in to JR!TER to use your library's sounds." : `Could not reach your library. ${e instanceof Error ? e.message : ""}`);

  const fetched = (k: string) => k === "oneshots" ? shots !== null : k === "thispc" ? pc !== null : k === "samples" ? songs !== null : k === "renders" ? "renders" in kids : k.startsWith("song:") ? k.slice(5) in kids : true;
  async function fetchFor(k: string) {
    if (asking.includes(k) || fetched(k)) return;
    asking = [...asking, k]; problem = "";
    try {
      if (k === "oneshots") shots = await mySamples();
      else if (k === "thispc") pc = await pcSounds();
      else if (k === "samples") songs = await librarySongs();
      else if (k === "renders") kids = { ...kids, renders: await waitingRenders() };
      else if (k.startsWith("song:")) { const id = k.slice(5); kids = { ...kids, [id]: share ? await soundsOf(id, apiPrefix(share)) : await soundsOf(id) }; }
    } catch (e) {
      problem = e instanceof Error && e.message === "tray" ? "The JRITER tray app did not answer. Open the library from its tray icon." : said(e);
      if (k === "thispc") pc = [];
    }
    asking = asking.filter((x) => x !== k);
  }
  // What is open (and, while filtering, every root) gets fetched.
  $effect(() => {
    for (const k of open) fetchFor(k);
    if (q || terms.length) { if (!share) fetchFor("oneshots"); fetchFor("samples"); if (hasPc) fetchFor("thispc"); }
    // Searching by what a sound is needs every listed sound read: they fill in as the reads land.
    if (terms.length) for (const x of [...(shots || []), ...(pc || []), ...Object.values(kids).flat()]) want(x);
  });
  function reload(which: "oneshots") { if (which === "oneshots") { shots = null; fetchFor("oneshots"); } }
  function toggle(k: string) {
    open = isOpen(k) ? open.filter((x) => x !== k) : [...open, k];
    keep();
  }

  type Row =
    | { t: "dir"; key: string; name: string; depth: number; n: number | null; open: boolean; shot: boolean }
    | { t: "sound"; x: LibSound; depth: number; mine: boolean }
    | { t: "note"; text: string; depth: number }
    | { t: "preset"; name: string; depth: number }
    | { t: "fx"; name: string; icon: string; what: { type: string; name?: string; code?: string }; depth: number };

  // Effects: the mixer's own, the sound scripts, and an empty plugin slot. Nothing to fetch.
  const EFFECTS = [
    ...DAW_ADDABLE.filter((k) => FX[k]).map((k) => ({ name: FX[k].label, icon: "eq", what: { type: k as string } })),
    ...DSP_PRESETS.map((d) => ({ name: d.name, icon: "dsp", what: { type: "dsp", name: d.name, code: d.code } })),
    { name: "Plugin (web address)", icon: "plug", what: { type: "wam" } },
  ];
  const payloadOf = (x: LibSound): Payload => (x.kind === "midi" ? { kind: "midi", sound: x } : { kind: "sound", sound: x });

  const rows = $derived.by<Row[]>(() => {
    const out: Row[] = [];
    const walk = (node: SoundNode, depth: number, mine: boolean, prefix: string) => {
      for (const d of node.dirs) {
        const on = !!q || terms.length > 0 || isOpen(d.key);
        out.push({ t: "dir", key: d.key, name: d.name, depth, n: d.n, open: on, shot: prefix === "shot:" });
        if (on) walk(d.node, depth + 1, mine, prefix);
      }
      for (const x of node.sounds) out.push({ t: "sound", x, depth, mine });
    };
    const tree = (list: LibSound[], prefix: string, mine: boolean, empty: string) => {
      if (!list.length) { out.push({ t: "note", text: empty, depth: 1 }); return; }
      const t = soundTree(terms.length ? list.filter((x) => readMatches(reads.get(x.src), terms)) : list, prefix, q);
      if (!t.n) out.push({ t: "note", text: "Nothing matches.", depth: 1 }); else walk(t, 1, mine, prefix);
    };
    // The JR!TER synth's presets: always here, nothing to fetch
    const hits = terms.length ? [] : PRESETS.filter((p) => matches({ name: p.name } as LibSound, q, "JR!TER synth"));
    const synthOpen = isOpen("jsynth") || (!!q && hits.length > 0);
    out.push({ t: "dir", key: "jsynth", name: "JR!TER synth", depth: 0, n: hits.length, open: synthOpen, shot: false });
    if (synthOpen) for (const p of hits) out.push({ t: "preset", name: p.name, depth: 1 });
    // Effects
    const fxHits = terms.length ? [] : EFFECTS.filter((e) => matches({ name: e.name } as LibSound, q, "Effects"));
    const fxOpen = isOpen("fx") || (!!q && fxHits.length > 0);
    out.push({ t: "dir", key: "fx", name: "Effects", depth: 0, n: fxHits.length, open: fxOpen, shot: false });
    if (fxOpen) for (const e of fxHits) out.push({ t: "fx", name: e.name, icon: e.icon, what: e.what, depth: 1 });
    // One-shots
    const shotsOpen = isOpen("oneshots") || !!q || terms.length > 0;
    if (!share) out.push({ t: "dir", key: "oneshots", name: "One-shots", depth: 0, n: shots ? shots.length : null, open: shotsOpen, shot: false });
    if (!share && shotsOpen && shots) tree(shots, "shot:", true, "No one-shots yet. Add files or a folder, or drop them here.");
    // This PC
    if (hasPc) {
      const on = isOpen("thispc") || (!!q && pc !== null);
      out.push({ t: "dir", key: "thispc", name: "This PC", depth: 0, n: pc ? pc.length : null, open: on, shot: false });
      if (on && pc) tree(pc, "pcd:", false, "No sounds here. Link a folder in This PC settings, with the mode Link.");
    }
    // Samples: waiting renders, then each song's takes and vocals
    const samplesOpen = isOpen("samples") || ((!!q || terms.length > 0) && songs !== null);
    out.push({ t: "dir", key: "samples", name: "Samples", depth: 0, n: songs ? songs.length + (share ? 0 : 1) : null, open: samplesOpen, shot: false });
    if (samplesOpen && songs) {
      const branch = (key: string, name: string, list: LibSound[] | undefined) => {
        const hits = list ? list.filter((x) => matches(x, q, name) && (!terms.length || readMatches(reads.get(x.src), terms))) : null;
        const on = isOpen(key) || ((!!q || terms.length > 0) && !!list);
        out.push({ t: "dir", key, name, depth: 1, n: hits ? hits.length : null, open: on, shot: false });
        if (on && hits) {
          if (hits.length) for (const x of hits) out.push({ t: "sound", x, depth: 2, mine: false });
          else out.push({ t: "note", text: q ? "Nothing matches." : "Nothing here yet.", depth: 2 });
        }
      };
      if (!share) branch("renders", "Renders waiting", kids.renders);
      for (const s of songs) branch(`song:${s.id}`, s.title, kids[String(s.id)]);
    }
    return out;
  });

  // ---- adding sounds ---------------------------------------------------------------------
  async function bring(files: File[]) {
    if (!files.length) return;
    try {
      const r = await uploadSamples(files, (n, of, name) => { busy = `Adding ${n} of ${of}: ${name}`; });
      busy = "";
      const msg = [r.added ? `${r.added} ${r.added === 1 ? "sound" : "sounds"} added` : "", r.skipped ? `${r.skipped} not sounds, skipped` : "", r.failed ? `${r.failed} failed` : ""].filter(Boolean).join(", ");
      toast(msg || "Nothing to add.");
    } catch (e) {
      busy = ""; toast(e instanceof Error && e.message === "signin" ? "Sign in to JR!TER to keep your sounds." : `Could not add them. ${e instanceof Error ? e.message : ""}`);
    }
    if (!isOpen("oneshots")) { open = [...open, "oneshots"]; keep(); }
    reload("oneshots");
  }
  function picked(e: Event) {
    const el = e.currentTarget as HTMLInputElement;
    const f = [...(el.files || [])]; el.value = "";
    bring(f);
  }
  // A drop of sound files (or a whole folder) anywhere on the Browser.
  const dropHasFiles = (e: DragEvent) => [...(e.dataTransfer?.types || [])].includes("Files");
  function dragOver(e: DragEvent) { if (!share && dropHasFiles(e)) { e.preventDefault(); over = true; } }
  async function drop(e: DragEvent) {
    over = false;
    if (share) return;
    const dt = e.dataTransfer;
    if (!dt || (!dt.items?.length && !dt.files?.length)) return;
    e.preventDefault();
    const files: File[] = [];
    const walk = async (entry: FileSystemEntry, path: string) => {
      if (entry.isFile) await new Promise<void>((ok) => (entry as FileSystemFileEntry).file((f) => { (f as File & { _path?: string })._path = path + f.name; files.push(f); ok(); }, () => ok()));
      else if (entry.isDirectory) {
        const rd = (entry as FileSystemDirectoryEntry).createReader();
        const next = () => new Promise<FileSystemEntry[]>((ok) => rd.readEntries(ok, () => ok([])));
        for (let b = await next(); b.length; b = await next()) for (const c of b) await walk(c, `${path}${entry.name}/`);
      }
    };
    const entries = [...dt.items].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter((x): x is FileSystemEntry => !!x);
    if (entries.length) for (const en of entries) await walk(en, ""); else files.push(...dt.files);
    bring(files.filter(isSound));
  }

  // ---- arranging the one-shots ----------------------------------------------------------
  const pathOf = (key: string) => key.slice(5, -1).split("/").join(" / ");   // "shot:A/B/" -> "A / B"
  const inside = (folder: string, path: string) => folder === path || folder.startsWith(`${path} / `);
  const tidy = (t: string) => t.split("/").map((p) => p.trim()).filter(Boolean).join(" / ");
  async function moveFolder(from: string, to: string, says: string) {
    const list = (shots || []).filter((x) => inside(x.folder || "", from));
    if (!list.length) return;
    busy = `${says}…`;
    const ok = await each(list, (x) => changeSample(x.id!, { folder: (to + (x.folder || "").slice(from.length)).replace(/^ \/ /, "") }), (n, of) => { busy = `${says}: ${n} of ${of}`; });
    busy = "";
    toast(ok === list.length ? `${says}.` : `${says}, but ${list.length - ok} would not move.`);
    reload("oneshots");
  }
  async function deleteFolder(path: string) {
    const list = (shots || []).filter((x) => inside(x.folder || "", path));
    busy = `Deleting ${path}…`;
    await each(list, (x) => removeSample(x.id!));
    busy = "";
    toast(`Deleted ${path} (${list.length} ${list.length === 1 ? "sound" : "sounds"}).`, "", { label: "Undo", run: async () => { await each(list, (x) => restoreSample(x.id!)); reload("oneshots"); } });
    reload("oneshots");
  }
  async function deleteSound(x: LibSound) {
    await removeSample(x.id!);
    toast(`Deleted ${x.name}.`, "", { label: "Undo", run: () => restoreSample(x.id!).then(() => reload("oneshots")) });
    reload("oneshots");
  }
  function startRename(key: string) {
    renaming = key;
    requestAnimationFrame(() => { const f = box?.querySelector<HTMLInputElement>(".rename"); f?.focus(); f?.select(); });
  }
  async function renameDone(value: string, keepIt: boolean) {
    const was = renaming; renaming = null;
    if (!keepIt || !was) return;
    if (was.startsWith("shot:")) {
      const from = pathOf(was), to = tidy(value);
      if (!to || to === from) return;
      if (inside(to, from)) return toast("A folder can't go inside itself.");
      return moveFolder(from, to, `Moved ${from} to ${to}`);
    }
    const x = (shots || []).find((s) => `sound:${s.id}` === was), name = value.trim();
    if (!x || !name || name === x.name) return;
    if (await changeSample(x.id!, { name })) { toast(`Renamed to ${name}.`); reload("oneshots"); }
  }
  function renameKey(e: KeyboardEvent) {
    const el = e.target as HTMLInputElement;
    if (e.key === "Enter") { e.preventDefault(); renameDone(el.value, true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); renameDone(el.value, false); }
  }

  // ---- keys: arrows move through the rows, Right opens a folder, Left closes it ----------
  function treeKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (!t.classList.contains("main")) return;
    const all = [...(box?.querySelectorAll<HTMLElement>(".main") || [])];
    const i = all.indexOf(t);
    if (e.key === "ArrowDown") { all[i + 1]?.focus(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { all[i - 1]?.focus(); e.preventDefault(); }
    else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && t.dataset.dir) {
      const want = e.key === "ArrowRight";
      if (isOpen(t.dataset.dir) !== want && !q) { toggle(t.dataset.dir); e.preventDefault(); }
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="browser" class:over data-daw="browser" ondragover={dragOver} ondragleave={() => (over = false)} ondrop={drop}>
  <div class="head">
    <span class="title">Browser</span>
    {#if !share}
    <button class="icon-btn sm" onclick={() => fileInput?.click()} title="Add sound files to your one-shots" aria-label="Add sound files"><Icon name="plus" size={16} /></button>
    <button class="icon-btn sm" onclick={() => dirInput?.click()} title="Add a whole folder to your one-shots" aria-label="Add a folder of sounds"><Icon name="folder" size={16} /></button>
    <button class="icon-btn sm" class:on={editing} aria-pressed={editing} onclick={() => { editing = !editing; renaming = null; if (editing && !isOpen("oneshots")) toggle("oneshots"); }}
            title={editing ? "Done arranging" : "Arrange your one-shots: rename and delete folders and sounds"} aria-label="Arrange one-shots"><Icon name="edit" size={16} /></button>
    {/if}
  </div>
  <input bind:this={fileInput} type="file" multiple accept="audio/*,.wav,.aif,.aiff,.flac,.mp3,.ogg,.opus,.m4a,.mid,.midi" hidden onchange={picked} />
  <input bind:this={dirInput} type="file" multiple hidden onchange={picked} {...{ webkitdirectory: true }} />
  {#if editing}<p class="doc">Rename a folder to move it: a / nests it. Deleting can be undone.</p>{/if}
  <input class="field search" type="search" placeholder="Search sounds" aria-label="Search sounds by name or folder. Also note:C3, key:Am, bpm:124, type:loop" title="Also: note:C3  key:Am  bpm:124  type:loop" bind:value={query} data-daw="browser-search" />
  {#if busy}<p class="doc" role="status">{busy}</p>{/if}
  {#if problem}<p class="err">{problem}</p>{/if}

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="tree" role="tree" aria-label="Sounds" bind:this={box} onkeydown={treeKey} tabindex="-1">
    {#each rows as r, k (r.t === "dir" ? "d" + r.key : r.t === "sound" ? "s" + k + r.x.src : r.t === "preset" ? "p" + r.name : r.t === "fx" ? "f" + k + r.name : "n" + k)}
      {#if r.t === "dir"}
        {@const arrange = editing && r.shot}
        {#if renaming === r.key}
          <div class="line" style="--depth:{r.depth}"><span class="car"></span>
            <input class="field rename" value={pathOf(r.key)} aria-label="Folder name; a / nests it" onkeydown={renameKey} onblur={(e) => renaming && renameDone(e.currentTarget.value, true)} /></div>
        {:else}
          <div class="line dirrow" style="--depth:{r.depth}">
            <button class="main dir" role="treeitem" aria-selected="false" aria-expanded={r.open} data-dir={r.key} onclick={() => toggle(r.key)}>
              <span class="car" class:open={r.open} aria-hidden="true"><Icon name="chev-right" size={12} /></span>
              <span class="name">{r.name}</span>
              {#if r.n != null}<span class="count">{r.n}</span>{/if}
              {#if asking.includes(r.key)}<span class="spin" role="status" aria-label="Loading"></span>{/if}
            </button>
            {#if arrange}
              <span class="acts on">
                <button class="icon-btn sm" onclick={() => startRename(r.key)} title="Rename or move: a / nests it" aria-label="Rename the folder {r.name}"><Icon name="edit" size={14} /></button>
                <button class="icon-btn sm" onclick={() => deleteFolder(pathOf(r.key))} title="Delete the folder and its sounds (Undo brings them back)" aria-label="Delete the folder {r.name}"><Icon name="trash" size={14} /></button>
              </span>
            {/if}
          </div>
        {/if}
      {:else if r.t === "sound"}
        {@const x = r.x}
        {@const midi = x.kind === "midi"}
        {@const arrange = r.mine && editing}
        {#if renaming === `sound:${x.id}`}
          <div class="line" style="--depth:{r.depth}"><span class="ic" aria-hidden="true"><Icon name="wave" size={14} /></span>
            <input class="field rename" value={x.name} aria-label="Name of the sound" onkeydown={renameKey} onblur={(e) => renaming && renameDone(e.currentTarget.value, true)} /></div>
        {:else}
          {@const rd = reads.get(x.src)}
          <div class="line sound" style="--depth:{r.depth}" use:seen={x}>
            <span class="ic" aria-hidden="true"><Icon name={KIND_ICON[x.kind] || "songs"} size={14} /></span>
            <button class="main snd" role="treeitem" aria-selected="false" use:dragSource={{ payload: () => payloadOf(x), label: x.name, icon: KIND_ICON[x.kind] || "wave" }}
                    onclick={() => tapSound(x, rd?.type === "oneshot")} title={midi ? "A MIDI file: tap to make a pattern, or drag it onto the Roll" : "Tap to hear and add it, or hold and drag it where it should go"} aria-label="{x.name}: add or hear" data-daw="sound-row"><span class="name">{x.name}</span>
            {#if rd?.type === "oneshot"}
              <span class="read note" data-daw="sound-read" style="opacity:{opacityOf(rd.fit)}" title="One-shot. Sounds like {rd.name}{rd.cents ? `, ${Math.abs(rd.cents)} cents ${rd.cents > 0 ? "sharp" : "flat"}` : ""}">{rd.name}</span>
            {:else if rd?.type === "loop"}
              <span class="read key" data-daw="sound-read" style="opacity:{opacityOf(rd.keyFit)}" title="Loop. Sounds like {rd.name.replace(/m$/, " minor")}{rd.name.endsWith("m") ? "" : " major"}">{rd.name}</span>
              <span class="read bpm" data-daw="sound-read" style="opacity:{opacityOf(rd.bpmFit)}" title="About {rd.bpm} BPM">{rd.bpm}</span>
            {/if}
            <span class="len">{midi ? "MIDI" : mmss(x.seconds)}</span>
            </button>
            {#if heardKey === x.id}
              <button class="icon-btn sm" onclick={() => project.tryOut(payloadOf(x))} title="Add it" aria-label="Add {x.name}…" data-daw="sound-add"><Icon name="plus" size={14} /></button>
            {/if}
            {#if arrange}
              <span class="acts on">
                <button class="icon-btn sm" onclick={() => startRename(`sound:${x.id}`)} title="Rename" aria-label="Rename {x.name}"><Icon name="edit" size={14} /></button>
                <button class="icon-btn sm" onclick={() => deleteSound(x)} title="Delete (Undo brings it back)" aria-label="Delete {x.name}"><Icon name="trash" size={14} /></button>
              </span>
            {/if}
          </div>
        {/if}
      {:else if r.t === "preset"}
        <div class="line sound" style="--depth:{r.depth}">
          <span class="ic" aria-hidden="true"><Icon name="eq" size={14} /></span>
          <button class="main snd" role="treeitem" aria-selected="false" use:dragSource={{ payload: () => ({ kind: "jsynth", preset: r.name }), label: r.name, icon: "eq" }}
                  onclick={() => { project.hearPreset(r.name); project.tryOut({ kind: "jsynth", preset: r.name }); }} title="Tap to hear and add it, or hold and drag it where it should go" aria-label="{r.name}: add or hear" data-daw="preset-row"><span class="name">{r.name}</span></button>
        </div>
      {:else if r.t === "fx"}
        <div class="line sound" style="--depth:{r.depth}">
          <span class="ic" aria-hidden="true"><Icon name={r.icon} size={14} /></span>
          <button class="main snd" role="treeitem" aria-selected="false" use:dragSource={{ payload: () => ({ kind: "fx", ...r.what }), label: r.name, icon: r.icon }}
                  onclick={() => project.tryOut({ kind: "fx", ...r.what })} title="Tap to add it to the picked track, or hold and drag it onto a mixer strip" aria-label="{r.name}: add" data-daw="fx-row"><span class="name">{r.name}</span></button>
        </div>
      {:else}
        <p class="doc note" style="--depth:{r.depth}">{r.text}</p>
      {/if}
    {/each}
  </div>
  {#if share}<p class="doc" data-daw="guest-note">You are in a friend's song: use its takes and vocals here. One-shots already in the song play for you too.</p>{/if}
</div>

<style>
  .browser { display: flex; flex-direction: column; gap: var(--s2); min-width: 0; min-height: 0; border-radius: var(--r-md); }
  .browser.over { outline: 2px dashed var(--accent); outline-offset: 2px; }
  .head { display: flex; align-items: center; gap: var(--s1); }
  .title { flex: 1; font-weight: 600; font-size: var(--t-md); }
  .search { width: 100%; height: 32px; font-size: var(--t-sm); }
  .doc { margin: 0; color: var(--text-3); font-size: var(--t-sm); }
  .doc.note { padding: var(--s1) var(--s2) var(--s1) calc(var(--s2) + var(--depth) * var(--s4)); }
  .err { margin: 0; color: var(--bad); font-size: var(--t-sm); }
  .tree {
    display: flex; flex-direction: column; overflow: auto; max-height: 60vh; min-height: 120px;
    border: 1px solid var(--line); border-radius: var(--r-md); background: var(--well); padding: var(--s1);
  }
  .line { display: flex; align-items: center; gap: var(--s1); min-height: 32px; padding-left: calc(var(--depth) * var(--s4)); border-radius: var(--r-sm); }
  .line:focus-within { background: color-mix(in srgb, var(--accent) 8%, transparent); }
  @media (hover: hover) {
    .line:hover { background: color-mix(in srgb, var(--accent) 8%, transparent); }
  }
  .main {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--s2); height: 32px; padding: 0 var(--s2);
    background: none; border: 0; color: var(--text); font: inherit; font-size: var(--t-sm); text-align: left; cursor: pointer;
    border-radius: var(--r-sm);
  }
  .main:disabled { cursor: default; color: var(--text-2); }
  /* one line per sound however narrow the sidebar: the name is cut short (the whole name is its tooltip) */
  .main { white-space: nowrap; overflow: hidden; }
  .main.snd { display: flex; align-items: center; gap: var(--s1); }
  @media (pointer: coarse) { .main.snd { height: 40px; } }
  .snd, .line.sound { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .main:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .main.dir { font-weight: 600; }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .car { display: inline-flex; width: 12px; color: var(--text-3); transition: transform var(--fast); }
  .car.open { transform: rotate(90deg); }
  .read { flex: none; padding: 0 var(--s2); height: 18px; line-height: 18px; border: 1px solid var(--line-2); font-size: var(--t-xs); color: var(--text-2); font-variant-numeric: tabular-nums; transition: opacity var(--fast); }
  .read.note { border-radius: 9px; }
  .read.key, .read.bpm { border-radius: var(--r-sm); }
  .count, .len { color: var(--text-3); font-size: var(--t-xs); font-variant-numeric: tabular-nums; }
  .ic { display: inline-flex; width: 18px; justify-content: center; color: var(--text-3); }
  .acts { display: inline-flex; gap: var(--s1); opacity: 0; transition: opacity var(--fast); }
  .line:focus-within .acts, .acts.on { opacity: 1; }
  @media (hover: hover) {
    .line:hover .acts { opacity: 1; }
  }
  @media (pointer: coarse) { .acts { opacity: 1; } .main, .line { min-height: 40px; height: 40px; } }
  @media (pointer: fine) {
    .acts :global(.btn.sm) { height: 26px; padding: 0 var(--s2); }
    .acts :global(.icon-btn.sm) { width: 26px; height: 26px; }
  }
  .rename { flex: 1; min-width: 0; height: 28px; font-size: var(--t-sm); }
  .spin { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--line-2); border-top-color: var(--accent); animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation: none; } .car { transition: none; } .read { transition: none; } }
</style>
