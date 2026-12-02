/* The sidebar's own arrangement: the folders you made, what is in them, and how often you
 * open things.
 *
 * FOLDERS are saved with the account (settings.rail), so they are the same on every device.
 * The whole thing is one small piece of JSON that explains itself:
 *
 *   { "v": 1, "tree": [
 *       { "folder": "f3k9", "name": "Live set", "pin": true, "items": [
 *           { "kind": "album", "id": 4 },
 *           { "folder": "a81x", "name": "Encores", "items": [ { "kind": "song", "id": 12 } ] } ] },
 *       { "kind": "playlist", "id": 2 } ] }
 *
 *   A thing is { kind: song | album | playlist | render, id }. A folder is { folder: its id,
 *   name, pin?: true to sit at the top, items: [things and folders] }. A thing is in at most
 *   one folder; whatever is in none is listed loose, by how often you open it. The top level
 *   is just the order your folders come in.
 *
 * VISITS are per browser (localStorage): which song, album or playlist page you opened, how
 * many times and when last. "Last visited" and "Most visited" read them. Never sent anywhere.
 *
 * Which folders are open is per browser too: opening one is not worth a save.
 */
import { app, saveSettings } from "./app.svelte";
import { toast } from "./toast.svelte";
import { store } from "./util";
import type { PinKind } from "./pins.svelte";

export interface Thing { kind: PinKind; id: number }
export interface Folder { folder: string; name: string; pin?: boolean; items: Node[] }
export type Node = Thing | Folder;
export interface Rail { v: 1; tree: Node[] }

export const isFolder = (n: Node): n is Folder => "folder" in n;
export const keyOf = (n: Node) => (isFolder(n) ? "folder:" + n.folder : n.kind + ":" + n.id);

// ── folders ─────────────────────────────────────────────────────────────────────────────

export const rail = (): Rail => {
  const r = (app.settings as { rail?: Rail }).rail;
  return r && Array.isArray(r.tree) ? r : { v: 1, tree: [] };
};

const clone = (): Rail => JSON.parse(JSON.stringify(rail()));

async function save(next: Rail, undo?: Rail, says?: string) {
  (app.settings as { rail?: Rail }).rail = next;          // at once; the save follows
  if (says) toast(says, "", undo ? { label: "Undo", run: () => save(undo) } : undefined);
  try { await saveSettings({ rail: next } as never); } catch { toast("Couldn't save the sidebar."); }
}

/** Every folder, depth first, with its depth and the path of names to it (for menus). */
export function folders(): { f: Folder; depth: number; path: string }[] {
  const out: { f: Folder; depth: number; path: string }[] = [];
  const walk = (list: Node[], depth: number, path: string) => {
    for (const n of list) if (isFolder(n)) {
      const p = path ? path + " / " + n.name : n.name;
      out.push({ f: n, depth, path: p });
      walk(n.items, depth + 1, p);
    }
  };
  walk(rail().tree, 0, "");
  return out;
}

/** The keys of every thing filed in some folder. */
export function filed(): Set<string> {
  const out = new Set<string>();
  const walk = (list: Node[]) => { for (const n of list) { if (isFolder(n)) walk(n.items); else out.add(keyOf(n)); } };
  // A thing at the top level is loose, whatever left it there.
  for (const n of rail().tree) if (isFolder(n)) walk(n.items);
  return out;
}

/** Take a node out of wherever it is in `tree`, and hand it back. */
function pluck(tree: Node[], key: string): Node | null {
  for (let i = 0; i < tree.length; i++) {
    const n = tree[i];
    if (keyOf(n) === key) { tree.splice(i, 1); return n; }
    if (isFolder(n)) { const got = pluck(n.items, key); if (got) return got; }
  }
  return null;
}
function find(tree: Node[], id: string): Folder | null {
  for (const n of tree) if (isFolder(n)) {
    if (n.folder === id) return n;
    const got = find(n.items, id);
    if (got) return got;
  }
  return null;
}
const inside = (f: Folder, key: string): boolean =>
  f.items.some((n) => keyOf(n) === key || (isFolder(n) && inside(n, key)));

