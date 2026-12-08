// projects.js: the DAW's named projects kept in the browser, with no DOM (a Storage is passed in).
// Used for guests, and as the browser's working copy of the open project for everyone.
// Layout in storage:
//   jriter-daw:list     JSON [{id, name, updated}]   (newest edit first when listed)
//   jriter-daw:p:<id>   the project's songToText plain text
//   jriter-daw:open     the id of the open project
//   jriter-daw:bin      JSON [{id, name, deleted, text}], kept 30 days, then gone
// Song projects ("jriter-daw:song:ID") are not in the list: they belong to a library song.

export const LIST = "jriter-daw:list";
export const OPEN = "jriter-daw:open";
export const BIN = "jriter-daw:bin";
const MIGRATED = "jriter-daw:migrated";
const KEEP_MS = 30 * 86400000;

export const projectKey = (id) => "jriter-daw:p:" + id;

function readJson(st, key) {
  try { const v = JSON.parse(st.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeJson(st, key, v) { st.setItem(key, JSON.stringify(v)); }

/** The projects, most recently edited first. */
export function listProjects(st) {
  return readJson(st, LIST).filter((p) => p && p.id).sort((a, b) => (b.updated || 0) - (a.updated || 0));
}

/** "Untitled", then "Untitled 2", "Untitled 3": a name not used yet in `list`. */
export function uniqueName(list, base = "Untitled") {
  const have = new Set(list.map((p) => p.name));
  if (!have.has(base)) return base;
  for (let n = 2; ; n++) if (!have.has(base + " " + n)) return base + " " + n;
}

function newId(list, now) {
  let n = now;
  while (list.some((p) => p.id === "l" + n)) n++;
  return "l" + n;
}

/** Make a project with this text (may be ""); returns its entry. Throws when storage is full. */
export function createProject(st, name, text = "", now = Date.now()) {
  const list = readJson(st, LIST);
  const entry = { id: newId(list, now), name: String(name || "").trim().slice(0, 80) || uniqueName(list), updated: now };
  st.setItem(projectKey(entry.id), text);
  list.push(entry);
  writeJson(st, LIST, list);
  return entry;
}

export function renameProject(st, id, name) {
  const list = readJson(st, LIST);
  const p = list.find((x) => x.id === id);
  const n = String(name || "").trim().slice(0, 80);
  if (!p || !n) return false;
  p.name = n;
  writeJson(st, LIST, list);
  return true;
}

/** Mark a project as just edited (the list sorts by it). */
export function touchProject(st, id, now = Date.now()) {
  const list = readJson(st, LIST);
  const p = list.find((x) => x.id === id);
  if (!p) return;
  p.updated = now;
  writeJson(st, LIST, list);
}

export function duplicateProject(st, id, now = Date.now()) {
  const p = readJson(st, LIST).find((x) => x.id === id);
  if (!p) return null;
  return createProject(st, uniqueName(readJson(st, LIST), p.name + " copy"), st.getItem(projectKey(id)) || "", now);
}

/** Move a project to the bin. Returns false when there is no such project. */
export function deleteProject(st, id, now = Date.now()) {
  const list = readJson(st, LIST);
  const p = list.find((x) => x.id === id);
  if (!p) return false;
  const bin = binList(st, now);
  bin.push({ id: p.id, name: p.name, deleted: now, text: st.getItem(projectKey(id)) || "" });
  writeJson(st, BIN, bin);
  writeJson(st, LIST, list.filter((x) => x.id !== id));
  st.removeItem(projectKey(id));
  if (st.getItem(OPEN) === id) st.removeItem(OPEN);
  return true;
}

/** The bin, newest first, without what is older than 30 days. */
export function binList(st, now = Date.now()) {
  return readJson(st, BIN).filter((b) => b && b.id && now - (b.deleted || 0) < KEEP_MS);
}

/** Bring a deleted project back (under a fresh id if its own is taken). Returns the entry or null. */
export function restoreProject(st, id, now = Date.now()) {
  const bin = binList(st, now);
  const b = bin.find((x) => x.id === id);
  if (!b) return null;
  const list = readJson(st, LIST);
  const name = list.some((p) => p.name === b.name) ? uniqueName(list, b.name) : b.name;
  const entry = list.some((p) => p.id === b.id) ? createProject(st, name, b.text, now)
    : (st.setItem(projectKey(b.id), b.text), list.push({ id: b.id, name, updated: now }), writeJson(st, LIST, list), { id: b.id, name, updated: now });
  writeJson(st, BIN, bin.filter((x) => x.id !== id));
  return entry;
}

/** Forget a deleted project for good. */
export function forgetDeleted(st, id) { writeJson(st, BIN, binList(st).filter((x) => x.id !== id)); }

export const openId = (st) => { try { return st.getItem(OPEN) || null; } catch { return null; } };
export const setOpen = (st, id) => { try { st.setItem(OPEN, id); } catch { /* storage off */ } };

function stamp(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Take the old loose slot ("jriter-daw") and the kept copies ("jriter-daw:kept:<ms>") into the list, once.
 *  An old key is removed only after its project is saved. Returns how many projects came in. */
export function migrate(st, now = Date.now()) {
  if (st.getItem(MIGRATED)) return 0;
  let came = 0, loose = null;
  const take = (key, name, when) => {
    const text = st.getItem(key);
    if (!text) { st.removeItem(key); return; }
    try {
      const e = createProject(st, name, text, when);
      st.removeItem(key);
      came++;
      return e;
    } catch { /* full: leave the old key where it is */ }
  };
  const keys = [];
  for (let i = 0; i < st.length; i++) keys.push(st.key(i));
  const kept = keys.filter((k) => /^jriter-daw:kept:\d+$/.test(k)).sort();
  if (keys.includes("jriter-daw")) loose = take("jriter-daw", "Project", now);
  kept.forEach((k, i) => { const ms = Number(k.split(":")[2]); take(k, "Kept " + stamp(ms), Math.min(ms, now - 1 - i)); });
  if (loose && !openId(st)) setOpen(st, loose.id);
  st.setItem(MIGRATED, "1");
  return came;
}
