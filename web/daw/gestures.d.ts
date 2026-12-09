// Types for gestures.js.
export interface Sample { id: number; x: number; y: number; t: number; type: "down" | "move" | "up" | "cancel" }
export interface Gesture { kind: "tap" | "long" | "drag" | "pinch" | "none"; dx: number; dy: number; x: number; y: number; scale: number; scaleX?: number; scaleY?: number }
export const AXIS_MIN: number;
export function classify(samples: Sample[], now?: number): Gesture;
