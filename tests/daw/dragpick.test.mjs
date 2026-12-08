// What a press on a Browser row turns into: a mouse drags at once, a finger must hold first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, HOLD_MS } from "../../web/daw/dragpick.js";

test("a mouse drags after a few pixels", () => {
  assert.equal(decide({ pointer: "mouse", dx: 3, dy: 0, ms: 10 }), "wait");
  assert.equal(decide({ pointer: "mouse", dx: 9, dy: 0, ms: 10 }), "drag");
});
test("a finger that moves before the hold is scrolling", () => {
  assert.equal(decide({ pointer: "touch", dx: 0, dy: 5, ms: 100 }), "wait");
  assert.equal(decide({ pointer: "touch", dx: 0, dy: 30, ms: 100 }), "scroll");
});
test("a finger that held drags on the first move", () => {
  assert.equal(decide({ pointer: "touch", dx: 0, dy: 3, ms: HOLD_MS }), "wait");
  assert.equal(decide({ pointer: "touch", dx: 0, dy: 40, ms: HOLD_MS + 50 }), "drag");
});
