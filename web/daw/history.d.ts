// Types for history.js (undo and redo for #/daw).
export interface History {
  reset(text: string): void;
  record(text: string, now?: number): boolean;
  undo(current: string): string | null;
  redo(current: string): string | null;
  steps(): { past: { text: string; at: number }[]; future: { text: string; at: number }[] };
  go(current: string, n: number): string | null;
  hold(on: boolean): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}
export function createHistory(opts?: { limit?: number; mergeMs?: number }): History;
export function describeChange(beforeText: string, afterText: string): string;
