// Types for scriptops.js: what the app's Script view uses.
import type { DawSong } from "./preview";
export interface ScriptParam { name: string; min: number; max: number; value: number }
export interface DawScript { name: string; code: string; values: Record<string, number> }
export function paramsOf(code: string): { params: ScriptParam[]; error: string };
export function runOnTrack(song: DawSong, sel: number, script: DawScript): { ok: true; notes: unknown[] } | { ok: false; message: string };
export function newScript(list: DawScript[]): number;
export function copyScript(list: DawScript[], i: number): number;
