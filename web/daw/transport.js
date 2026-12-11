// transport.js: the DAW's sound engine and clock, with no DOM. One per open project.
// The app's #/daw route plays through it; bouncer.js renders through it, so a bounce sounds like Play.
//
// const tp = createTransport({ song: () => song, shareId, toast, onPlay, onStop });
// tp.play(fromBeat) / tp.stop() / tp.playing / tp.looping (settable) / tp.curBeat()
// tp.position(): the beat the bar:beat readout shows; tp.songBeat(): the playlist playhead.
// The audio graph is made on first use (audio()), because a browser only lets sound start
// after a press. Tests pass deps.makeAudio() to give it a fake context, synth and mixer.
import { createSynth } from "./synth.js";
import { createMixer } from "./mixgraph.js";
import { songNotes, songBars, cleanLoop, inSpan } from "./playlist.js";
import { isPc, pcBytes } from "./thispc.js";
import { sliceFor, playSlice, cutVoice, songAudio, gateFor, clipPlay } from "./sampler.js";
import { stretchBuffer } from "./stretch.js";
import { automated } from "./automation.js";
import { soundUrl } from "./together.js";
import { allNotes } from "./pattern.js";

// How long things are, in beats, for a song (plain data, see midi.js).
export const loopLen = (song) => song.bars * 4;
export const inSong = (song) => song.mode === "song" && (song.clips || []).length > 0;
export const playLen = (song) => (inSong(song) ? songBars(song) * 4 : loopLen(song));
// The part of the song that loops, in bars ({ from, to }), or null for all of it.
export const loopSpan = (song) => (inSong(song) ? cleanLoop(song.loop) : null);
export const runLen = (song) => { const l = loopSpan(song); return l ? (l.to - l.from) * 4 : playLen(song); };
// Where Play starts within what plays, for a song position `cue` (beats): inside the loop if
// there is one, the top of the pattern when not in song mode.
export function cueFrom(song, cue) {
  if (!inSong(song) || !cue) return 0;
  const span = loopSpan(song);
  if (!span) return cue;
  return cue >= span.from * 4 && cue < span.to * 4 ? cue - span.from * 4 : 0;
}

const defaultAudio = () => {
  const ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
  return { ctx, synth: createSynth(ctx), mix: createMixer(ctx) };
};

