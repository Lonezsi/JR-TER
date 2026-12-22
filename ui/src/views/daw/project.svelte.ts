/* One open DAW project on the #/daw screen.
 *
 * The song is plain data (web/daw/midi.js), kept under the browser key the classic daw.html
 * used (web/daw/project.js), so old projects open, and it plays through the one engine
 * (web/daw/transport.js).
 *
 * The song object is kept raw: the engine reads it on every tick, and a reactive proxy
 * would make each read cost. Anything on screen reads it through `rev`, which every edit
 * moves on.
 */
import { createTransport, type Transport } from "../../../../web/daw/transport.js";
import { keyFor, defaultSong, loadProject, saveProject, keepProject } from "../../../../web/daw/project.js";
import { listProjects, createProject, renameProject, touchProject, duplicateProject, deleteProject, restoreProject, forgetDeleted, binList, projectKey, openId, setOpen, migrate, uniqueName } from "../../../../web/daw/projects.js";
import type { ProjectEntry, BinEntry } from "../../../../web/daw/projects.js";
import { fileList, fileGet, filePost, filePut, fileDelete, graveRestore, graveForget, remoteId, isRemote } from "./projectFiles";
import { me, isGuest } from "$lib/app.svelte";
import type { DawSong } from "../../../../web/daw/preview";
import { ensureMix, FX, type MixFx } from "../../../../web/daw/mixer.js";
import { addFxTo } from "../../../../web/daw/fxops.js";
import type { Payload } from "$lib/dragdrop.svelte";
import { loopLen } from "../../../../web/daw/transport.js";
import { recordedNote, stepOf } from "../../../../web/daw/keyplay.js";
import { loadSnap } from "../../../../web/daw/snap.js";
import type { Levels, PluginStatus } from "../../../../web/daw/transport.js";
import { toast } from "$lib/toast.svelte";
import { playSlice, sampleEnd, cleanSample, type Sample } from "../../../../web/daw/sampler.js";
import { addSamplerTo, resampledSample, sampleOf } from "../../../../web/daw/samplerops.js";
import { presetSynth } from "../../../../web/daw/jsynth.js";
import { setSound, soundOf, jsynthTrack, type SoundChoice } from "../../../../web/daw/soundops.js";
import { mySamples, type LibSound } from "../../../../web/daw/library.js";
import { isPc, keepPcSound } from "../../../../web/daw/thispc.js";
import { encodeWav } from "../../../../web/daw/bounce.js";
import { parseMidi, writeMidi, songToText, textToSong, midiToSong } from "../../../../web/daw/midi.js";
import { addPattern, allNotes, cloneTrack } from "../../../../web/daw/pattern.js";
import { rackStep, cellCount, rollViewOf, newTrack } from "../../../../web/daw/rackops.js";
import { chordsToTrack } from "../../../../web/daw/chordops.js";
import { runOnTrack, type DawScript } from "../../../../web/daw/scriptops.js";
import type { ChordNote } from "../../../../web/daw/chords.js";
import { createHistory } from "../../../../web/daw/history.js";
import { renderBounce, keepBounce } from "../../../../web/daw/bouncer.js";
import type { RenderOpts } from "../../../../web/daw/bouncer.js";
import { startTogether, apiPrefix, type Together, type Person } from "../../../../web/daw/together.js";
import { songFromLibrary, fetchSongParts } from "../../../../web/daw/fromsong.js";
import { instrumentFor } from "../../../../web/daw/synth.js";
import { songNotes } from "../../../../web/daw/playlist.js";
import { emit } from "$lib/bus";
import { go, href } from "$lib/router.svelte";
import { shell } from "../../shell/state.svelte";
import { reads, readBuffer } from "$lib/audio/soundreads.svelte";

/** The DAW's views, in their order (old ?view= links name them), with the app's icon for each.
 *  The Script is a dialog on the Roll since revamp 6/9 (scriptSheet.ts); ?v=script opens it there.
 *  So are the Chords since revamp 7/9 (chordSheet.ts); ?v=chords opens them there. */
export const VIEWS = [
  { value: "roll", label: "Roll", icon: "roll" },
  { value: "song", label: "Layout", icon: "timeline" },
  { value: "mixer", label: "Mixer", icon: "mixer" },
  { value: "render", label: "Render", icon: "render" },
] as const;
export type DawView = (typeof VIEWS)[number]["value"];
export const isView = (v: string | undefined): v is DawView => VIEWS.some((x) => x.value === v);

/** bar:beat, both from 1, as FL's song position. */
export const barBeat = (beat: number) => {
  const b = Math.max(0, beat);
  return `${Math.floor(b / 4) + 1}:${Math.floor(b % 4) + 1}`;
};

/** The project open on the #/daw screen, for the app's sidebar (DawRail.svelte); null elsewhere. */
export const dawNow = $state<{ project: DawProject | null }>({ project: null });

