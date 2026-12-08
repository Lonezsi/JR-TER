// Types for thispc.js (sounds linked from this PC, read through the desktop window).
import type { LibSound } from "./library";
export const PC: string;
export function isPc(src: unknown): boolean;
export function desktopPair(storage?: Storage): unknown;
export function pcBytes(src: string): Promise<ArrayBuffer>;
export function pcSounds(): Promise<LibSound[]>;
export function keepPcSound(sound: LibSound, have: LibSound[]): Promise<LibSound | null>;
