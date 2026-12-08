// dragpick.js: what a press on a Browser row turns into. No DOM, so it runs in Node.
//   decide({ pointer, dx, dy, ms }) -> "wait" | "drag" | "scroll"
// A mouse starts dragging once it moves SLOP px. A finger (or pen) must hold still for HOLD_MS first,
// otherwise a move is the list scrolling; held long enough, any move after that is a drag.
// holdOver() says that the hold is done and the row is "picked up" (it vibrates, the drawer closes).
import { SLOP } from "./gestures.js";

export const HOLD_MS = 350;
const FAR = 12; // px past which a finger that has not held yet is scrolling

export const holdOver = (ms) => ms >= HOLD_MS;

export function decide({ pointer, dx, dy, ms }) {
  const moved = Math.hypot(dx, dy);
  if (pointer === "mouse") return moved >= SLOP ? "drag" : "wait";
  if (holdOver(ms)) return moved >= SLOP ? "drag" : "wait";
  return moved >= FAR ? "scroll" : "wait";
}
