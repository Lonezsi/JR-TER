// glide.js: glidy notes. A note with `glide` slides into its own pitch from the note before it on
// its track, over its own length, along a curve. No page needed; tested in tests/daw/glide.test.mjs.
//
// note.glide = [x1, y1, x2, y2]: the two inner points of a cubic Bezier from (0, 0) to (1, 1), the
// way CSS easing curves are written. x is how far through the note (0..1), y how far from the old
// pitch to the new one (0 the old, 1 the new; down to -1 and up to 2, so it can dip or overshoot).
// A note without `glide` is a normal note.
//
// note.vib = [depth, rate]: vibrato, a wave on top of the pitch, `depth` cents each way at `rate`
// times a second. It grows in over the first VIB_IN of the note, so a slide lands before it wobbles.
//
// The note it slides from: the latest one on the track that starts before it; of a chord there,
// the one nearest in pitch (so a chord of glidy notes slides voice by voice). No note before it,
// or one at the same pitch: it plays without a slide. note.from (a MIDI pitch) overrides that: the
// slide starts there whatever comes before (the Roll sets it when you drag a slide's start).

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

/** Where a new glidy note's slide starts: this many semitones under it. 0: a click makes a plain note,
 *  and dragging its start tip is what adds a slide. */
export const GLIDE_BELOW = 0;

export const VIB_IN = 0.3, VIB_DEFAULT = [30, 5.5];

/** A clean vibrato: [depth 1..200 cents, rate 0.5..12 Hz]; none (or no depth) is null. */
export function cleanVib(v) {
  if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => Number.isFinite(x)) || v[0] < 0.5) return null;
  return [Math.round(clamp(v[0], 1, 200)), Math.round(clamp(v[1], 0.5, 12) * 10) / 10];
}

/** The vibrato in cents at `t` seconds into a note `dur` seconds long. */
export function vibAt(vib, t, dur) {
  if (!vib) return 0;
  const grow = dur > 0 ? clamp(t / (dur * VIB_IN), 0, 1) : 1;
  return vib[0] * grow * Math.sin(2 * Math.PI * vib[1] * t);
}

/** Where a note's pitch is (a MIDI number with fractions) `x` (0..1) through it: the slide from
 *  `from` (null: none) and the vibrato. dur is the note's length in seconds. */
export function pitchAt(n, from, x, dur) {
  const p = n.glide && from !== null ? from + (n.pitch - from) * glideAt(n.glide, x) : n.pitch;
  return p + vibAt(n.vib, x * dur, dur) / 100;
}

/** The pitch a glidy note in `notes` slides from, or null (no note before it, or the same pitch). */
export function glideFrom(notes, n) {
  if (Number.isInteger(n.from)) return n.from === n.pitch ? null : n.from;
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

/** The bend over a note, in cents off its pitch, as `count` points from its start to its end:
 *  the slide (when slide and g are given) and the vibrato (vib over dur seconds). */
export function bendCents(slide, g, count = 64, vib = null, dur = 1) {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = i / (count - 1);
    out[i] = (slide && g ? (1 - glideAt(g, x)) * slide * 100 : 0) + vibAt(vib, x * dur, dur);
  }
  return out;
}

/** Bend an AudioParam over a note: `detune` params (cents) get base + the bend, `rate` params
 *  (playbackRate) get base times the bend as a ratio. Nothing happens for a note with no slide. */
export function bendParam(param, kind, base, note, time, dur) {
  if (!note || !((note.slide && note.glide) || note.vib) || !(dur > 0.005)) return false;
  const c = bendCents(note.slide, note.glide, Math.max(8, Math.min(512, Math.round(dur * (note.vib ? 400 : 200)))), note.vib, dur);
  const v = kind === "rate" ? c.map((x) => base * Math.pow(2, x / 1200)) : c.map((x) => base + x);
  try { param.cancelScheduledValues(time); param.setValueCurveAtTime(v, time, dur); } catch { return false; }
  return true;
}

/** The ribbon a glidy note (or one with vibrato) is drawn as: its middle line, in pixels, from
 *  beats and pitches through px(beat) and py(pitch). `k` points; dur is its length in seconds. */
export function ribbonLine(n, from, dur, px, py, k) {
  const out = [];
  for (let i = 0; i <= k; i++) { const t = i / k; out.push([px(n.start + t * n.length), py(pitchAt(n, from, t, dur))]); }
  return out;
}

/** How far the ribbon's band turns with the slide: 0 stands straight up and down (a steep slide
 *  goes thin), 1 is at right angles to the line (as thick everywhere). Halfway between. */
export const RIBBON_TURN = 0.5;

/** The ribbon's outline: the middle line pushed half the thickness out each side, in a direction
 *  between straight up-down and at right angles to the line (RIBBON_TURN). */
export function ribbonOutline(line, th, turn = RIBBON_TURN) {
  const side = (sign) => line.map(([x, y], i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    let nx = (-dy / l) * turn, ny = (dx / l) * turn + (1 - turn); // the blend of the two directions
    const k = Math.hypot(nx, ny) || 1; nx /= k; ny /= k;
    return [x + (sign * nx * th) / 2, y + (sign * ny * th) / 2];
  });
  return [...side(-1), ...side(1).reverse()];
}

/** Is the point inside the outline (the same shape that is drawn)? */
export function insideOutline(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
