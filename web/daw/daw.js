// daw.js: the DAW page. Tracks on the left, a piano roll on the right, a bar on top.
// The song is plain data (see midi.js); everything here edits that object and redraws.
import { icon } from "./icons.js";
import { parseMidi, writeMidi, songToText, textToSong, midiToSong } from "./midi.js";
import { classify } from "./gestures.js";
import { createSynth, instrumentFor, INSTRUMENTS } from "./synth.js";
import { mountChords } from "./chordview.js";
import { mountScripts } from "./scriptview.js";
import { DEFAULT_PROGRESSION } from "./chords.js";
import { run as runScript, defaultScripts } from "./script.js";
import { mountRack } from "./rackview.js";
import { mountSong } from "./songview.js";
import { songNotes, songBars, addAudioClip, cleanLoop, inSpan } from "./playlist.js";
import { SOUND_TYPE, mySamples } from "./library.js";
import { isPc, pcBytes, keepPcSound } from "./thispc.js";
import { createMixer } from "./mixgraph.js";
import { mountSampler } from "./samplerview.js";
import { sliceFor, playSlice, cutVoice, songAudio, sampleEnd, chop, gateFor, clipPlay, cleanSample, clipBars } from "./sampler.js";
import { stretchBuffer } from "./stretch.js";
import { mountMixer } from "./mixerview.js";
import { automated, addPoint as autoAdd } from "./automation.js";
import { encodeWav, bounceSeconds } from "./bounce.js";
import { startTogether, apiPrefix, soundUrl } from "./together.js";
import { ROLL_STEPS, stepFor, autoStep, snapFloor, snapRound, snapOptions, loadSnap, saveSnap } from "./snap.js";
import { emptySteps, allNotes, usePattern, addPattern, removePattern, removeTrackEverywhere, cloneTrack } from "./pattern.js";
import { spanOf, transpose, nudge, duplicate, placeAt, quantize, inBox, paintStarts, stretchEnds, stretchStarts, noteName, SCALES, rowKind, inRange, NAMES as KEYNAMES } from "./rollops.js";

import { songFromLibrary, fetchSongParts } from "./fromsong.js";

const $ = (id) => document.getElementById(id);
const songId = new URLSearchParams(location.search).get("song"); // /daw.html?song=ID: this library song's own project
const shareId = new URLSearchParams(location.search).get("share"); // &share=ID: a friend working on the owner's song through that share
const API = apiPrefix(shareId);
let versionId = new URLSearchParams(location.search).get("version"); // &version=ID: open the project that bounce was made from
let together = null, people = [], myBeat = null;
const KEY = songId ? "jriter-daw:song:" + songId : "jriter-daw";
const COARSE = matchMedia("(pointer: coarse)").matches;
const snapSet = loadSnap(localStorage); // { roll, song }: "auto" follows the zoom (snap.js)
// How far notes snap, in beats (0 = not at all). Auto: the finest step still wide enough to hit.
const step = () => stepFor(snapSet.roll, pxBeat(), COARSE ? 22 : 14, ROLL_STEPS);
const minLen = () => step() || 1 / 16;
let ROW = 14;
const GUTTER = 44;
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

let song = loadSaved() || defaultSong();
let sel = 0;
const picked = new Set(); // the notes picked in the roll, all of the selected track
let lastVel = 90; // a new note is as loud as the last one you touched, as in FL
let lastLen = matchMedia("(pointer: coarse)").matches ? 0.5 : 0.25; // a thumb can grab an eighth
let zoom = 1, scrollX = 0, scrollY = 0;
let undo = [], redo = [];
let cue = 0; // the song position: where Play starts (a click on the ruler moves it), in beats
let looping = true, playing = false, tool = "draw", wakeLock = null;
const VIEWS = ["chords", "rack", "roll", "script", "song", "mixer", "sampler"];
// A wide window with a mouse is a studio: toolbar on top, the library (Sampler) docked left, the Mixer
// docked at the bottom, the Song playlist in the middle. Phones keep one panel at a time.
const studioMq = matchMedia("(min-width: 1100px) and (not (pointer: coarse))");
let studio = studioMq.matches;
const DOCKED = ["mixer", "sampler"];
let view = studio ? "song" : "chords"; // phones open on the chord editor, the studio on the playlist
let ctx = null, synth = null, mix = null;
let t0 = 0, scheduled = 0, timer = 0, raf = 0, songCache = null, audioCache = null, lastAudition = null;

// A new project is empty: one silent piano track to draw on, nothing playing.
function defaultSong() {
  const notes = [];
  return { bpm: 120, bars: 4, swing: 0, pattern: 0, mode: "pattern", clips: [], automation: [], patterns: [{ name: "Pattern 1", tracks: [] }], chords: JSON.parse(JSON.stringify(DEFAULT_PROGRESSION)), scripts: defaultScripts(),
    tracks: [{ name: "Piano", instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes }] };
}
function loadSaved() {
  try { const t = localStorage.getItem(KEY); return t ? textToSong(t) : null; } catch { return null; }
}
function save() { try { localStorage.setItem(KEY, songToText(song)); } catch { /* storage full or off: the file buttons still work */ } if (together) together.saved(); }

// ---- undo: snapshots of the song text -------------------------------------------------
const snap = () => songToText(song);
function pushUndo(before) { undo.push(before); if (undo.length > 50) undo.shift(); redo = []; }
function doUndo() {
  const s = undo.pop();
  if (!s) return;
  redo.push(snap());
  song = textToSong(s); sel = Math.min(sel, song.tracks.length - 1); picked.clear();
  changed(true);
}
// Redo (Ctrl+Shift+Z or Ctrl+Y): what undo took back, until the next new edit.
function doRedo() {
  const s = redo.pop();
  if (!s) return;
  undo.push(snap());
  song = textToSong(s); sel = Math.min(sel, song.tracks.length - 1); picked.clear();
  changed(true);
}
function edit(fn) { const before = snap(); fn(); pushUndo(before); changed(); }

function changed(rebuildTracks = true) {
  save();
  if (rebuildTracks) renderTracks();
  renderBar();
  syncGains();
  draw();
  refreshView();
}

function toast(text, action) {
  const el = document.createElement("div");
  el.className = "toast";
  el.append(text);
  if (action) {
    const b = document.createElement("button");
    b.textContent = action.label;
    b.onclick = () => { action.run(); el.remove(); };
    el.append(b);
  }
  el.addEventListener("click", (e) => { if (e.target === el) el.remove(); }); // tap a message to dismiss it
  $("toasts").append(el);
  while ($("toasts").children.length > 3) $("toasts").firstChild.remove();
  setTimeout(() => el.remove(), action ? 6000 : 3500);
}

// The panes are the app's own .glass (look.css), on the app's own Ground (/fx.js: the shader, its
// dust, the accent and the look dials), and how glass blurs is the browser's choice, read where
// App.svelte reads it.
{
  let b = null;
  try { b = localStorage.getItem("jriter.blur"); } catch { /* a private window */ }
  document.documentElement.dataset.blur = b === "off" ? "off" : b === "browser" ? "native" : "gl";
  // data-look="ready" once the look is on (fonts and dials can move things a little), for the tests.
  import("/fx.js").then((m) => m.backdrop()).catch(() => { document.documentElement.dataset.blur = b === "off" ? "off" : "native"; })
    .finally(() => { document.documentElement.dataset.look = "ready"; });
}

// ---- the top bar ------------------------------------------------------------------------
function btn(id, ic, tip, pressed, label, cls) {
  const inner = icon(ic) + (label ? `<span class="lb">${label}</span>` : "");
  return `<button id="${id}"${cls ? ` class="${cls}"` : ""} data-tip="${tip}" aria-label="${tip}"${pressed === undefined ? "" : ` aria-pressed="${pressed}"`}>${inner}</button>`;
}
function renderBar() {
  const bar = $("bar");
  if (bar.dataset.built) {
    const p = $("play"), state = playing ? "stop" : "play";
    if (p.dataset.state !== state) {
      p.dataset.state = state;
      p.querySelector(".ic").outerHTML = icon(state);
      p.querySelector(".lb").textContent = playing ? "Stop" : "Play";
      p.setAttribute("aria-label", playing ? "Stop" : "Play");
      p.dataset.tip = playing ? "Stop (Space)" : "Play (Space)";
    }
    $("loop").setAttribute("aria-pressed", looping);
    $("mode").setAttribute("aria-pressed", song.mode === "song");
    for (const t of ["draw", "paint", "erase", "select"]) $("tool-" + t)?.setAttribute("aria-pressed", tool === t);
    $("bpm").value = song.bpm; $("bars").value = song.bars;
    $("pat").innerHTML = (song.patterns || []).map((p, i) => `<option value="${i}"${i === song.pattern ? " selected" : ""}>${i + 1}. ${p.name.replace(/[&<>"]/g, "")}</option>`).join("");
    return;
  }
  bar.dataset.built = "1";
  // Three groups: what plays (transport, tools), the song's settings, and the file actions,
  // which sit behind More on every screen (a sheet on a phone, a menu in the studio).
  bar.innerHTML = `<div class="transport">` + btn("home", "library", "Back to the library", undefined, "Library") +
    btn("play", "play", "Play (Space)", undefined, "Play", "play-btn accent sm") + btn("loop", "repeat", "Loop (L)", looping, "Loop") +
    btn("mode", "timeline", "Play the whole song, not just the pattern (S)", song.mode === "song", "Song") +
    `<span class="pos num" id="pos" data-tip="Song position, bar:beat. Click the Layout ruler to move it">1:1</span>` +
    `<span class="barset" id="barset"></span>` +
    `<span class="sep"></span>` +
    btn("help", "help", "How it works (?)", false, "Help") + btn("more", "more", "More", false, "More") + `<span class="people" id="people"></span></div>` +
    `<div class="more" id="morebox"><span class="name" id="songname">JR!TER DAW</span>` +
    `<div class="grp set"><label>BPM <input id="bpm" type="number" min="20" max="300" step="1"></label>` +
    `<label>Bars <input id="bars" type="number" min="1" max="64" step="1"></label>` +
    `<label>Pattern <select id="pat" aria-label="Pattern"></select></label>` +
    `<label>Snap <select id="snap" aria-label="Snap"></select></label></div>` +
    `<div class="grp acts">` + btn("add", "plus", "New track (N)") + btn("undo", "undo", "Undo (Ctrl+Z)") +
    btn("bounce", "album", "Bounce: render to audio as a new version of the song (Ctrl+R)") + `</div>` +
    `<div class="grp files">` + btn("open", "upload", "Open a .mid or .json song", undefined, "Open a song file") +
    btn("savemid", "download", "Save as .mid", undefined, "Save as .mid") +
    btn("savejson", "doc", "Save as .json text", undefined, "Save as .json") +
    (songId ? btn("fromsong", "songs", "Build this project from the song: its arrangement as clips and every vocal take as its own track, effects live in the mixer", undefined, "From the song") : "") +
    (songId && !shareId ? `<span class="friends" id="friends"></span><span class="friends" id="bounces"></span>` : "") + `</div></div>`;
  if (songId && !shareId) { loadFriends(); loadBounces(); }
  $("more").onclick = () => setMore(!bar.classList.contains("open"));
  $("help").onclick = () => setHelp($("helpbox").hidden);
  $("home").onclick = () => location.assign(songId ? "/#/song/" + songId : "/");
  $("play").onclick = () => togglePlay();
  $("loop").onclick = () => { looping = !looping; renderBar(); };
  $("mode").onclick = () => setMode(song.mode === "song" ? "pattern" : "song");
  $("bpm").onchange = (e) => { edit(() => { song.bpm = clamp(+e.target.value || 120, 20, 300); }); if (playing) play(curBeat() % loopLen()); };
  $("bars").onchange = (e) => edit(() => { song.bars = clamp(Math.round(+e.target.value) || 4, 1, 64); });
  $("pat").onchange = (e) => switchPattern(+e.target.value);
  placeSettings();
  renderRollTools();
  $("snap").onchange = (e) => { snapSet.roll = e.target.value; saveSnap(localStorage, { roll: snapSet.roll }); draw(); showSnap(); };
  showSnap();
  $("add").onclick = addTrack;
  $("undo").onclick = doUndo;
  $("open").onclick = () => $("file").click();
  $("savemid").onclick = () => { const all = song.mode === "song" && (song.clips || []).length ? songNotes(song) : null; download("song.mid", writeMidi({ ...song, tracks: song.tracks.map((t, i) => ({ ...t, notes: all ? all[i] : allNotes(t, song) })) }), "audio/midi"); };
  $("bounce").onclick = bounce;
  if ($("fromsong")) $("fromsong").onclick = () => { setMore(false); fromSong(); };
  $("savejson").onclick = () => download("song.json", songToText(song), "application/json");
  renderBar();
}
const toldTool = new Set();
const TOOL_TIPS = {
  draw: "Draw: tap a square to add a note, drag one to move it.",
  paint: "Paint: drag along a row to lay a run of notes.",
  erase: "Delete: tap a note, or sweep over several.",
  select: "Select: tap notes to pick them, or drag a box. Picked notes get their own buttons.",
};
function setTool(t) {
  tool = t; renderBar();
  if (!toldTool.has(t)) { toldTool.add(t); toast(TOOL_TIPS[t]); }
}
function setMore(open) {
  $("bar").classList.toggle("open", open);
  $("more").setAttribute("aria-pressed", open);
  if (open) setHelp(false);
}
// More closes when you click anywhere else (a dropdown it opened counts as inside).
addEventListener("pointerdown", (e) => {
  if ($("bar").classList.contains("open") && !e.target.closest("#morebox, #more, .dd-menu")) setMore(false);
}, true); // capture: the roll and the lanes stop their own pointer events