/** Put a thing or a folder into a folder (null: loose, back at the top level), before the
 *  node with key `before` if given, else at the end. A folder never goes into itself. */
export function move(node: Node, into: string | null, before?: string) {
  const key = keyOf(node);
  if (into && isFolder(node) && (node.folder === into || inside(node, "folder:" + into))) return;
  const undo = clone(), next = clone();
  const taken = pluck(next.tree, key) ?? JSON.parse(JSON.stringify(node));
  // Loose things live in no list at all; a loose folder lives at the top level.
  if (!into && !isFolder(taken)) { void save(next, undo); return; }
  const list = into ? find(next.tree, into)?.items : next.tree;
  if (!list) return;
  const at = before ? list.findIndex((n) => keyOf(n) === before) : -1;
  if (at >= 0) list.splice(at, 0, taken); else list.push(taken);
  if (into) setOpen(into, true);
  void save(next, undo);
}

const newId = () => Math.random().toString(36).slice(2, 8);

export function addFolder(name: string, into: string | null = null, first?: Node) {
  const f: Folder = { folder: newId(), name: name.slice(0, 80), items: [] };
  const undo = clone(), next = clone();
  if (first) { const got = pluck(next.tree, keyOf(first)); f.items.push(got ?? first); }
  const list = into ? find(next.tree, into)?.items : next.tree;
  (list ?? next.tree).push(f);
  setOpen(f.folder, true);
  if (into) setOpen(into, true);
  void save(next, undo);
  return f;
}

export function renameFolder(id: string, name: string) {
  const undo = clone(), next = clone();
  const f = find(next.tree, id);
  if (!f || !name.trim()) return;
  f.name = name.trim().slice(0, 80);
  void save(next, undo);
}

export function pinFolder(id: string) {
  const undo = clone(), next = clone();
  const f = find(next.tree, id);
  if (!f) return;
  if (f.pin) delete f.pin; else f.pin = true;
  void save(next, undo);
}

/** A folder goes; what was in it moves up to where the folder was. Undo puts it all back. */
export function removeFolder(id: string) {
  const undo = clone(), next = clone();
  const walk = (list: Node[], top = false): boolean => {
    const i = list.findIndex((n) => isFolder(n) && n.folder === id);
    // At the top level its things go back to being loose (in no list); its folders stay.
    if (i >= 0) { list.splice(i, 1, ...(list[i] as Folder).items.filter((n) => !top || isFolder(n))); return true; }
    return list.some((n) => isFolder(n) && walk(n.items));
  };
  if (!walk(next.tree, true)) return;
  void save(next, undo, "Folder removed. What was in it stays in the sidebar.");
}

// ── open or shut, per browser ───────────────────────────────────────────────────────────

const OPEN_KEY = "jriter.rail.open";
let open = $state<Record<string, boolean>>(store.get(OPEN_KEY, {}) || {});
export const isOpen = (id: string) => !!open[id];
export function setOpen(id: string, on: boolean) {
  open = { ...open, [id]: on };
  store.set(OPEN_KEY, open);
}

// ── visits, per browser ─────────────────────────────────────────────────────────────────

const VISIT_KEY = "jriter.rail.visits";
type Visit = { n: number; at: number };
let visits = $state<Record<string, Visit>>(store.get(VISIT_KEY, {}) || {});
let lastKey = "";

/** One visit to a page. The same page twice in a row is one visit. */
export function visited(kind: PinKind, id: number) {
  const key = kind + ":" + id;
  if (key === lastKey) return;
  lastKey = key;
  const was = visits[key];
  visits = { ...visits, [key]: { n: (was?.n ?? 0) + 1, at: Date.now() } };
  // Kept to the 300 most opened, so the note never grows without end.
  const keys = Object.keys(visits);
  if (keys.length > 300) {
    const keep = keys.sort((a, b) => visits[b].n - visits[a].n || visits[b].at - visits[a].at).slice(0, 300);
    visits = Object.fromEntries(keep.map((k) => [k, visits[k]]));
  }
  store.set(VISIT_KEY, visits);
}
export const visitsOf = (key: string) => visits[key]?.n ?? 0;
export const lastAt = (key: string) => visits[key]?.at ?? 0;
