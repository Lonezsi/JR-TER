/* What the DAW Browser has heard in each sound (see soundread.ts for how).
 *
 *   reads                  src -> SoundRead, reactive; kept in localStorage so a sound is read once per device
 *   want(sound)            queue a sound to be read (skips MIDI, long takes, ones already read)
 *   readBuffer(src, name, buf)   read from a buffer that is already decoded (the Add window has one)
 *   seen                   a Svelte action: reads the sound when its row scrolls into view
 *
 * Your own samples keep their read on the server (samples.py heard): it comes with the list, so
 * a sound is heard once for good, not once per browser. Song takes and PC sounds stay per device.
 *
 * Reads happen one at a time, off the busy path (a pause between sounds), on a 22 kHz mono copy
 * of at most the first 45 seconds. A failed read stores nothing and is not retried this visit.
 */
import { SvelteMap } from "svelte/reactivity";
import { readSound, READ_VERSION, type SoundRead } from "./soundread.ts";
import { isPc, pcBytes } from "../../../../web/daw/thispc.js";
import { changeSample, type LibSound } from "../../../../web/daw/library.js";

const KEY = "jriter-daw-reads";
const KEEP = 3000, RATE = 22050, LONG = 60;

function load(): [string, SoundRead][] {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || "null");
    return j && j.v === READ_VERSION && j.reads ? Object.entries(j.reads) as [string, SoundRead][] : [];
  } catch { return []; }
}
export const reads = new SvelteMap<string, SoundRead>(load());

let timer = 0;
function save() {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    const all = [...reads.entries()].slice(-KEEP);
    try { localStorage.setItem(KEY, JSON.stringify({ v: READ_VERSION, reads: Object.fromEntries(all) })); } catch { /* full: fine */ }
  }, 500);
}

function mono(buf: AudioBuffer): Float32Array {
  const n = Math.min(buf.length, Math.round(buf.sampleRate * 45)), out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels; }
  return out;
}

export function readBuffer(src: string, name: string, buf: AudioBuffer) {
  if (reads.has(src)) return;
  const r = readSound(mono(buf), buf.sampleRate, name);
  if (!r) return;
  reads.set(src, r); save();
  // one of your own samples: keep the read with it, so no browser has to hear it again
  const own = /^\/api\/samples\/(\d+)\/audio$/.exec(src);
  if (own) changeSample(+own[1], { heard: r }).catch(() => {});
}

const queue: LibSound[] = [], failed = new Set<string>(), queued = new Set<string>();
let running = false;

async function work() {
  if (running) return;
  running = true;
  while (queue.length) {
    const x = queue.shift()!;
    try {
      const bytes = isPc(x.src) ? await pcBytes(x.src) : await fetch(x.src, { credentials: "include" }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); });
      const buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.slice(0));
      readBuffer(x.src, x.name, buf);
    } catch { failed.add(x.src); }
    queued.delete(x.src);
    await new Promise((ok) => setTimeout(ok, 0));
  }
  running = false;
}

export function want(x: LibSound) {
  const kept = x.heard as SoundRead | null | undefined;
  if (kept && kept.v === READ_VERSION && !reads.has(x.src)) { reads.set(x.src, kept); return; }
  if (x.kind === "midi" || reads.has(x.src) || queued.has(x.src) || failed.has(x.src) || x.seconds > LONG) return;
  queued.add(x.src); queue.push(x);
  work();
}

let seeing: IntersectionObserver | null = null;
const rows = new WeakMap<Element, LibSound>();
/** Svelte action: read the sound when its row comes into view. */
export function seen(node: HTMLElement, x: LibSound) {
  if (typeof IntersectionObserver === "undefined") { want(x); return {}; }
  seeing ??= new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) { const s = rows.get(e.target); if (s) want(s); seeing?.unobserve(e.target); }
  }, { rootMargin: "120px" });
  rows.set(node, x); seeing.observe(node);
  return { update(next: LibSound) { rows.set(node, next); }, destroy() { seeing?.unobserve(node); rows.delete(node); } };
}