// The Snap box says what Auto is right now, and keeps up with the zoom.
function showSnap() {
  const el = $("snap");
  if (el) el.innerHTML = snapOptions(ROLL_STEPS, snapSet.roll, step());
}

// ---- the help sheet: one list, so the words live in one place ------------------------------
const HELP = [
  ["plus", "Tap an empty square to add a note. It takes the length and loudness of the last note you touched.", "click"],
  ["drag", "Drag a note to move it, its right end to make it longer, the left end of a long one to move its start. Shift+drag copies.", "Alt: no snap"],
  ["eraser", "Hold a note to delete it. Undo brings it back.", "right-click, right-drag sweeps"],
  ["brush", "Tools: Draw, Paint (drag to lay a run of notes), Delete (sweep), Select (drag a box; tap notes on a phone).", "P, B, D, E"],
  ["pointer", "Picked notes move, stretch and copy together, and get buttons: up, down, duplicate, quantize, delete.", "Ctrl+A, arrows, Ctrl+B, Ctrl+Q, Delete"],
  ["copy", "Copy, cut and paste notes. Paste lands where the mouse is.", "Ctrl+C, Ctrl+X, Ctrl+V"],
  ["grid", "FL's keys work in every space, on what that space holds: clips in the Layout (Shift+click picks several), the selected channel's steps in the Drumroll (Ctrl+B clones the channel, the arrows shift the steps), a strip's effects in the Mixer (the arrows step through the strips).", "Ctrl+A, C, X, V, B, Q, Delete, arrows"],
  ["eq", "Velocity: the lane under the notes. Drag across it to set how loud each note is.", "Alt+wheel on a note"],
  ["grid", "Snap follows the zoom: zoom in and notes snap finer. Snap in the bar fixes it.", "Snap"],
  ["zoom-in", "Drag empty space to scroll. Pinch to zoom.", "wheel, Ctrl+wheel, + and -"],
  ["songs", "Tap a key on the left to hear it.", "click"],
  ["edit", "Draw adds notes, Erase removes them, Select only picks them.", "P, E, V"],
  ["play", "Play runs the loop. Loop turns repeating on and off. The bar:beat next to them is where Play starts.", "Space, L"],
  ["undo", "Undo and redo every edit.", "Ctrl+Z, Ctrl+Y"],
  ["grid", "The windows have FL's keys: Layout, Drumroll, roll, Browser, Mixer.", "F5, F6, F7, F8, F9"],
  ["more", "More opens and saves .mid and .json files, and the projects your bounces kept.", ""],
  ["album", "Bounce renders the song to audio and saves it as a new version. The project is kept with it.", "Ctrl+R"],
  ["sidebar", "Tracks sit next to the roll. Pick one to edit it. M mutes, S solos.", "J, K, N"],
  ["songs", "Chords: pick a root and a type, or type a progression. To MIDI writes the notes into the song.", "Alt+1"],
  ["grid", "Drumroll: tap a step to light it, drag it up or down for its velocity or pitch. Swing loosens the groove.", "Alt+2, [ and ]"],
  ["timeline", "Layout: tap a lane to place a pattern. Drag a clip to move it, drag its end to repeat it, drag its start to trim it (Alt+arrows too), right-click it (or hold it, on touch) to delete it. Click the ruler to play from there. Automate draws a knob's moves under the clips.", "Alt+5 or F5, S"],
  ["eq", "Mixer: pick a strip, then click the arrow under another to send there. Double-click makes it the main output. The master ends in a limiter.", "Alt+6"],
  ["folder", "Browser: your one-shots, MIDI files, renders and takes. Drag a sound onto the Drumroll, a track or the Layout, a MIDI file onto the roll. Inst opens a sound in its own sampler.", "Alt+7"],
  ["code", "Script: pick one, set its sliders, run it on the track. Humanize and arpeggios come with it; edit them or write your own.", "Alt+4"],
];
function renderHelp() {
  const box = $("helpbox");
  box.innerHTML = `<div class="helphead"><strong>How it works</strong><small id="verstamp"></small><button id="helpx" aria-label="Close help" data-tip="Close">${icon("close")}</button></div>` +
    HELP.map(([ic, text, keys]) => `<div class="helprow">${icon(ic)}<span>${text}${keys ? ` <span class="desk">${keys}</span>` : ""}</span></div>`).join("");
  $("helpx").onclick = () => setHelp(false);
}
function setHelp(open) {
  $("helpbox").hidden = !open;
  $("help").setAttribute("aria-pressed", open);
  if (open) setMore(false);
}
addEventListener("pointerdown", (e) => {
  if (!$("helpbox").hidden && !e.target.closest("#helpbox, #help")) setHelp(false);
});
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function download(name, data, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- the track list ---------------------------------------------------------------------
function addTrack() {
  edit(() => {
    song.tracks.push({ name: "Track " + (song.tracks.length + 1), instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [] });
    sel = song.tracks.length - 1; picked.clear();
  });
}
function renderTracks() {
  const box = $("tracks");
  box.textContent = "";
  song.tracks.forEach((t, i) => {
    const el = document.createElement("div");
    el.className = "track" + (i === sel ? " sel" : "");
    el.innerHTML = `<div class="row"><input type="text" aria-label="Track name"><button data-a="del" data-tip="Delete track" aria-label="Delete track">${icon("trash")}</button></div>
      <div class="row"><select aria-label="Instrument">${[...INSTRUMENTS, "sampler"].map((n) => `<option${n === t.instrument ? " selected" : ""}>${n}</option>`).join("")}</select>
      ${t.sample ? `<button data-a="ins" data-tip="Open its sampler" aria-label="Open the sampler">${icon("wave")}</button>` : ""}<button data-a="mute" data-tip="Mute" aria-label="Mute" aria-pressed="${!!t.mute}">M</button>
      <button data-a="solo" data-tip="Solo" aria-label="Solo" aria-pressed="${!!t.solo}">S</button></div>
      <div class="row"><input type="range" min="0" max="1" step="0.01" aria-label="Volume" value="${t.volume}"></div>`;
    const name = el.querySelector("input[type=text]");
    name.value = t.name;
    name.oninput = () => { t.name = name.value; save(); };
    name.onchange = () => { const b = snap(); pushUndo(b); };
    el.querySelector("select").onchange = (e) => {
      edit(() => { t.instrument = e.target.value; });
      if (t.instrument === "sampler" && !t.sample) { sel = i; samplerUI.show("oneshots"); setView("sampler"); toast("Pick a sound for this track: Inst puts it here."); }
    };
    el.querySelector("[data-a=ins]")?.addEventListener("click", () => { sel = i; picked.clear(); renderTracks(); samplerUI.edit(); });
    el.querySelector("[data-a=mute]").onclick = () => edit(() => { t.mute = !t.mute; });
    el.querySelector("[data-a=solo]").onclick = () => edit(() => { t.solo = !t.solo; });
    el.querySelector("[data-a=del]").onclick = (e) => { e.stopPropagation(); removeTrack(i); };
    const vol = el.querySelector("input[type=range]");
    vol.oninput = () => { t.volume = +vol.value; syncGains(); save(); };
    el.addEventListener("pointerdown", (e) => { if (sel !== i && !e.target.closest("input,select,button")) { sel = i; picked.clear(); renderTracks(); draw(); } });
    box.append(el);
  });
}
function removeTrack(i) {
  const before = snap();
  removeTrackEverywhere(song, i);
  sel = Math.max(0, Math.min(sel, song.tracks.length - 1)); picked.clear();
  changed();
  toast("Track deleted.", { label: "Undo", run: () => { song = textToSong(before); sel = Math.min(i, song.tracks.length - 1); changed(); } });
}

// ---- the piano roll ---------------------------------------------------------------------
// It works as FL Studio's does. Draw (P) places a note the length of the last one you touched and
// lets you drag it on; Paint (B) lays a run of them as you drag; Delete (D) sweeps notes away;
// Select (E) draws a box. Right mouse deletes in every tool. A picked group moves, stretches and
// copies (Shift+drag) together; the keys are FL's (Ctrl+A, C, X, V, B, Q, arrows, Delete), and
// Alt lets go of the snap. Under the notes is the velocity lane: drag across it to set them.
// A phone gets the same: one finger works the tool, two pan and zoom, and a picked group gets a
// row of buttons for what the keys do.
const cv = $("roll"), g = cv.getContext("2d");
let W = 0, H = 0;
const pxBeat = () => 64 * zoom;
const loopLen = () => song.bars * 4;
const velH = () => (COARSE ? 56 : 64); // the velocity lane under the notes
const RULER = 18; // the ruler over the notes: bar numbers, and a time range for Select to drag
// What lights the rows: the plain piano keys, or a scale (its root strongest). Kept per browser.
const HL_KEY = "jriter-daw-highlight";
let hl = (() => { try { const v = JSON.parse(localStorage.getItem(HL_KEY) || "null"); return v && (v.type === "keys" || SCALES[v.type]) ? v : { type: "keys", root: 0 }; } catch { return { type: "keys", root: 0 }; } })();
let span = null; // the time range being dragged on the ruler: { b0, b1 }
const NH = () => Math.max(ROW * 4, H - velH()); // where the notes end
/* Past the pattern's end the roll keeps going for two shaded bars: a note put there, or dragged or
 * stretched into it, grows the pattern to the bar it ends in (up to 64), and the runway moves on. */
const RUNWAY = 2, MOST_BARS = 64;
const roomLen = () => Math.min(MOST_BARS, song.bars + RUNWAY) * 4;
function grow(end) {
  const need = clamp(Math.ceil(end / 4 - 1e-9), 1, MOST_BARS);
  if (need <= song.bars) return false;
  song.bars = need; renderBar();
  return true;
}
const inSong = () => song.mode === "song" && (song.clips || []).length > 0;
const playLen = () => (inSong() ? songBars(song) * 4 : loopLen());
// Song mode with a loop range: Play runs only that range (bounce still renders the whole song).
const loopSpan = () => (inSong() ? cleanLoop(song.loop) : null);
const runLen = () => { const l = loopSpan(); return l ? (l.to - l.from) * 4 : playLen(); };
let loopAt = 0, playSpan = "null";
function range() {
  let lo = 36, hi = 96;
  for (const t of song.tracks) for (const n of t.notes) { lo = Math.min(lo, n.pitch - 2); hi = Math.max(hi, n.pitch + 2); }
  return [clamp(lo, 0, 127), clamp(hi, 0, 127)];
}
function resize() {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  W = r.width; H = r.height;
  ROW = matchMedia("(pointer: coarse)").matches ? 24 : 14; // fingers need taller rows
  cv.width = Math.max(1, Math.round(W * d)); cv.height = Math.max(1, Math.round(H * d));
  g.setTransform(d, 0, 0, d, 0, 0);
  clampScroll(); draw();
}
function clampScroll() {
  const [lo, hi] = range();
  scrollX = clamp(scrollX, 0, Math.max(0, roomLen() * pxBeat() - (W - GUTTER)));
  scrollY = clamp(scrollY, 0, Math.max(0, (hi - lo + 1) * ROW - (NH() - RULER)));
}
const cssv = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
// The picked notes that are still in the track (an undo or a track switch leaves none).
const pickedNotes = () => { const t = song.tracks[sel]; return t ? t.notes.filter((n) => picked.has(n)) : []; };
let box = null; // the select box being drawn: { b0, b1, p0, p1 }
function draw() {
  if (!W) return;
  clampScroll();
  const [lo, hi] = range(), pb = pxBeat(), nh = NH();
  const fg = cssv("--d-fg", "#fff"), acc = cssv("--d-acc", "#FAA8B8"), grid = cssv("--d-grid", "#333"), bar = cssv("--d-bar", "#666");
  const blk = cssv("--d-black", "#0003"), mute = cssv("--d-mute", "#888"), ink = cssv("--d-acc-ink", "#16080C");
  g.clearRect(0, 0, W, H);
  g.save(); g.beginPath(); g.rect(0, RULER, W, nh - RULER); g.clip();
  const y = (p) => RULER + (hi - p) * ROW - scrollY, x = (b) => GUTTER + b * pb - scrollX;
  g.font = "11px system-ui, sans-serif"; g.textBaseline = "middle";
  for (let p = hi; p >= lo; p--) {
    const yy = y(p);
    if (yy > nh || yy + ROW < RULER) continue;
    // The rows: the plain keys, or the chosen scale (out of it darker, its root tinted).
    const kind = rowKind(p, hl);
    if (kind === "black" || kind === "out") { g.fillStyle = blk; g.fillRect(GUTTER, yy, W - GUTTER, ROW); if (kind === "out") g.fillRect(GUTTER, yy, W - GUTTER, ROW); }
    if (kind === "root") { g.fillStyle = acc; g.globalAlpha = 0.09; g.fillRect(GUTTER, yy, W - GUTTER, ROW); g.globalAlpha = 1; }
    const marked = hl.type === "keys" ? p % 12 === 0 : kind === "root";
    g.fillStyle = marked ? bar : grid; g.fillRect(GUTTER, yy + ROW - 1, W - GUTTER, 1); // each octave's C (or the root) is marked, as in FL
  }
  const total = loopLen(), room = roomLen();
  let ls = step() || autoStep(pb, 14, ROLL_STEPS); // grid lines at the snap, never closer than 6px
  while (ls * pb < 6) ls *= 2;
  for (let i = 0; i * ls <= room + 1e-9; i++) {
    const b = i * ls, xx = x(b);
    if (xx < GUTTER - 1 || xx > W) continue;
    const isBar = Math.abs(b / 4 - Math.round(b / 4)) < 1e-6;
    g.fillStyle = isBar ? bar : grid;
    g.fillRect(Math.round(xx), RULER, 1, nh - RULER);
  }
  // The runway: shaded, with its edge marked, so it reads as "not in the pattern yet".
  g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x(total), 0, W, nh);
  if (total < room && x(total) < W) {
    g.fillStyle = acc; g.globalAlpha = 0.5; g.fillRect(Math.round(x(total)) - 1, 0, 2, nh); g.globalAlpha = 1;
    g.fillStyle = mute; g.fillText("+ place a note to grow the pattern", x(total) + 8, nh - 10);
  }
  g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(x(room), 0, W, nh);
  const anyPicked = picked.size > 0;
  song.tracks.forEach((t, ti) => {
    const here = ti === sel;
    for (const n of t.notes) {
      const xx = x(n.start), ww = Math.max(3, n.length * pb), yy = y(n.pitch);
      if (xx + ww < GUTTER || xx > W || yy + ROW < RULER || yy > nh) continue;
      const on = here && picked.has(n);
      const x0 = Math.max(xx, GUTTER), w0 = ww - (x0 - xx) - 1;
      g.globalAlpha = here ? (anyPicked && !on ? 0.3 : 0.45 + 0.55 * (n.velocity / 127)) : 0.16; // the ghosts of the other tracks, as in FL
      g.fillStyle = here ? acc : fg;
      g.fillRect(x0, yy + 1, w0, ROW - 2);
      if (on) { g.globalAlpha = 1; g.strokeStyle = fg; g.lineWidth = 1.5; g.strokeRect(x0 + 0.75, yy + 1.75, w0 - 1.5, ROW - 3.5); }
      // Its name inside, when there is room for it.
      if (here && w0 > 26 && ROW >= 14) {
        g.globalAlpha = 0.85; g.fillStyle = ink; g.font = "600 9.5px system-ui, sans-serif";
        g.fillText(noteName(n.pitch), x0 + 4, yy + ROW / 2);
        g.font = "11px system-ui, sans-serif";
      }
    }
  });
  g.globalAlpha = 1;
  if (box) {
    const bx0 = x(Math.min(box.b0, box.b1)), bx1 = x(Math.max(box.b0, box.b1));
    const by0 = y(Math.max(box.p0, box.p1)), by1 = y(Math.min(box.p0, box.p1)) + ROW;
    g.fillStyle = acc; g.globalAlpha = 0.12; g.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
    g.globalAlpha = 0.9; g.strokeStyle = acc; g.lineWidth = 1; g.strokeRect(bx0 + 0.5, by0 + 0.5, bx1 - bx0 - 1, by1 - by0 - 1);
    g.globalAlpha = 1;
  }
  if (playing) {
    const px = x(curBeat() % total);
    g.fillStyle = acc; g.fillRect(Math.round(px), 0, 2, H);
  }
  for (const p of people) {
    const c = p.cursor || {};
    if (c.tab !== "roll" || typeof c.beat !== "number") continue;
    const px = Math.round(x(c.beat));
    if (px < GUTTER || px > W) continue;
    g.globalAlpha = 1; g.fillStyle = `hsl(${p.hue} 70% 60%)`; g.fillRect(px, 0, 2, nh);
    g.font = "11px system-ui, sans-serif"; g.textAlign = "left"; g.fillText(p.name, px + 4, 12);
  }
  const cur = song.tracks[sel];
  if (cur && !cur.notes.length && !playing) {
    g.globalAlpha = 0.8; g.fillStyle = mute; g.font = "13px system-ui, sans-serif"; g.textAlign = "center";
    g.fillText(COARSE ? "Tap a square to add a note" : "Click a square to add a note", GUTTER + (W - GUTTER) / 2, nh / 2);
    g.textAlign = "left"; g.globalAlpha = 1; g.font = "11px system-ui, sans-serif";
  }
  // The keyboard on the left: always the real keys; with a scale, its notes are named.
  g.clearRect(0, RULER, GUTTER, nh - RULER);
  for (let p = hi; p >= lo; p--) {
    const yy = y(p);
    if (yy > nh || yy + ROW < RULER) continue;
    const black = [1, 3, 6, 8, 10].includes(p % 12), kind = rowKind(p, hl);
    g.fillStyle = black ? blk : grid; g.fillRect(0, yy, GUTTER, ROW - 1);
    if (kind === "root") { g.fillStyle = acc; g.globalAlpha = 0.35; g.fillRect(GUTTER - 3, yy, 3, ROW - 1); g.globalAlpha = 1; }
    const named = hl.type === "keys" ? p % 12 === 0 || p % 12 === 7 : kind === "root";
    if (named) { g.fillStyle = kind === "root" ? acc : mute; g.fillText(noteName(p), 6, yy + ROW / 2); }
  }
  g.restore();
  drawRuler(x, pb, acc, mute, grid, bar);
  drawLane(x, fg, acc, mute, grid);
}
// The ruler: bar numbers, and the range Select is dragging on it.
function drawRuler(x, pb, acc, mute, grid, bar) {
  g.clearRect(0, 0, W, RULER);
  g.fillStyle = cssv("--d-well", "rgba(0,0,0,.28)"); g.fillRect(GUTTER, 0, W - GUTTER, RULER);
  g.fillStyle = grid; g.fillRect(GUTTER, RULER - 1, W - GUTTER, 1);
  g.save(); g.beginPath(); g.rect(GUTTER, 0, W - GUTTER, RULER); g.clip();
  if (span) {
    const a = x(Math.min(span.b0, span.b1)), b = x(Math.max(span.b0, span.b1));
    g.fillStyle = acc; g.globalAlpha = 0.35; g.fillRect(a, 0, b - a, RULER); g.globalAlpha = 1;
  }
  g.font = "10.5px system-ui, sans-serif"; g.textBaseline = "middle";
  const room = roomLen(), every = pb * 4 < 28 ? 4 : 1; // bars this close are numbered every fourth
  for (let bar0 = 0; bar0 * 4 <= room; bar0++) {
    const xx = Math.round(x(bar0 * 4));
    if (xx > W) break;
    g.fillStyle = bar; g.fillRect(xx, RULER - 7, 1, 7);
    if (bar0 % every === 0 && bar0 * 4 < room) { g.fillStyle = mute; g.fillText(String(bar0 + 1), xx + 4, RULER / 2); }
  }
  if (playing) { g.fillStyle = acc; g.fillRect(Math.round(x(curBeat() % loopLen())) - 3, 0, 6, 4); }
  g.restore();
}
// The velocity lane: a stem per note of this track, as tall as it is loud.
function drawLane(x, fg, acc, mute, grid) {
  const top = NH(), h = H - top;
  g.clearRect(0, top, W, h);
  g.fillStyle = cssv("--d-well", "rgba(0,0,0,.28)"); g.fillRect(0, top + 2, W, h - 2);
  g.fillStyle = grid; g.fillRect(0, top + 1, W, 1);
  g.fillStyle = mute; g.font = "10px system-ui, sans-serif"; g.textBaseline = "middle"; g.fillText("Vel", 8, top + h / 2);
  const t = song.tracks[sel];
  if (!t) return;
  const any = picked.size > 0, room = h - 12;
  g.save(); g.beginPath(); g.rect(GUTTER, top, W - GUTTER, h); g.clip();
  for (const n of t.notes) {
    const xx = Math.round(x(n.start));
    if (xx < GUTTER - 4 || xx > W) continue;
    const vh = Math.max(2, (n.velocity / 127) * room), on = picked.has(n);
    g.globalAlpha = any && !on ? 0.35 : 1;
    g.fillStyle = any && !on ? fg : acc;
    g.fillRect(xx, top + h - 4 - vh, 2, vh);
    g.fillRect(xx - 2, top + h - 4 - vh - 2, 6, 4); // the knob at the top of the stem
  }
  g.restore(); g.globalAlpha = 1;
}

