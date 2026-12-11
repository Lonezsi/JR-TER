// rolledit.js: what the piano roll does with notes (the screen only turns pixels into cells).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRollEdit } from "../../web/daw/rolledit.js";

function setup(notes = [], opts = {}) {
  const song = { bars: 4, tracks: [{ name: "T", notes }, { name: "U", notes: [] }] };
  const log = { changes: 0, toasts: [], heard: 0 };
  const edit = createRollEdit({
    song: () => song, sel: () => 0, step: () => opts.step ?? 0.25, minLen: () => 0.25, pxBeat: () => 64,
    change: (fn) => { log.changes++; fn(song); },
    preview: () => { log.heard++; },
    snap: () => JSON.stringify(song),
    undoToast: (text, before) => log.toasts.push({ text, before }),
    glidy: opts.glidy,
  });
  return { song, edit, log, notes: () => song.tracks[0].notes };
}
const press = (o = {}) => ({ tool: "draw", button: 0, ...o });

test("Draw on empty space adds a snapped note with the last length and loudness", () => {
  const { edit, notes, log } = setup();
  edit.down({ beat: 1.3, pitch: 60 }, press()); edit.up();
  assert.deepEqual(notes(), [{ pitch: 60, start: 1.25, length: 0.25, velocity: 90 }]);
  assert.ok(log.changes > 0 && log.heard > 0, "goes through change() and is heard");
});

test("Alt places a note off the grid", () => {
  const { edit, notes } = setup();
  edit.down({ beat: 1.3, pitch: 60 }, press({ alt: true })); edit.up();
  assert.equal(notes()[0].start, 1.3);
});

test("dragging a note moves it (snapped) in time and pitch", () => {
  const { edit, notes } = setup([{ pitch: 60, start: 1, length: 1, velocity: 100 }]);
  edit.down({ beat: 1.5, pitch: 60 }, press());
  edit.move({ beat: 2.5, pitch: 62 });
  edit.up();
  assert.equal(notes()[0].start, 2);
  assert.equal(notes()[0].pitch, 62);
});

test("the right end of a note stretches it", () => {
  const { edit, notes } = setup([{ pitch: 60, start: 0, length: 1, velocity: 100 }]);
  edit.down({ beat: 0.99, pitch: 60 }, press());
  edit.move({ beat: 2, pitch: 60 });
  edit.up();
  assert.equal(notes()[0].length, 2);
  assert.equal(notes()[0].start, 0);
});

test("Shift-drag copies the note and drags the copy", () => {
  const { edit, notes } = setup([{ pitch: 60, start: 0, length: 1, velocity: 100 }]);
  edit.down({ beat: 0.5, pitch: 60 }, press({ shift: true }));
  edit.move({ beat: 2.5, pitch: 60 });
  edit.up();
  assert.equal(notes().length, 2);
  assert.deepEqual(notes().map((n) => n.start).sort(), [0, 2]);
});

test("Slice cuts every note its line crosses, on the rows it was dragged over", () => {
  const { edit, notes } = setup([
    { pitch: 60, start: 0, length: 2, velocity: 90 }, { pitch: 62, start: 0, length: 2, velocity: 90 },
    { pitch: 70, start: 0, length: 2, velocity: 90 },
  ]);
  edit.down({ beat: 1.1, pitch: 60 }, press({ tool: "slice" }));
  edit.move({ beat: 0.9, pitch: 62 });
  assert.deepEqual(edit.cut, { beat: 1, p0: 60, p1: 62 }); // snapped to the grid
  edit.up();
  assert.equal(notes().length, 5);
  assert.deepEqual(notes().filter((n) => n.pitch === 60).map((n) => [n.start, n.length]), [[0, 1], [1, 1]]);
  assert.equal(notes().filter((n) => n.pitch === 70).length, 1, "a row the line did not reach stays whole");
});

test("Chop shows the cut while you change it, and puts the notes back on cancel", async () => {
  const { parseChop } = await import("../../web/daw/rollops.js");
  const { edit, notes } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }]);
  assert.equal(edit.chopStart(), 1);
  assert.equal(edit.chopShow(parseChop("1/16").steps, {}), 4);
  assert.equal(edit.chopShow(parseChop("1/8").steps, {}), 2);
  assert.equal(notes().length, 2);
  edit.chopCancel();
  assert.deepEqual(notes().map((n) => [n.start, n.length]), [[0, 1]]);
  edit.chopStart(); edit.chopShow(parseChop("1/8").steps, {});
  assert.equal(edit.chopAccept(), 2);
  assert.equal(notes().length, 2);
});

