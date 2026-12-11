export type Glide = [number, number, number, number];
export const GLIDE_DEFAULT: Glide;
export function cleanGlide(g: unknown): Glide | null;
export function glideAt(g: Glide, x: number): number;
export function glideFrom(notes: { pitch: number; start: number }[], n: { pitch: number; start: number }): number | null;
export function withSlides<T extends { glide?: Glide }>(notes: T[]): (T & { slide?: number })[];
export function bendCents(slide: number, g: Glide, count?: number): Float32Array;
export function bendParam(param: AudioParam, kind: "detune" | "rate", base: number, note: unknown, time: number, dur: number): boolean;