function cell(e) {
  const r = cv.getBoundingClientRect(), [lo, hi] = range();
  const beat = (e.clientX - r.left - GUTTER + scrollX) / pxBeat();
  const pitch = hi - Math.floor((e.clientY - r.top - RULER + scrollY) / ROW);
  return { beat, pitch: clamp(pitch, lo, hi) };
}
function hit(c) {
  const t = song.tracks[sel];
  if (!t) return null;
  for (let i = t.notes.length - 1; i >= 0; i--) {
    const n = t.notes[i];
    if (n.pitch === c.pitch && c.beat >= n.start && c.beat <= n.start + n.length) return n;
  }
  return null;
}
let drag = null;
function removeNote(n) {
  edit(() => { const t = song.tracks[sel]; t.notes.splice(t.notes.indexOf(n), 1); picked.delete(n); });
}
function addNoteAt(c, free) {
  const start = Math.max(0, free ? c.beat : snapFloor(c.beat, step()));
  if (start >= roomLen()) return null;
  const n = { pitch: c.pitch, start, length: Math.max(lastLen, minLen()), velocity: lastVel };
  edit(() => { song.tracks[sel].notes.push(n); grow(n.start + n.length); });
  return n;
}
// The right end of a note resizes it, the left end (on a wide note) moves its start, the rest moves
// it. An end is at most the last 40% of the note: a sixteenth is only 16px wide, and a fixed 16px
// "fat finger" end used to be the whole note, so dragging a note on a phone could only resize it.
const onEdge = (n, c, fat) => (n.start + n.length - c.beat) * pxBeat() < Math.min(fat ? 18 : 6, 0.4 * n.length * pxBeat());
const onStart = (n, c, fat) => n.length * pxBeat() >= (fat ? 48 : 24) && (c.beat - n.start) * pxBeat() < (fat ? 12 : 5);
const inGutter = (e) => e.clientX - cv.getBoundingClientRect().left < GUTTER;
const inLane = (e) => e.clientY - cv.getBoundingClientRect().top > NH();
const inRuler = (e) => e.clientY - cv.getBoundingClientRect().top < RULER;
function keyPreview(e) {
  const t = song.tracks[sel];
  if (t) preview(t, { pitch: cell(e).pitch, velocity: 90 });
}
// Grab a note: it and, when it is picked, every picked note move (or stretch) together.
// Shift makes copies first and drags those, as FL does.
function beginDrag(n, c, e, fat) {
  const t = song.tracks[sel], before = snap();
  let group = picked.has(n) ? pickedNotes() : [n];
  if (e.shiftKey) {
    const copies = group.map((m) => ({ ...m }));
    t.notes.push(...copies);
    n = copies[group.indexOf(n)]; group = copies;
    picked.clear(); for (const m of copies) picked.add(m);
  }
  const mode = onEdge(n, c, fat) ? "end" : onStart(n, c, fat) ? "start" : "move";
  lastLen = n.length; lastVel = n.velocity;
  drag = { mode, n, group, before, c0: c, was: group.map((m) => ({ start: m.start, pitch: m.pitch, length: m.length })) };
  preview(t, n);
  draw(); showPicked();
}
// Draw and Paint on empty space: a new note, then drag it on (Draw) or lay more (Paint).
function beginNew(c, e) {
  const t = song.tracks[sel], before = snap(), free = e.altKey;
  const start = Math.max(0, free ? c.beat : snapFloor(c.beat, step()));
  if (start >= roomLen()) return;
  if (picked.size) { picked.clear(); showPicked(); }
  const n = { pitch: c.pitch, start, length: Math.max(lastLen, minLen()), velocity: lastVel };
  t.notes.push(n); grow(n.start + n.length);
  preview(t, n);
  if (tool === "paint") drag = { mode: "paint", before, made: [n], from: start, len: n.length };
  else drag = { mode: "move", n, group: [n], before, c0: c, was: [{ start: n.start, pitch: n.pitch, length: n.length }] };
  draw();
}
// The ruler, in Select (or with Ctrl): drag a time range and every note in it is picked, as in FL.
function beginSpan(c, add) {
  const b = Math.max(0, snapFloor(c.beat, step()));
  drag = { mode: "span", base: add ? new Set(picked) : new Set(), before: null };
  span = { b0: b, b1: b };
  if (!add) picked.clear();
  draw(); showPicked();
}
function beginBox(c, add) {
  drag = { mode: "box", base: add ? new Set(picked) : new Set(), before: null };
  box = { b0: c.beat, b1: c.beat, p0: c.pitch, p1: c.pitch };
  if (!add) picked.clear();
  draw(); showPicked();
}
// Delete (and the right mouse): every note the pointer passes over goes.
function beginSweep(c) {
  drag = { mode: "sweep", before: snap(), gone: 0 };
  sweepAt(c);
}
function sweepAt(c) {
  const n = hit(c);
  if (!n) return;
  const t = song.tracks[sel];
  t.notes.splice(t.notes.indexOf(n), 1); picked.delete(n); drag.gone++;
  draw(); showPicked();
}
// The velocity lane: drag across it and each note you pass takes the height you are at; with
// notes picked, only those.
function beginVel(e) {
  drag = { mode: "vel", before: snap(), lastX: e.clientX };
  velAt(e);
}
function velAt(e) {
  const t = song.tracks[sel];
  if (!t) return;
  const r = cv.getBoundingClientRect(), top = NH(), h = H - top;
  const v = clamp(Math.round(((r.top + top + h - 4 - e.clientY) / (h - 12)) * 127), 1, 127);
  const a = Math.min(drag.lastX, e.clientX) - r.left - 4, b = Math.max(drag.lastX, e.clientX) - r.left + 4;
  const pool = picked.size ? pickedNotes() : t.notes;
  let hitAny = false;
  for (const n of pool) {
    const xx = GUTTER + n.start * pxBeat() - scrollX;
    if (xx >= a && xx <= b) { n.velocity = v; hitAny = true; }
  }
  drag.lastX = e.clientX;
  if (hitAny) { lastVel = v; draw(); }
}
function dragTo(e) {
  const c = cell(e), free = e.altKey;
  const sn = (b) => (free ? b : snapRound(b, step()));
  if (drag.mode === "box") {
    box.b1 = c.beat; box.p1 = c.pitch;
    picked.clear();
    for (const n of drag.base) picked.add(n);
    for (const n of inBox(song.tracks[sel].notes, box)) picked.add(n);
    draw(); showPicked(); return;
  }
  if (drag.mode === "span") {
    span.b1 = Math.max(0, free ? c.beat : snapRound(c.beat, step()) || c.beat);
    picked.clear();
    for (const n of drag.base) picked.add(n);
    for (const n of inRange(song.tracks[sel].notes, span.b0, span.b1)) picked.add(n);
    draw(); showPicked(); return;
  }
  if (drag.mode === "sweep") return sweepAt(c);
  if (drag.mode === "vel") return velAt(e);
  if (drag.mode === "paint") {
    const t = song.tracks[sel];
    const want = paintStarts(drag.from, Math.min(sn(c.beat), roomLen() - drag.len), drag.len);
    while (drag.made.length > want.length) { const n = drag.made.pop(); t.notes.splice(t.notes.indexOf(n), 1); }
    while (drag.made.length < want.length) {
      const n = { pitch: c.pitch, start: want[drag.made.length], length: drag.len, velocity: lastVel };
      t.notes.push(n); drag.made.push(n); preview(t, n);
    }
    grow(drag.made[drag.made.length - 1].start + drag.len);
    draw(); return;
  }
  const { n, group, was } = drag, i0 = group.indexOf(n), a = was[i0];
  const room = roomLen(), mn = minLen();
  group.forEach((m, i) => { m.start = was[i].start; m.pitch = was[i].pitch; m.length = was[i].length; });
  if (drag.mode === "move") {
    let d = sn(a.start + (c.beat - drag.c0.beat)) - a.start;
    const from = Math.min(...was.map((w) => w.start)), to = Math.max(...was.map((w) => w.start + w.length));
    d = clamp(d, -from, room - to);
    nudge(group, d);
    const dp = transpose(group, c.pitch - drag.c0.pitch);
    if (dp !== drag.dp) { drag.dp = dp; preview(song.tracks[sel], n); }
  } else if (drag.mode === "end") {
    const d = sn(a.start + a.length + (c.beat - drag.c0.beat)) - (a.start + a.length);
    stretchEnds(group, Math.min(d, room - Math.max(...was.map((w) => w.start + w.length))), mn);
    lastLen = n.length;
  } else {
    stretchStarts(group, sn(a.start + (c.beat - drag.c0.beat)) - a.start, mn);
    lastLen = n.length;
  }
  grow(Math.max(...group.map((m) => m.start + m.length)));
  draw();
}
const endDrag = () => {
  if (!drag) return;
  if (drag.mode === "move") lastLen = drag.n.length;
  if (drag.mode === "box" || drag.mode === "span") { box = null; span = null; }
  else if (snap() !== drag.before) { pushUndo(drag.before); save(); renderBar(); }
  if (drag.mode === "sweep" && drag.gone > 1) toast(`${drag.gone} notes deleted.`, { label: "Undo", run: doUndo });
  drag = null; draw(); showPicked();
};

