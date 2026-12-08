// project.js: where a DAW project is kept in the browser, with no DOM.
// The app's #/daw keeps it under the same key the classic daw.html did, so old projects still open.
// A library song's project is "jriter-daw:song:ID"; the loose one is "jriter-daw".
// The stored value is the song's plain text (songToText in midi.js), which explains itself.
import { songToText, textToSong } from "./midi.js";
import { DEFAULT_PROGRESSION } from "./chords.js";
import { defaultScripts } from "./script.js";

export const keyFor = (songId) => (songId ? "jriter-daw:song:" + songId : "jriter-daw");

// A new project is empty: one silent piano track to draw on, nothing playing.
export function defaultSong() {
  const notes = [];
  return { bpm: 120, bars: 4, swing: 0, pattern: 0, mode: "pattern", clips: [], automation: [], patterns: [{ name: "Pattern 1", tracks: [] }], chords: JSON.parse(JSON.stringify(DEFAULT_PROGRESSION)), scripts: defaultScripts(),
    tracks: [{ name: "Piano", instrument: "piano", key: 60, volume: 0.8, mute: false, solo: false, notes }] };
}

// Keep a copy of a project before it is replaced (DAW New), under "jriter-daw:kept:<ms>".
// The DAW projects list will take these in like any other jriter-daw key. Returns the key, or null when storage is full or off.
export function keepProject(storage, song, now = Date.now()) { const key = "jriter-daw:kept:" + now; return saveProject(storage, key, song) ? key : null; }

// The saved project under `key`, or null when there is none or it can't be read.
export function loadProject(storage, key) {
  try { const t = storage.getItem(key); return t ? textToSong(t) : null; } catch { return null; }
}

// Keep it; false when storage is full or off (the file buttons still work then).
export function saveProject(storage, key, song) {
  try { storage.setItem(key, songToText(song)); return true; } catch { return false; }
}
