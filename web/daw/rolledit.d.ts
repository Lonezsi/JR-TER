// Types for rolledit.js.
export interface Note { pitch: number; start: number; length: number; velocity: number; glide?: [number, number, number, number]; vib?: [number, number]; from?: number }
export const RUNWAY: number, MOST_BARS: number;
export interface RollDeps {
  song(): { bars: number; tracks: { notes: Note[]; [k: string]: unknown }[]; [k: string]: unknown };
  sel(): number; step(): number; minLen(): number; pxBeat(): number;
  change(fn: () => void): void;
  preview(track: unknown, note: Note): void;
  snap(): string;
  undoToast(text: string, before: string): void;
  coarse?: boolean;
  /** The clock for telling two taps from one (ms). */
  now?(): number;
  /** New notes are glidy (the Roll's note type). */
  glidy?(): boolean;
  /** A row's height in pixels, and the tempo: a glidy note is hit where its ribbon is drawn. */
  rowPx?(): number; bpm?(): number;
}
export interface Cell { beat: number; pitch: number; /** the pitch under the pointer, with fractions */ pf?: number }
export interface Press { tool: string; button?: number; shift?: boolean; ctrl?: boolean; alt?: boolean; fat?: boolean }
export interface RollEdit {
  picked: Set<Note>; pickedNotes(): Note[]; hit(c: Cell, fat?: boolean): Note | null; roomLen(): number;
  down(c: Cell, o: Press): void; rulerDown(c: Cell, add: boolean): void;
  move(c: Cell, o?: { alt?: boolean }): void; up(): string | null; cancel(): void;
  velDown(beat: number, v: number, tol: number, what?: "velocity" | "fine", ramp?: boolean): void; velMove(beat: number, v: number, tol: number): void;
  wheelVel(c: Cell, dir: number): boolean;
  act(what: string, arg?: number, hoverBeat?: number | null): number;
  pickAll(): void; unpick(): void;
  /** Slice: cut the notes on rows p0..p1 at `beat`; how many were cut. */
  sliceRows(beat: number, p0: number, p1: number): number;
  glideOwners(): Note[];
  tap(c: Cell, tool: string): Note | null;
  readonly focus: Note | null;
  cursorAt(c: Cell, fat?: boolean): string | null;
  setGlidePoint(notes: Note[], which: 1 | 2, x: number, y: number): void;
  setVib(notes: Note[], depth: number, rate: number): void;
  /** Chop: start on the picked notes (or the whole track); how many. */
  chopStart(): number;
  chopShow(steps: { len: number; gap: boolean; level: number; shift: number }[], o: { speed?: number; level?: number; absolute?: boolean }): number;
  chopAccept(): number; chopCancel(): void;
  readonly chopping: boolean;
  /** The Slice line being dragged. */
  readonly cut: { beat: number; p0: number; p1: number } | null;
  readonly box: { b0: number; b1: number; p0: number; p1: number } | null;
  readonly span: { b0: number; b1: number } | null;
  readonly dragging: boolean; readonly dragMode: string | null; readonly lastLen: number; readonly lastVel: number; readonly clip: Note[];
}
export function createRollEdit(deps: RollDeps): RollEdit;