// Mouse: the tool on the left button, delete on the right, the lane under the notes.
function mouseDown(e) {
  if (!song.tracks[sel] || (e.button !== 0 && e.button !== 2)) return;
  if (inGutter(e)) return keyPreview(e);
  cv.setPointerCapture(e.pointerId);
  if (inLane(e)) { if (e.button === 0) beginVel(e); return; }
  if (inRuler(e)) {
    if (e.button === 0 && (tool === "select" || e.ctrlKey || e.metaKey)) beginSpan(cell(e), e.shiftKey || e.ctrlKey || e.metaKey);
    return;
  }
  const c = cell(e), n = hit(c);
  if (e.button === 2 || tool === "erase") return beginSweep(c);
  if (tool === "select" || ((e.ctrlKey || e.metaKey) && !n)) {
    if (n && !e.shiftKey && !e.ctrlKey) { if (!picked.has(n)) { picked.clear(); picked.add(n); } return beginDrag(n, c, e, false); }
    if (n) { if (picked.has(n)) picked.delete(n); else picked.add(n); draw(); showPicked(); return; } // Shift or Ctrl click: add or take away
    return beginBox(c, e.shiftKey || e.ctrlKey || e.metaKey);
  }
  if (n) beginDrag(n, c, e, false);
  else beginNew(c, e);
}

// Touch: tap, drag, long press and pinch, told apart by gestures.js. One finger does what the tool
// does (on empty space in Draw it pans, since a phone has no scroll wheel); two fingers zoom and
// pan; a long press on a note deletes it; one finger in the lane sets velocities.
const fingers = new Set();
let gs = [], touch = null, pinch = null, longTimer = 0;
const sample = (e, type) => gs.push({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type });
function touchEnd() { clearTimeout(longTimer); touch = null; pinch = null; gs = []; }
function touchDown(e) {
  if (!song.tracks[sel]) return;
  if (!fingers.size) gs = [];
  fingers.add(e.pointerId); sample(e, "down");
  cv.setPointerCapture(e.pointerId);
  if (fingers.size >= 2) {
    clearTimeout(longTimer);
    if (drag && drag.mode !== "box" && drag.mode !== "paint") return; // already moving notes: leave it be
    if (drag) { drag = null; box = null; }
    touch = null; pinch = { zoom0: zoom, sx0: scrollX, sy0: scrollY, beat0: null };
    return;
  }
  if (inGutter(e)) { keyPreview(e); touch = null; return; }
  if (inLane(e)) { touch = { lane: true }; beginVel(e); return; }
  const c = cell(e), ruler = inRuler(e);
  touch = { c, n: ruler ? null : hit(c), ruler, x0: scrollX, y0: scrollY, started: false, done: false };
  longTimer = setTimeout(() => {
    if (!touch || touch.started || !touch.n || tool === "select" || classify(gs, performance.now()).kind !== "long") return;
    touch.done = true;
    navigator.vibrate?.(12);
    removeNote(touch.n);
    toast("Note deleted.", { label: "Undo", run: doUndo });
  }, 460);
}
function touchMove(e) {
  if (!fingers.has(e.pointerId)) return;
  sample(e, "move");
  if (pinch) {
    const k = classify(gs);
    if (k.kind !== "pinch") return;
    const r = cv.getBoundingClientRect();
    if (pinch.beat0 === null) pinch.beat0 = (k.x - k.dx - r.left - GUTTER + pinch.sx0) / pxBeat();
    zoom = clamp(pinch.zoom0 * k.scale, 0.25, 4);
    scrollX = pinch.beat0 * pxBeat() - (k.x - r.left - GUTTER);
    scrollY = pinch.sy0 - k.dy;
    draw(); showSnap(); return;
  }
  if (!touch || touch.done) return;
  if (touch.lane) { if (drag) dragTo(e); return; }
  const k = classify(gs);
  if (k.kind !== "drag") return;
  if (!touch.started) {
    touch.started = true; clearTimeout(longTimer);
    const n = touch.n, c = touch.c;
    if (touch.ruler && tool === "select") beginSpan(c, false);
    else if (touch.ruler) { /* the ruler pans like empty space */ }
    else if (tool === "erase") beginSweep(c);
    else if (n) { if (tool === "select" && !picked.has(n)) { picked.clear(); picked.add(n); } beginDrag(n, c, e, true); }
    else if (tool === "select") beginBox(c, false);
    else if (tool === "paint") beginNew(c, e);
  }
  if (drag) dragTo(e);
  else { scrollX = touch.x0 - k.dx; scrollY = touch.y0 - k.dy; draw(); }
}
function touchUp(e, cancelled) {
  if (!fingers.delete(e.pointerId)) return;
  sample(e, cancelled ? "cancel" : "up");
  if (pinch) { if (!fingers.size) touchEnd(); return; }
  const t = touch;
  endDrag();
  if (t && t.ruler && !t.started && tool === "select" && classify(gs).kind === "tap") { picked.clear(); draw(); showPicked(); }
  else if (t && !t.lane && !t.ruler && !t.done && !t.started && classify(gs).kind === "tap") {
    const n = t.n, tr = song.tracks[sel];
    if (tool === "erase") { if (n) removeNote(n); }
    else if (tool === "select") {
      if (n) { if (picked.has(n)) picked.delete(n); else picked.add(n); preview(tr, n); }
      else picked.clear();
      draw(); showPicked();
    } else if (n) { lastLen = n.length; lastVel = n.velocity; preview(tr, n); draw(); }
    else { const m = addNoteAt(t.c); if (m) { preview(tr, m); draw(); } }
  }
  touchEnd();
}

cv.addEventListener("pointerdown", (e) => { cv.focus(); if (e.pointerType === "mouse") mouseDown(e); else touchDown(e); });
cv.addEventListener("pointermove", (e) => { myBeat = Math.round(cell(e).beat * 4) / 4; hover = cell(e);
   if (e.pointerType !== "mouse") touchMove(e); else if (drag) dragTo(e); });
cv.addEventListener("pointerleave", () => { hover = null; });
cv.addEventListener("pointerup", (e) => { if (e.pointerType === "mouse") endDrag(); else touchUp(e, false); });
cv.addEventListener("pointercancel", (e) => { if (e.pointerType === "mouse") endDrag(); else touchUp(e, true); });
cv.addEventListener("contextmenu", (e) => e.preventDefault()); // the right button deletes (mouseDown)
let wheelUndo = 0;
cv.addEventListener("wheel", (e) => {
  e.preventDefault();
  // Alt+wheel over a note: its velocity (the picked group's, if it is picked).
  if (e.altKey) {
    const n = hit(cell(e));
    if (!n) return;
    const group = picked.has(n) ? pickedNotes() : [n];
    if (performance.now() - wheelUndo > 700) pushUndo(snap());
    wheelUndo = performance.now();
    const d = e.deltaY < 0 ? 4 : -4;
    for (const m of group) m.velocity = clamp(m.velocity + d, 1, 127);
    lastVel = n.velocity; save(); draw(); return;
  }
  if (e.ctrlKey) { setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); return; }
  if (e.shiftKey) scrollX += e.deltaY; else { scrollY += e.deltaY; scrollX += e.deltaX; }
  draw();
}, { passive: false });
function setZoom(z) { zoom = clamp(z, 0.25, 4); draw(); showSnap(); }

