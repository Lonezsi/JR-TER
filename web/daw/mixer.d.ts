// Types for mixer.js (plain JS, used by the app's #/daw route). Only what the app uses.
import type { DawSong } from "./preview";
/** An insert effect on a strip: { id, type, on, ...settings }; a plugin ("wam") has url, name, state. */
export interface MixFx { id: string; type: string; on: boolean; fold?: boolean; url?: string; name?: string; state?: unknown; bands?: unknown[]; [k: string]: unknown }
export interface MixBus { name: string; volume?: number; pan?: number; width?: number; mute?: boolean; out?: string; fx: MixFx[]; [k: string]: unknown }
export interface Mixer { master: { volume?: number; width?: number; fx: MixFx[]; [k: string]: unknown }; buses: MixBus[] }
/** A track as the mixer sees it (ensureMix fills these in). */
export interface MixTrack { name: string; volume?: number; pan?: number; width?: number; mute?: boolean; solo?: boolean; out?: string; sends: number[]; fx: MixFx[]; [k: string]: unknown }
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
/** Move bus `from` to `to`; sends, outputs, sidechain sources and automation follow. */
export function moveBus(song: DawSong, from: number, to: number): boolean;
/** Move track `from` to `to`; patterns, clips, outputs, sidechain sources and automation follow. */
export function moveTrack(song: DawSong, from: number, to: number): boolean;
/** Where index x ends up when the item at `from` moves to `to`. */
export function slot(x: number, from: number, to: number): number;
export function loops(buses: MixBus[], from: number, to: number): boolean;
/** May strip `from` ("t<i>", "b<i>") feed `to` ("m", "t<i>", "b<i>") without making a loop? */
export function canRoute(song: unknown, from: string, to: string): boolean;
/** Does sound from strip `a` reach strip `b` (through outputs and turned-up sends)? */
export function reaches(song: unknown, a: string, b: string): boolean;
/** Take out whatever makes a loop, in place. */
export function breakLoops<T>(song: T): T;
/** Track i taken out: outputs into it go to the master, into later tracks move down one. */
export function shiftTrackOuts(song: unknown, i: number): void;