export function createTransport(deps) {
  const song = deps.song;
  const toast = deps.toast || (() => {});
  let ctx = null, synth = null, mix = null;
  let playing = false, looping = true;
  let t0 = 0, scheduled = 0, timer = 0, songCache = null, audioCache = null, playToken = 0;
  let loopAt = 0, playSpan = "null";

  function audio() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume?.(); return; }
    ({ ctx, synth, mix } = (deps.makeAudio || defaultAudio)());
  }
  function syncGains() {
    const s = song();
    // A song with a plugin starts the audio engine early (suspended until a press) so the plugin can load and show its window.
    if (!ctx && ((s.mixer && s.mixer.master.fx) || []).concat(...s.tracks.map((t) => t.fx || []), ...((s.mixer && s.mixer.buses) || []).map((b) => b.fx || [])).some((f) => f.type === "wam" && f.url)) audio();
    if (!ctx) return;
    mix.sync(s);
  }

  // Sounds from the library, decoded once each. bufferOf waits; bufferNow never does (it starts
  // the load and answers null, so a note that arrives early is skipped instead of late).
  const buffers = new Map();
  let toldBad = false;
  function bufferOf(src) {
    audio();
    let b = buffers.get(src);
    if (!b) {
      b = { buf: null, promise: null };
      const url = soundUrl(src, deps.shareId);
      const bytes = isPc(src) ? pcBytes(src) // a sound on this PC, read through the desktop window; nothing is uploaded
        : (url === null ? Promise.reject(new Error("That sound is not part of this share.")) : fetch(url, { credentials: "include" }))
          .then((r) => { if (!r.ok) throw new Error("The library said " + r.status + "."); return r.arrayBuffer(); });
      b.promise = bytes
        .then((a) => ctx.decodeAudioData(a))
        .then((x) => { b.buf = x; return x; })
        .catch((e) => { buffers.delete(src); if (!toldBad) { toldBad = true; toast("Could not load a sound: " + (e.message || "unreadable audio")); setTimeout(() => { toldBad = false; }, 4000); } throw e; });
      buffers.set(src, b);
    }
    return b.promise;
  }
  function bufferNow(src) {
    const b = buffers.get(src);
    if (b) return b.buf;
    bufferOf(src).catch(() => {});
    return null;
  }
  // A decoded sound if it is ready, without starting a load (for bounce).
  const bufferReady = (src) => (buffers.get(src) || {}).buf || null;

  // Sounds stretched to the song tempo for audio clips, made once per sound and ratio.
  const stretched = new Map();
  const stretchKey = (src, ratio) => src + "|" + ratio.toFixed(4);
  const stretchedNow = (src, ratio) => stretched.get(stretchKey(src, ratio)) || null;
  async function stretchedOf(src, ratio) {
    const k = stretchKey(src, ratio);
    if (!stretched.has(k)) stretched.set(k, stretchBuffer(ctx, await bufferOf(src), ratio));
    return stretched.get(k);
  }
  // The stretched sounds the song's audio clips need that are not ready yet.
  function stretchJobs() {
    const s = song(), jobs = [];
    // Instruments with a stretch play the stretched copy of their sound.
    for (const t of s.tracks) if (t.sample && (t.sample.stretch || 1) !== 1 && !stretched.has(stretchKey(t.sample.src, 1 / t.sample.stretch))) jobs.push(() => stretchedOf(t.sample.src, 1 / t.sample.stretch));
    if (!inSong(s)) return jobs;
    for (const ev of songAudio(s)) {
      const t = s.tracks[ev.track], p = t && t.sample ? clipPlay(t.sample, ev, s.bpm) : null;
      if (p && p.ratio !== 1 && !stretched.has(stretchKey(t.sample.src, p.ratio))) jobs.push(() => stretchedOf(t.sample.src, p.ratio));
    }
    return jobs;
  }

  // One note on one track: a sampler plays its sound (chopped pieces play to their end, pitched
  // ones are gated by the note), every other instrument goes to the synth.
  const clampFine = (c) => (Number.isFinite(c) ? Math.max(-100, Math.min(100, c)) : 0);
  const sounding = new WeakMap(); // track -> its last voice, for "cut itself"
  // The buffer a sampler plays: the sound itself, or its stretched copy when stretch is set.
  const sampleBuf = (getBuf, s) => ((s.stretch || 1) !== 1 ? stretchedNow(s.src, 1 / s.stretch) : getBuf(s.src));
  function voiceOn(c, syn, getBuf, t, n, time, len, dest) {
    // fine: cents off the note's pitch (-100..100), set in the Roll's lane; drums hit by exact key, so not them
    const fine = t.instrument === "drums" ? 0 : clampFine(n.fine) / 100;
    if (t.instrument === "sampler" && t.sample) {
      const s = t.sample, buf = sampleBuf(getBuf, s), sl0 = sliceFor(s, n.pitch), sl = sl0 && fine ? { ...sl0, rate: sl0.rate * Math.pow(2, fine / 12) } : sl0;
      if (!buf || !sl) return;
      if (s.cut) cutVoice(sounding.get(t), time);
      const v = playSlice(c, buf, sl, time, gateFor(s, len), n.velocity, dest, { env: s.env, loop: s.loop, bend: n.slide || n.vib ? { slide: n.slide, glide: n.glide, vib: n.vib, len } : null });
      if (v) sounding.set(t, v);
      return;
    }
    if (t.instrument === "sampler") return; // no sound picked yet: nothing to play
    syn.playNote({ instrument: t.instrument, pitch: n.pitch + fine, time, length: len, velocity: n.velocity, synth: t.synth, voice: t, slide: n.slide, glide: n.glide, vib: n.vib }, dest);
  }
  function voice(t, n, time, len, dest) { voiceOn(ctx, synth, bufferNow, t, n, time, len, dest); }

  const curBeat = () => (ctx ? ((ctx.currentTime - t0) * song().bpm) / 60 : 0);
  // The playlist playhead (song beats), and what the bar:beat readout shows while playing.
  const songBeat = () => loopAt + (curBeat() % runLen(song()));
  const position = () => (inSong(song()) ? songBeat() : curBeat() % loopLen(song()));

  function play(from) {
    audio(); stop(true); syncGains();
    const s = song(), token = ++playToken, jobs = stretchJobs();
    // The recordings behind the song's instruments: the first notes may still sound the synth.
    if (synth.load) synth.load(s.tracks.map((t) => t.instrument)).catch(() => {});
    if (jobs.length) {
      toast("Stretching audio to the tempo…");
      setTimeout(() => Promise.all(jobs.map((j) => j().catch(() => null))).then(() => { if (token === playToken) play(from); }), 30);
      return;
    }
    songCache = inSong(s) ? songNotes(s) : null;
    audioCache = inSong(s) ? songAudio(s) : null;
    const span = loopSpan(s);
    loopAt = span ? span.from * 4 : 0; playSpan = JSON.stringify(span);
    if (span) { songCache = songCache.map((x) => inSpan(x, loopAt, span.to * 4)); audioCache = inSpan(audioCache, loopAt, span.to * 4); }
    for (const t of s.tracks) if (t.sample) bufferOf(t.sample.src).catch(() => {}); // ready by the first note
    playing = true;
    t0 = ctx.currentTime + 0.05 - (from * 60) / s.bpm;
    scheduled = from;
    tick(); timer = setInterval(tick, 25);
    deps.onPlay?.();
  }
  function stop(quiet) {
    if (!quiet) playToken++;
    clearInterval(timer);
    if (!quiet) {
      playing = false;
      // Cut hanging tails: every strip gets a fresh input.
      if (mix) { mix.cut(); syncGains(); }
      deps.onStop?.();
    }
  }
  function tick() {
    const s = song();
    if (JSON.stringify(loopSpan(s)) !== playSpan) return play(0); // the loop range changed: start on the new one
    const spb = 60 / s.bpm, len = runLen(s);
    if (mix && (s.automation || []).length) { // knobs that move: the mixer follows the lanes
      const b = curBeat();
      mix.sync({ ...s, ...automated(s, loopAt + (looping ? b % len : b)) });
    }
    const upTo = curBeat() + 0.12 / spb;
    if (!looping && scheduled >= len) { if (curBeat() > len + 1) stop(); return; }
    const end = looping ? upTo : Math.min(upTo, len);
    for (let k = Math.floor(scheduled / len); k * len < end; k++) {
      s.tracks.forEach((t, i) => {
        for (const n of songCache ? songCache[i] || [] : allNotes(t, s)) {
          const abs = n.start + k * len;
          if (abs < scheduled || abs >= end || n.start >= len) continue;
          voice(t, n, t0 + abs * spb, Math.min(n.length, len - n.start) * spb, mix.input(i));
        }
      });
      for (const ev of audioCache || []) {
        const abs = ev.start + k * len, t = s.tracks[ev.track];
        if (abs < scheduled || abs >= end || !t || !t.sample) continue;
        const p = clipPlay(t.sample, ev, s.bpm);
        const buf = p.ratio === 1 ? bufferNow(t.sample.src) : stretchedNow(t.sample.src, p.ratio);
        if (buf) playSlice(ctx, buf, p, t0 + abs * spb, ev.length * spb, 100, mix.input(ev.track));
      }
    }
    scheduled = Math.max(scheduled, end);
  }

  return {
    audio, syncGains, bufferOf, bufferNow, bufferReady, stretchedOf, stretchedNow, stretchJobs,
    voiceOn, voice, curBeat, songBeat, position, play, stop, tick,
    cueFrom: (cue) => cueFrom(song(), cue),
    get ctx() { return ctx; }, get synth() { return synth; }, get mix() { return mix; },
    get playing() { return playing; },
    get looping() { return looping; }, set looping(v) { looping = !!v; },
  };
}
