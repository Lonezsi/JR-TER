// Types for rack.js (plain JS): the one effects engine, shared by the DAW and the ui app
// (ui/src/lib/audio/rack.ts and eq.ts re-export it). The shapes match ui/src/lib/types.ts.
export type UnitKind = "eq" | "comp" | "drive" | "delay" | "reverb" | "width" | "gain" | "limiter" | "softclip" | "ringmod" | "keyfilter" | "lfo" | "sc" | "scmb" | "autotune" | "sidechain";
export interface Band { id: string | number; type: BiquadFilterType; freq: number; gain: number; q: number; on: boolean }
export interface LimiterSettings { on: boolean; threshold?: number; ceiling?: number; release?: number; attack?: number }
export interface RackUnit { id: string; kind: UnitKind; on: boolean; [key: string]: unknown }
export interface RackData { bands?: Band[]; limiter?: LimiterSettings; gain?: number; bypass?: boolean; rack?: RackUnit[]; rack_v?: number }
/** A choice from a list (autotune's key and scale, the sidechain's direction). */
export interface Pick { key: string; label: string; value: string | number; options: [string | number, string][] }
export interface UnitDef { name: string; blurb: string; knobs: Knob[]; picks?: Pick[]; only?: "vocals" | "daw" }
/** One effect of a vocal take, as it is saved. */
export interface TakeEffect { id: string; type: UnitKind; on: boolean; bands?: Band[]; [key: string]: unknown }
export interface Knob { key: string; label: string; min: number; max: number; step: number; unit: string; value: number }
export interface BuiltUnit {
  input: AudioNode; output: AudioNode; nodes: AudioNode[];
  set(unit: RackUnit, data: RackData): void;
  reduction?: () => number;
  /** Stops what runs on its own (the ring modulator's oscillators). */
  stop?: () => void;
}
export interface Size { width: number; height: number }

// rack
export type Family = "tone" | "dynamics" | "colour" | "space" | "motion" | "pitch";
export const FAMILIES: Record<Family, { label: string; hue: number }>;
export function familyOf(kind: UnitKind): Family;
export const UNITS: Record<UnitKind, UnitDef>;
export const ADDABLE: UnitKind[];
export const VOCAL_ADDABLE: UnitKind[];
export const DAW_ADDABLE: UnitKind[];
export function softclip(x: number, driveDb: number, ceilingDb: number, knee: number): number;
export function softclipCurve(driveDb: number, ceilingDb: number, knee: number): Float32Array<ArrayBuffer>;
export function lfoHz(unit: { sync?: unknown; [key: string]: unknown }, bpm?: number): number;
export function ringHz(unit: { sync?: unknown; [key: string]: unknown }, bpm?: number): number;
export function takeChainOf(chain: unknown): TakeEffect[];
export function oldVocalEqBands(effect: Record<string, unknown>): Band[];
export const MAX_UNITS: number;
export function newUnit(kind: UnitKind): RackUnit;
export function rackOf(data: RackData | null | undefined): RackUnit[];
export function valueOf(unit: RackUnit, key: string): number;
export function summary(unit: RackUnit, data: RackData): string;
export function shapeOf(data: RackData): string;
export function buildUnit(ctx: BaseAudioContext, unit: RackUnit, data: RackData): BuiltUnit;
export function rackImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer;
export function driveCurve(amount: number): Float32Array<ArrayBuffer>;
export function dbToGain(db: number): number;

// equaliser
export const F_MIN: number, F_MAX: number;
export const GRID_F: number[];
export const LABEL_F: Record<number, string>;
export const RANGES: number[];
export const DEFAULT_RANGE: number;
export const TYPE_LABEL: Record<BiquadFilterType, string>;
export const BAND_TYPES: BiquadFilterType[];
export const GAINLESS: Set<BiquadFilterType>;
export function isGainless(type: BiquadFilterType): boolean;
export function freqToX(f: number, width: number): number;
export function xToFreq(x: number, width: number): number;
export function gainToY(g: number, height: number, range: number): number;
export function yToGain(y: number, height: number, range: number): number;
export function bandAt<B extends Band>(bands: B[], x: number, y: number, size: Size, range: number, radius?: number): B | null;
export function newId(): string;
export function newBand(type?: BiquadFilterType): Band;
export function bandAtPoint(x: number, y: number, size: Size, range: number): Band;
export const MAX_BANDS: number;
export function cleanBands(list: unknown): Band[];
export function addBand<B extends Band>(bands: B[], band: B): B[];
export function dragBand(band: Band, x: number, y: number, size: Size, range: number): void;
export function qFromWheel(q: number, deltaY: number): number;
export function qReach(q: number): number;
export function reachSpan(freq: number, q: number): [number, number];
export function spectrumY(byte: number, height: number): number;
export function spectrumPoints(bins: Uint8Array, sampleRate: number, width: number, height: number): [number, number][];
export function curveY(db: number, height: number, range: number): number;
export function gridSteps(range: number): number;
export function fmtHz(f: number): string;
export function responseOf(ctx: BaseAudioContext | null | undefined, bands: Band[] | null | undefined, frequencies: Float32Array<ArrayBuffer>, bypass?: boolean): Float32Array;

// limiter
export const DB_MIN: number, DB_MAX: number;
export const HISTORY: number;
export const REDUCTION_MAX_DB: number;
export const DEFAULT_LIMITER: Required<LimiterSettings>;
export const LIMITER_KNOBS: readonly (readonly ["attack" | "release", string, number, number, number, string])[];
export const GAIN_TRIM: { min: number; max: number; step: number };
export function dbToX(db: number, width: number): number;
export function xToDb(x: number, width: number): number;
export function limiterValues(limiter: LimiterSettings | null | undefined): { threshold: number; ceiling: number };
export function limiterLineAt(limiter: LimiterSettings | null | undefined, x: number, width: number, radius?: number): "threshold" | "ceiling" | null;
export function setLimiterLine(limiter: LimiterSettings, which: "threshold" | "ceiling", db: number): void;
export class ReductionHistory { push(db: number): void; at(i: number): number; readonly length: number }

export function keyFilterNotes(key: unknown, scale: unknown, top?: number): number[];
export function centsQ(cents: number): number;
export function keyFilterDb(unit: unknown, freqs: number[], sr?: number): number[];
