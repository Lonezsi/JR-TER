// history.js: undo and redo for a DAW project, as snapshots of the song's text. No page needed.
//   const h = createHistory({ limit: 50, mergeMs: 500 });
//   h.reset(text)          start over from this text (a project opened, a friend's edit came in)
//   h.record(text, now)    after an edit: the text before it becomes one Undo step. Edits less than
//                          mergeMs apart are one step (a knob drag, fast typing), so Undo is useful.
//   h.undo(current)        the text to go back to, or null; h.redo(current) the other way
//   h.canUndo, h.canRedo
// A new edit after an Undo drops what Redo could bring back, as everywhere else.
export function createHistory({ limit = 50, mergeMs = 500 } = {}) {
  let undo = [], redo = [], base = null, lastAt = -Infinity;
  return {
    reset(text) { undo = []; redo = []; base = text; lastAt = -Infinity; },
    record(text, now = Date.now()) {
      if (base === null) { base = text; return false; }
      if (text === base) return false;
      if (!undo.length || now - lastAt >= mergeMs) {
        undo.push(base);
        if (undo.length > limit) undo.shift();
      }
      redo = [];
      base = text; lastAt = now;
      return true;
    },
    undo(current) {
      if (!undo.length) return null;
      redo.push(current);
      base = undo.pop(); lastAt = -Infinity;
      return base;
    },
    redo(current) {
      if (!redo.length) return null;
      undo.push(current);
      base = redo.pop(); lastAt = -Infinity;
      return base;
    },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
  };
}