test("Delete sweeps over notes, and says Undo once when it took more than one", () => {
  const { edit, notes, log } = setup([
    { pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 60, start: 2, length: 1, velocity: 90 },
    { pitch: 62, start: 0, length: 1, velocity: 90 },
  ]);
  edit.down({ beat: 0.5, pitch: 60 }, press({ tool: "erase" }));
  edit.move({ beat: 2.5, pitch: 60 });
  edit.up();
  assert.equal(notes().length, 1);
  assert.equal(log.toasts.length, 1);
  assert.equal(JSON.parse(log.toasts[0].before).tracks[0].notes.length, 3, "the Undo puts back the song as it was");
});

test("the right button deletes in every tool", () => {
  const { edit, notes } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }]);
  edit.down({ beat: 0.5, pitch: 60 }, press({ button: 2 })); edit.up();
  assert.equal(notes().length, 0);
});

test("a Select box picks the notes it touches; Shift adds to them", () => {
  const { edit } = setup([
    { pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 64, start: 2, length: 1, velocity: 90 }, { pitch: 70, start: 8, length: 1, velocity: 90 },
  ]);
  edit.down({ beat: -0.5, pitch: 58 }, press({ tool: "select" }));
  edit.move({ beat: 3.5, pitch: 66 });
  assert.equal(edit.box !== null, true);
  edit.up();
  assert.equal(edit.box, null);
  assert.equal(edit.pickedNotes().length, 2);
  edit.down({ beat: 7.5, pitch: 69 }, press({ tool: "select", shift: true }));
  edit.move({ beat: 9.5, pitch: 71 });
  edit.up();
  assert.equal(edit.pickedNotes().length, 3);
});

test("the ruler picks a time range", () => {
  const { edit } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 60, start: 4, length: 1, velocity: 90 }]);
  edit.rulerDown({ beat: 3.9, pitch: 60 }, false);
  edit.move({ beat: 5, pitch: 60 });
  assert.ok(edit.span);
  edit.up();
  assert.equal(edit.span, null);
  assert.deepEqual(edit.pickedNotes().map((n) => n.start), [4]);
});

test("the velocity lane sets the notes you pass over, only the picked ones when some are", () => {
  const { edit, notes } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 62, start: 1, length: 1, velocity: 90 }, { pitch: 64, start: 2, length: 1, velocity: 90 }]);
  edit.velDown(-0.05, 40, 0.06); edit.velMove(1.05, 40, 0.06); edit.up();
  assert.deepEqual(notes().map((n) => n.velocity), [40, 40, 90]);
  edit.picked.add(notes()[2]);
  edit.velDown(-0.05, 100, 0.06); edit.velMove(2.05, 100, 0.06); edit.up();
  assert.deepEqual(notes().map((n) => n.velocity), [40, 40, 100]);
  assert.equal(edit.lastVel, 100);
});

test("keys: up, nudge, quantize, duplicate, copy and paste, cut and delete", () => {
  const { edit, notes, log } = setup([{ pitch: 60, start: 0.1, length: 1, velocity: 90 }]);
  edit.pickAll();
  edit.act("up", 12); assert.equal(notes()[0].pitch, 72);
  edit.act("left", 1); assert.equal(notes()[0].start, 1.1);
  edit.act("quantize"); assert.equal(notes()[0].start, 1);
  edit.act("dup"); assert.equal(notes().length, 2); assert.equal(notes()[1].start, 2, "shorter than a bar: one beat later");
  assert.equal(edit.pickedNotes().length, 1, "the copy is the pick");
  assert.equal(edit.act("copy"), 1);
  edit.act("paste", 0, 2.1); assert.equal(notes().length, 3); assert.equal(notes()[2].start, 2);
  assert.equal(edit.act("cut"), 1); assert.equal(notes().length, 2);
  assert.equal(log.toasts.at(-1).text, "1 note cut.");
  edit.pickAll(); assert.equal(edit.act("delete"), 2); assert.equal(notes().length, 0);
});

