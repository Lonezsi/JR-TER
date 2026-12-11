// glide.js: glidy notes. A note with `glide` slides into its own pitch from the note before it on
// its track, over its own length, along a curve. No page needed; tested in tests/daw/glide.test.mjs.
//
// note.glide = [x1, y1, x2, y2]: the two inner points of a cubic Bezier from (0, 0) to (1, 1), the
// way CSS easing curves are written. x is how far through the note (0..1), y how far from the old
// pitch to the new one (0 the old, 1 the new; down to -1 and up to 2, so it can dip or overshoot).
// A note without `glide` is a normal note.
//
// The note it slides from: the latest one on the track that starts before it; of a chord there,
// the one nearest in pitch (so a chord of glidy notes slides voice by voice). No note before it,
// or one at the same pitch: it plays without a slide.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const EPS = 1e-9;

/** A gentle default: most of the way there in the first third, then it settles. */
export const GLIDE_DEFAULT = [0.1, 0.8, 0.3, 1];

/** A clean curve from anything: four numbers, x in 0..1, y in -1..2; anything else is null. */
export function cleanGlide(g) {
  if (!Array.isArray(g) || g.length !== 4 || !g.every((v) => Number.isFinite(v))) return null;
  const r = (v) => Math.round(v * 1000) / 1000;
  return [r(clamp(g[0], 0, 1)), r(clamp(g[1], -1, 2)), r(clamp(g[2], 0, 1)), r(clamp(g[3], -1, 2))];
}

/** How far along (y) the curve is at a time (x, 0..1). */
export function glideAt(g, x) {
  const [x1, y1, x2, y2] = g;
  const bx = (u) => 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
  const by = (u) => 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
  x = clamp(x, 0, 1);
  let lo = 0, hi = 1, u = x; // x of the curve only grows (x1, x2 in 0..1), so halving finds it
  for (let i = 0; i < 30; i++) { u = (lo + hi) / 2; if (bx(u) < x) lo = u; else hi = u; }
  return by(u);
}

/** The pitch a glidy note in `notes` slides from, or null (no note before it, or the same pitch). */
export function glideFrom(notes, n) {
  let best = null;
  for (const m of notes) {
    if (m === n || m.start >= n.start - EPS) continue;
    if (!best || m.start > best.start + EPS || (Math.abs(m.start - best.start) <= EPS && Math.abs(m.pitch - n.pitch) < Math.abs(best.pitch - n.pitch))) best = m;
  }
  return best && best.pitch !== n.pitch ? best.pitch : null;
}

/** Copies of a track's notes, ready to play: each glidy note that has something to slide from
 *  carries `slide`, the semitones it starts away from its pitch (the old pitch minus its own). */
export function withSlides(notes) {
  if (!notes.some((n) => n.glide)) return notes;
  return notes.map((n) => {
    if (!n.glide) return n;
    const from = glideFrom(notes, n);
    return from === null ? n : { ...n, slide: from - n.pitch };
  });
}

/** The bend over a note, in cents off its pitch, as `count` points from its start to its end. */
export function bendCents(slide, g, count = 64) {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) out[i] = (1 - glideAt(g, i / (count - 1))) * slide * 100;
  return out;
}

/** Bend an AudioParam over a note: `detune` params (cents) get base + the bend, `rate` params
 *  (playbackRate) get base times the bend as a ratio. Nothing happens for a note with no slide. */
export function bendParam(param, kind, base, note, time, dur) {
  if (!note || !note.slide || !note.glide || !(dur > 0.005)) return false;
  const c = bendCents(note.slide, note.glide, Math.max(8, Math.min(256, Math.round(dur * 200))));
  const v = kind === "rate" ? c.map((x) => base * Math.pow(2, x / 1200)) : c.map((x) => base + x);
  try { param.cancelScheduledValues(time); param.setValueCurveAtTime(v, time, dur); } catch { return false; }
  return true;
}
