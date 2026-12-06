// Types for jsynth.js (the JR!TER synth: its settings, presets and the editor's list of knobs).
export type Wave = "sine" | "triangle" | "square" | "saw";
export interface Osc { wave: Wave; oct: number; detune: number; level: number }
export interface Env { a: number; d: number; s: number; r: number }
export interface Jsynth {
  name: string;
  osc: Osc[];
  unison: { voices: number; spread: number };
  noise: number;
  filter: { type: "lowpass" | "highpass" | "bandpass"; cutoff: number; res: number; env: number };
  amp: Env;
  fenv: Env;
  lfo: { wave: Wave; rate: number; depth: number; to: "off" | "pitch" | "cutoff" | "amp" };
  glide: number;
  mono: boolean;
}
export interface Param {
  group: string;
  kind: "num" | "pick" | "switch";
  path: string;
  label: string;
  min?: number; max?: number; step?: number; unit?: string;
  /** a slider that moves by ratio (cutoff, rate) */
  log?: boolean;
  /** shown times this (0..1 shown as %) */
  scale?: number;
  options?: string[];
}
export const WAVES: string[];
export const FILTERS: string[];
export const LFO_TO: string[];
export const JSYNTH_DEFAULT: Jsynth;
export const PRESETS: Jsynth[];
export const PARAMS: Param[];
export function cleanJsynth(x: unknown): Jsynth;
export function presetSynth(name: string): Jsynth | null;
export function getAt(s: unknown, path: string): unknown;
export function setAt<T>(s: T, path: string, v: unknown): T;
export function createJsynth(ctx: unknown): { playNote(settings: unknown, note: { pitch: number; time: number; length: number; velocity?: number }, dest: unknown, key?: object): number };