test("a note placed past the pattern's end grows it, to 64 bars at most", () => {
  const { edit, song } = setup();
  edit.down({ beat: 17, pitch: 60 }, press()); edit.up();
  assert.equal(song.bars, 5);
  song.bars = 64;
  edit.down({ beat: 256 + 8, pitch: 60 }, press()); edit.up();
  assert.equal(song.bars, 64);
  assert.equal(song.tracks[0].notes.length, 1, "the runway is only two bars");
});

test("two taps delete a note, one tap half picks it, a tap in Select picks, Alt+wheel changes loudness", () => {
  const { edit, notes, log } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }]);
  assert.equal(edit.tap({ beat: 0.5, pitch: 60 }, "select")?.pitch, 60);
  assert.equal(edit.picked.size, 1);
  assert.equal(edit.wheelVel({ beat: 0.5, pitch: 60 }, -1), true);
  assert.equal(notes()[0].velocity, 94);
  edit.unpick();
  edit.tap({ beat: 0.5, pitch: 60 }, "draw");
  assert.equal(edit.focus, notes()[0], "one tap: half picked");
  assert.equal(edit.picked.size, 0, "but not picked");
  edit.tap({ beat: 0.5, pitch: 60 }, "draw");
  assert.equal(notes().length, 0, "two taps: deleted");
  assert.equal(log.toasts.at(-1).text, "Note deleted.");
});

test("every edit goes through change() so it is saved and heard", () => {
  const { edit, log } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }]);
  const before = log.changes;
  edit.pickAll(); edit.act("up", 1);
  assert.ok(log.changes > before);
});

test("Shift in the lane draws a ramp: notes between take their height on a straight line, and fine pitch too", () => {
  const n = (start) => ({ pitch: 60, start, length: 0.25, velocity: 90 });
  const { edit, notes } = setup([n(0), n(1), n(2), n(3), n(4)]);
  edit.velDown(0, 20, 0.05, "velocity", true); edit.velMove(4, 100, 0.05); edit.up();
  assert.deepEqual(notes().map((x) => x.velocity), [20, 40, 60, 80, 100]);
  // pulling back un-ramps the notes the line no longer reaches
  edit.velDown(0, 127, 0.05, "velocity", true); edit.velMove(4, 127, 0.05); edit.velMove(1, 127, 0.05); edit.up();
  assert.deepEqual(notes().map((x) => x.velocity), [127, 127, 60, 80, 100]);
  edit.velDown(0, -100, 0.05, "fine", true); edit.velMove(4, 100, 0.05); edit.up();
  assert.deepEqual(notes().map((x) => x.fine), [-100, -50, undefined, 50, 100]);
});

test("a glidy note is hit where its ribbon is, not on its own row", () => {
  const { edit } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 72, start: 1, length: 1, velocity: 90, glide: [0, 1, 0, 1] }], {});
  // [0, 1, 0, 1] jumps up at once: almost the whole note sits on its own row...
  assert.ok(edit.hit({ beat: 1.5, pitch: 72, pf: 72 }));
  // ...and a curve that stays low until the end sits on the old row instead
  const s2 = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 72, start: 1, length: 1, velocity: 90, glide: [1, 0, 1, 0] }], {});
  assert.ok(s2.edit.hit({ beat: 1.3, pitch: 60, pf: 60.1 }), "on the ribbon, down at the old pitch");
  assert.equal(s2.edit.hit({ beat: 1.3, pitch: 72, pf: 72 }), null, "its own row there is empty");
});

test("a glidy note's ends: the end moves where it lands, the start sets where it slides from", () => {
  const notes = [{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 67, start: 1, length: 2, velocity: 90, glide: [0, 1, 0, 1] }];
  const { edit, song } = setup(notes, { glidy: () => true });
  const g = song.tracks[0].notes[1];
  edit.down({ beat: 2.98, pitch: 67, pf: 67 }, { tool: "draw", button: 0 });
  edit.move({ beat: 2.98, pitch: 69, pf: 69 });
  edit.up();
  assert.equal(g.pitch, 69, "dragging the end up raises where it lands");
  edit.down({ beat: 1.01, pitch: 60, pf: 60 }, { tool: "draw", button: 0 });
  edit.move({ beat: 1.01, pitch: 62, pf: 62 });
  edit.up();
  assert.equal(g.from, 62, "dragging the start up: the slide begins two higher");
  edit.down({ beat: 1.01, pitch: 62, pf: 62 }, { tool: "draw", button: 0 });
  edit.move({ beat: 1.01, pitch: 60, pf: 60 });
  edit.up();
  assert.equal(g.from, 60, "back down: it starts at 60, still its own (no link to the note before)");
});

