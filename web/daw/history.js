// history.js: undo and redo for a DAW project, as snapshots of the song's text. No page needed.
//   const h = createHistory({ limit: 50, mergeMs: 500 });
//   h.reset(text)          start over from this text (a project opened, a friend's edit came in)
//   h.record(text, now)    after an edit: the text before it becomes one Undo step. Edits less than
//                          mergeMs apart are one step (a knob drag, fast typing), so Undo is useful.
//   h.undo(current)        the text to go back to, or null; h.redo(current) the other way
//   h.canUndo, h.canRedo
//   h.steps()              { past, future }: past oldest first, future the next Redo first; each { text, at },
//                          the song before (past) or after (future) that step and when it was made
//   h.go(current, n)       n Undos (n < 0) or Redos (n > 0) at once: the History list's jump
//   h.hold(on)             while held, every edit is one step however long it takes (Chop's live
//                          preview); an edit that puts the song back as it was before takes the step away
// A new edit after an Undo drops what Redo could bring back, as everywhere else.
export function createHistory({ limit = 50, mergeMs = 500 } = {}) {
  let undo = [], redo = [], base = null, lastAt = -Infinity;
  let held = 0; // 0 not held, 1 held with no step made yet, 2 held and its step is made
  // undo and redo hold { text, at }: the snapshot, and when the edit that left it happened
  return {
    reset(text) { undo = []; redo = []; base = text; lastAt = -Infinity; held = held ? 1 : 0; },
    hold(on) { held = on ? 1 : 0; },
    record(text, now = Date.now()) {
      if (base === null) { base = text; return false; }
      if (text === base) return false;
      if (held === 2 && undo.length && undo[undo.length - 1].text === text) {
        undo.pop(); base = text; held = 1; return false; // back where the held edit started: no step
      }
      const fresh = held === 2 ? false : held === 1 ? true : !undo.length || now - lastAt >= mergeMs;
      if (held === 1) held = 2;
      if (fresh) {
        undo.push({ text: base, at: now });
        if (undo.length > limit) undo.shift();
      }
      redo = [];
      base = text; lastAt = now;
      return true;
    },
    undo(current, now = Date.now()) {
      if (!undo.length) return null;
      const e = undo.pop();
      redo.push({ text: current, at: e.at });
      base = e.text; lastAt = -Infinity;
      return base;
    },
    redo(current) {
      if (!redo.length) return null;
      const e = redo.pop();
      undo.push({ text: current, at: e.at });
      base = e.text; lastAt = -Infinity;
      return base;
    },
    steps() { return { past: undo.map((e) => ({ ...e })), future: redo.map((e) => ({ ...e })).reverse() }; },
    go(current, n) {
      let text = current, out = null;
      for (let i = 0; i < Math.abs(n); i++) {
        const next = n < 0 ? this.undo(text) : this.redo(text);
        if (next === null) break;
        text = out = next;
      }
      return out;
    },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
  };
}

// What changed between two snapshots, in a few words, for the History list ("3 notes added", "Tempo 120 → 128").
// Snapshots carry no labels, so this compares the parts a person edits, the most telling first.
export function describeChange(beforeText, afterText) {
  let a, b;
  try { a = JSON.parse(beforeText); b = JSON.parse(afterText); } catch { return "Edit"; }
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const n = (x, word) => `${x} ${word}${x === 1 ? "" : "s"}`;
  // the open pattern's notes live in the tracks, the rest in patterns (pattern.js)
  const notes = (s) => (s.tracks || []).reduce((k, t) => k + (t.notes || []).length, 0)
    + (s.patterns || []).reduce((k, p, i) => k + (i === (s.pattern || 0) ? 0 : (p.tracks || []).reduce((m, t) => m + (t.notes || []).length, 0)), 0);
  if (a.bpm !== b.bpm) return `Tempo ${a.bpm} → ${b.bpm}`;
  const ta = (a.tracks || []).length, tb = (b.tracks || []).length;
  if (ta !== tb) return tb > ta ? "Track added" : "Track deleted";
  const pa = (a.patterns || []).length, pb = (b.patterns || []).length;
  if (pa !== pb) return pb > pa ? ((b.buried || []).length < (a.buried || []).length ? "Pattern back from the bin" : "Pattern added") : "Pattern deleted";
  if ((a.pattern || 0) !== (b.pattern || 0) && same(a.patterns?.map((p) => p.name), b.patterns?.map((p) => p.name))) return "Pattern opened";
  if (!same((a.patterns || []).map((p) => [p.name, p.hue]), (b.patterns || []).map((p) => [p.name, p.hue]))) return "Pattern renamed";
  const na = notes(a), nb = notes(b);
  if (na !== nb) return nb > na ? `${n(nb - na, "note")} added` : `${n(na - nb, "note")} deleted`;
  if (!same(a.tracks?.map((t) => t.notes), b.tracks?.map((t) => t.notes)) || !same(a.patterns, b.patterns)) return "Notes changed";
  const ca = (a.clips || []).length, cb = (b.clips || []).length;
  if (ca !== cb) return cb > ca ? `${n(cb - ca, "clip")} added` : `${n(ca - cb, "clip")} deleted`;
  if (!same(a.clips, b.clips)) return "Clips moved";
  if (!same(a.buried, b.buried)) return "Bin emptied";
  if (!same(a.mixer, b.mixer) || !same(a.tracks?.map((t) => [t.volume, t.pan, t.mute, t.solo, t.fx, t.sends, t.out]), b.tracks?.map((t) => [t.volume, t.pan, t.mute, t.solo, t.fx, t.sends, t.out]))) return "Mix changed";
  if (!same(a.tracks?.map((t) => [t.instrument, t.sample, t.synth]), b.tracks?.map((t) => [t.instrument, t.sample, t.synth]))) return "Sound changed";
  if (!same(a.tracks?.map((t) => t.name), b.tracks?.map((t) => t.name))) return "Track renamed";
  if (!same(a.automation, b.automation)) return "Automation changed";
  if (!same(a.loop, b.loop)) return "Loop changed";
  if (a.bars !== b.bars) return `Length ${a.bars} → ${b.bars} bars`;
  if (a.mode !== b.mode) return b.mode === "song" ? "Play: song" : "Play: pattern";
  return "Edit";
}
