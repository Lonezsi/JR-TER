/* Reading a sound: is it a one-shot or a loop, and what note, key and tempo is it.
 *
 * PUBLIC API (all pure, no DOM, so Node can test it:
 *   node --experimental-strip-types --test tests/audio/*.test.mjs)
 *   readSound(mono, sr, fileName?)  a SoundRead, or null when the sound is silent
 *   noteName(midi)                  61 -> "C#4"
 *   keyName(key, minor)             9, true -> "Am"
 *   opacityOf(fit)                  how solid to draw a label: 0.2 (a guess) up to 1 (sure)
 *   readTerms(query) / readMatches  the Browser's note: key: bpm: type: search words
 *
 * Every number here is a guess with a `fit` from 0 to 1 saying how good a guess. The page
 * shows a faint label for a weak guess instead of hiding it, and only acts on a sure one.
 *
 * How:
 *   One-shot or loop: count the hits in the onset envelope (beats.ts) and look at the length.
 *     Short with few hits is a one-shot, long with many is a loop; in between the file name
 *     ("kick", "loop", "124bpm") decides.
 *   One-shot note: YIN pitch tracking on frames after the attack, the median note, and how
 *     many cents it sits off it. A steady, in-tune pitch is a high fit; noise is a low one.
 *   Loop key: an FFT chromagram (energy per pitch class) against the Krumhansl-Kessler major
 *     and minor profiles in all 12 keys. A flat chromagram (a drum loop) scores low.
 *   Loop tempo: tempoOf from beats.ts on a short loop tiled to a few seconds, then snapped to
 *     a whole number of bars when the length says so.
 */
import { ROOT_NAMES } from "../../../../web/daw/chords.js";
import { envelope, tempoOf, fold } from "./beats.ts";

export const READ_VERSION = 1;

export type SoundRead =
  | { v: number; type: "oneshot"; typeFit: number; note: number; name: string; cents: number; fit: number }
  | { v: number; type: "loop"; typeFit: number; key: number; minor: boolean; name: string; keyFit: number; bpm: number; bpmFit: number };

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const MAX_SECONDS = 45;