test("placing a note never pulls the glidy notes around it over to it", () => {
  const notes = [{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 67, start: 2, length: 1, velocity: 90, glide: [0.1, 0.8, 0.3, 1] }];
  const { edit, song } = setup(notes, {});
  edit.down({ beat: 1, pitch: 72, pf: 72 }, { tool: "draw", button: 0 });
  edit.up();
  const g = song.tracks[0].notes.find((n) => n.pitch === 67);
  assert.equal(g.from, 60, "it still slides from the note it slid from");
});

test("the middle of a steep glidy note moves it; only its tips change the slide", () => {
  const notes = [{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 72, start: 1, length: 0.25, velocity: 90, glide: [0.5, 0, 0.5, 1] }];
  const { edit, song } = setup(notes, {});
  const g = song.tracks[0].notes[1];
  edit.down({ beat: 1.125, pitch: 66, pf: 66 }, { tool: "draw", button: 0 });
  edit.move({ beat: 1.125, pitch: 67, pf: 67 });
  edit.up();
  assert.equal(g.pitch, 73, "moved as a whole");
  assert.equal(g.from, 61, "its slide moved with it");
  assert.equal(g.length, 0.25);
});

test("every new note is plain, Glide or not; in Glide its start tip gives it a slide", () => {
  const { edit, song } = setup([], { glidy: () => true });
  edit.down({ beat: 1, pitch: 64, pf: 64 }, { tool: "draw", button: 0 });
  edit.move({ beat: 1, pitch: 67, pf: 67 });
  edit.up();
  const n = song.tracks[0].notes[0];
  assert.equal(n.pitch, 67, "dragged like a normal note");
  assert.equal(n.glide, undefined, "a plain note");
  n.length = 1;
  edit.down({ beat: 1.01, pitch: 67, pf: 67 }, { tool: "draw", button: 0 });
  edit.move({ beat: 1.01, pitch: 64, pf: 64 });
  edit.up();
  assert.ok(n.glide, "its start tip made it slide");
  assert.equal(n.from, 64);
});

test("with notes picked, a click on empty space only unpicks them", () => {
  const { edit, song } = setup([{ pitch: 60, start: 0, length: 1, velocity: 90 }]);
  edit.down({ beat: 0.5, pitch: 60 }, { tool: "select", button: 0 }); edit.up();
  assert.equal(edit.pickedNotes().length, 1);
  edit.down({ beat: 2, pitch: 70 }, { tool: "draw", button: 0 }); edit.up();
  assert.equal(edit.pickedNotes().length, 0);
  assert.equal(song.tracks[0].notes.length, 1, "no note was added");
});

test("glide tips: a fingertip near a short note's tip grabs it, the nearer tip wins", () => {
  const mk = () => [{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 72, start: 1, length: 0.25, velocity: 90, glide: [0.5, 0, 0.5, 1] }];
  let { edit, song } = setup(mk(), { glidy: () => true });
  // start tip is at (1, 60); press 12px left and a row off it, on touch
  edit.down({ beat: 1 - 12 / 64, pitch: 61, pf: 60.8 }, { tool: "draw", button: 0, fat: true });
  edit.move({ beat: 1 - 12 / 64, pitch: 64, pf: 64 });
  edit.up();
  const g = song.tracks[0].notes[1];
  assert.equal(g.length, 0.25);
  assert.equal(g.pitch, 72, "the end did not move");
  assert.equal(g.from, 63, "the start tip moved (dragged 3 rows from 60)");
  ({ edit, song } = setup(mk(), { glidy: () => true }));
  edit.down({ beat: 1.25 + 6 / 64, pitch: 73, pf: 72.8 }, { tool: "draw", button: 0, fat: true });
  edit.move({ beat: 1.25 + 6 / 64, pitch: 75, pf: 75 });
  edit.up();
  assert.equal(song.tracks[0].notes[1].pitch, 74, "the end tip moved");
  ({ edit } = setup(mk(), {}));
  assert.equal(edit.hit({ beat: 1 - 12 / 64, pitch: 61, pf: 60.8 }, true), null, "not in Glide mode");
});
