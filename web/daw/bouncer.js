// bouncer.js: Bounce, the one copy, used by the app's #/daw.
//   renderBounce(song, tp, say)  renders the song offline (the pattern, or the whole song in Song mode)
//                                through the same synth, sampler and mixer Play uses; -> { bytes, secs }
//                                (a 16-bit .wav). tp is the page's transport (transport.js); say(text)
//                                tells about plugins it has to leave out.
//   keepBounce({ bytes, secs, songId, api, text })
//                                saves it: as a new version of a library song (and the project text
//                                beside it, so the bounce can be opened again), or into Renders when
//                                the project is loose. -> { saved, version, duplicate, message }
//                                saved false: the page offers the file as a download instead.
import { createSynth } from "./synth.js";
import { createMixer } from "./mixgraph.js";
import { songNotes } from "./playlist.js";
import { allNotes } from "./pattern.js";
import { songAudio, clipPlay, playSlice } from "./sampler.js";
import { automated } from "./automation.js";
import { encodeWav, bounceSeconds } from "./bounce.js";
import { inSong, playLen } from "./transport.js";

export async function renderBounce(song, tp, say = () => {}) {
  const beats = playLen(song), spb = 60 / song.bpm, secs = bounceSeconds(beats, song.bpm);
  const off = new OfflineAudioContext(2, Math.ceil(secs * 44100), 44100);
  const syn = createSynth(off), m = createMixer(off);
  m.sync(song);
  await m.ready();
  if (syn.load) await syn.load(song.tracks.map((t) => t.instrument)).catch(() => {});
  const lacking = m.plugins().filter((p) => p.status !== "on");
  if (lacking.length) say("Bouncing without " + lacking.map((p) => p.fx.name || p.fx.url || "a plugin").join(", ") + " (not allowed here, or it would not load).");
  await Promise.all(song.tracks.filter((t) => t.sample).map((t) => tp.bufferOf(t.sample.src).catch(() => null)));
  const getBuf = tp.bufferReady;
  for (const j of tp.stretchJobs()) await j().catch(() => null);
  const whole = inSong(song);
  const all = whole ? songNotes(song) : null;
  song.tracks.forEach((t, i) => {
    for (const n of all ? all[i] || [] : allNotes(t, song)) {
      if (n.start >= beats) continue;
      tp.voiceOn(off, syn, getBuf, t, n, n.start * spb, Math.min(n.length, beats - n.start) * spb, m.input(i));
    }
  });
  if (whole) for (const ev of songAudio(song)) {
    const t = song.tracks[ev.track], p = t && t.sample ? clipPlay(t.sample, ev, song.bpm) : null;
    const buf = p ? (p.ratio === 1 ? getBuf(t.sample.src) : tp.stretchedNow(t.sample.src, p.ratio)) : null;
    if (buf && ev.start < beats) playSlice(off, buf, p, ev.start * spb, ev.length * spb, 100, m.input(ev.track));
  }
  if ((song.automation || []).length && typeof off.suspend === "function") {
    try {
      for (let b = 0.25; b < beats; b += 0.25) {
        off.suspend(b * spb).then(() => { m.sync({ ...song, ...automated(song, b) }); off.resume(); });
      }
    } catch { /* renders without automation */ }
  }
  const out = await off.startRendering();
  return { bytes: encodeWav([out.getChannelData(0), out.getChannelData(1)], 44100), secs };
}

export async function keepBounce({ bytes, secs, songId, api = "/api", text = "" }) {
  try {
    const r = await fetch(songId ? `${api}/songs/${encodeURIComponent(songId)}/versions` : "/api/renders", {
      method: "POST", credentials: "include", body: bytes,
      headers: songId ? { "X-Filename": "daw-bounce.wav", "X-Label": "DAW bounce", "X-Duration": String(secs) } : { "X-Filename": "daw-bounce.wav", "X-Origin": "daw" } });
    if (!r.ok) return { saved: false };
    const j = await r.json().catch(() => ({}));
    if (songId && j.version && j.version.id && text) {
      // keep the project this sound came from beside it; failing only means no project
      try { await fetch("/api/versions/" + j.version.id + "/daw", { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }); } catch { /* audio is saved anyway */ }
    }
    return { saved: true, version: j.version || null, duplicate: !!j.duplicate, message: j.message || "" };
  } catch { return { saved: false }; }
}
