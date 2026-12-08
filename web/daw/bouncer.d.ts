// Types for bouncer.js (Bounce, used by #/daw).
import type { DawSong } from "./preview";
import type { Transport } from "./transport.js";
export type RenderOpts = { mode?: "pattern" | "song"; range?: "all" | "loop"; tail?: number; normalize?: boolean; solo?: number };
export function renderBounce(song: DawSong, tp: Transport, say?: (text: string) => void, opts?: RenderOpts): Promise<{ bytes: Uint8Array; secs: number; peak: number; channels: Float32Array[] }>;
export function keepBounce(opts: { bytes: Uint8Array; secs: number; songId?: string | null; api?: string; text?: string }): Promise<{ saved: boolean; version?: { id: number; n: number } | null; duplicate?: boolean; message?: string }>;
