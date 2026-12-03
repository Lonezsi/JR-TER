// Types for bouncer.js (Bounce, shared by daw.html and #/daw).
import type { DawSong } from "./preview";
import type { Transport } from "./transport.js";
export function renderBounce(song: DawSong, tp: Transport, say?: (text: string) => void): Promise<{ bytes: Uint8Array; secs: number }>;
export function keepBounce(opts: { bytes: Uint8Array; secs: number; songId?: string | null; api?: string; text?: string }): Promise<{ saved: boolean; version?: { id: number; n: number } | null; duplicate?: boolean; message?: string }>;