export const noteName = (midi: number) => `${ROOT_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
export const keyName = (key: number, minor: boolean) => ROOT_NAMES[((key % 12) + 12) % 12] + (minor ? "m" : "");
export const opacityOf = (fit: number) => 0.2 + 0.8 * clamp(fit);

// ---- FFT ------------------------------------------------------------------------------------

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

const N_FFT = 4096;
const HANN = Float32Array.from({ length: N_FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT));

/** Magnitude spectrum of 4096 samples starting at `at` (zero padded past the end). */
function spectrum(x: Float32Array, at: number): Float32Array {
  const re = new Float32Array(N_FFT), im = new Float32Array(N_FFT);
  for (let i = 0; i < N_FFT && at + i < x.length; i++) re[i] = x[at + i] * HANN[i];
  fft(re, im);
  const mag = new Float32Array(N_FFT / 2);
  for (let k = 0; k < mag.length; k++) mag[k] = Math.hypot(re[k], im[k]);
  return mag;
}

// ---- hits -----------------------------------------------------------------------------------

function onsetCount(mono: Float32Array, sr: number): number {
  const { values, rate } = envelope(mono, sr);
  if (!values.length) return 0;
  const sorted = Float32Array.from(values).sort();
  const med = sorted[sorted.length >> 1];
  const dev = Float32Array.from(values, (v) => Math.abs(v - med)).sort();
  const mad = dev[dev.length >> 1];
  let max = 0;
  for (const v of values) if (v > max) max = v;
  const level = Math.max(med + 3 * mad, 0.3 * max);
  const gap = Math.round(rate * 0.08);
  let n = 0, last = -gap;
  for (let i = 1; i < values.length - 1; i++) {
    if (values[i] >= level && values[i] >= values[i - 1] && values[i] > values[i + 1] && i - last >= gap) { n++; last = i; }
  }
  return n;
}

const LOOPY = /loop|\d{2,3}\s?bpm/i;
const SHOTTY = /one.?shot|hit|kick|snare|clap|hat|perc|808|stab|chord/i;

function typeOf(seconds: number, hits: number, name: string): { loop: boolean; fit: number } {
  if (seconds < 1.5) return { loop: false, fit: hits <= 2 ? 0.9 : 0.6 };
  if (seconds > 10) return { loop: true, fit: 0.8 };
  if (hits >= 3) return { loop: true, fit: 0.85 };
  if ((hits <= 2 && seconds <= 4) || (hits <= 1 && seconds <= 10)) return { loop: false, fit: 0.85 };
  if (LOOPY.test(name)) return { loop: true, fit: 0.6 };
  if (SHOTTY.test(name)) return { loop: false, fit: 0.6 };
  return { loop: seconds >= 4, fit: 0.35 };
}

// ---- one-shot note (YIN) --------------------------------------------------------------------

const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);

function pitchFrame(x: Float32Array, at: number, w: number, tauMax: number, sr: number): { midi: number; d: number } | null {
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < w; i++) { const t = x[at + i] - x[at + i + tau]; s += t * t; }
    d[tau] = s;
  }
  const cm = new Float32Array(tauMax + 1);
  cm[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; cm[tau] = run > 0 ? (d[tau] * tau) / run : 1; }
  const minTau = Math.max(2, Math.floor(sr / 2000));
  for (let tau = minTau; tau < tauMax; tau++) {
    if (cm[tau] < 0.15) {
      while (tau + 1 < tauMax && cm[tau + 1] < cm[tau]) tau++;
      const a = cm[tau - 1], b = cm[tau], c = cm[tau + 1];
      const den = a - 2 * b + c;
      const shift = den !== 0 ? (0.5 * (a - c)) / den : 0;
      return { midi: midiOf(sr / (tau + shift)), d: b };
    }
  }
  return null;
}

function readNote(x: Float32Array, sr: number): { note: number; cents: number; fit: number } {
  let peak = 0, at = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) { peak = a; at = i; } }
  const tauMax = Math.floor(sr / 30);
  const w = Math.min(1024, x.length - tauMax - 1);
  const voiced: { midi: number; d: number }[] = [];
  let tried = 0;
  if (w >= 256) {
    let start = Math.min(at + Math.round(sr * 0.02), x.length - w - tauMax - 1);
    start = Math.max(0, start);
    for (let f = 0; f < 24 && start + w + tauMax < x.length; f++, start += 512) {
      let e = 0;
      for (let i = 0; i < w; i++) e += x[start + i] * x[start + i];
      if (Math.sqrt(e / w) < peak * 0.01) break;
      tried++;
      const p = pitchFrame(x, start, w, tauMax, sr);
      if (p) voiced.push(p);
    }
  }
  if (voiced.length) {
    const sorted = voiced.map((v) => v.midi).sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    const near = voiced.filter((v) => Math.abs(v.midi - med) < 0.5);
    const share = near.length / Math.max(1, tried);
    const clean = near.reduce((s, v) => s + (1 - v.d), 0) / Math.max(1, near.length);
    const note = Math.round(med), cents = Math.round((med - note) * 100);
    return { note, cents, fit: clamp(share * clean * (1 - Math.abs(cents) / 100)) };
  }
  // Nothing steady: the loudest frequency, flagged as a guess.
  const mag = spectrum(x, Math.max(0, Math.min(at, x.length - N_FFT)));
  let best = 1;
  for (let k = 2; k < mag.length; k++) if (mag[k] > mag[best]) best = k;
  const midi = midiOf((best * sr) / N_FFT);
  return { note: clamp(Math.round(midi), 0, 127), cents: 0, fit: 0.05 };
}

// ---- loop key -------------------------------------------------------------------------------

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlate(a: number[], b: number[]): number {
  const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

function readKey(x: Float32Array, sr: number): { key: number; minor: boolean; fit: number } {
  const chroma = new Array<number>(12).fill(0);
  const lo = Math.ceil((55 * N_FFT) / sr), hi = Math.min(N_FFT / 2 - 1, Math.floor((4000 * N_FFT) / sr));
  const pc = new Int8Array(hi + 1);
  for (let k = lo; k <= hi; k++) pc[k] = ((Math.round(12 * Math.log2((k * sr) / N_FFT / 440) + 69) % 12) + 12) % 12;
  for (let at = 0; at + N_FFT <= x.length || at === 0; at += 2048) {
    const mag = spectrum(x, at);
    for (let k = lo; k <= hi; k++) chroma[pc[k]] += Math.sqrt(mag[k]);
    if (at + 2048 + N_FFT > x.length) break;
  }
  const scores: { key: number; minor: boolean; r: number }[] = [];
  for (let key = 0; key < 12; key++) {
    for (const minor of [false, true]) {
      const prof = minor ? MINOR : MAJOR;
      scores.push({ key, minor, r: correlate(chroma, chroma.map((_, i) => prof[(i - key + 12) % 12])) });
    }
  }
  scores.sort((a, b) => b.r - a.r);
  const best = scores[0];
  // The relative key (C and Am) shares its notes, so it is no rival: the gap is to the next different one.
  const rel = best.minor ? (best.key + 3) % 12 : (best.key + 9) % 12;
  const rival = scores.find((s) => s !== best && !(s.key === rel && s.minor !== best.minor)) ?? scores[1];
  const gap = best.r - rival.r;
  return { key: best.key, minor: best.minor, fit: clamp((best.r - 0.4) / 0.45) * (0.5 + 0.5 * clamp(gap / 0.08)) };
}

// ---- loop tempo -----------------------------------------------------------------------------

function readTempo(x: Float32Array, sr: number): { bpm: number; fit: number } {
  const env = envelope(x, sr);
  if (!env.values.length) return { bpm: 0, fit: 0 };
  let values = env.values;
  if (values.length < 800) {
    const tiled = new Float32Array(Math.ceil(800 / values.length) * values.length);
    for (let i = 0; i < tiled.length; i += values.length) tiled.set(values, i);
    values = tiled;
  }
  const t = tempoOf({ values, rate: env.rate });
  let bpm = fold(t.bpm), fit = 0.8 * t.confidence;
  const seconds = x.length / sr;
  for (let n = 1; n <= 64; n++) {
    const b = (n * 240) / seconds;
    if (b >= 60 && b <= 190 && Math.abs(b - bpm) / bpm < 0.02) { bpm = b; fit = Math.min(1, t.confidence + 0.3); break; }
  }
  bpm = Math.abs(bpm - Math.round(bpm)) < 0.1 ? Math.round(bpm) : Math.round(bpm * 10) / 10;
  return { bpm, fit: clamp(fit) };
}

// ---- the read -------------------------------------------------------------------------------

export function readSound(mono: Float32Array, sr: number, fileName = ""): SoundRead | null {
  const x = mono.length > MAX_SECONDS * sr ? mono.subarray(0, MAX_SECONDS * sr) : mono;
  let peak = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
  if (peak < 0.001) return null;
  const seconds = mono.length / sr;
  const t = typeOf(seconds, onsetCount(x, sr), fileName);
  if (!t.loop) {
    const n = readNote(x, sr);
    return { v: READ_VERSION, type: "oneshot", typeFit: t.fit, note: n.note, name: noteName(n.note), cents: n.cents, fit: n.fit };
  }
  const k = readKey(x, sr), b = readTempo(x, sr);
  return { v: READ_VERSION, type: "loop", typeFit: t.fit, key: k.key, minor: k.minor, name: keyName(k.key, k.minor), keyFit: k.fit, bpm: b.bpm, bpmFit: b.fit };
}

// ---- search words ---------------------------------------------------------------------------

export interface Term { k: string; v: string }

/** Pulls note:C#3 key:Am bpm:124 type:loop out of a Browser query; the rest is plain text. */
export function readTerms(query: string): { text: string; terms: Term[] } {
  const terms: Term[] = [];
  const text = String(query || "").replace(/(?:^|\s)(note|key|bpm|type):(\S+)/gi, (_m, k: string, v: string) => { terms.push({ k: k.toLowerCase(), v }); return " "; });
  return { text: text.trim(), terms };
}

const LETTER: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
function tonic(s: string): { pc: number; rest: string } | null {
  const m = /^([a-g])([#b]?)(.*)$/i.exec(s);
  if (!m) return null;
  return { pc: (LETTER[m[1].toLowerCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12) % 12, rest: m[3] };
}

export function readMatches(r: SoundRead | undefined, terms: Term[]): boolean {
  for (const { k, v } of terms) {
    if (!r) return false;
    if (k === "type") { if (!(r.type === v.toLowerCase() || (v.toLowerCase() === "one-shot" && r.type === "oneshot"))) return false; }
    else if (k === "note") {
      if (r.type !== "oneshot") return false;
      const t = tonic(v);
      if (!t || !/^-?\d*$/.test(t.rest) || r.note % 12 !== t.pc) return false;
      if (t.rest && Math.floor(r.note / 12) - 1 !== Number(t.rest)) return false;
    } else if (k === "key") {
      if (r.type !== "loop") return false;
      const t = tonic(v);
      if (!t || r.key !== t.pc) return false;
      const rest = t.rest.toLowerCase();
      if (rest === "m" || rest === "min" || rest === "minor") { if (!r.minor) return false; }
      else if (rest === "" || rest === "maj" || rest === "major") { if (r.minor) return false; }
      else return false;
    } else if (k === "bpm") {
      if (r.type !== "loop" || Math.abs(r.bpm - Number(v)) > 3) return false;
    }
  }
  return true;
}
