// rolledit.js: what the piano roll does with notes, apart from the screen (and from Svelte).
// The view turns pixels into cells ({ beat, pitch }) and calls in here; every change to the song
// runs inside deps.change(fn), so the app saves it and the sound follows. Ported from daw.js's
// roll, which keeps its own copy until the classic page is deleted. Tested in tests/daw/rolledit.test.mjs.
//
// deps: { song(), sel(), step(), minLen(), pxBeat(), change(fn), preview(track, note),
//         snap() -> text to put back, undoToast(text, before), coarse, glidy() -> new notes glide,
//         rowPx() -> a row's height, bpm() } (the last two let a press land exactly on a glidy note's ribbon)
import { spanOf, transpose, nudge, duplicate, placeAt, quantize, inBox, stretchEnds, stretchStarts, inRange, sliceAt, chopNotes } from "./rollops.js";
import { snapFloor, snapRound } from "./snap.js";
import { GLIDE_DEFAULT, glideFrom, ribbonLine, ribbonOutline, insideOutline } from "./glide.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Past the pattern's end the roll keeps going for two shaded bars; a note put there grows the pattern. */
export const RUNWAY = 2, MOST_BARS = 64;

export function createRollEdit(deps) {
  const picked = new Set(); // notes of the selected track
  let lastLen = deps.coarse ? 0.5 : 0.25; // a thumb can grab an eighth
  let lastVel = 90; // a new note is as loud as the last one you touched, as in FL
  let drag = null, box = null, span = null, clip = [], cut = null, chopS = null;
  let last = null; // the note touched last
  // A tapped note (touch) is half picked: it shows its slide handles but is not picked. Two taps on it delete it.
  let focus = null, lastTap = { n: null, t: -1e9 };
  const now = () => (deps.now ? deps.now() : Date.now());
  // A new note: normal, or glidy with the default curve when the note type is Glide.
  // A glidy note keeps the start it slides from: it is pinned (note.from) when the note becomes glidy,
  // and any glidy note still following its neighbour is pinned before a note is added, so placing a
  // note never pulls the slides around it over to it.
  const pin = (t, n) => { if (n.glide && n.from === undefined) n.from = glideFrom(t.notes, n) ?? n.pitch; };
  const pinAll = (t) => { for (const n of t.notes) pin(t, n); };
  // Every new note is a plain note. The note type (deps.glidy) is only how notes are handled: with Glide,
  // a note's two tips shape its slide (drag the start tip and any note gets one), and the picked notes
  // show the curve and vibrato handles.
  const fresh = (pitch, start, length) => ({ pitch, start, length, velocity: lastVel });
  const glideMode = () => !!deps.glidy?.();
  // A note that really slides (a curve and somewhere else to start) is drawn, and hit, as a ribbon.
  const slid = (t, n) => !!n.glide && glideFrom(t.notes, n) !== null;

  const track = () => deps.song().tracks[deps.sel()];
  const roomLen = () => Math.min(MOST_BARS, deps.song().bars + RUNWAY) * 4;
  const grow = (end) => {
    const song = deps.song(), need = clamp(Math.ceil(end / 4 - 1e-9), 1, MOST_BARS);
    if (need > song.bars) song.bars = need;
  };
  const pickedNotes = () => { const t = track(); return t ? t.notes.filter((n) => picked.has(n)) : []; };
  // A glidy note (or one with vibrato) is where its ribbon is drawn: inside the very outline the Roll
  // draws (same points, same thickness). c.pf is the pitch under the pointer with fractions.
  const onRibbon = (t, n, c) => {
    const row = deps.rowPx?.() || 14, pb = deps.pxBeat(), dur = (n.length * 60) / (deps.bpm?.() || 120);
    if (c.beat < n.start - 0.5 * row / pb || c.beat > n.start + n.length + 0.5 * row / pb) return false;
    const line = ribbonLine(n, n.glide ? glideFrom(t.notes, n) : null, dur, (b) => b * pb, (p) => -p * row, Math.round(Math.min(400, Math.max(12, n.length * pb / 2))));
    return insideOutline(ribbonOutline(line, row - 2), c.beat * pb, -(c.pf ?? c.pitch) * row);
  };
  const hit = (c, fat = false) => {
    const t = track();
    if (!t) return null;
    for (let i = t.notes.length - 1; i >= 0; i--) {
      const n = t.notes[i];
      if (slid(t, n) || n.vib) { if (onRibbon(t, n, c)) return n; continue; }
      if (n.pitch === c.pitch && c.beat >= n.start && c.beat <= n.start + n.length) return n;
    }
    // Glide: a press near a tip (off the note's row) still grabs that note
    if (glideMode()) for (let i = t.notes.length - 1; i >= 0; i--) if (nearTip(t.notes[i], c, fat)) return t.notes[i];
    return null;
  };
  const sound = (n) => { const t = track(); if (t && n) deps.preview(t, n); };
  // An end is at most the last 40% of the note, a start only on a wide note (as daw.js). A glidy note's
  // ends are its two end points only: a press right on the tip, in pixels both ways, so a steep, narrow
  // slide is still grabbed by its middle everywhere else.
  // The nearer of the two tips within reach (a fingertip on touch), or null. On a short note the
  // nearer one wins, so the start tip can still be grabbed next to the end tip.
  const nearTip = (n, c, fat) => {
    const t = track(), row = deps.rowPx?.() || 14, pb = deps.pxBeat(), r = fat ? 22 : 8;
    const d = (b, p) => Math.hypot((c.beat - b) * pb, ((c.pf ?? c.pitch) - p) * row);
    const de = d(n.start + n.length, n.pitch), ds = d(n.start, glideFrom(t.notes, n) ?? n.pitch);
    if (Math.min(de, ds) > r) return null;
    return de <= ds ? "end" : "start";
  };
  const onEdge = (n, c, fat) => glideMode() ? nearTip(n, c, fat) === "end" : (n.start + n.length - c.beat) * deps.pxBeat() < Math.min(fat ? 18 : 6, 0.4 * n.length * deps.pxBeat());
  const onStart = (n, c, fat) => glideMode() ? nearTip(n, c, fat) === "start"
    : n.length * deps.pxBeat() >= (fat ? 48 : 24) && (c.beat - n.start) * deps.pxBeat() < (fat ? 12 : 5);
  // A glidy note's slide start as it is before the drag (its own from, or the note before it's).
  const slideStart = (t, m) => (m.glide ? glideFrom(t.notes, m) : null) ?? m.pitch;

  function removeNote(n) {
    const before = deps.snap();
    deps.change(() => { const t = track(); t.notes.splice(t.notes.indexOf(n), 1); picked.delete(n); });
    if (focus === n) focus = null;
    return before;
  }
  function addNote(c, free) {
    const start = Math.max(0, free ? c.beat : snapFloor(c.beat, deps.step()));
    if (start >= roomLen()) return null;
    const n = fresh(c.pitch, start, Math.max(lastLen, deps.minLen()));
    deps.change(() => { const t = track(); pinAll(t); t.notes.push(n); pin(t, n); grow(n.start + n.length); });
    last = n;
    return n;
  }

  function beginDrag(n, c, o) {
    const t = track();
    let group = picked.has(n) ? pickedNotes() : [n];
    deps.change(() => {
      pinAll(t); // a moved note never takes the slides of the notes around it with it
      if (o.shift) { // Shift makes copies first and drags those, as FL does
        const copies = group.map((m) => ({ ...m }));
        pinAll(t); t.notes.push(...copies);
        n = copies[group.indexOf(n)]; group = copies;
        picked.clear(); for (const m of copies) picked.add(m);
      }
    });
    const mode = onEdge(n, c, o.fat) ? "end" : onStart(n, c, o.fat) ? "start" : "move";
    lastLen = n.length; lastVel = n.velocity; last = n;
    drag = { mode, n, group, before: deps.snap(), c0: c, was: group.map((m) => ({ start: m.start, pitch: m.pitch, length: m.length, from: m.from, glide: m.glide, at: slideStart(t, m) })) };
    sound(n);
  }
  function beginNew(c, o) {
    const before = deps.snap(), start = Math.max(0, o.alt ? c.beat : snapFloor(c.beat, deps.step()));
    if (start >= roomLen()) return;
    if (picked.size || focus) { picked.clear(); focus = null; return; } // with notes picked, a click on empty space only unpicks them
    const n = fresh(c.pitch, start, Math.max(lastLen, deps.minLen()));
    last = n;
    deps.change(() => { const t = track(); pinAll(t); t.notes.push(n); grow(n.start + n.length); });
    sound(n);
    drag = { mode: "move", n, group: [n], before, c0: c, was: [{ start: n.start, pitch: n.pitch, length: n.length, from: n.from }] };
  }
  // Slice: a line at one time; drag up or down and it reaches over more rows. Every note it crosses is cut there.
  const sliceBeat = (b, free) => { const q = free ? b : snapRound(b, deps.step()); return Math.max(0, q || b); };
  function beginSlice(c, o) {
    drag = { mode: "slice", before: deps.snap() };
    cut = { beat: sliceBeat(c.beat, o.alt), p0: c.pitch, p1: c.pitch };
  }
  /** Cut the selected track's notes at `beat` on the rows p0..p1. Returns how many were cut. */
  function sliceRows(beat, p0, p1) {
    const t = track();
    if (!t) return 0;
    const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
    const hits = t.notes.filter((n) => n.pitch >= lo && n.pitch <= hi && n.start < beat && n.start + n.length > beat);
    if (!hits.length) return 0;
    let made = [];
    deps.change(() => {
      made = sliceAt(hits, beat);
      pinAll(t); t.notes.push(...made);
      hits.forEach((n, i) => { if (picked.has(n)) picked.add(made[i]); });
    });
    return made.length;
  }
  function beginSpan(c, add) {
    const b = Math.max(0, snapFloor(c.beat, deps.step()));
    drag = { mode: "span", base: add ? new Set(picked) : new Set() };
    span = { b0: b, b1: b };
    if (!add) picked.clear();
  }
  function beginBox(c, add) {
    drag = { mode: "box", base: add ? new Set(picked) : new Set() };
    box = { b0: c.beat, b1: c.beat, p0: c.pitch, p1: c.pitch };
    if (!add) picked.clear();
  }
  function sweepAt(c) {
    const n = hit(c);
    if (!n) return;
    deps.change(() => { const t = track(); t.notes.splice(t.notes.indexOf(n), 1); picked.delete(n); });
    drag.gone++;
  }
  function beginSweep(c) { drag = { mode: "sweep", before: deps.snap(), gone: 0 }; sweepAt(c); }

  /** A mouse press (or a touch drag that started) on the notes: the tool decides. */
  function down(c, o) {
    if (!track()) return;
    const n = hit(c, o.fat);
    if (o.button === 2 || o.tool === "erase") return beginSweep(c);
    const add = o.shift || o.ctrl;
    if (o.tool === "select" || (o.ctrl && !n)) {
      if (n && !add) { if (!picked.has(n)) { picked.clear(); picked.add(n); } return beginDrag(n, c, o); }
      if (n) { if (picked.has(n)) picked.delete(n); else picked.add(n); return; } // Shift or Ctrl click: add or take away
      return beginBox(c, add);
    }
    if (o.tool === "slice") return beginSlice(c, o);
    if (n) beginDrag(n, c, o); else beginNew(c, o);
  }
  /** The ruler, with any tool: drag a time range and every note in it is picked (Shift or Ctrl adds). */
  function rulerDown(c, add) { if (track()) beginSpan(c, add); }

  function move(c, o = {}) {
    if (!drag) return;
    const free = !!o.alt, sn = (b) => (free ? b : snapRound(b, deps.step()));
    const t = track();
    if (drag.mode === "box") {
      box.b1 = c.beat; box.p1 = c.pitch;
      picked.clear(); for (const n of drag.base) picked.add(n);
      for (const n of inBox(t.notes, box)) picked.add(n);
      return;
    }
    if (drag.mode === "span") {
      span.b1 = Math.max(0, free ? c.beat : snapRound(c.beat, deps.step()) || c.beat);
      picked.clear(); for (const n of drag.base) picked.add(n);
      for (const n of inRange(t.notes, span.b0, span.b1)) picked.add(n);
      return;
    }
    if (drag.mode === "sweep") return sweepAt(c);
    if (drag.mode === "slice") { cut.beat = sliceBeat(c.beat, free); cut.p1 = c.pitch; return; }
    const { n, group, was } = drag, a = was[group.indexOf(n)];
    const room = roomLen(), mn = deps.minLen();
    deps.change(() => {
      group.forEach((m, i) => { m.start = was[i].start; m.pitch = was[i].pitch; m.length = was[i].length; if (was[i].from === undefined) delete m.from; else m.from = was[i].from; if (was[i].glide) m.glide = was[i].glide; else delete m.glide; });
      const dp = c.pitch - drag.c0.pitch, glidy = group.filter((m) => m.glide);
      if (drag.mode === "move") {
        let d = sn(a.start + (c.beat - drag.c0.beat)) - a.start;
        const from = Math.min(...was.map((w) => w.start)), to = Math.max(...was.map((w) => w.start + w.length));
        d = clamp(d, -from, room - to);
        nudge(group, d);
        const dp = transpose(group, c.pitch - drag.c0.pitch);
        for (const m of glidy) if (m.from !== undefined) m.from = clamp(m.from + dp, 0, 127); // the slide moves with it
        if (dp !== drag.dp) { drag.dp = dp; sound(n); }
      } else if (drag.mode === "end") {
        const d = sn(a.start + a.length + (c.beat - drag.c0.beat)) - (a.start + a.length);
        stretchEnds(group, Math.min(d, room - Math.max(...was.map((w) => w.start + w.length))), mn);
        lastLen = n.length;
        // a glidy note's end is where the slide lands: up or down moves its pitch too
        if (glideMode() && dp) { const k = transpose(group, dp); if (k !== drag.dp) { drag.dp = k; sound(n); } }
      } else {
        stretchStarts(group, sn(a.start + (c.beat - drag.c0.beat)) - a.start, mn);
        lastLen = n.length;
        // a glidy note's start is where the slide begins: up or down sets the pitch it slides from
        if (glideMode() && dp) for (const m of group) {
          const w = was[group.indexOf(m)];
          if (!m.glide) m.glide = [...GLIDE_DEFAULT]; // any note: dragging its start tip gives it a slide
          m.from = clamp(w.at + dp, 0, 127);
        }
      }
      grow(Math.max(...group.map((m) => m.start + m.length)));
    });
  }
  /** The pointer is up. Returns what the drag was (or null). */
  function up() {
    if (!drag) return null;
    const d = drag;
    if (d.mode === "move") lastLen = d.n.length;
    if (d.mode === "box" || d.mode === "span") { box = null; span = null; }
    if (d.mode === "slice") { const k = cut; cut = null; d.cuts = sliceRows(k.beat, k.p0, k.p1); }
    if (d.mode === "sweep" && d.gone > 1) deps.undoToast(`${d.gone} notes deleted.`, d.before);
    drag = null;
    return d.mode;
  }
  /** Let go of a drag in progress without keeping it (a second finger came down). */
  function cancel() { if (drag && (drag.mode === "box" || drag.mode === "slice")) { drag = null; box = null; cut = null; } }

  // The lane under the notes: each note you pass takes the height you are at; with notes picked, only those.
  // what is "velocity" (1..127) or "fine" (cents off the pitch, -100..100; 0 is left out of the note).
  // With ramp (Shift), the drag draws a straight line from where it started: every note between takes its height on it.
  function velDown(beat, v, tol, what = "velocity", ramp = false) {
    drag = { mode: "vel", lastB: beat, what, ramp: ramp ? { b0: beat, v0: v, was: new Map() } : null };
    velMove(beat, v, tol);
  }
  const laneSet = (n, what, x) => {
    if (what === "fine") { const c = clamp(Math.round(x), -100, 100); if (Math.abs(c) < 4) delete n.fine; else n.fine = c; }
    else n.velocity = clamp(Math.round(x), 1, 127);
  };
  function velMove(beat, v, tol) {
    const t = track();
    if (!t || !drag || drag.mode !== "vel") return;
    if (drag.ramp) {
      const R = drag.ramp, a = Math.min(R.b0, beat) - tol, b = Math.max(R.b0, beat) + tol, span = beat - R.b0;
      const pool = picked.size ? pickedNotes() : t.notes;
      deps.change(() => {
        for (const n of pool) {
          const inside = n.start >= a && n.start <= b;
          if (inside && !R.was.has(n)) R.was.set(n, { velocity: n.velocity, fine: n.fine });
          if (inside) laneSet(n, drag.what, R.v0 + (v - R.v0) * (span ? clamp((n.start - R.b0) / span, 0, 1) : 1));
          else if (R.was.has(n)) { const o = R.was.get(n); n.velocity = o.velocity; if (o.fine) n.fine = o.fine; else delete n.fine; R.was.delete(n); }
        }
      });
      return;
    }
    if (drag.what === "fine") {
      const c = clamp(Math.round(v), -100, 100), cents = Math.abs(c) < 4 ? 0 : c; // near the middle snaps to in tune
      const a = Math.min(drag.lastB, beat) - tol, b = Math.max(drag.lastB, beat) + tol;
      const pool = picked.size ? pickedNotes() : t.notes, hits = pool.filter((n) => n.start >= a && n.start <= b);
      drag.lastB = beat;
      if (hits.length) deps.change(() => { for (const n of hits) { if (cents) n.fine = cents; else delete n.fine; } });
      return;
    }
    v = clamp(Math.round(v), 1, 127);
    const a = Math.min(drag.lastB, beat) - tol, b = Math.max(drag.lastB, beat) + tol;
    const pool = picked.size ? pickedNotes() : t.notes, hits = pool.filter((n) => n.start >= a && n.start <= b);
    drag.lastB = beat;
    if (!hits.length) return;
    deps.change(() => { for (const n of hits) n.velocity = v; });
    lastVel = v;
  }
  /** Alt+wheel over a note: its velocity (the picked group's, if it is picked). */
  function wheelVel(c, dir) {
    const n = hit(c);
    if (!n) return false;
    const group = picked.has(n) ? pickedNotes() : [n];
    deps.change(() => { for (const m of group) m.velocity = clamp(m.velocity + (dir < 0 ? 4 : -4), 1, 127); });
    lastVel = n.velocity;
    return true;
  }

  /** A touch tap: the tool's single action. Returns the note it touched, if any. */
  function tap(c, tool) {
    const n = hit(c);
    if (tool === "erase") { if (n) deps.undoToast("Note deleted.", removeNote(n)); return null; }
    if (tool === "select") {
      if (n) { if (picked.has(n)) picked.delete(n); else picked.add(n); sound(n); } else picked.clear();
      return n;
    }
    if (tool === "slice") { if (n) sliceRows(sliceBeat(c.beat), n.pitch, n.pitch); return n; }
    if (n) {
      if (lastTap.n === n && now() - lastTap.t < 400) { lastTap = { n: null, t: -1e9 }; deps.undoToast("Note deleted.", removeNote(n)); return null; } // two taps: gone
      lastTap = { n, t: now() };
      lastLen = n.length; lastVel = n.velocity; last = n; focus = n; sound(n); return n;
    }
    if (picked.size || focus) { picked.clear(); focus = null; return null; } // with notes picked, a tap on empty space only unpicks them
    const m = addNote(c);
    sound(m);
    return m;
  }

  const pickAll = () => { picked.clear(); for (const n of track()?.notes || []) picked.add(n); };
  const unpick = () => { picked.clear(); focus = null; };
  const workOn = (all) => { const p = pickedNotes(); return p.length || !all ? p : track()?.notes || []; };
  /** What FL's keys and the picked row do. what: copy cut delete up left quantize dup paste. */
  function act(what, arg, hoverBeat) {
    const t = track();
    if (!t) return 0;
    const group = workOn(what === "quantize" || what === "dup");
    if (!group.length && what !== "paste") return 0;
    if (what === "copy") { clip = group.map((n) => ({ ...n })); return clip.length; }
    if (what === "paste" && !clip.length) return 0;
    const before = deps.snap();
    let count = 0;
    deps.change(() => {
      if (what === "delete" || what === "cut") {
        if (what === "cut") clip = group.map((n) => ({ ...n }));
        t.notes = t.notes.filter((n) => !group.includes(n)); picked.clear(); count = group.length;
      } else if (what === "up") { transpose(group, arg); sound(group[0]); }
      else if (what === "left") nudge(group, arg);
      else if (what === "quantize") quantize(group, deps.step() || 0.25);
      else if (what === "glide") { for (const n of group) { delete n.glide; delete n.from; } } // take the slides off
      else if (what === "dup" || what === "paste") {
        const made = what === "dup" ? duplicate(group) : placeAt(clip, hoverBeat != null ? Math.max(0, snapFloor(hoverBeat, deps.step())) : spanOf(clip)?.from || 0);
        pinAll(t); t.notes.push(...made); picked.clear(); for (const n of made) picked.add(n);
        grow(Math.max(...made.map((n) => n.start + n.length)));
      }
    });
    if (count > 0) deps.undoToast(`${count} ${count === 1 ? "note" : "notes"} ${what === "cut" ? "cut" : "deleted"}.`, before);
    return count;
  }

  // Chop: the picked notes (or all of the track's) are cut by a pattern, and shown cut while you
  // change the settings; chopAccept keeps it (Ctrl+Z takes it back), chopCancel puts the notes back.
  function chopStart() {
    const t = track(), group = workOn(true);
    if (!t || !group.length) return 0;
    chopS = { t, src: group, was: group.map((n) => ({ ...n })), made: [] };
    return group.length;
  }
  function chopShow(steps, o) {
    const S = chopS;
    if (!S || track() !== S.t) { chopS = null; return 0; }
    deps.change(() => {
      const gone = new Set([...S.src, ...S.made]);
      S.t.notes = S.t.notes.filter((n) => !gone.has(n));
      S.made = chopNotes(S.was, steps, o);
      pinAll(S.t); S.t.notes.push(...S.made);
      picked.clear(); for (const n of S.made) picked.add(n);
    });
    return S.made.length;
  }
  function chopAccept() { const S = chopS; chopS = null; return S && track() === S.t ? S.made.length : 0; }
  function chopCancel() {
    const S = chopS;
    chopS = null;
    if (!S || !S.made.length || track() !== S.t) return;
    deps.change(() => {
      const gone = new Set(S.made);
      S.t.notes = S.t.notes.filter((n) => !gone.has(n));
      S.src.forEach((n, i) => Object.assign(n, S.was[i]));
      S.t.notes.push(...S.src);
      picked.clear(); for (const n of S.src) picked.add(n);
    });
  }

  return {
    /** The glidy notes whose curves can be dragged: the picked ones. */
    glideOwners() { if (!glideMode()) return []; const p = pickedNotes(); return p.length ? p : focus && track()?.notes.includes(focus) ? [focus] : []; },
    /** The half-picked (tapped) note, or null. */
    get focus() { const t = track(); return focus && t && t.notes.includes(focus) ? focus : null; },
    /** Vibrato on the notes given: depth in cents (0 takes it off) and rate in Hz. */
    setVib(notes, depth, rate) {
      deps.change(() => { for (const n of notes) { if (depth >= 0.5) n.vib = [Math.round(depth), Math.round(rate * 10) / 10]; else delete n.vib; } });
    },
    /** Set one inner point of the curve (1 or 2) on every note given: they share the shape. */
    setGlidePoint(notes, which, x, y) {
      deps.change(() => { for (const n of notes) { const g = [...(n.glide || GLIDE_DEFAULT)]; g[which === 1 ? 0 : 2] = clamp(x, 0, 1); g[which === 1 ? 1 : 3] = clamp(y, -1, 2); n.glide = g; } });
    },
    sliceRows, chopStart, chopShow, chopAccept, chopCancel, get chopping() { return !!chopS; }, get cut() { return cut; },
    picked, pickedNotes, hit, roomLen, down, rulerDown, move, up, cancel, velDown, velMove, wheelVel, tap, act, pickAll, unpick,
    /** The cursor over a note: grab its middle, stretch a normal note's ends, move a glidy note's ends. */
    cursorAt(c, fat) {
      const n = hit(c);
      if (!n) return null;
      if (drag && drag.mode === "move") return "grabbing";
      if (onEdge(n, c, fat) || onStart(n, c, fat)) return glideMode() ? "move" : "ew-resize";
      return "grab";
    },
    get box() { return box; }, get span() { return span; }, get dragging() { return !!drag; }, get dragMode() { return drag ? drag.mode : null; },
    get lastLen() { return lastLen; }, get lastVel() { return lastVel; }, get clip() { return clip; },
  };
}
