// Types for dsp.js: sound scripts (the mixer's Script effect).
export interface DspParam { name: string; min: number; max: number; value: number }
export interface DspIssue { line: number; message: string }
export interface DspPreset { name: string; code: string }
export interface DspProgram { params: DspParam[]; slots: number; sites: string[]; keeps: unknown[]; body: unknown[] }
export interface DspRunner { run(inputs: Float32Array[], outputs: Float32Array[], values: Record<string, number>, frames: number): void }
export const DSP_MAX_CHARS: number;
export const DSP_MAX_LINES: number;
export const DSP_MAX_PARAMS: number;
export const DSP_PRESETS: DspPreset[];
export class DspError extends Error { line: number; detail: string }
export function compileDsp(text: string): DspProgram;
export function parseDsp(text: string): { params: DspParam[]; errors: DspIssue[] };
export function makeRunner(prog: DspProgram, sr: number): DspRunner;
