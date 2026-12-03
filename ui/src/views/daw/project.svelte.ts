/* One open DAW project on the #/daw screen.
 *
 * The song is the same plain data daw.html edits (web/daw/midi.js), kept under the same
 * browser key (web/daw/project.js), and it plays through the same engine
 * (web/daw/transport.js). So a project opens the same in both, and sounds the same.
 *
 * The song object is kept raw: the engine reads it on every tick, and a reactive proxy
 * would make each read cost. Anything on screen reads it through `rev`, which every edit
 * moves on.
 */
import { createTransport, type Transport } from "../../../../web/daw/transport.js";
import { keyFor, defaultSong, loadProject, saveProject } from "../../../../web/daw/project.js";
import type { DawSong } from "../../../../web/daw/preview";
import { ensureMix } from "../../../../web/daw/mixer.js";
import { loopLen } from "../../../../web/daw/transport.js";
import type { Levels, PluginStatus } from "../../../../web/daw/transport.js";
import { toast } from "$lib/toast.svelte";

/** The DAW's views, in daw.html's order, with the app's icon for each. */
export const VIEWS = [
  { value: "chords", label: "Chords", icon: "songs" },
  { value: "rack", label: "Drumroll", icon: "grid" },
  { value: "roll", label: "Roll", icon: "piano" },
  { value: "script", label: "Script", icon: "doc" },
  { value: "song", label: "Layout", icon: "timeline" },
  { value: "mixer", label: "Mixer", icon: "eq" },
  { value: "sampler", label: "Browser", icon: "folder" },
] as const;
export type DawView = (typeof VIEWS)[number]["value"];
export const isView = (v: string | undefined): v is DawView => VIEWS.some((x) => x.value === v);

/** bar:beat, both from 1, as FL's song position (and daw.html's). */
export const barBeat = (beat: number) => {
  const b = Math.max(0, beat);
  return `${Math.floor(b / 4) + 1}:${Math.floor(b % 4) + 1}`;
};

export class DawProject {
  readonly key: string;
  song: DawSong = $state.raw(defaultSong());
  /** Moves on with every change to the song, so the screen knows to read it again. */
  rev = $state(0);
  playing = $state(false);
  looping = $state(true);
  /** The beat the readout shows: where Play starts, or where the music is. */
  pos = $state(0);
  /** The Layout's playhead, in song beats; -1 while nothing plays. */
  head = $state(-1);
  cue = 0;
  /** The meters while the music plays (dB, -60 is silence), null when it doesn't. */
  levels = $state.raw<Levels | null>(null);
  /** The picked track, shared by the views (the mixer's strip, the roll's track). */
  sel = $state(0);
  readonly tp: Transport;
  private raf = 0;
  private saveTimer: ReturnType<typeof setTimeout> | 0 = 0;
  private unlisten: () => void;

  constructor(songId?: string) {
    this.key = keyFor(songId);
    this.song = loadProject(localStorage, this.key) ?? defaultSong();
    this.tp = createTransport({
      song: () => this.song,
      toast: (text: string) => toast(text),
      onPlay: () => { this.playing = true; this.frame(); },
      onStop: () => { this.playing = false; cancelAnimationFrame(this.raf); this.pos = this.cue; this.levels = null; this.head = -1; },
    });
    // The same project open in daw.html (another tab) and saved there: show what it saved.
    const fromElsewhere = (e: StorageEvent) => {
      if (e.key !== this.key || !e.newValue || this.playing) return;
      const s = loadProject(localStorage, this.key);
      if (s) { this.song = s; this.rev++; }
    };
    addEventListener("storage", fromElsewhere);
    this.unlisten = () => removeEventListener("storage", fromElsewhere);
  }

  private frame = () => {
    cancelAnimationFrame(this.raf);
    if (!this.tp.playing) return;
    this.pos = this.tp.position();
    this.levels = this.tp.mix ? this.tp.mix.levels() : null;
    this.head = this.tp.songBeat();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Edit the song in place, then save it (a moment later, once) and let the screen know. */
  change(fn: (song: DawSong) => void) {
    fn(this.song);
    this.rev++;
    this.tp.syncGains();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 300);
  }
  save() {
    clearTimeout(this.saveTimer); this.saveTimer = 0;
    if (!saveProject(localStorage, this.key, this.song)) toast("Could not keep the project in this browser.", "bad");
  }
  /** The song as it is now, to put back with restore(). (Full undo and redo come with the
   *  rest of daw.html's keys; this is what a toast's Undo uses until then.) */
  snap() { return JSON.stringify(this.song); }
  restore(snap: string) {
    const s = JSON.parse(snap) as DawSong;
    this.change(() => { this.song = s; });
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

  /** Leaving the screen: the music stops and nothing waits to be saved. */
  close() {
    this.tp.stop();
    cancelAnimationFrame(this.raf);
    this.head = -1;
    if (this.saveTimer) this.save();
    this.unlisten();
    this.tp.ctx?.close?.().catch(() => {});
  }
}