// ---- what the keys and the selection row do to the picked notes (FL's keys) ------------------
let clip = [], hover = null;
const rollStep = () => step() || 0.25;
function pickAll() { picked.clear(); for (const n of song.tracks[sel]?.notes || []) picked.add(n); draw(); showPicked(); }
function unpick() { picked.clear(); draw(); showPicked(); }
// The picked notes, or (for the keys FL lets work on everything) the whole track when none are.
const workOn = (all) => { const p = pickedNotes(); return p.length || !all ? p : song.tracks[sel]?.notes || []; };
function rollDo(what, arg) {
  const t = song.tracks[sel];
  if (!t) return;
  const group = workOn(what === "quantize" || what === "dup");
  if (!group.length && what !== "paste") return;
  if (what === "copy") { clip = group.map((n) => ({ ...n })); toast(`${clip.length} ${clip.length === 1 ? "note" : "notes"} copied.`); return; }
  edit(() => {
    if (what === "delete" || what === "cut") {
      if (what === "cut") clip = group.map((n) => ({ ...n }));
      t.notes = t.notes.filter((n) => !group.includes(n)); picked.clear();
    } else if (what === "up") { transpose(group, arg); preview(t, group[0]); }
    else if (what === "left") nudge(group, arg);
    else if (what === "quantize") quantize(group, rollStep());
    else if (what === "dup" || what === "paste") {
      const made = what === "dup" ? duplicate(group) : placeAt(clip, hover ? Math.max(0, snapFloor(hover.beat, step())) : spanOf(clip)?.from || 0);
      t.notes.push(...made); picked.clear(); for (const n of made) picked.add(n);
      grow(Math.max(...made.map((n) => n.start + n.length)));
    }
  });
  showPicked();
}
// The row of buttons a picked group gets, in the roll's own toolbar: what the keys do, for a phone.
function showPicked() {
  const row = $("picked");
  if (!row) return;
  const k = pickedNotes().length;
  row.hidden = !k;
  if (k) $("pickn").textContent = `${k} ${k === 1 ? "note" : "notes"}`;
}
function renderRollTools() {
  const box = $("rolltools");
  const tb = (id, ic, tip, label) => `<button id="${id}" data-tip="${tip}" aria-label="${label}">${icon(ic)}</button>`;
  box.innerHTML = `<div class="rt-grp" role="group" aria-label="Tools">` +
    btn("tool-draw", "edit", "Draw: click to place a note, drag to move it (P)", true, "Draw") +
    btn("tool-paint", "brush", "Paint: drag to lay a run of notes (B)", false, "Paint") +
    btn("tool-erase", "eraser", "Delete: click or sweep over notes (D). The right button deletes in every tool", false, "Delete") +
    btn("tool-select", "pointer", "Select: drag a box, Shift adds (E). Ctrl+drag selects in any tool", false, "Select") + `</div>` +
    `<span class="rt-snap" id="rtsnap"></span>` +
    `<span class="rt-hl"><label data-tip="Which rows light up: the piano keys, or a scale">Highlight <select id="hl" aria-label="Highlight">` +
    `<option value="keys">Piano keys</option>` + Object.keys(SCALES).map((k) => `<option value="${k}">${k[0].toUpperCase() + k.slice(1)}</option>`).join("") +
    `</select></label><span id="hlrootbox"><select id="hlroot" aria-label="Root note">` + KEYNAMES.map((k, i) => `<option value="${i}">${k}</option>`).join("") + `</select></span></span>` +
    `<div class="rt-grp rt-picked" id="picked" role="group" aria-label="Picked notes" hidden><span class="num" id="pickn"></span>` +
    tb("pk-up", "arrow-up", "Up a semitone (Up, Shift+Up an octave)", "Up a semitone") +
    tb("pk-down", "arrow-down", "Down a semitone (Down, Shift+Down an octave)", "Down a semitone") +
    tb("pk-dup", "copy", "Duplicate after them (Ctrl+B)", "Duplicate") +
    tb("pk-q", "magnet", "Quantize the starts to the snap (Ctrl+Q)", "Quantize") +
    tb("pk-del", "trash", "Delete them (Delete)", "Delete") +
    tb("pk-none", "close", "Deselect (Ctrl+D)", "Deselect") + `</div>`;
  for (const t of ["draw", "paint", "erase", "select"]) $("tool-" + t).onclick = () => setTool(t);
  $("pk-up").onclick = () => rollDo("up", 1);
  $("pk-down").onclick = () => rollDo("up", -1);
  $("pk-dup").onclick = () => rollDo("dup");
  $("pk-q").onclick = () => rollDo("quantize");
  $("pk-del").onclick = () => rollDo("delete");
  $("pk-none").onclick = unpick;
  const setHl = () => {
    hl = { type: $("hl").value, root: +$("hlroot").value || 0 };
    try { localStorage.setItem(HL_KEY, JSON.stringify(hl)); } catch { /* storage off: it lasts until reload */ }
    $("hlrootbox").hidden = hl.type === "keys";
    draw();
  };
  $("hl").onchange = setHl; $("hlroot").onchange = setHl;
  $("hl").value = hl.type; $("hlroot").value = String(hl.root); $("hlrootbox").hidden = hl.type === "keys";
  // Snap belongs to the roll, as in FL.
  const snapLabel = $("snap")?.closest("label");
  if (snapLabel) $("rtsnap").append(snapLabel);
}
// FL's piano roll keys. Only while the roll is what you see; the rest of the page keeps its own.
function rollKey(e) {
  if (view !== "roll" || !song.tracks[sel]) return false;
  const k = e.key, ctrl = e.ctrlKey || e.metaKey, lk = k.toLowerCase();
  if (ctrl && !e.altKey) {
    const map = { a: pickAll, d: unpick, c: () => rollDo("copy"), x: () => rollDo("cut"), v: () => rollDo("paste"), b: () => rollDo("dup"), q: () => rollDo("quantize") };
    if (!map[lk] || e.shiftKey) return false;
    e.preventDefault(); map[lk](); return true;
  }
  if (e.altKey) return false;
  if (k === "Delete" || k === "Backspace") { rollDo("delete"); return true; }
  if (!picked.size) return false;
  if (k === "ArrowUp" || k === "ArrowDown") { e.preventDefault(); rollDo("up", (k === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 12 : 1)); return true; }
  if (k === "ArrowLeft" || k === "ArrowRight") { e.preventDefault(); rollDo("left", (k === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 4 : rollStep())); return true; }
  if (k === "Escape") { unpick(); return true; }
  return false;
}

// ---- sound ------------------------------------------------------------------------------
function audio() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  synth = createSynth(ctx);
  mix = createMixer(ctx);
}
function syncGains() {
  // A song with a plugin starts the audio engine early (suspended until a press) so the plugin can load and show its window.
  if (!ctx && ((song.mixer && song.mixer.master.fx) || []).concat(...song.tracks.map((t) => t.fx || []), ...((song.mixer && song.mixer.buses) || []).map((b) => b.fx || [])).some((f) => f.type === "wam" && f.url)) audio();
  if (!ctx) return;
  mix.sync(song);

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
    const url = soundUrl(src, shareId);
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
  const jobs = [];
  // Instruments with a stretch play the stretched copy of their sound.
  for (const t of song.tracks) if (t.sample && (t.sample.stretch || 1) !== 1 && !stretched.has(stretchKey(t.sample.src, 1 / t.sample.stretch))) jobs.push(() => stretchedOf(t.sample.src, 1 / t.sample.stretch));
  if (!inSong()) return jobs;
  for (const ev of songAudio(song)) {
    const t = song.tracks[ev.track], p = t && t.sample ? clipPlay(t.sample, ev, song.bpm) : null;
    if (p && p.ratio !== 1 && !stretched.has(stretchKey(t.sample.src, p.ratio))) jobs.push(() => stretchedOf(t.sample.src, p.ratio));
  }
  return jobs;
}
let playToken = 0;
// One note on one track: a sampler plays its sound (chopped pieces play to their end, pitched
// ones are gated by the note), every other instrument goes to the synth.
function voice(t, n, time, len, dest) { voiceOn(ctx, synth, bufferNow, t, n, time, len, dest); }
const sounding = new WeakMap(); // track -> its last voice, for "cut itself"
// The buffer a sampler plays: the sound itself, or its stretched copy when stretch is set.
const sampleBuf = (getBuf, s) => ((s.stretch || 1) !== 1 ? stretchedNow(s.src, 1 / s.stretch) : getBuf(s.src));
function voiceOn(c, syn, getBuf, t, n, time, len, dest) {
  if (t.instrument === "sampler" && t.sample) {
    const s = t.sample, buf = sampleBuf(getBuf, s), sl = sliceFor(s, n.pitch);
    if (!buf || !sl) return;
    if (s.cut) cutVoice(sounding.get(t), time);
    const v = playSlice(c, buf, sl, time, gateFor(s, len), n.velocity, dest, { env: s.env, loop: s.loop });
    if (v) sounding.set(t, v);
    return;
  }
  if (t.instrument === "sampler") return; // no sound picked yet: nothing to play
  syn.playNote({ instrument: t.instrument, pitch: n.pitch, time, length: len, velocity: n.velocity }, dest);
}
// ---- bounce: render the song offline to a .wav and keep it ---------------------------------
let bouncing = false;
async function bounce() {
  if (bouncing) return;
  bouncing = true; stop(); setMore(false); toast("Bouncing…");
  try {
    const beats = playLen(), spb = 60 / song.bpm, secs = bounceSeconds(beats, song.bpm);
    const off = new OfflineAudioContext(2, Math.ceil(secs * 44100), 44100);
    const syn = createSynth(off), m = createMixer(off);
    m.sync(song);
    await m.ready();
    const lacking = m.plugins().filter((p) => p.status !== "on");
    if (lacking.length) toast("Bouncing without " + lacking.map((p) => p.fx.name || p.fx.url || "a plugin").join(", ") + " (not allowed here, or it would not load).");
    await Promise.all(song.tracks.filter((t) => t.sample).map((t) => bufferOf(t.sample.src).catch(() => null)));
    const getBuf = (src) => (buffers.get(src) || {}).buf || null;
    for (const j of stretchJobs()) await j().catch(() => null);
    const all = inSong() ? songNotes(song) : null;
    song.tracks.forEach((t, i) => {
      for (const n of all ? all[i] || [] : allNotes(t, song)) {
        if (n.start >= beats) continue;
        voiceOn(off, syn, getBuf, t, n, n.start * spb, Math.min(n.length, beats - n.start) * spb, m.input(i));
      }
    });
    if (inSong()) for (const ev of songAudio(song)) {
      const t = song.tracks[ev.track], p = t && t.sample ? clipPlay(t.sample, ev, song.bpm) : null;
      const buf = p ? (p.ratio === 1 ? getBuf(t.sample.src) : stretchedNow(t.sample.src, p.ratio)) : null;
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
    const bytes = encodeWav([out.getChannelData(0), out.getChannelData(1)], 44100);
    let saved = false;
    try {
      const r = await fetch(songId ? `${API}/songs/${encodeURIComponent(songId)}/versions` : "/api/renders", {
        method: "POST", credentials: "include", body: bytes,
        headers: songId ? { "X-Filename": "daw-bounce.wav", "X-Label": "DAW bounce", "X-Duration": String(secs) } : { "X-Filename": "daw-bounce.wav", "X-Origin": "daw" } });
      if (r.ok) {
        const j = await r.json().catch(() => ({}));
        saved = true;
        if (songId && j.version && j.version.id) {
          // keep the project this sound came from beside it; failing only means no project
          try { await fetch("/api/versions/" + j.version.id + "/daw", { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: songToText(song) }) }); } catch { /* audio is saved anyway */ }
          loadBounces();
        }
        if (songId) toast(j.duplicate ? (j.message || "Nothing new to add.") : "Saved as v" + (j.version ? j.version.n : "?") + " of the song.", { label: "Open", run: () => location.assign("/#/song/" + songId + "/takes") });
        else toast("Bounced. It waits in Renders for a song.");
      }
    } catch { /* falls through to the download */ }
    if (!saved) { download("daw-bounce.wav", bytes, "audio/wav"); toast("Could not save it to the library, so it downloaded instead."); }
  } catch (err) { toast(err.message || "Could not bounce."); }
  bouncing = false;
}
function preview(t, n) {
  audio(); syncGains();
  const i = song.tracks.indexOf(t);
  voice(t, n, ctx.currentTime, 0.3, mix.input(i));
}
function hearLibrary(src) {
  audio(); syncGains();
  bufferOf(src).then((buf) => {
    try { lastAudition?.stop(); } catch { /* already over */ }
    lastAudition = playSlice(ctx, buf, { from: 0, to: 4, rate: 1 }, ctx.currentTime + 0.02, 0, 100, mix.master());
  }).catch(() => {});
}
function audition(t, from, to) {
  audio(); syncGains();
  const i = song.tracks.indexOf(t);
  bufferOf(t.sample.src).then((buf) => {
    try { lastAudition?.stop(); } catch { /* already over */ }
    lastAudition = playSlice(ctx, buf, { from, to, rate: 1 }, ctx.currentTime + 0.02, 0, 100, mix.input(i));
  }).catch(() => {});
}
const sampleOf = (sound) => cleanSample({ name: sound.name, src: sound.src, seconds: sound.seconds || 0, start: 0, end: 0, root: 60, slices: [], oneshot: sound.kind === "oneshot" });
const samplerTrack = (sound) => ({ name: sound.name, instrument: "sampler", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [], sample: sampleOf(sound) });
// A sound from This PC never goes into a song as it is (the song would not play anywhere else): that one
// sound is kept in My one-shots first, and the song uses the kept copy.
async function kept(sound) {
  toast("Adding " + sound.name + " to your one-shots…");
  try { return await keepPcSound(sound, await mySamples()); }
  catch (e) { toast("Could not add " + sound.name + ": " + (e.message === "tray" ? "the tray app did not answer." : e.message || "failed.")); return null; }
}
let pendingRack = false; // set by + Sample in the rack: the next sound added becomes a rack channel
function addSampler(sound, opts = {}) {
  if (isPc(sound.src)) return kept(sound).then((s) => s && addSampler(s, opts));
  const rack = !!opts.rack || pendingRack;
  const sample = sampleOf(sound);
  const empty = song.tracks[sel] && song.tracks[sel].instrument === "sampler" && !song.tracks[sel].sample;
  pendingRack = false;
  edit(() => {
    if (empty) { const t = song.tracks[sel]; t.sample = sample; t.name = sound.name; picked.clear(); return; }
    song.tracks.push({ name: sound.name, instrument: "sampler", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [], sample });
    sel = song.tracks.length - 1; picked.clear();
  });
  if (rack) { setView("rack"); toast("Added " + sound.name + " to the Drumroll. Tap steps to play it.", { label: "Undo", run: doUndo }); return loadDuration(sound); }
  loadDuration(sound);
  samplerUI.edit();
  toast("Added " + sound.name + ". Draw notes for it, or place it on the Layout tab.", { label: "Undo", run: doUndo });
}