/** Save a file the browser offers as a download. */
/** The Render tab's settings. */
export type RenderSettings = { what: "pattern" | "song" | "loop"; tail: number; normalize: boolean; stems: boolean; where: "keep" | "download" };
const RENDERS_KEPT = 4;
export type RenderResult = { bytes: Uint8Array; secs: number; peak: number; wave: number[]; at: number; what: string };
const RENDER_KEY = "jriter-daw:render";
function loadRender(): RenderSettings {
  const d: RenderSettings = { what: "song", tail: 2, normalize: false, stems: false, where: "keep" };
  try {
    const j = JSON.parse(localStorage.getItem(RENDER_KEY) || "{}");
    return { what: ["pattern", "song", "loop"].includes(j.what) ? j.what : d.what, tail: Number.isFinite(j.tail) ? Math.max(0, Math.min(8, j.tail)) : d.tail,
      normalize: j.normalize === true, stems: j.stems === true, where: j.where === "download" ? "download" : "keep" };
  } catch { return d; }
}
/** 160 peak bars of a channel, 0..1, for the little waveform. */
/** What you trimmed in the Add window comes with the sound onto its new track. */
function keepTrim(to: Sample | undefined, from?: Sample | null) {
  if (!to || !from) return;
  to.start = from.start; to.end = from.end; to.slices = [...from.slices];
  if (from.seconds && !to.seconds) to.seconds = from.seconds;
}
function waveOf(ch: Float32Array, n = 160): number[] {
  const out: number[] = [], step = Math.max(1, Math.floor(ch.length / n));
  for (let i = 0; i < n; i++) { let p = 0; for (let j = i * step, e = Math.min(ch.length, j + step); j < e; j++) { const a = Math.abs(ch[j]); if (a > p) p = a; } out.push(Math.min(1, p)); }
  return out;
}
function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class DawProject {
  /** Where the open project's working copy is kept in this browser. */
  key = "";
  /** The loose DAW's open project ("l<ms>" in this browser, "s<n>" on the account); null for a library song's. */
  fileId: string | null = null;
  /** Its name, editable in the header. */
  name = $state("");
  /** The loose DAW's projects (the Projects list) and, for a guest, the browser's bin. */
  files = $state.raw<ProjectEntry[]>([]);
  bin = $state.raw<BinEntry[]>([]);
  /** Signed in: the loose DAW's projects live on the account, the browser keeps a copy. */
  private remote = false;
  private pushTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private pushFailed = false;
  /** The library song this is the project of, or undefined for the loose project. */
  readonly songId: string | undefined;
  /** Set when a friend works on the owner's song through that share (#/shared/SHARE/daw/ID). */
  readonly share: string | undefined;
  /** Undo and Redo are there to press. */
  canUndo = $state(false);
  canRedo = $state(false);
  /** Who else is in this song's project right now (with a songId: together.js). */
  people = $state.raw<Person[]>([]);
  offline = $state(false);
  bouncing = $state(false);
  /** The Render tab's settings (remembered in this browser) and what the last render made. */
  render = $state<RenderSettings>(loadRender());
  /** This visit's renders, newest first: a few, to hear two mixes side by side. Kept in memory only
   *  (the kept ones are in the song's versions or the Inbox), so at most RENDERS_KEPT and about 150 MB. */
  renders = $state.raw<RenderResult[]>([]);
  get last(): RenderResult | null { return this.renders[0] ?? null; }
  /** The view on screen, told to friends ("X is on the mixer"). Set by the screen. */
  view = "song";
  private history = createHistory();
  private together: Together | null = null;
  private started = false;
  private ready = false;
  private asked: { version?: string; from?: string } | null = null;
  song: DawSong = $state.raw(defaultSong());
  /** Moves on with every change to the song, so the screen knows to read it again. */
  rev = $state(0);
  playing = $state(false);
  /** Notes played on the computer keyboard go into the pattern (KeyPlay.svelte's Rec). */
  recording = $state(false);
  /** Keys held down while recording: the Roll draws them as growing notes until they are released and become real ones. */
  held = $state<{ pitch: number; from: number; track: number }[]>([]);
  looping = $state(true);
  /** Bars picked on the Layout's ruler ({from, to}): while they are, Play loops them, in song mode, and the
   *  song's own loop waits. Not saved: it is a selection, not part of the song. */
  spanLoop = $state.raw<{ from: number; to: number } | null>(null);
  /** The beat the readout shows: where Play starts, or where the music is. */
  pos = $state(0);
  /** The Layout's playhead, in song beats; -1 while nothing plays. */
  head = $state(-1);
  /** The drum grid's playing step (0-15), -1 while nothing plays. */
  step = $state(-1);
  /** Set by the sound picker's "Pick from the sidebar": the next sound added becomes that track's sound. */
  swapTo: number | null = null;
  /** Set by the drum grid's Sample button: the next sound added becomes a drum grid channel. */
  pendingRack = false;
  /** Set by the screen: opens a DAW view (the sidebar jumps to the Roll's drum grid after "Drum"). */
  onview: ((view: string) => void) | null = null;
  /** What the Add dialog is open on (AddSound.svelte): a sound, a MIDI file, a synth preset or an effect. */
  adding = $state.raw<Payload | null>(null);
  /** The track whose instrument window is open (InstrumentDialog.svelte), null when it is shut. */
  editing = $state<number | null>(null);
  /** While a dialog tries a sound that is not in the song yet, the computer keyboard plays this instead of the picked track. */
  keyTrack: Record<string, unknown> | null = null;
  /** The sound the Add window is on, as a sample you can trim before adding (the same object keyTrack plays). */
  draft = $state.raw<Sample | null>(null);
  cue = 0;
  /** The meters while the music plays (dB, -60 is silence), null when it doesn't. */
  levels = $state.raw<Levels | null>(null);
  /** The picked track, shared by the views (the mixer's strip, the roll's track). */
  sel = $state(0);
  /** What the Layout paints with next ("t3": an audio clip of track 3's sound), set by the Browser's "Place on the Layout". */
  paintWith: string | null = null;
  readonly tp: Transport;
  private lastHear: { stop(): void } | null = null;
  private chordHear: (() => void) | null = null;
  private raf = 0;
  private saveTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private unlisten: () => void;

  constructor(songId?: string, share?: string) {
    this.songId = songId || undefined;
    this.share = (songId && share) || undefined;
    // A friend's copy is kept apart from a song of their own with the same number.
    if (this.songId) {
      this.key = this.share ? `${keyFor(songId)}:share:${this.share}` : keyFor(songId);
      this.song = loadProject(localStorage, this.key) ?? defaultSong();
    } else {
      this.remote = !isGuest() && !!me();
      this.pickLoose();
    }
    this.history.reset(this.snap());
    this.tp = createTransport({
      song: () => (this.spanLoop && ((this.song as { clips?: unknown[] }).clips || []).length ? { ...this.song, mode: "song", loop: this.spanLoop } : this.song),
      shareId: this.share,
      toast: (text: string) => toast(text),
      onPlay: () => { this.playing = true; this.frame(); },
      onStop: () => { this.playing = false; this.recording = false; this.held = []; cancelAnimationFrame(this.raf); this.pos = this.cue; this.levels = null; this.head = -1; this.step = -1; },
    });
    // The same project open in another tab and saved there: show what it saved.
    const fromElsewhere = (e: StorageEvent) => {
      if (e.key !== this.key || !e.newValue || this.playing) return;
      const s = loadProject(localStorage, this.key);
      if (s) { this.replace(s, false); this.history.reset(this.snap()); this.told(); }
    };
    addEventListener("storage", fromElsewhere);
    this.unlisten = () => removeEventListener("storage", fromElsewhere);
    // A library song's project is kept on the server too, and friends can be in it with you.
    if (this.songId) {
      this.together = startTogether({
        songId: this.songId,
        shareId: this.share,
        getText: () => songToText(this.song),
        applyText: (text) => { this.replace(textToSong(text), false); this.history.reset(this.snap()); this.told(); },
        getCursor: () => ({ tab: this.view, track: this.sel, beat: null }),
        onPeople: (list) => { this.people = list; },
        onStatus: (s) => { this.offline = s === "offline"; },
        onReady: () => { this.ready = true; this.openAsked(); },
        isBlank: () => this.isEmpty() && this.song.bpm === defaultSong().bpm,
      });
    }
  }

  // ---- the loose DAW's named projects ------------------------------------------------------------
  /** Open the project this browser had open (or the newest, or a new one), without waiting for the server. */
  private pickLoose() {
    let id: string | null = null;
    try {
      migrate(localStorage);
      const list = listProjects(localStorage), open = openId(localStorage);
      id = open && (list.some((p) => p.id === open) || (isRemote(open) && localStorage.getItem(projectKey(open)) !== null)) ? open : list[0]?.id ?? null;
      if (!id && !this.remote) id = createProject(localStorage, "", "").id;
    } catch { /* storage is off or full: the project stays in memory */ }
    if (id) this.attach(id);
    else this.key = projectKey("unsaved");
  }
  private attach(id: string) {
    this.fileId = id; this.key = projectKey(id);
    this.song = loadProject(localStorage, this.key) ?? defaultSong();
    this.name = listProjects(localStorage).find((p) => p.id === id)?.name ?? this.name;
    setOpen(localStorage, id);
  }
  /** Signed in: bring this browser's projects to the account once, then show what the account has. */
  private async boot() {
    let moved = 0;
    try {
      for (const p of listProjects(localStorage)) {
        const text = localStorage.getItem(projectKey(p.id)) || "";
        if (!text && p.id !== this.fileId) { deleteProject(localStorage, p.id); forgetDeleted(localStorage, p.id); continue; }
        const f = await filePost(p.name, text);
        const nid = remoteId(f.id);
        try { localStorage.setItem(projectKey(nid), text); } catch { /* the account has it */ }
        deleteProject(localStorage, p.id); forgetDeleted(localStorage, p.id);
        if (text) moved++;
        if (this.fileId === p.id) { this.fileId = nid; this.key = projectKey(nid); setOpen(localStorage, nid); this.save(); }
      }
      await this.refreshFiles();
      const rev0 = this.rev;
      if (!this.fileId) {
        const first = this.files[0];
        if (first) await this.openProject(first.id);
        else { const f = await filePost("Untitled", ""); this.attach(remoteId(f.id)); this.name = f.name; await this.refreshFiles(); }
      } else if (isRemote(this.fileId)) {
        const f = await fileGet(this.fileId);
        if (f.text && this.rev === rev0 && f.text !== songToText(this.song)) { this.replace(textToSong(f.text), false); this.history.reset(this.snap()); this.told(); }
        this.name = f.name;
      }
      if (moved) toast(`Moved ${moved} D^W project${moved === 1 ? "" : "s"} from this browser to your account.`);
    } catch (e) {
      this.remote = false;
      if (!this.fileId) { try { this.attach(createProject(localStorage, "", "").id); } catch { /* in memory */ } }
      toast("Could not reach your D^W projects on the account. This one stays in this browser.");
    }
  }
  /** The Projects list, read again (from the account or the browser). */
  async refreshFiles() {
    if (this.songId) return;
    if (this.remote) {
      try { this.files = (await fileList()).map((f) => ({ id: remoteId(f.id), name: f.name, updated: f.updated_at * 1000 })); } catch { /* keep the last list */ }
    } else { this.files = listProjects(localStorage); this.bin = binList(localStorage); }
    const mine = this.files.find((f) => f.id === this.fileId);
    if (mine) this.name = mine.name;
  }
  private pushSoon() { clearTimeout(this.pushTimer || undefined); this.pushTimer = setTimeout(() => { void this.push(); }, 1500); }
  private async push() {
    clearTimeout(this.pushTimer || undefined); this.pushTimer = 0;
    const id = this.fileId;
    if (!this.remote || !isRemote(id)) return;
    try { await filePut(id, { text: songToText(this.song) }); this.pushFailed = false; }
    catch { if (!this.pushFailed) toast("Could not keep the project on your account. It stays in this browser.", "bad"); this.pushFailed = true; }
  }
  /** Make a project; answers its id. */
  async makeProject(name = "", text = ""): Promise<string | null> {
    try {
      await this.refreshFiles();
      const n = name.trim() || uniqueName(this.files);
      const id = this.remote ? remoteId((await filePost(n, text)).id) : createProject(localStorage, n, text).id;
      await this.refreshFiles();
      return id;
    } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not make a project."); return null; }
  }
  /** Switch to another project, saving this one first. */
  async openProject(id: string) {
    if (this.songId || id === this.fileId) return;
    this.stop();
    this.save(); await this.push();
    let text: string | null;
    try {
      if (isRemote(id)) { text = (await fileGet(id)).text ?? ""; try { localStorage.setItem(projectKey(id), text); } catch { /* cache only */ } }
      else text = localStorage.getItem(projectKey(id));
      const s = text ? textToSong(text) : defaultSong();
      this.fileId = id; this.key = projectKey(id); setOpen(localStorage, id);
      this.replace(s, false); this.sel = 0; this.history.reset(this.snap()); this.told();
    } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not open that project."); return; }
    await this.refreshFiles();
  }
  async renameTo(name: string) {
    const n = name.trim().slice(0, 80), id = this.fileId;
    if (!id || !n) { this.name = this.files.find((f) => f.id === id)?.name ?? this.name; return; }
    this.name = n;
    try { if (isRemote(id)) await filePut(id, { name: n }); else renameProject(localStorage, id, n); } catch { toast("Could not rename the project."); }
    await this.refreshFiles();
  }
  async duplicate(id: string) {
    try {
      const entry = this.files.find((f) => f.id === id);
      if (id === this.fileId) { this.save(); await this.push(); }
      if (isRemote(id)) await filePost(uniqueName(this.files, (entry?.name ?? "Project") + " copy"), (await fileGet(id)).text ?? "");
      else duplicateProject(localStorage, id);
      toast("Duplicated.");
    } catch { toast("Could not duplicate that project."); }
    await this.refreshFiles();
  }
  /** Delete a project into the bin; Undo brings it back. Deleting the open one opens the next. */
  async removeProject(id: string) {
    const entry = this.files.find((f) => f.id === id);
    if (!entry) return;
    if (id === this.fileId) {
      const next = this.files.find((f) => f.id !== id)?.id ?? (await this.makeProject());
      if (next) await this.openProject(next);
      if (this.fileId === id) return;
    }
    try {
      if (isRemote(id)) {
        const g = await fileDelete(id);
        try { localStorage.removeItem(projectKey(id)); } catch { /* cache only */ }
        toast(`Deleted "${entry.name}". It is in the Bin.`, "", { label: "Undo", run: async () => { try { await graveRestore(g); } catch { toast("Could not bring it back."); } await this.refreshFiles(); } });
      } else {
        deleteProject(localStorage, id);
        toast(`Deleted "${entry.name}".`, "", { label: "Undo", run: () => { restoreProject(localStorage, id); void this.refreshFiles(); } });
      }
    } catch { toast("Could not delete that project."); }
    await this.refreshFiles();
  }
  /** A guest's deleted project, back from the browser's bin. */
  async restoreDeleted(id: string) { restoreProject(localStorage, id); await this.refreshFiles(); }
  /** Gone for good (no bin): the Undo of a project that was only just made. */
  private async dropForever(id: string) {
    try {
      if (isRemote(id)) { await graveForget(await fileDelete(id)); try { localStorage.removeItem(projectKey(id)); } catch { /* cache */ } }
      else { deleteProject(localStorage, id); forgetDeleted(localStorage, id); }
    } catch { /* it stays in the list */ }
    await this.refreshFiles();
  }

  private frame = () => {
    cancelAnimationFrame(this.raf);
    if (!this.tp.playing) return;
    this.pos = this.tp.position();
    this.levels = this.tp.mix ? this.tp.mix.levels() : null;
    this.head = this.tp.songBeat();
    this.step = rackStep(this.tp.curBeat(), cellCount(this.song));
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Edit the song in place, then save it (a moment later, once) and let the screen know. */
  change(fn: (song: DawSong) => void) {
    fn(this.song);
    this.rev++;
    this.tp.syncGains();
    this.history.record(this.snap(), Date.now()); // wall time: History says when (merging only needs the gap)
    this.told();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 300);
  }
  save() {
    clearTimeout(this.saveTimer); this.saveTimer = 0;
    if (!saveProject(localStorage, this.key, this.song)) toast("Could not keep the project in this browser.", "bad");
    if (this.fileId) { if (this.remote && isRemote(this.fileId)) this.pushSoon(); else if (!isRemote(this.fileId)) touchProject(localStorage, this.fileId); }
    this.together?.saved();
  }
  /** Put another song in place without it being an edit of its own (Undo, Redo, a friend's save). */
  private replace(s: DawSong, keep = true) {
    this.song = s;
    this.sel = Math.max(0, Math.min(this.sel, s.tracks.length - 1));
    this.rev++;
    this.tp.syncGains();
    if (keep) { clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => this.save(), 300); }
  }
  /** While held, every edit is one Undo step (Chop's live preview; history.js hold). */
  holdHistory(on: boolean) { this.history.hold(on); }
  private told() { this.canUndo = this.history.canUndo; this.canRedo = this.history.canRedo; }
  /** Undo the last edit (Ctrl+Z). Edits less than half a second apart go back together. */
  undo() {
    const text = this.history.undo(this.snap());
    if (text === null) { toast("Nothing to undo."); return; }
    this.replace(JSON.parse(text) as DawSong); this.told();
  }
  /** Redo what Undo took back (Ctrl+Y, Ctrl+Shift+Z), until the next new edit. */
  redo() {
    const text = this.history.redo(this.snap());
    if (text === null) { toast("Nothing to redo."); return; }
    this.replace(JSON.parse(text) as DawSong); this.told();
  }
  /** The undo steps, for the History list: past oldest first, future the next Redo first (history.js). */
  historySteps() { return { ...this.history.steps(), now: this.snap() }; }
  /** n Undos (n < 0) or Redos (n > 0) at once: a row picked in the History list. */
  jump(n: number) {
    if (!n) return;
    const text = this.history.go(this.snap(), n);
    if (text === null) return;
    this.replace(JSON.parse(text) as DawSong); this.told();
  }
  /** The song as it is now, to put back with restore() (a toast's Undo) or with undo(). */
  snap() { return JSON.stringify(this.song); }
  restore(snap: string) {
    const s = JSON.parse(snap) as DawSong;
    this.change(() => { this.song = s; });
    this.sel = Math.max(0, Math.min(this.sel, s.tracks.length - 1)); // the picked track may be gone
  }
  /** Do an edit that takes something away, and say so with an Undo that puts it back. */
  removing(text: string, fn: (song: DawSong) => void) {
    const before = this.snap();
    this.change(fn);
    toast(text, "", { label: "Undo", run: () => this.restore(before) });
  }
  /** The song with its mixer filled in (ensureMix only fills in what's missing). */
  get mixed() { void this.rev; return ensureMix(this.song); }
  /** The plugins in the sound graph (empty before the first sound), and when they've settled. */
  plugins(): PluginStatus[] { return this.tp.mix ? this.tp.mix.plugins() : []; }
  pluginsReady(): Promise<unknown> { return this.tp.mix ? this.tp.mix.ready() : Promise.resolve(); }

  get bpm() { void this.rev; return this.song.bpm; }
  get bars() { void this.rev; return this.song.bars; }
  get tracks() { void this.rev; return this.song.tracks.length; }
  get mode(): "pattern" | "song" { void this.rev; return this.song.mode === "song" ? "song" : "pattern"; }
  get clips() { void this.rev; return ((this.song.clips as unknown[]) || []).length; }

  /** Hear a note of a track (a click on a key, a note just placed). */
  preview(track: unknown, note: unknown) {
    const i = this.song.tracks.indexOf(track as never);
    if (i < 0) return;
    this.tp.audio(); this.tp.syncGains();
    if (this.tp.ctx && this.tp.mix) this.tp.voice(track, note, this.tp.ctx.currentTime, 0.3, this.tp.mix.input(i));
  }
  /** A key held on the computer keyboard: the picked track's sound until the returned release. */
  keyOn(pitch: number, velocity: number): () => void {
    const tp = this.tp, i = this.sel, loose = this.keyTrack, t = loose || this.song.tracks[i];
    if (!t) return () => {};
    tp.audio(); tp.syncGains();
    if (!tp.ctx || !tp.mix) return () => {};
    const ctx = tp.ctx, gain = ctx.createGain();
    gain.connect(loose ? tp.mix.master() : tp.mix.input(i));
    tp.voice(t, { pitch, velocity }, ctx.currentTime, 8, gain);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const now = ctx.currentTime;
      try { gain.gain.setValueAtTime(gain.gain.value, now); gain.gain.linearRampToValueAtTime(0, now + 0.08); } catch { /* closed */ }
      setTimeout(() => { try { gain.disconnect(); } catch { /* gone */ } }, 200);
    };
  }
  /** A key played while recording becomes a note in the picked track's pattern, snapped to the Roll's grid. */
  keyRecord(pitch: number, velocity: number, from: number, to: number) {
    const t = this.song.tracks[this.sel];
    if (!t || this.mode !== "pattern") return;
    const note = recordedNote(from, to, stepOf(loadSnap(localStorage).roll), loopLen(this.song), pitch, velocity);
    this.change(() => { ((t.notes as unknown[]) ||= []).push(note); });
  }
  /** Rec: on starts Play when it is stopped; Stop turns it off. Only the pattern records. */
  setRecording(on: boolean) {
    if (on && this.mode !== "pattern") {
      this.setMode("pattern");
      toast("Play now plays the Pattern: Rec writes notes into it.", "", { label: "Undo", run: () => this.setMode("song") });
    }
    this.recording = on;
    if (!on) this.held = [];
    if (on && !this.tp.playing) this.play();
  }
  /** Where the playhead is inside the pattern, in beats (only while playing). */
  get beat() { return this.tp.playing ? this.tp.curBeat() % loopLen(this.song) : -1; }
  /** Put the song back as it was before a removal: its Undo toast. */
  undoToast(text: string, before: string) { toast(text, "", { label: "Undo", run: () => this.restore(before) }); }

  play() { this.tp.play(this.tp.cueFrom(this.cue)); }
  stop() { this.tp.stop(); }
  toggle() { if (this.tp.playing) this.stop(); else this.play(); }
  /** Where Play starts, in beats (a click on the Layout's ruler); playing, it jumps there. */
  setCue(beat: number) {
    this.cue = Math.max(0, beat);
    if (this.tp.playing) this.tp.play(this.tp.cueFrom(this.cue));
    else this.pos = this.cue;
  }
  setLooping(on: boolean) { this.tp.looping = on; this.looping = on; }
  setBpm(value: number) {
    const bpm = Math.min(300, Math.max(20, Math.round(value) || 120));
    if (bpm === this.song.bpm) return;
    const at = this.tp.curBeat();
    this.change((s) => { s.bpm = bpm; });
    if (this.tp.playing) this.tp.play(at % (this.song.bars * 4)); // keep the place, at the new tempo
  }
  setMode(mode: "pattern" | "song") {
    this.change((s) => { s.mode = mode; });
    if (mode === "song" && !this.clips) toast("Place a pattern on the Layout first.");
    if (this.tp.playing) this.tp.play(0);
  }

  // ---- the sampler (the Browser view) --------------------------------------------------------
  /** The sampler sound on track i, or null. */
  sampleOf(i: number): Sample | null { void this.rev; const t = this.song.tracks[i]; return t && t.sample ? (t.sample as Sample) : null; }
  /** The Layout takes the brush the Browser left for it, once. */
  takePaint() { const p = this.paintWith; this.paintWith = null; return p; }
  private stopHear() { try { this.lastHear?.stop(); } catch { /* already over */ } }
  /** Hear a JR!TER synth preset (a C major chord's root and fifth) on the master. */
  hearPreset(name: string) {
    const synth = presetSynth(name);
    if (!synth) return;
    this.tp.audio();
    const tp = this.tp;
    const syn = tp.synth;
    if (!tp.ctx || !tp.mix || !syn) return;
    const key = {}, t = tp.ctx.currentTime + 0.02;
    for (const [i, pitch] of [60, 67].entries()) syn.playNote({ instrument: "jsynth", pitch, time: t + i * 0.35, length: 0.7, velocity: 100, synth, voice: key }, tp.mix.master());
  }
  private failedAt = new Map<string, number>();
  /** Say a sound would not play: one toast per sound per 30 s, so a held key does not stack them. */
  private heardFail(src: string, e: unknown) {
    const now = Date.now();
    if (now - (this.failedAt.get(src) ?? -Infinity) < 30000) return;
    this.failedAt.set(src, now);
    const name = this.draft?.src === src ? this.draft.name : (this.song.tracks.map((t) => t.sample as Sample | undefined).find((x) => x?.src === src)?.name)
      ?? (this.adding?.kind === "sound" && this.adding.sound.src === src ? this.adding.sound.name : null)
      ?? decodeURIComponent(src.split("/").pop() || "that sound");
    toast(`Could not play ${name}: ${e instanceof Error && e.message ? e.message : "it would not load."}`, "bad");
  }
  /** Hear a library sound (its first four seconds) on the master. */
  hear(src: string) {
    const tp = this.tp;
    tp.audio(); tp.syncGains();
    tp.bufferOf(src).then((buf) => {
      this.stopHear();
      if (tp.ctx && tp.mix) this.lastHear = playSlice(tp.ctx, buf, { from: 0, to: 4, rate: 1 }, tp.ctx.currentTime + 0.02, 0, 100, tp.mix.master());
    }).catch((e) => this.heardFail(src, e));
  }
  /** Hear track i's sound from `from` to `to` (seconds) through its own mixer strip. */
  audition(i: number, from: number, to: number) {
    const tp = this.tp, s = this.sampleOf(i);
    if (!s) return;
    tp.audio(); tp.syncGains();
    tp.bufferOf(s.src).then((buf) => {
      this.stopHear();
      if (tp.ctx && tp.mix) this.lastHear = playSlice(tp.ctx, buf, { from, to, rate: 1 }, tp.ctx.currentTime + 0.02, 0, 100, tp.mix.input(i));
    }).catch((e) => this.heardFail(s.src, e));
  }
  /** A library sound becomes a sampler instrument (on the picked empty one, or a new track). */
  async addSampler(sound: LibSound, opts: { rack?: boolean; draft?: Sample | null } = {}): Promise<void> {
    if (isPc(sound.src)) { // a sound on this PC is kept in one-shots first: the song must play anywhere
      toast(`Adding ${sound.name} to your one-shots…`);
      try { const kept = await keepPcSound(sound, await mySamples()); if (kept) await this.addSampler(kept, opts); }
      catch (e) { toast(`Could not add ${sound.name}: ${e instanceof Error && e.message === "tray" ? "the tray app did not answer." : e instanceof Error ? e.message : "failed."}`); }
      return;
    }
    if (this.swapTo !== null && this.song.tracks[this.swapTo]) {
      const i = this.swapTo, smp = sampleOf(sound, reads.get(sound.src));
      this.swapTo = null;
      if (smp) { keepTrim(smp, opts.draft); this.setSound(i, { kind: "sample", sample: smp }); this.sel = i; }
      return;
    }
    this.swapTo = null;
    const rack = !!opts.rack || this.pendingRack;
    this.pendingRack = false;
    const before = this.snap(), was = this.sel;
    this.change((s) => {
      this.sel = addSamplerTo(s, this.sel, sound, reads.get(sound.src));
      keepTrim(s.tracks[this.sel].sample as Sample | undefined, opts.draft);
      // A one-shot opens on the drum grid by default; "Inst" asks for the piano roll, "Drum" for the grid.
      const t = s.tracks[this.sel] as unknown as { roll?: string };
      const want = rack ? "drums" : "piano";
      if (rollViewOf(t) !== want) t.roll = want;
    });
    if (rack) this.onview?.("roll");
    toast(rack ? `Added ${sound.name} to the drum grid. Tap cells to play it.` : `Added ${sound.name}. Draw notes for it, or place it on the Layout.`, "", { label: "Undo", run: () => { this.restore(before); this.sel = Math.min(was, this.song.tracks.length - 1); } });
    this.tp.bufferOf(sound.src).then((buf) => {
      const i = this.song.tracks.findIndex((x) => x.sample && (x.sample as Sample).src === sound.src);
      const s = i >= 0 ? (this.song.tracks[i].sample as Sample) : null;
      if (s && !s.seconds) this.change(() => { s.seconds = buf.duration; });
    }).catch(() => {});
  }
  /** A JR!TER synth preset becomes a new track (or the next sound of a track waiting on "Pick from the sidebar"). */
  addJsynth(preset: string) {
    const t = jsynthTrack(preset);
    if (!t) return;
    if (this.swapTo !== null && this.song.tracks[this.swapTo]) {
      const i = this.swapTo;
      this.swapTo = null;
      this.setSound(i, { kind: "jsynth", preset });
      this.sel = i;
      return;
    }
    this.swapTo = null;
    const before = this.snap(), was = this.sel;
    this.change((s) => { s.tracks.push(t); this.sel = s.tracks.length - 1; });
    toast(`Added ${preset}. Draw notes for it, or turn its knobs with the bolt icon on the Roll.`, "", { label: "Undo", run: () => { this.restore(before); this.sel = Math.min(was, this.song.tracks.length - 1); } });
  }
  /** Open the Add dialog on something, and let the computer keyboard try it (a sound or a synth preset). */
  async tryOut(p: Payload | null) {
    this.adding = p;
    this.keyTrack = null;
    this.draft = null;
    if (!p) return;
    shell.drawer = false;   // on a phone the Browser is in the drawer: the window must open over the room, not under it
    if (p.kind === "jsynth") this.keyTrack = jsynthTrack(p.preset) as Record<string, unknown> | null;
    else if (p.kind === "sound") {
      const s = sampleOf(p.sound, reads.get(p.sound.src));
      if (!s) return;
      try { readBuffer(p.sound.src, p.sound.name, await this.tp.bufferOf(p.sound.src)); } catch { if (this.adding === p) this.draft = s; return; } // the wave box then says it can't read it
      if (this.adding?.kind === "sound" && this.adding.sound === p.sound) { this.draft = s; this.keyTrack = { name: s.name, instrument: "sampler", key: 60, volume: 0.8, mute: false, solo: false, notes: [], sample: s }; }
    }
  }
  closeAdd() { this.adding = null; this.keyTrack = null; this.draft = null; }
  /** Hear the Add window's sound from `from` to `to` seconds (a tap on its waveform). */
  hearDraft(from: number, to: number) {
    const d = this.draft, tp = this.tp;
    if (!d) return;
    tp.audio(); tp.syncGains();
    tp.bufferOf(d.src).then((buf) => {
      this.stopHear();
      if (tp.ctx && tp.mix) this.lastHear = playSlice(tp.ctx, buf, { from, to, rate: 1 }, tp.ctx.currentTime + 0.02, 0, 100, tp.mix.master());
    }).catch((e) => this.heardFail(d.src, e));
  }
  /** Hear whatever the Add dialog is on (a sound's first seconds, a preset's chord). */
  hearAdding() {
    const p = this.adding;
    if (p?.kind === "sound") this.hear(p.sound.src);
    else if (p?.kind === "jsynth") this.hearPreset(p.preset);
  }
  /** Open track i's instrument window (sampler or JR!TER synth); the keyboard plays that track meanwhile. */
  openInstrument(i: number) {
    const t = this.song.tracks[i];
    if (!t) return;
    this.sel = i;
    this.keyTrack = null;
    this.editing = i;
  }
  /** Add something dropped or chosen to the Layout: a sound or preset becomes an instrument you can paint with. */
  async addToLayout(p: Payload, draft?: Sample | null) {
    if (p.kind === "sound") { await this.addSampler(p.sound, { draft }); this.paintWith = `t${this.sel}`; }
    else if (p.kind === "jsynth") this.addJsynth(p.preset);
    else if (p.kind === "midi") { await this.midiToPattern(p.sound); }
    this.onview?.("song");
  }
  /** Put an effect on a mixer strip ("t3", "b0", "m"): from a drop on the strip or the Add dialog. */
  addEffect(strip: string, p: { type: string; name?: string; code?: string }) {
    let said = "";
    const before = this.snap();
    this.change((s) => {
      const mix = ensureMix(s) as unknown as { master: { fx: MixFx[] }; buses: { fx: MixFx[] }[] };
      const i = +strip.slice(1);
      const list = strip === "m" ? mix.master.fx : strip[0] === "b" ? mix.buses[i]?.fx : (s.tracks[i] as unknown as { fx: MixFx[] } | undefined)?.fx;
      said = list ? addFxTo(list, p) : "That strip is gone.";
      if (!said) ensureMix(s);
    });
    toast(said || `Added ${p.name || FX[p.type]?.label || (p.type === "wam" ? "a plugin" : "the effect")}.`, "", said ? undefined : { label: "Undo", run: () => this.restore(before) });
  }
  /** A library sound replaces track i's instrument (a drop on its chip); a This PC sound is kept in one-shots first. */
  async replaceWith(i: number, sound: LibSound) {
    this.swapTo = i;
    await this.addSampler(sound);
    if (this.swapTo === i) this.swapTo = null;
  }
  /** Give track i another sound (the sound picker): notes, steps and its mixer strip stay (soundops.js). */
  setSound(i: number, choice: SoundChoice) {
    const t = this.song.tracks[i];
    if (!t) return;
    const before = this.snap();
    let changed = false;
    this.change((s) => { changed = setSound(s, i, choice); });
    if (!changed) return;
    toast(`${t.name} plays ${soundOf(t).label} now.`, "", { label: "Undo", run: () => this.restore(before) });
    const smp = t.sample as Sample | undefined;
    if (choice.kind === "sample" && smp && !smp.seconds) this.tp.bufferOf(smp.src).then((b) => { if (!smp.seconds) this.change(() => { smp.seconds = b.duration; }); }).catch(() => {});
  }
  /** A new track with this sound, even when the song has the same sound already (the Roll's New instrument menu). */
  addInstrument(choice: SoundChoice) {
    const before = this.snap(), was = this.sel;
    let name = "";
    this.change((s) => {
      const i = newTrack(s as never);
      setSound(s, i, choice);
      const t = s.tracks[i] as unknown as { name: string };
      if (/^Track \d+$/.test(t.name)) t.name = soundOf(s.tracks[i]).label;
      const base = t.name;
      let n = 1;
      while (s.tracks.some((o, k) => k !== i && o.name === t.name)) t.name = `${base} ${++n}`;
      name = t.name;
      this.sel = i;
    });
    toast(`Added ${name}.`, "", { label: "Undo", run: () => { this.restore(before); this.sel = Math.min(was, this.song.tracks.length - 1); } });
    const smp = this.song.tracks[this.sel]?.sample as Sample | undefined;
    if (choice.kind === "sample" && smp && !smp.seconds) this.tp.bufferOf(smp.src).then((b) => { if (!smp.seconds) this.change(() => { smp.seconds = b.duration; }); }).catch(() => {});
  }
  /** A copy of track i with its sound, settings and notes, at the end (the Roll's Duplicate, Ctrl+B in the drum grid). */
  duplicateTrack(i: number) {
    if (!this.song.tracks[i]) return;
    const before = this.snap(), was = this.sel;
    let at = -1;
    this.change((s) => { at = cloneTrack(s, i); });
    if (at < 0) return;
    this.sel = at;
    toast(`Duplicated ${this.song.tracks[i].name}.`, "", { label: "Undo", run: () => { this.restore(before); this.sel = Math.min(was, this.song.tracks.length - 1); } });
  }
  /** Make the stretched copy now, so Play doesn't wait for it. */
  prepare(i: number) {
    const s = this.sampleOf(i);
    if (s && (s.stretch || 1) !== 1) this.tp.stretchedOf(s.src, 1 / s.stretch).catch(() => null);
  }
  /** Render the instrument as it is set into a new one-shot, and play that. Undo puts the old one back. */
  async resample(i: number) {
    const tp = this.tp, t = this.song.tracks[i], s = this.sampleOf(i);
    if (!t || !s) return;
    const st = s.stretch || 1, rate = Math.pow(2, (s.pitch || 0) / 12);
    try {
      await tp.bufferOf(s.src);
      const buf = st !== 1 ? await tp.stretchedOf(s.src, 1 / st) : tp.bufferNow(s.src);
      if (!buf) throw new Error("Could not read the sound.");
      const from = s.start * st, to = (sampleEnd(s) || buf.duration / st) * st, len = (to - from) / rate;
      const sr = 44100, secs = len + (s.env ? s.env.r : 0.01) + 0.05;
      const off = new OfflineAudioContext(2, Math.ceil(secs * sr), sr);
      playSlice(off, buf, { from, to, rate }, 0, len, 127, off.destination, { env: s.env });
      const out = await off.startRendering();
      const bytes = encodeWav([out.getChannelData(0), out.getChannelData(1)], sr);
      const name = (s.name + " resampled").slice(0, 80);
      const r = await fetch("/api/samples", { method: "POST", credentials: "include", body: bytes as BodyInit, headers: {
        "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(name + ".wav"), "X-Folder": "Resampled", "X-Duration": String(out.duration) } });
      if (r.status === 401 || r.status === 403) throw new Error("Sign in to JR!TER to keep a resampled sound.");
      if (!r.ok) throw new Error("The library would not take the resampled sound.");
      const j = await r.json() as { sample: { id: number } };
      const before = this.snap();
      this.change(() => { t.sample = resampledSample(s, `/api/samples/${j.sample.id}/audio`, out.duration, len, st, rate); });
      toast(`Resampled into ${name}, in One-shots under Resampled.`, "", { label: "Undo", run: () => this.restore(before) });
    } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not resample."); }
  }
  /** Render a pattern clip on the Layout into audio: what the clip plays (its stretch and its tracks'
   *  effects included, not the master's) becomes a sound in the library under Rendered, on a new track,
   *  and the clip plays that sound instead. Undo puts the pattern clip back. */
  async renderClip(i: number) {
    const c = (this.song.clips as { pattern?: number; track?: number; lane: number; start: number; length: number; offset?: number; span?: number }[] | undefined)?.[i];
    if (!c || c.pattern == null || this.bouncing) return;
    const pats = this.song.patterns as { name?: string }[] | undefined;
    const name = String(pats?.[c.pattern]?.name || `Pattern ${c.pattern + 1}`).slice(0, 70);
    this.bouncing = true; toast(`Rendering ${name}…`);
    try {
      // the clip alone, from bar 0, with no automation or loop and a clean master
      const tmp = JSON.parse(this.snap());
      tmp.clips = [{ ...c, lane: 0, start: 0 }]; tmp.mode = "song"; delete tmp.loop; tmp.automation = [];
      if (tmp.mixer?.master) tmp.mixer.master = { ...tmp.mixer.master, fx: [], volume: 1 };
      const o = await renderBounce(tmp, this.tp, (text) => toast(text), { mode: "song", tail: 0 });
      const r = await fetch("/api/samples", { method: "POST", credentials: "include", body: o.bytes as BodyInit, headers: {
        "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(name + ".wav"), "X-Folder": "Rendered", "X-Duration": String(o.secs) } });
      if (r.status === 401 || r.status === 403) throw new Error("Sign in to JR!TER to keep a rendered clip.");
      if (!r.ok) throw new Error("The library would not take the rendered clip.");
      const j = await r.json() as { sample: { id: number } };
      const before = this.snap();
      this.change((s) => {
        const clips = s.clips as typeof c[];
        const at = clips.indexOf(clips[i]);
        if (at < 0 || clips[at].pattern !== c.pattern) return;
        const sample = cleanSample({ name, src: `/api/samples/${j.sample.id}/audio`, seconds: o.secs, start: 0, bpm: s.bpm });
        s.tracks.push({ name: name + " (audio)", instrument: "sampler", key: 60, volume: 0.8, mute: false, solo: false, notes: [], sample } as never);
        clips[at] = { track: s.tracks.length - 1, lane: c.lane, start: c.start, length: c.length, offset: 0 };
      });
      toast(`Rendered ${name}: the clip plays it as audio now, on a new track. The sound is in One-shots under Rendered.`, "", { label: "Undo", run: () => this.restore(before) });
    } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not render the clip."); }
    this.bouncing = false;
  }
  /** A MIDI file from the library becomes a new pattern with its notes, on the picked track. */
  async midiToPattern(sound: LibSound) {
    let notes: { pitch: number; start: number; length: number; velocity: number }[];
    try {
      const r = await fetch(sound.src, { credentials: "include" });
      if (!r.ok) throw new Error("Could not fetch that MIDI file.");
      notes = parseMidi(new Uint8Array(await r.arrayBuffer())).tracks.flatMap((x) => x.notes).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    } catch (e) { return toast(e instanceof Error ? e.message : "Could not read that MIDI file."); }
    if (!notes.length) return toast("That MIDI file has no notes.");
    const before = this.snap();
    this.change((s) => {
      addPattern(s, false);
      const pats = s.patterns as { name?: string }[];
      pats[s.pattern as number].name = String(sound.name).slice(0, 40);
      if (!s.tracks[this.sel]) { s.tracks.push({ name: `Track ${s.tracks.length + 1}`, instrument: "piano", key: 60, volume: 0.8, mute: false, solo: false, notes: [] }); this.sel = s.tracks.length - 1; }
      const track = s.tracks[this.sel] as unknown as { notes: typeof notes };
      track.notes.push(...notes);
      track.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
      const need = Math.min(64, Math.max(1, Math.ceil(Math.max(...notes.map((n) => n.start + n.length)) / 4 - 1e-9)));
      if (need > s.bars) s.bars = need;
    });
    toast(`New pattern ${sound.name}, on ${this.song.tracks[this.sel].name}. Open the Roll to see them.`, "", { label: "Undo", run: () => this.restore(before) });
  }

  // ---- chords and scripts --------------------------------------------------------------------
  private get instrument() { const t = this.song.tracks[this.sel]; return t ? t.instrument : "piano"; }
  /** Sound some pitches at once (a chord, a key), on the picked track's instrument. */
  sound(pitches: number[]) {
    const tp = this.tp;
    tp.audio(); tp.syncGains();
    if (!tp.ctx || !tp.synth || !tp.mix) return;
    const at = tp.ctx.currentTime;
    pitches.forEach((pitch, i) => tp.synth!.playNote({ instrument: this.instrument, pitch, time: at + i * 0.012, length: 0.7, velocity: 90 }, tp.mix!.master()));
  }
  /** Hear notes (beats from 0) once; onEnd runs when they're over. Returns a stop. */
  hearNotes(notes: ChordNote[], onEnd?: () => void): () => void {
    const tp = this.tp;
    tp.audio(); tp.syncGains();
    this.stopNotes();
    if (!tp.ctx || !tp.synth || !tp.mix) return () => {};
    const gn = tp.ctx.createGain(); gn.connect(tp.mix.master());
    const spb = 60 / this.song.bpm, at = tp.ctx.currentTime + 0.05;
    let end = 0;
    for (const n of notes) {
      tp.synth.playNote({ instrument: this.instrument, pitch: n.pitch, time: at + n.start * spb, length: n.length * spb, velocity: n.velocity }, gn);
      end = Math.max(end, n.start + n.length);
    }
    const timer = setTimeout(() => { this.chordHear = null; onEnd?.(); }, (end * spb + 0.6) * 1000);
    const stop = () => { clearTimeout(timer); try { gn.disconnect(); } catch { /* gone */ } if (this.chordHear === stop) this.chordHear = null; };
    this.chordHear = stop;
    return stop;
  }
  stopNotes() { this.chordHear?.(); this.chordHear = null; }
  /** Chords become notes in a track, and that is the last the song hears of chords. */
  chordsToMidi(notes: ChordNote[], target: string) {
    if (!notes.length) { toast("There is nothing to write yet."); return; }
    const before = this.snap();
    this.change((s) => { this.sel = chordsToTrack(s, this.sel, notes, target); });
    this.onview?.("roll");
    this.undoToast("Chords are notes now. Edit them in the roll.", before);
  }
  /** Run a note script on the picked track. One Undo takes it back. */
  runScript(script: DawScript): { ok: boolean; message?: string } {
    const r = runOnTrack(this.song, this.sel, script);
    if (!r.ok) return r;
    const before = this.snap(), t = this.song.tracks[this.sel];
    this.change(() => { t.notes = r.notes; });
    this.undoToast(`${script.name || "Script"} ran on ${t.name}: ${r.notes.length} notes.`, before);
    return { ok: true };
  }

  // ---- the project as a whole: opening, files, the song, Bounce ----------------------------------
  /** What the address asked for (#/daw/ID?version=VID, ?from=song, ?from=new), done once the project is
   *  in step with the server (at once for the loose project). */
  start(asked: { version?: string; from?: string }) {
    if (this.started) return;
    this.started = true; this.asked = asked;
    if (this.remote) void this.boot().then(() => this.openAsked());
    else if (!this.together || this.ready) this.openAsked();
  }
  private openAsked() {
    const a = this.asked;
    if (!a) return;
    this.asked = null;
    if (a.version) this.openVersion(a.version);
    else if (a.from === "song") this.fromSong();
    else if (a.from === "new") { // the + menu's New DAW project: once, so a reload does not make another
      try { history.replaceState(history.state, "", location.href.replace(/([?&])from=new&?/, "$1").replace(/[?&]$/, "")); } catch { /* the address stays */ }
      this.newProject();
    }
    else if (this.songId && !this.share && this.isEmpty()) toast("Start from the song?", "", { label: "Bring it in", run: () => this.fromSong() });
  }
  /** Nothing in it yet: one track, no notes, no clips, no sample (a new project opens on the Chords). */
  isEmpty() {
    const t = this.song.tracks;
    return t.length === 1 && !((t[0].notes as unknown[]) || []).length && !((this.song.clips as unknown[]) || []).length && !t[0].sample;
  }
  /** DAW New: an empty project in place of this one. The old one is kept in this browser first; Undo brings it back. */
  newProject() {
    if (this.isEmpty()) { toast("This project is already empty."); return; }
    if (!this.songId) { void this.newLoose(); return; }
    const kept = keepProject(localStorage, this.song);
    if (!kept) { toast("Could not keep this project in the browser, so it stays open. Save it as .json first.", "bad"); return; }
    this.stop();
    const before = this.snap();
    this.change(() => { this.song = defaultSong(); });
    this.sel = 0;
    toast("New empty project. The old one is kept in this browser.", "", { label: "Undo", run: () => { this.restore(before); try { localStorage.removeItem(kept); } catch { /* keep it */ } } });
  }
  /** A new empty named project beside this one, opened; Undo goes back and drops it. */
  private async newLoose() {
    const prev = this.fileId, id = await this.makeProject();
    if (!id) return;
    await this.openProject(id);
    toast("New empty project. The old one is in the Projects list.", "", { label: "Undo", run: async () => { if (prev) await this.openProject(prev); await this.dropForever(id); } });
  }
  /** Put a whole other song in, as one edit: Undo (the toast's, or Ctrl+Z) brings yours back. */
  private takeSong(s: DawSong, said: string) {
    this.stop();
    const before = this.snap();
    this.change(() => { this.song = s; });
    this.sel = 0;
    toast(said, "", { label: "Undo", run: () => this.restore(before) });
  }
  /** The library song as a project: its arrangement as clips, each vocal take its own track (fromsong.js). */
  async fromSong() {
    if (!this.songId) return;
    try {
      const { text, left } = songFromLibrary(await fetchSongParts(apiPrefix(this.share), this.songId));
      const s = textToSong(text);
      const n = s.tracks.filter((t) => t.sample && String((t.sample as Sample).src).startsWith("/api/vocals/")).length;
      const lost = left.map((l) => `${l.take} (${l.kinds.join(", ")})`);
      this.takeSong(s, `Brought in the song${n ? ` and ${n} vocal take${n === 1 ? "" : "s"}` : ""}.${lost.length ? ` Stays in JR!TER: ${lost.join("; ")}.` : ""}`);
      for (const t of this.song.tracks) {
        const smp = t.sample as Sample | undefined;
        if (smp && !smp.seconds) this.tp.bufferOf(smp.src).then((b) => { if (!smp.seconds) this.change(() => { smp.seconds = b.duration; }); }).catch(() => {});
      }
      this.onview?.("song");
    } catch (e) { toast(e instanceof Error && e.message === "signin" ? "Sign in to JR!TER first." : e instanceof Error && e.message ? e.message : "Could not read the song."); }
  }
  /** A bounce keeps the project it was made from: open it. */
  async openVersion(id: string | number) {
    try {
      const r = await fetch(`/api/versions/${encodeURIComponent(String(id))}/daw`, { credentials: "include" });
      if (!r.ok) throw new Error("That version has no D^W project.");
      const j = await r.json() as { n: number; text: string };
      this.openFile(`v${j.n}.json`, new TextEncoder().encode(j.text));
    } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not open that project."); }
  }
  /** Open a .json (or .txt) project or a .mid file. A MIDI file keeps your chords and scripts. */
  openFile(name: string, bytes: Uint8Array) {
    try {
      let s: DawSong;
      if (/\.(json|txt)$/i.test(name)) {
        s = textToSong(new TextDecoder().decode(bytes));
        if (!this.songId) { void this.makeProject(name.replace(/\.(json|txt)$/i, ""), songToText(s)).then(async (id) => { if (id) await this.openProject(id); }).then(() => toast(`Opened ${name} as a new project.`)); return; }
      }
      else {
        s = midiToSong(parseMidi(bytes), instrumentFor);
        s.chords = this.song.chords; s.scripts = this.song.scripts;
        if (!s.tracks.length) throw new Error("That MIDI file has no notes.");
      }
      this.takeSong(s, `Opened ${name}.`);
    } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not open that file."); }
  }
  /** The notes as a .mid: the whole song in Song mode with clips, else the pattern. */
  saveMid() {
    const s = this.song, all = s.mode === "song" && ((s.clips as unknown[]) || []).length ? songNotes(s) : null;
    download("song.mid", writeMidi({ ...s, tracks: s.tracks.map((t, i) => ({ ...t, notes: all ? all[i] : allNotes(t, s) })) }) as BlobPart, "audio/midi");
  }
  /** The whole project as its plain text file (songToText), which opens again here with Open. */
  exportText() { download((this.songId ? "song" : (this.name || "project").replace(/[\\/:*?"<>|]+/g, "-")) + ".txt", songToText(this.song), "text/plain"); }
  /** Remember the Render tab's settings. */
  setRender(patch: Partial<RenderSettings>) {
    this.render = { ...this.render, ...patch };
    try { localStorage.setItem(RENDER_KEY, JSON.stringify(this.render)); } catch { /* kept for this visit */ }
  }
  /** Render the song to audio with the Render tab's settings (Bounce and Ctrl+R use them too): a new
   *  version of the library song (with this project kept beside it), or a render waiting in the Inbox
   *  for the loose project; or only a download. With Stems on, one file per track instead. */
  async bounce() {
    if (this.bouncing) return;
    const r = this.render;
    const opts: RenderOpts = { mode: r.what === "pattern" ? "pattern" : "song", range: r.what === "loop" ? "loop" : "all", tail: r.tail, normalize: r.normalize };
    this.bouncing = true; this.stop(); toast("Rendering…");
    try {
      const id = this.songId;
      if (r.stems) {
        const names = this.song.tracks.map((t, i) => `${this.name || "Project"} - ${String(t.name || `Track ${i + 1}`).replace(/[\\/:*?"<>|]+/g, "-")}`.slice(0, 100));
        let kept = 0;
        for (let i = 0; i < names.length; i++) {
          toast(`Rendering ${i + 1} of ${names.length}…`);
          const o = await renderBounce(this.song, this.tp, (text) => toast(text), { ...opts, solo: i });
          if (r.where === "keep" && await this.keepStem(names[i], o.bytes, o.secs)) kept++;
          else download(names[i] + ".wav", o.bytes as BlobPart, "audio/wav");
        }
        if (kept) emit("renders:changed", undefined);
        toast(kept ? `${kept} stems wait in the Inbox.` : `${names.length} stems downloaded.`);
        this.bouncing = false;
        return;
      }
      const o = await renderBounce(this.song, this.tp, (text) => toast(text), opts);
      {
        const one: RenderResult = { bytes: o.bytes, secs: o.secs, peak: o.peak, wave: waveOf(o.channels[0]), at: Date.now(), what: r.what };
        let size = 0;
        this.renders = [one, ...this.renders].slice(0, RENDERS_KEPT).filter((x) => (size += x.bytes.length) <= 150e6 || x === one);
      }
      if (r.where === "download") { download((this.name || "daw-render") + ".wav", o.bytes as BlobPart, "audio/wav"); toast("Rendered and downloaded."); }
      else {
        const j = await keepBounce({ bytes: o.bytes, secs: o.secs, songId: id, api: apiPrefix(this.share), text: id ? songToText(this.song) : "" });
        if (!j.saved) { download("daw-bounce.wav", o.bytes as BlobPart, "audio/wav"); toast("Could not save it to the library, so it downloaded instead."); }
        else if (id) {
          emit("versions:changed", { songId: id });
          toast(j.duplicate ? (j.message || "Nothing new to add.") : `Saved as v${j.version ? j.version.n : "?"} of the song.`, "", { label: "Open", run: () => go(href.song(id)) });
        } else { emit("renders:changed", undefined); toast("Rendered. It waits in the Inbox for a song."); }
      }
    } catch (e) { toast(e instanceof Error && e.message ? e.message : "Could not render."); }
    this.bouncing = false;
  }
  private async keepStem(name: string, bytes: Uint8Array, secs: number): Promise<boolean> {
    try {
      const r = await fetch("/api/renders", { method: "POST", credentials: "include", body: bytes as BodyInit,
        headers: { "X-Filename": encodeURIComponent(name + ".wav"), "X-Origin": "daw", "X-Duration": String(secs) } });
      return r.ok;
    } catch { return false; }
  }

  /** Leaving the screen: the music stops and nothing waits to be saved. */
  close() {
    this.together?.stop();
    this.tp.stop();
    cancelAnimationFrame(this.raf);
    this.head = -1;
    this.stopHear();
    this.stopNotes();
    if (this.saveTimer) this.save();
    if (this.pushTimer) void this.push();
    this.unlisten();
    this.tp.ctx?.close?.().catch(() => {});
  }
}
