// scriptops.js: the rules of the script view, with no screen in them. scriptview.js (daw.html) and
// the app's Script.svelte (#/daw?v=script) both use these.
import { parseScript, ScriptError, run } from "./script.js";
import { allNotes } from "./pattern.js";

/** The sliders a script declares, or the mistake in it. */
export function paramsOf(code) {
  try { return { params: parseScript(code).params, error: "" }; }
  catch (e) { return { params: [], error: e instanceof ScriptError ? e.message : String(e.message || e) }; }
}

/** Run a script on track `sel`. { ok: true, notes } (nothing is changed) or { ok: false, message }. */
export function runOnTrack(song, sel, script) {
  const t = song.tracks[sel];
  if (!t) return { ok: false, message: "There is no track to run it on." };
  try {
    const notes = run(script.code, t.notes, { values: script.values, tracks: Object.fromEntries(song.tracks.map((x) => [x.name, allNotes(x, song)])) });
    return { ok: true, notes };
  } catch (e) { return { ok: false, message: e.message }; }
}

/** A new empty script at the end. Returns its index. */
export function newScript(list) {
  list.push({ name: "Script " + (list.length + 1), values: {}, code: "# What it does\neach note:\n  pitch += 0\n" });
  return list.length - 1;
}
/** A copy of script i right after it. Returns the copy's index. */
export function copyScript(list, i) {
  const s = list[i];
  list.splice(i + 1, 0, { name: s.name + " copy", code: s.code, values: { ...s.values } });
  return i + 1;
}