// Resample: render the instrument's sound as it is set (trim, pitch, stretch, envelope) into a new one-shot,
// in your One-shots under Resampled, and make the instrument play that. Undo puts the old one back.
async function resample(i) {
  const t = song.tracks[i];
  if (!t || !t.sample) return;
  const s = t.sample, st = s.stretch || 1, rate = Math.pow(2, (s.pitch || 0) / 12);
  try {
    await bufferOf(s.src);
    const buf = st !== 1 ? await stretchedOf(s.src, 1 / st) : bufferNow(s.src);
    if (!buf) throw new Error("Could not read the sound.");
    const from = s.start * st, to = (sampleEnd(s) || buf.duration / st) * st, len = (to - from) / rate;
    const sr = 44100, secs = len + (s.env ? s.env.r : 0.01) + 0.05;
    const off = new OfflineAudioContext(2, Math.ceil(secs * sr), sr);
    playSlice(off, buf, { from, to, rate }, 0, len, 127, off.destination, { env: s.env });
    const out = await off.startRendering();
    const bytes = encodeWav([out.getChannelData(0), out.getChannelData(1)], sr);
    const name = (s.name + " resampled").slice(0, 80);
    const r = await fetch("/api/samples", { method: "POST", credentials: "include", body: bytes, headers: {
      "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(name + ".wav"), "X-Folder": "Resampled", "X-Duration": String(out.duration) } });
    if (r.status === 401 || r.status === 403) throw new Error("Sign in to JR!TER to keep a resampled sound.");
    if (!r.ok) throw new Error("The library would not take the resampled sound.");
    const j = await r.json();
    edit(() => {
      t.sample = cleanSample({
        ...s, name, src: `/api/samples/${j.sample.id}/audio`, seconds: out.duration, start: 0, end: 0,
        slices: s.slices.map((c) => ((c - s.start) * st) / rate).filter((c) => c > 0 && c < len),
        pitch: 0, stretch: 1, env: null, bpm: s.bpm ? Math.round(((s.bpm * rate) / st) * 100) / 100 : 0,
      });
    });
    toast("Resampled into " + name + ", in One-shots under Resampled.", { label: "Undo", run: doUndo });
  } catch (e) { toast(e.message || "Could not resample."); }
}
function loadDuration(sound) {
  bufferOf(sound.src).then((buf) => {
    const t = song.tracks.find((x) => x.sample && x.sample.src === sound.src);
    if (t && !t.sample.seconds) { t.sample.seconds = buf.duration; save(); refreshView(); }
  }).catch(() => {});
}
function placeOnSong(i) {
  songUI.paintWith("t" + i); setView("song");
}
const curBeat = () => (ctx ? ((ctx.currentTime - t0) * song.bpm) / 60 : 0);
function togglePlay() { if (playing) stop(); else play(cueFrom()); }
// Where Play starts within what plays: the song position in song mode (inside the loop, if there
// is one), the top of the pattern otherwise.
function cueFrom() {
  if (!inSong() || !cue) return 0;
  const span = loopSpan();
  if (!span) return cue;
  return cue >= span.from * 4 && cue < span.to * 4 ? cue - span.from * 4 : 0;
}
function setCue(beat) {
  cue = Math.max(0, beat);
  if (playing) play(cueFrom());
  showPos(cue);
}
// The bar:beat readout on the bar, as FL's song position.
function showPos(beat) {
  const el = $("pos");
  if (!el) return;
  const b = Math.max(0, beat);
  const txt = `${Math.floor(b / 4) + 1}:${Math.floor(b % 4) + 1}`;
  if (el.textContent !== txt) el.textContent = txt;
}
function setMode(m) {
  edit(() => { song.mode = m; });
  if (m === "song" && !(song.clips || []).length) toast("Place a pattern on the Layout tab first.");
  if (playing) play(0);
}
function play(from) {
  audio(); stop(true); syncGains();
  const token = ++playToken, jobs = stretchJobs();
  if (jobs.length) {
    toast("Stretching audio to the tempo…");
    setTimeout(() => Promise.all(jobs.map((j) => j().catch(() => null))).then(() => { if (token === playToken) play(from); }), 30);
    return;
  }
  songCache = inSong() ? songNotes(song) : null;
  audioCache = inSong() ? songAudio(song) : null;
  const span = loopSpan();
  loopAt = span ? span.from * 4 : 0; playSpan = JSON.stringify(span);
  if (span) { songCache = songCache.map((x) => inSpan(x, loopAt, span.to * 4)); audioCache = inSpan(audioCache, loopAt, span.to * 4); }
  for (const t of song.tracks) if (t.sample) bufferOf(t.sample.src).catch(() => {}); // ready by the first note
  playing = true;
  t0 = ctx.currentTime + 0.05 - (from * 60) / song.bpm;
  scheduled = from;
  tick(); timer = setInterval(tick, 25);
  frame(); renderBar();
  navigator.wakeLock?.request("screen").then((l) => { wakeLock = l; }).catch(() => {});
}
function stop(quiet) {
  if (!quiet) playToken++;
  clearInterval(timer); cancelAnimationFrame(raf);
  if (!quiet) {
    playing = false; renderBar(); draw(); rackUI.playhead(-1); songUI.playhead(-1);
    wakeLock?.release().catch(() => {}); wakeLock = null;
    // Cut hanging tails: every strip gets a fresh input.
    if (mix) { mix.cut(); syncGains(); }
    mixUI.meters(null);

  }
}
function tick() {
  if (JSON.stringify(loopSpan()) !== playSpan) return play(0); // the loop range changed: start on the new one
  const spb = 60 / song.bpm, len = runLen();
  if (mix && (song.automation || []).length) { // knobs that move: the mixer follows the lanes
    const b = curBeat();
    mix.sync({ ...song, ...automated(song, loopAt + (looping ? b % len : b)) });
  }
  const upTo = curBeat() + 0.12 / spb;
  if (!looping && scheduled >= len) { if (curBeat() > len + 1) { playing = false; stop(); } return; }
  const end = looping ? upTo : Math.min(upTo, len);
  for (let k = Math.floor(scheduled / len); k * len < end; k++) {
    song.tracks.forEach((t, i) => {
      for (const n of songCache ? songCache[i] || [] : allNotes(t, song)) {
        const abs = n.start + k * len;
        if (abs < scheduled || abs >= end || n.start >= len) continue;
        voice(t, n, t0 + abs * spb, Math.min(n.length, len - n.start) * spb, mix.input(i));
      }
    });
    for (const ev of audioCache || []) {
      const abs = ev.start + k * len, t = song.tracks[ev.track];
      if (abs < scheduled || abs >= end || !t || !t.sample) continue;
      const p = clipPlay(t.sample, ev, song.bpm);
      const buf = p.ratio === 1 ? bufferNow(t.sample.src) : stretchedNow(t.sample.src, p.ratio);
      if (buf) playSlice(ctx, buf, p, t0 + abs * spb, ev.length * spb, 100, mix.input(ev.track));
    }
  }
  scheduled = Math.max(scheduled, end);
}
function frame() {
  draw();
  showPos(playing ? (inSong() ? loopAt + (curBeat() % runLen()) : curBeat() % loopLen()) : cue);
  if (view === "rack") rackUI.playhead(playing ? Math.floor((curBeat() % 4) / 0.25) : -1);
  if (view === "song") songUI.playhead(playing ? loopAt + (curBeat() % runLen()) : -1);
  if (view === "mixer" || (studio && dockOpen("mixer"))) mixUI.meters(playing && mix ? mix.levels() : null);
  if (playing) raf = requestAnimationFrame(frame);
}

// ---- files ------------------------------------------------------------------------------
// ---- MIDI files from the browser: into the pattern being edited, or one you drop them on -------------
const MIDI_TYPE = "application/x-jriter-midi";
const midiCache = new Map();
async function midiNotes(src) {
  if (!midiCache.has(src)) {
    const r = await fetch(src, { credentials: "include" });
    if (!r.ok) throw new Error("Could not fetch that MIDI file.");
    const m = parseMidi(new Uint8Array(await r.arrayBuffer()));
    midiCache.set(src, m.tracks.flatMap((t) => t.notes).sort((a, b) => a.start - b.start || a.pitch - b.pitch));
  }
  return midiCache.get(src).map((n) => ({ ...n }));
}
let stopMidi = null;
async function hearMidi(sound) {
  try {
    if (stopMidi) { stopMidi(); stopMidi = null; }
    const notes = (await midiNotes(sound.src)).filter((n) => n.start < 16);
    if (!notes.length) return toast("That MIDI file has no notes.");
    stopMidi = hear(notes, () => { stopMidi = null; });
  } catch (e) { toast(e.message); }
}
// `pattern`: put it in that pattern; `fresh`: in a new one named after the file; neither: the open one.
async function midiToPattern(sound, { pattern = null, fresh = false } = {}) {
  let notes;
  try { notes = await midiNotes(sound.src); } catch (e) { return toast(e.message); }
  if (!notes.length) return toast("That MIDI file has no notes.");
  edit(() => {
    if (fresh) { addPattern(song, false); song.patterns[song.pattern].name = String(sound.name).slice(0, 40); }
    else if (pattern !== null && pattern !== song.pattern) usePattern(song, pattern);
    if (!song.tracks[sel]) { song.tracks.push({ name: "Track " + (song.tracks.length + 1), instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [] }); sel = song.tracks.length - 1; }
    const t = song.tracks[sel];
    t.notes.push(...notes);
    t.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    grow(Math.max(...notes.map((n) => n.start + n.length)));
    picked.clear();
  });
  scrollX = 0;
  setView("roll");
  const [lo, hi] = range(), top = Math.max(...notes.map((n) => n.pitch));
  scrollY = Math.max(0, (hi - top) * ROW - 24); draw();
  toast((fresh ? "New pattern " + song.patterns[song.pattern].name : sound.name + " went into " + (song.patterns[song.pattern] ? song.patterns[song.pattern].name : "the pattern")) + ", on " + song.tracks[sel].name + ".", { label: "Undo", run: doUndo });
}
// A Browser sound dropped on the Drumroll (a channel), a track (it plays the sound) or the Layout (an audio clip).
function soundTarget(e) {
  const t = e.target.closest?.bind(e.target);
  if (!t) return null;
  const pick = t("#rackview .rk-name[data-pick]");
  if (pick) return { kind: "track", i: +pick.dataset.pick, el: pick };
  const row = t("#tracks .track");
  if (row) return { kind: "track", i: [...$("tracks").children].indexOf(row), el: row };
  const rack = t("#rackview") || t("#view-rack");
  if (rack) return { kind: "rack", el: rack };
  const grid = t("#songview .sl-grid");
  if (grid) return { kind: "song", el: grid };
  return null;
}
function dropSound(sound, where, e) {
  if (isPc(sound.src)) return kept(sound).then((s) => s && dropSound(s, where, e));
  const undo = { label: "Undo", run: doUndo };
  if (where.kind === "rack") return addSampler(sound, { rack: true });
  if (where.kind === "track") {
    const t = song.tracks[where.i];
    if (!t) return;
    edit(() => {
      if (!t.sample || t.name === t.sample.name || /^Track d+$/.test(t.name)) t.name = sound.name;
      t.instrument = "sampler"; t.sample = sampleOf(sound); sel = where.i; picked.clear();
    });
    loadDuration(sound);
    return toast("Put " + sound.name + " on " + t.name + ".", undo);
  }
  const p = songUI.spotAt(e);
  if (!p) return;
  edit(() => {
    song.tracks.push(samplerTrack(sound)); sel = song.tracks.length - 1; picked.clear();
    addAudioClip(song, sel, p.lane, p.bar, clipBars(song.tracks[sel].sample, song.bpm));
  });
  loadDuration(sound);
  toast("Placed " + sound.name + " on the Layout at bar " + (Math.floor(p.bar) + 1) + ".", undo);
}
const midiTarget = (e) => e.target.closest?.(".rk-pats [data-pat], #rollbox, .roll");

async function openBytes(name, bytes) {
  try {
    let s;
    if (/\.(json|txt)$/i.test(name)) s = textToSong(new TextDecoder().decode(bytes));
    else {
      s = midiToSong(parseMidi(bytes), instrumentFor);
      s.chords = song.chords; s.scripts = song.scripts; // a MIDI file has none of its own: keep yours
      if (!s.tracks.length) throw new Error("That MIDI file has no notes.");
    }
    const before = snap(); stop();
    song = s; sel = 0; picked.clear(); scrollX = 0;
    pushUndo(before); changed();
    const [lo, hi] = range(), first = s.tracks[0].notes[0];
    scrollY = first ? Math.max(0, (hi - first.pitch) * ROW - H / 2) : 0; draw();
    toast("Opened " + name + ".");
  } catch (err) { toast(err.message || "Could not open that file."); }
}
$("file").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (f) openBytes(f.name, new Uint8Array(await f.arrayBuffer()));
};
addEventListener("dragover", (e) => {
  if ([...(e.dataTransfer?.types || [])].includes(SOUND_TYPE)) {
    document.querySelectorAll(".midi-over").forEach((n) => n.classList.remove("midi-over"));
    const t = soundTarget(e);
    if (t) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; t.el.classList.add("midi-over"); }
    return;
  }
  if ([...(e.dataTransfer?.types || [])].includes(MIDI_TYPE)) {
    document.querySelectorAll(".midi-over").forEach((n) => n.classList.remove("midi-over"));
    const t = midiTarget(e);
    if (t) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; t.classList.add("midi-over"); }
    return;
  }
  e.preventDefault(); document.body.classList.add("drop");
});
addEventListener("dragleave", () => document.body.classList.remove("drop"));
addEventListener("dragend", () => document.querySelectorAll(".midi-over").forEach((n) => n.classList.remove("midi-over")));
addEventListener("drop", async (e) => {
  if ([...(e.dataTransfer?.types || [])].includes(SOUND_TYPE)) {
    e.preventDefault();
    document.querySelectorAll(".midi-over").forEach((n) => n.classList.remove("midi-over"));
    const t = soundTarget(e);
    if (t) dropSound(JSON.parse(e.dataTransfer.getData(SOUND_TYPE)), t, e);
    return;
  }
  if ([...(e.dataTransfer?.types || [])].includes(MIDI_TYPE)) {
    e.preventDefault();
    document.querySelectorAll(".midi-over").forEach((n) => n.classList.remove("midi-over"));
    const t = midiTarget(e);
    if (!t) return;
    const pat = t.dataset && t.dataset.pat != null ? +t.dataset.pat : null;
    return midiToPattern(JSON.parse(e.dataTransfer.getData(MIDI_TYPE)), { pattern: pat });
  }
  e.preventDefault(); document.body.classList.remove("drop");
  const f = e.dataTransfer.files[0];
  if (f) openBytes(f.name, new Uint8Array(await f.arrayBuffer()));
});

