// Types for history.js (undo and redo for #/daw).
export interface History {
  reset(text: string): void;
  record(text: string, now?: number): boolean;
  undo(current: string): string | null;
  redo(current: string): string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}
export function createHistory(opts?: { limit?: number; mergeMs?: number }): History;
