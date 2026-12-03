// Types for transport.js (plain JS, shared by /daw.html and the app's #/daw route).
import type { DawSong } from "./preview";
export function loopLen(song: DawSong): number;
export function inSong(song: DawSong): boolean;
export function playLen(song: DawSong): number;
export function loopSpan(song: DawSong): { from: number; to: number } | null;
export function runLen(song: DawSong): number;
export function cueFrom(song: DawSong, cue: number): number;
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
  readonly mix: { levels(): unknown } | null;
}
export function createTransport(deps: TransportDeps): Transport;