// ---- keys -------------------------------------------------------------------------------
// FL's editing keys mean the same thing in every space, done to what that space holds: the roll's
// notes (rollKey), the playlist's clips, the rack's selected channel, the mixer's picked strip.
// Each space's `keys(action, key)` says whether it did anything; if not, the key goes on.
function flAction(e) {
  const k = e.key, lk = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && !e.altKey && !e.shiftKey) {
    const name = { a: "all", d: "none", c: "copy", x: "cut", v: "paste", b: "dup", q: "quantize" }[lk];
    return name ? { name } : null;
  }
  if (ctrl || e.altKey) return null;
  if (k === "Delete" || k === "Backspace") return { name: "delete" };
  const dx = k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0, dy = k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0;
  return dx || dy ? { name: "move", dx, dy, big: e.shiftKey } : null;
}
function spaceKey(e) {
  if (e.defaultPrevented) return false;
  const ui = { song: songUI, rack: rackUI, mixer: mixUI }[view];
  const act = ui && ui.keys ? flAction(e) : null;
  if (!act || !ui.keys(act.name, act)) return false;
  e.preventDefault();
  return true;
}
addEventListener("keydown", (e) => {
  // The effects panel (FxChain, from the app) and its menus and dialogs have their own keys.
  if (e.target.closest && e.target.closest("input,select,textarea,.mx-fxbox,.fx-hosts")) return;
  if (rollKey(e) || spaceKey(e)) return;
  const k = e.key;
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1234567]$/.test(e.code)) { e.preventDefault(); pickView(VIEWS[+e.code.slice(5) - 1]); }
  // FL's windows: F5 playlist, F6 channel rack, F7 piano roll, F8 browser, F9 mixer.
  else if (/^F[5-9]$/.test(k) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); pickView({ F5: "song", F6: "rack", F7: "roll", F8: "sampler", F9: "mixer" }[k]); }
  else if ((e.ctrlKey || e.metaKey) && (k.toLowerCase() === "y" || (e.shiftKey && k.toLowerCase() === "z"))) { e.preventDefault(); doRedo(); }
  else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "z") { e.preventDefault(); doUndo(); }
  else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && k.toLowerCase() === "r") { e.preventDefault(); bounce(); } // FL's export
  else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (k === " ") { e.preventDefault(); togglePlay(); }
  else if (k === "?") setHelp($("helpbox").hidden);
  else if (k === "Escape") { setHelp(false); setMore(false); }
  else if (k === "[" || k === "]") switchPattern(clamp((song.pattern || 0) + (k === "]" ? 1 : -1), 0, song.patterns.length - 1));
  else if (k === "p" || k === "P") setTool("draw");
  // FL's tool letters: P draw, B paint, D delete, E select (V too, as before).
  else if (k === "b" || k === "B") setTool("paint");
  else if (k === "d" || k === "D") setTool("erase");
  else if (k === "e" || k === "E" || k === "v" || k === "V") setTool("select");
  else if (k === "l" || k === "L") { looping = !looping; renderBar(); }
  else if (k === "s" || k === "S") setMode(song.mode === "song" ? "pattern" : "song");
  else if (k === "j" || k === "k") {
    sel = clamp(sel + (k === "j" ? 1 : -1), 0, song.tracks.length - 1); picked.clear(); renderTracks(); draw();
  } else if (k === "n" || k === "N") addTrack();
  else if (k === "+" || k === "=") setZoom(zoom * 1.25);
  else if (k === "-") setZoom(zoom / 1.25);
});

// ---- views: Chords, Roll, Script --------------------------------------------------------
const VIEW_LABELS = { chords: ["songs", "Chords"], rack: ["grid", "Drumroll"], roll: ["roll", "Roll"], script: ["code", "Script"], song: ["timeline", "Layout"], mixer: ["eq", "Mixer"], sampler: ["folder", "Browser"] };
function renderViews() {
  $("views").innerHTML = VIEWS.map((v, i) => `<button role="tab" id="view-${v}" data-tip="${VIEW_LABELS[v][1]} (Alt+${i + 1})" aria-selected="${v === view}">${icon(VIEW_LABELS[v][0])}<span>${VIEW_LABELS[v][1]}</span></button>`).join("");
  VIEWS.forEach((v) => { $("view-" + v).onclick = () => pickView(v); });
}
// A tab press: in the studio the Mixer and Sampler tabs show or hide their docked panel.
function pickView(v) {
  if (studio && DOCKED.includes(v)) toggleDock(v); else setView(v);
}
const dockClass = (v) => (v === "mixer" ? "nodock" : "nobrowser");
const dockOpen = (v) => !document.body.classList.contains(dockClass(v));
function toggleDock(v) {
  document.body.classList.toggle(dockClass(v), dockOpen(v));
  showDock(v);
}
function showDock(v) {
  const open = dockOpen(v);
  $("view-" + v)?.setAttribute("aria-selected", open);
  if (open) (v === "mixer" ? mixUI : samplerUI).render();
  resize(); draw();
}
// In the studio the tempo and the pattern sit on the bar, as in FL; on a phone they stay in More.
function placeSettings() {
  const bpm = $("bpm")?.closest("label"), pat = $("pat")?.closest("label"), set = document.querySelector("#morebox .grp.set");
  if (!bpm || !pat || !set) return;
  if (studio) $("barset").append(bpm, pat);
  else set.prepend(bpm, pat);
}
function applyStudio() {
  document.body.classList.toggle("studio", studio);
  placeSettings();
  if (studio) for (const v of DOCKED) $("view-" + v)?.setAttribute("aria-selected", dockOpen(v));
  if (studio && DOCKED.includes(view)) setView("song"); else setView(view);
  resize(); draw();
}
studioMq.addEventListener("change", (e) => { studio = e.matches; applyStudio(); });
function setView(v) {
  if (!VIEWS.includes(v)) return;
  if (studio && DOCKED.includes(v)) { // reveal the dock, leave the middle alone
    document.body.classList.remove(dockClass(v));
    showDock(v);
    return;
  }
  view = v;
  if (v !== "sampler") pendingRack = false; // + Sample in the Drumroll only lasts while you are picking the sound
  $("main").dataset.view = v;
  document.body.dataset.view = v;
  for (const b of VIEWS) $("view-" + b)?.setAttribute("aria-selected", studio && DOCKED.includes(b) ? dockOpen(b) : b === v);
  refreshView();
  if (v === "roll") { resize(); draw(); }
}
function refreshView() {
  if (view === "chords") chordUI.render();
  else if (view === "script") scriptUI.render();
  else if (view === "rack") rackUI.render();
  else if (view === "song") songUI.render();
  else if (view === "mixer") mixUI.render();
  else if (view === "sampler") samplerUI.render();
  samplerUI.refresh(); // the instrument dialog follows every change, wherever it was made
  if (studio) { // the docked panels stay current, but never under a hand that is typing in them
    // Typing means a field that takes text. A pressed button keeps focus too, and skipping the redraw for that
    // left the mixer's on/off dots and M/S showing the old state.
    const typing = (id) => {
      const a = document.activeElement;
      return $(id).contains(a) && (a.isContentEditable || a.matches("textarea, select, input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button])"));
    };
    if (view !== "mixer" && dockOpen("mixer") && !typing("mixerview")) mixUI.render();
    if (view !== "sampler" && dockOpen("sampler") && !typing("samplerview")) samplerUI.render();
  }
}

const instrumentNow = () => (song.tracks[sel] ? song.tracks[sel].instrument : "piano");
function sound(pitches) {
  audio(); syncGains();
  pitches.forEach((pitch, i) => synth.playNote({ instrument: instrumentNow(), pitch, time: ctx.currentTime + i * 0.012, length: 0.7, velocity: 90 }, mix.master()));
}
function hear(notes, onEnd) {
  audio();
  const gn = ctx.createGain(); gn.connect(mix.master());
  const spb = 60 / song.bpm, at = ctx.currentTime + 0.05;
  let end = 0;
  for (const n of notes) {
    synth.playNote({ instrument: instrumentNow(), pitch: n.pitch, time: at + n.start * spb, length: n.length * spb, velocity: n.velocity }, gn);
    end = Math.max(end, n.start + n.length);
  }
  const timer = setTimeout(() => onEnd && onEnd(), (end * spb + 0.6) * 1000);
  return () => { clearTimeout(timer); gn.disconnect(); };
}
// One way: chords become notes in a track, and that is the last the song hears of chords.
function toMidi(notes, target) {
  if (!notes.length) return toast("There is nothing to write yet.");
  edit(() => {
    let t = target === "selected" ? song.tracks[sel] : null;
    if (!t) {
      t = { name: "Chords", instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [] };
      song.tracks.push(t); sel = song.tracks.length - 1;
    }
    t.notes.push(...notes.map((n) => ({ ...n })));
    t.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    const end = Math.max(...notes.map((n) => n.start + n.length));
    song.bars = clamp(Math.max(song.bars, Math.ceil(end / 4)), 1, 64);
    picked.clear();
  });
  scrollX = 0;
  setView("roll");
  const [lo, hi] = range(), top = Math.max(...notes.map((n) => n.pitch));
  scrollY = Math.max(0, (hi - top) * ROW - 24); draw();
  toast("Chords are notes now. Edit them in the roll.");
}
function runOn(code, values, name) {
  const t = song.tracks[sel];
  if (!t) return { ok: false, message: "There is no track to run it on." };
  try {
    const out = runScript(code, t.notes, { values, tracks: Object.fromEntries(song.tracks.map((x) => [x.name, allNotes(x, song)])) });
    edit(() => { t.notes = out; picked.clear(); });
    toast((name || "Script") + " ran on " + t.name + ": " + out.length + " notes.", { label: "Undo", run: doUndo });
    return { ok: true };
  } catch (e) { return { ok: false, message: e.message }; }
}
const chordUI = mountChords($("chordview"), { song: () => song, change: edit, undo: doUndo, sound, hear, toMidi, toast });
const scriptUI = mountScripts($("scriptview"), { song: () => song, change: edit, undo: doUndo, save, trackName: () => (song.tracks[sel] ? song.tracks[sel].name : "no track"),
  runOn: (code, values, name) => runOn(code, values, name) });

