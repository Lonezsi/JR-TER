// Types for dragpick.js.
export const HOLD_MS: number;
export function holdOver(ms: number): boolean;
export function decide(s: { pointer: string; dx: number; dy: number; ms: number }): "wait" | "drag" | "scroll";
