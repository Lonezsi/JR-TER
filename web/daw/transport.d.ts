// Types for transport.js (plain JS, used by the app's #/daw route).
import type { DawSong } from "./preview";
export function loopLen(song: DawSong): number;
export function inSong(song: DawSong): boolean;
export function playLen(song: DawSong): number;
export function loopSpan(song: DawSong): { from: number; to: number } | null;
export function runLen(song: DawSong): number;
export function cueFrom(song: DawSong, cue: number): number;
/** The meters, in dB (-60 is silence). */
export interface Levels { tracks: number[]; buses: number[]; master: number }
/** A plugin effect in the sound graph (mixgraph.js). */
export interface PluginStatus { fx: { url?: string; [k: string]: unknown }; status: "loading" | "on" | "blocked" | "failed"; error: string; inst: { name: string; gui(): Promise<Element | null>; getState(): Promise<unknown> } | null }
export interface TransportDeps {
  song: () => DawSong;
  shareId?: string | null;
  toast?: (text: string) => void;
  onPlay?: () => void;
  onStop?: () => void;
  makeAudio?: () => { ctx: BaseAudioContext; synth: unknown; mix: unknown };
}
export interface Transport {
  audio(): void;
  syncGains(): void;
  play(from: number): void;
  stop(quiet?: boolean): void;
  curBeat(): number;
  /** The beat the bar:beat readout shows while playing. */
  position(): number;
  /** The playlist playhead, in song beats. */
  songBeat(): number;
  cueFrom(cue: number): number;
  readonly playing: boolean;
  looping: boolean;
  readonly ctx: AudioContext | null;
  readonly synth: { playNote(n: { instrument: string; pitch: number; time: number; length: number; velocity: number; synth?: unknown; voice?: unknown }, dest: AudioNode): unknown } | null;
  voice(t: unknown, n: unknown, time: number, len: number, dest: unknown): void;
  readonly mix: { levels(): Levels; plugins(): PluginStatus[]; ready(): Promise<unknown>; input(i: number): AudioNode; master(): AudioNode } | null;
  bufferOf(src: string): Promise<AudioBuffer>;
  bufferNow(src: string): AudioBuffer | null;
  stretchedOf(src: string, ratio: number): Promise<AudioBuffer>;
}
export function createTransport(deps: TransportDeps): Transport;