function switchPattern(k) {
  if (k === song.pattern || k < 0 || k >= song.patterns.length) return;
  const before = snap();
  usePattern(song, k); picked.clear();
  pushUndo(before); changed();
}
function newPattern(dup) { edit(() => { addPattern(song, dup); picked.clear(); }); }
function dropPattern() {
  const before = snap();
  if (!removePattern(song, song.pattern)) return toast("A song needs at least one pattern.");
  picked.clear(); changed();
  toast("Pattern deleted.", { label: "Undo", run: () => { song = textToSong(before); changed(true); } });
}
function addDrums() {
  edit(() => {
    const kit = [["Kick", 36, [0, 4, 8, 12]], ["Snare", 38, [4, 12]], ["Hat", 42, [0, 2, 4, 6, 8, 10, 12, 14]]];
    for (const [name, key, on] of kit) {
      const steps = emptySteps();
      for (const i of on) steps[i] = { velocity: name === "Hat" && i % 4 ? 70 : 100, pitch: key };
      song.tracks.push({ name, instrument: "drums", key, steps, volume: 0.8, mute: false, solo: false, notes: [] });
    }
    sel = song.tracks.length - 3;
  });
}
const rackUI = mountRack($("rackview"), {
  song: () => song, change: edit, snap, pushUndo, save, selected: () => sel, toast, undo: doUndo,
  cloneTrack: (i) => { let at = -1; edit(() => { at = cloneTrack(song, i); if (at >= 0) sel = at; picked.clear(); }); if (at >= 0) toast("Channel cloned."); },
  select: (i) => { sel = i; picked.clear(); renderTracks(); draw(); },
  addTrack, addDrums, usePattern: switchPattern, newPattern, removePattern: dropPattern,
  addSample: () => { pendingRack = true; samplerUI.show("oneshots"); setView("sampler"); toast("Pick a sound: Drum (or Inst) adds it as a channel."); },
  preview: (i, step) => { const t = song.tracks[i]; if (t) preview(t, { pitch: step.pitch, velocity: step.velocity }); },
});

const mixUI = mountMixer($("mixerview"), {
  song: () => song, change: edit, snap, pushUndo, save, toast, undo: doUndo, sync: syncGains, selected: () => sel,
  select: (i) => { sel = i; picked.clear(); renderTracks(); },
  plugins: () => (mix ? mix.plugins() : []), pluginsReady: () => (mix ? mix.ready() : Promise.resolve()),
});
const samplerUI = mountSampler($("samplerview"), {
  song: () => song, selected: () => sel, change: edit, snap, pushUndo, save, toast, addSampler, placeOnSong,
  buffer: bufferOf, hear: hearLibrary, hearMidi, midiToPattern, audition, resample,
  prepare: (t) => stretchedOf(t.sample.src, 1 / (t.sample.stretch || 1)).catch(() => null), guest: shareId ? { songId, prefix: API } : null,
});
const songUI = mountSong($("songview"), {
  song: () => song, change: edit, snap, pushUndo, save, toast, undo: doUndo, setMode,
  editPattern: (k) => { switchPattern(k); setView("rack"); },
  editSample: (i) => { sel = i; picked.clear(); renderTracks(); setView("sampler"); },
  cursor: (b) => { myBeat = b; },
  cue: setCue,
});

// ---- errors are shown, and the page can be scripted ----------------------------------------
// A failure on a phone used to be silence. Now it is a message, and the tests (and anyone
// with a console) can read and drive the page without clicking: anything you can click you
// can also call.
addEventListener("error", (e) => toast("Something went wrong: " + (e.message || "unknown error")));
addEventListener("unhandledrejection", (e) => toast("Something went wrong: " + ((e.reason && e.reason.message) || e.reason)));
window.jriterDaw = {
  plugins: () => (mix ? mix.plugins().map((p) => ({ url: p.fx.url, status: p.status, error: p.error })) : null),
  song: () => { const j = JSON.parse(songToText(song)); j.tracks.forEach((t, i) => { t.notes = song.tracks[i].notes.map((n) => ({ ...n })); t.steps = JSON.parse(JSON.stringify(song.tracks[i].steps)); }); return j; },
  pattern: () => song.pattern,
  mode: () => song.mode,
  setMode,
  clips: () => JSON.parse(JSON.stringify(song.clips || [])),
  loop: () => (song.loop ? { ...song.loop } : null),
  usePattern: switchPattern,
  fromSong,
  load: (text) => { song = textToSong(text); sel = 0; picked.clear(); changed(true); },
  zoom: () => zoom,
  scroll: () => ({ x: scrollX, y: scrollY }),
  playing: () => playing,
  levels: () => (mix ? mix.levels() : null),
  mixer: () => JSON.parse(JSON.stringify(song.mixer || null)),
  automation: () => JSON.parse(JSON.stringify(song.automation || [])),
  addLane: (target) => edit(() => { song.automation = song.automation || []; song.automation.push({ target, points: [] }); }),
  addPoint: (lane, beat, value) => edit(() => { autoAdd(song.automation[lane], beat, value); }),
  tool: () => tool,
  snap: () => ({ setting: snapSet.roll, beats: step() }),
  setSnap: (v) => { snapSet.roll = v; saveSnap(localStorage, { roll: v }); draw(); showSnap(); },
  setZoom,
  zoomLevel: () => zoom,
  songZoom: () => songUI.zoom(),
  setSongZoom: (z) => songUI.setZoom(z),
  songSnap: () => songUI.snap(),
  setSongSnap: (v) => songUI.setSnap(v),
  selected: () => sel,
  view: () => view,
  setView,
  addSampler,
  sample: () => (song.tracks[sel] && song.tracks[sel].sample ? JSON.parse(JSON.stringify(song.tracks[sel].sample)) : null),
  chop: (n) => edit(() => { const t = song.tracks[sel]; if (t && t.sample) chop(t.sample, n); }),
};

// ---- together: a project kept on the server, friends in it with you --------------------------------
const esc = (t) => String(t).replace(/[&<>"]/g, "");
const TABS = { chords: "the chords", rack: "the drumroll", roll: "the piano roll", script: "the script", song: "the layout", mixer: "the mixer", sampler: "the browser" };
function showPeople(list) {
  const before = people.map((p) => String(p.id));
  people = list;
  const el = $("people");
  if (el) el.innerHTML = list.map((p) => { const tip = esc(p.name) + " is on " + (TABS[(p.cursor || {}).tab] || "the DAW"); return `<span class="badge" style="--hue:${p.hue}" data-tip="${tip}" title="${tip}">${esc(p.name).slice(0, 1).toUpperCase()}</span>`; }).join("");
  for (const p of list) if (!before.includes(String(p.id))) toast(p.name + " joined.");
  if (view === "roll" && list.length) draw();
  songUI.people(list);
}
async function loadFriends() {
  const el = $("friends");
  if (!el) return;
  try {
    const r = await fetch("/api/shares?song=" + encodeURIComponent(songId), { credentials: "include" });
    const j = r.ok ? await r.json() : { shares: [] };
    const mine = (j.shares || []).filter((s) => s.to_account && !s.revoked_at);
    el.innerHTML = mine.length ? "Together: " + mine.map((s) => `<button type="button" class="chip" data-share="${s.id}" title="Copy the link ${esc(s.to_name)} opens to edit with you">${esc(s.to_name)}</button>`).join("") : "";
    el.onclick = (e) => {
      const b = e.target.closest("[data-share]");
      if (!b) return;
      const link = location.origin + location.pathname + "?song=" + songId + "&share=" + b.dataset.share;
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast("Link copied. " + b.textContent + " opens it signed in."), () => toast(link));
    };
  } catch { /* the list is a convenience */ }
}
// A bounce keeps the project it was made from. Open it (undo brings your own back).
async function openVersion(id) {
  try {
    const r = await fetch("/api/versions/" + encodeURIComponent(id) + "/daw", { credentials: "include" });
    if (!r.ok) throw new Error("That version has no DAW project.");
    const j = await r.json();
    await openBytes("v" + j.n + ".json", new TextEncoder().encode(j.text));
  } catch (err) { toast(err.message || "Could not open that project."); }
}
// The library song as a project: its arrangement as clips, each vocal take its own track, effects live (fromsong.js).
async function fromSong() {
  if (!songId) return;
  try {
    stop();
    const { text, left } = songFromLibrary(await fetchSongParts(API, songId));
    const s = textToSong(text);
    const before = snap();
    song = s; sel = 0; picked.clear(); scrollX = 0;
    pushUndo(before); changed(); setView("song");
    for (const t of song.tracks) if (t.sample && !t.sample.seconds) loadDuration(t.sample);
    const n = song.tracks.filter((t) => t.sample && t.sample.src.startsWith("/api/vocals/")).length;
    const lost = left.map((l) => l.take + " (" + l.kinds.join(", ") + ")");
    toast("Brought in the song" + (n ? " and " + n + " vocal take" + (n === 1 ? "" : "s") : "") + "." + (lost.length ? " Stays in JR!TER: " + lost.join("; ") + "." : ""), { label: "Undo", run: doUndo });
  } catch (e) { toast(e.message === "signin" ? "Sign in to JR!TER first." : e.message || "Could not read the song."); }
}
async function loadBounces() {
  const el = $("bounces");
  if (!el) return;
  try {
    const r = await fetch("/api/songs/" + encodeURIComponent(songId) + "/versions", { credentials: "include" });
    const j = r.ok ? await r.json() : { versions: [] };
    const mine = (j.versions || []).filter((v) => v.has_daw);
    el.innerHTML = mine.length ? "Bounces: " + mine.map((v) => `<button type="button" class="chip" data-version="${v.id}" title="Open the project that made v${v.n}">v${v.n}</button>`).join("") : "";
    el.onclick = (e) => {
      const b = e.target.closest("[data-version]");
      if (b) { setMore(false); openVersion(b.dataset.version); }
    };
  } catch { /* the list is a convenience */ }
}
const emptyProject = () => song.tracks.length === 1 && !song.tracks[0].notes.length && !(song.clips || []).length && !song.tracks[0].sample;
const openAsked = () => {
  if (versionId) { const id = versionId; versionId = null; openVersion(id); }
  else if (new URLSearchParams(location.search).get("from") === "song") fromSong();
  else if (songId && !shareId && emptyProject()) toast("Start from the song?", { label: "Bring it in", run: fromSong });
};
if (songId) {
  together = startTogether({
    onReady: openAsked,
    songId, shareId,
    getText: () => songToText(song),
    applyText: (text) => { const keep = sel; song = textToSong(text); sel = Math.min(keep, song.tracks.length - 1); picked.clear(); changed(true); },
    getCursor: () => ({ tab: view, track: sel, beat: myBeat }),
    onPeople: showPeople,
    onStatus: (s) => { document.body.classList.toggle("offline", s === "offline"); },
  });
}

// ---- start ------------------------------------------------------------------------------
new ResizeObserver(resize).observe($("rollbox"));
{ const asked = new URLSearchParams(location.search).get("view"); if (VIEWS.includes(asked)) view = asked; } // /daw.html?view=roll
renderBar(); renderTracks(); renderHelp(); renderViews(); applyStudio(); resize();
try {
  if (!localStorage.getItem("jriter-daw-help")) { localStorage.setItem("jriter-daw-help", "1"); setHelp(true); }
} catch { /* no storage: the ? button still works */ }
{
  const [lo, hi] = range(), first = song.tracks[0] && song.tracks[0].notes[0];
  if (first) scrollY = Math.max(0, (hi - first.pitch) * ROW - H / 2);
  draw();
}
fetch("/api/state").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.version) $("verstamp").textContent = "JR!TER " + j.version; }).catch(() => {});
if (songId) fetch(API + "/songs/" + encodeURIComponent(songId), { credentials: "include" }).then((r) => (r.ok ? r.json() : null)).then((j) => { const n = document.querySelector("#morebox .name"); if (j && j.song && n) { n.textContent = j.song.title; n.dataset.tip = "DAW: " + j.song.title; } }).catch(() => {});
if (songId && !together) openAsked();
const src = new URLSearchParams(location.search).get("src");
if (src) {
  fetch(src, { credentials: "include" })
    .then((r) => { if (!r.ok) throw new Error("Could not fetch that MIDI file."); return r.arrayBuffer(); })
    .then((b) => openBytes(/\.json$/i.test(src.split("?")[0]) ? "song.json" : "song.mid", new Uint8Array(b)))
    .catch((err) => toast(err.message));
}
