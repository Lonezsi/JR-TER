// Types for mixer.js (plain JS, used by the app's #/daw route). Only what the app uses.
import type { DawSong } from "./preview";
/** An insert effect on a strip: { id, type, on, ...settings }; a plugin ("wam") has url, name, state. */
export interface MixFx { id: string; type: string; on: boolean; fold?: boolean; url?: string; name?: string; state?: unknown; bands?: unknown[]; [k: string]: unknown }
export interface MixBus { name: string; volume?: number; pan?: number; mute?: boolean; out?: string; fx: MixFx[]; [k: string]: unknown }
export interface Mixer { master: { volume?: number; fx: MixFx[]; [k: string]: unknown }; buses: MixBus[] }
/** A track as the mixer sees it (ensureMix fills these in). */
export interface MixTrack { name: string; volume?: number; pan?: number; mute?: boolean; solo?: boolean; out?: string; sends: number[]; fx: MixFx[]; [k: string]: unknown }
export const MAX_FX: number;
export const MAX_BUSES: number;
export const WAM_STATE_MAX: number;
export const FX: Record<string, { label: string; params: Record<string, [number, number, number, string]>; picks?: Record<string, [(string | number)[], string | number]> }>;
export function wamUrl(u: unknown): string;
/** A plugin ("wam") or a sound script ("dsp"): its own card above the effects chain. */
export function ownCard(f: { type: string } | null | undefined): boolean;
export const DSP_CODE_MAX: number;
export function pluginOrigin(u: string | undefined): string;
export function newFx(type: string): MixFx;
export function moveFx(list: MixFx[], from: number, to: number): MixFx[];
export function ensureMix<S extends DawSong>(song: S): S & { mixer: Mixer; tracks: MixTrack[] };
export function addBus(song: DawSong, name?: string): number | null;
export function removeBus(song: DawSong, i: number): boolean;
export function loops(buses: MixBus[], from: number, to: number): boolean;
