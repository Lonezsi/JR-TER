// DAW projects in the browser: the list, rename, duplicate, delete to the bin, and the move-in of old keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import * as P from "../../web/daw/projects.js";

const root = join(fileURLToPath(import.meta.url), "..", "..", "..");
const store = () => {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) };
};

test("create, list (newest edit first), rename, touch", () => {
  const st = store();
  const a = P.createProject(st, "", "A", 100), b = P.createProject(st, "Beat", "B", 200);
  assert.equal(a.name, "Untitled");
  assert.deepEqual(P.listProjects(st).map((p) => p.name), ["Beat", "Untitled"]);
  P.touchProject(st, a.id, 300);
  assert.equal(P.listProjects(st)[0].id, a.id);
  assert.ok(P.renameProject(st, b.id, "  Bass  "));
  assert.ok(!P.renameProject(st, b.id, "   "));
  assert.equal(P.listProjects(st).find((p) => p.id === b.id).name, "Bass");
  assert.equal(st.getItem(P.projectKey(b.id)), "B");
});

test("unique names and ids", () => {
  const st = store();
  const a = P.createProject(st, "", "", 5), b = P.createProject(st, "", "", 5);
  assert.notEqual(a.id, b.id);
  assert.deepEqual([a.name, b.name], ["Untitled", "Untitled 2"]);
});

test("duplicate keeps the text under a new name", () => {
  const st = store();
  const a = P.createProject(st, "Song", "TEXT", 1);
  const d = P.duplicateProject(st, a.id, 2);
  assert.equal(d.name, "Song copy");
  assert.equal(st.getItem(P.projectKey(d.id)), "TEXT");
  assert.equal(P.duplicateProject(st, "nope"), null);
});

test("delete goes to the bin and can come back; the bin forgets after 30 days", () => {
  const st = store();
  const a = P.createProject(st, "Song", "TEXT", 1000);
  P.setOpen(st, a.id);
  assert.ok(P.deleteProject(st, a.id, 2000));
  assert.equal(P.listProjects(st).length, 0);
  assert.equal(st.getItem(P.projectKey(a.id)), null);
  assert.equal(P.openId(st), null);
  assert.equal(P.binList(st, 3000).length, 1);
  const back = P.restoreProject(st, a.id, 4000);
  assert.equal(back.name, "Song");
  assert.equal(st.getItem(P.projectKey(a.id)), "TEXT");
  assert.equal(P.binList(st, 5000).length, 0);
  P.deleteProject(st, a.id, 6000);
  assert.equal(P.binList(st, 6000 + 31 * 86400000).length, 0);
  assert.equal(P.restoreProject(st, a.id, 6000 + 31 * 86400000), null);
});

test("migrate: the loose key and kept copies become projects, once; song keys stay", () => {
  const st = store();
  st.setItem("jriter-daw", "LOOSE");
  st.setItem("jriter-daw:kept:1700000000000", "KEPT");
  st.setItem("jriter-daw:song:7", "SONG");
  assert.equal(P.migrate(st, 1800000000000), 2);
  const names = P.listProjects(st).map((p) => p.name);
  assert.ok(names.includes("Project") && names.some((n) => n.startsWith("Kept ")));
  assert.equal(st.getItem("jriter-daw"), null);
  assert.equal(st.getItem("jriter-daw:kept:1700000000000"), null);
  assert.equal(st.getItem("jriter-daw:song:7"), "SONG");
  const open = P.listProjects(st).find((p) => p.name === "Project");
  assert.equal(P.openId(st), open.id);
  assert.equal(st.getItem(P.projectKey(open.id)), "LOOSE");
  assert.equal(P.migrate(st), 0, "only once");
  assert.equal(P.listProjects(st).length, 2);
});

test("migrate leaves the old key when storage is full", () => {
  const st = store();
  st.setItem("jriter-daw", "LOOSE");
  const real = st.setItem;
  st.setItem = (k, v) => { if (k.startsWith("jriter-daw:p:")) throw new Error("full"); real(k, v); };
  assert.equal(P.migrate(st), 0);
  assert.equal(st.getItem("jriter-daw"), "LOOSE");
});

test("typed beside its module", () => {
  const d = readFileSync(join(root, "web/daw/projects.d.ts"), "utf8");
  for (const n of ["listProjects", "createProject", "renameProject", "duplicateProject", "deleteProject", "restoreProject", "migrate", "projectKey"]) assert.ok(d.includes("function " + n), n);
});
