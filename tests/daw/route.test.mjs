// The DAW is moving into the app as #/daw (task: DAW in Svelte). These hold the wiring:
// the route, the screen, Space, and that it plays through the one engine daw.html uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = join(fileURLToPath(import.meta.url), "..", "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("router: #/daw and #/daw/ID, ids only", () => {
  const r = read("ui/src/lib/router.svelte.ts");
  assert.match(r, /"daw"/);
  assert.match(r, /head === "daw"/);
  assert.match(r, /id\(a\) && !b \? route\("daw", \{ id: a \}\)/);
  assert.match(r, /daw: \(id\?: number \| string\) =>/);
});

test("shell: the screen is mapped and Space plays the DAW there", () => {
  const s = read("ui/src/shell/Shell.svelte");
  assert.match(s, /import Daw from "..\/views\/daw\/Daw.svelte"/);
  assert.match(s, /daw: Daw/);
  assert.match(s, /route\.view === "daw"\) emit\("daw:toggle"\)/);
});

test("one engine: #/daw and daw.html both play through transport.js and keep the project with project.js", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/transport.js"/);
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/project.js"/);
  const d = read("web/daw/daw.js");
  assert.match(d, /from "\.\/transport\.js"/);
  assert.match(d, /from "\.\/project\.js"/);
  assert.ok(!/function tick\(\)/.test(d), "the clock lives only in transport.js");
});

test("the views keep daw.html's order and names", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  const ours = [...p.matchAll(/value: "(\w+)", label: "([^"]+)"/g)].map((m) => m[1] + ":" + m[2]);
  const d = read("web/daw/daw.js");
  const order = /const VIEWS = \[([^\]]+)\]/.exec(d)[1].match(/\w+/g);
  const labels = Object.fromEntries([...d.matchAll(/(\w+): \["[\w-]+", "([^"]+)"\]/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(ours, order.map((v) => v + ":" + labels[v]));
});

test("the Mixer is in #/daw: the app's own FxChain on fxops.js, on the one project", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Mixer from "\.\/Mixer\.svelte"/);
  assert.match(d, /view === "mixer"\}\s*<Mixer \{project\} \/>/);
  const m = read("ui/src/views/daw/Mixer.svelte");
  assert.match(m, /import FxChain from "\$lib\/fx\/FxChain\.svelte"/);
  assert.match(m, /import \{ chainData, chainOps \} from "..\/..\/..\/..\/web\/daw\/fxops\.js"/);
  assert.match(m, /from "..\/..\/..\/..\/web\/daw\/mixer\.js"/);
  assert.match(m, /project\.levels/, "meters come from the project's levels");
  assert.match(m, /project\.change\(/, "edits go through the project (saved, synced to the sound)");
  assert.ok(!/innerHTML/.test(m), "no string-built DOM");
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /this\.levels = this\.tp\.mix \? this\.tp\.mix\.levels\(\) : null/);
});

test("the Mixer keeps mixerview.js's routing rule: never itself, never a track, never a loop", () => {
  const m = read("ui/src/views/daw/Mixer.svelte");
  const v = read("web/daw/mixerview.js");
  const rule = (s) => /function canFeed\([^)]*\)[^{]*\{([\s\S]*?)\n  \}/.exec(s)[1].replace(/\s+/g, " ").trim();
  assert.equal(rule(m), rule(v));
});

test("the Layout lives in #/daw: Layout.svelte on playlist.js, shown for the song view", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Layout from "\.\/Layout\.svelte"/);
  assert.match(d, /view === "song"[\s\S]*<Layout \{project\}/);
  const l = read("ui/src/views/daw/Layout.svelte");
  for (const f of ["addClip", "moveClip", "resizeClip", "trimClipStart", "removeClip", "setLoop", "moveLoop", "cleanLoop"]) assert.ok(l.includes(f + "("), f);
  assert.match(l, /project\.head/, "the playhead follows the project");
  assert.match(l, /project\.removing\("Clip deleted\."/, "a deleted clip comes back with Undo");
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /this\.head = this\.tp\.songBeat\(\)/);
});

const TYPED = ["Layout.svelte", "DawRail.svelte", "Daw.svelte", "Sampler.svelte", "SoundBrowser.svelte", "Instrument.svelte", "Rack.svelte", "Chords.svelte", "Script.svelte", "project.svelte.ts"];
test("every name the Layout, the Browser and the project take from web/daw is exported by the .js and typed in its .d.ts", () => {
  const l = TYPED.map((f) => read("ui/src/views/daw/" + f)).join("\n");
  const imports = [...l.matchAll(/import \{([^}]+)\} from "\.\.\/\.\.\/\.\.\/\.\.\/web\/daw\/(\w+)\.js"/g)];
  assert.ok(imports.length >= 4);
  for (const [, names, mod] of imports) {
    const js = read(`web/daw/${mod}.js`), dts = read(`web/daw/${mod}.d.ts`);
    for (const raw of names.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (raw.startsWith("type ")) { assert.ok(dts.includes(`interface ${raw.slice(5)} `), `${mod}.d.ts has ${raw}`); continue; }
      const n = raw.split(" as ")[0].trim();
      const exported = (text) => text.includes(`export const ${n} `) || text.includes(`export const ${n}:`) || text.includes(`export function ${n}(`) || text.includes(`export async function ${n}(`) || text.includes(`export function ${n}<`);
      assert.ok(exported(js), `${mod}.js exports ${n}`);
      assert.ok(exported(dts), `${mod}.d.ts types ${n}`);
    }
  }
});

test("the Roll is in #/daw: the app's own controls on rolledit.js, edits through the project", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Roll from "\.\/Roll\.svelte"/);
  assert.match(d, /view === "roll"\}\s*<Roll \{project\} \/>/);
  const r = read("ui/src/views/daw/Roll.svelte");
  for (const m of ["rolledit.js", "rollops.js", "snap.js", "gestures.js"]) assert.ok(r.includes(`web/daw/${m}`), "uses " + m);
  assert.match(r, /project\.change\(/, "edits go through the project (saved, synced to the sound)");
  assert.match(r, /project\.undoToast\(/);
  assert.ok(!/innerHTML/.test(r), "no string-built DOM");
  assert.ok(!/<select/.test(r), "the app's Dropdown, not a native select");
  const e = read("web/daw/rolledit.js");
  assert.ok(!/document\.|getElementById|innerHTML/.test(e), "rolledit.js has no screen in it");
});

test("the Roll keeps daw.html's highlight and snap storage keys", () => {
  const r = read("ui/src/views/daw/Roll.svelte");
  assert.ok(r.includes('"jriter-daw-highlight"'));
  assert.ok(read("web/daw/daw.js").includes('"jriter-daw-highlight"'));
  assert.match(r, /saveSnap\(localStorage, \{ roll:/);
});

test("the Browser lives in #/daw: sounds and the sampler instrument, on the one project", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Sampler from "\.\/Sampler\.svelte"/);
  assert.match(d, /view === "sampler"\}\s*<Sampler \{project\}/);
  const s = read("ui/src/views/daw/Sampler.svelte");
  assert.match(s, /<SoundBrowser \{project\} \/>/);
  assert.match(s, /<Instrument \{project\}/);
  const b = read("ui/src/views/daw/SoundBrowser.svelte");
  for (const f of ["mySamples", "soundsOf", "waitingRenders", "uploadSamples", "changeSample", "removeSample", "restoreSample", "soundTree"]) assert.ok(b.includes(f + "("), f);
  assert.match(b, /jriter-daw-open/, "open folders are kept under daw.html's key");
  assert.match(b, /toast\(`Deleted \$\{x\.name\}\.`, "", \{ label: "Undo"/, "a deleted sound comes back with Undo");
  const i = read("ui/src/views/daw/Instrument.svelte");
  for (const f of ["chop", "addSlice", "removeSliceNear", "guessBpm"]) assert.ok(i.includes(f + "("), f);
  assert.match(i, /project\.change\(/, "edits go through the project (saved, synced to the sound)");
  assert.match(i, /project\.paintWith = /, "Place on the Layout hands the sound to the Layout");
  assert.match(read("ui/src/views/daw/Layout.svelte"), /project\.takePaint\(\)/);
  for (const f of ["Sampler", "SoundBrowser", "Instrument"]) assert.ok(!/innerHTML/.test(read(`ui/src/views/daw/${f}.svelte`)), f + ": no string-built DOM");
  const p = read("ui/src/views/daw/project.svelte.ts");
  for (const f of ["hear(", "audition(", "addSampler(", "resample(", "midiToPattern("]) assert.ok(p.includes(f), f);
});

test("daw.html and the app share samplerops.js for turning a sound into an instrument", () => {
  const d = read("web/daw/daw.js");
  assert.match(d, /from "\.\/samplerops\.js"/);
  assert.ok(!/const sampleOf = /.test(d) && !/const samplerTrack = /.test(d), "one copy, in samplerops.js");
  assert.match(read("ui/src/views/daw/project.svelte.ts"), /addSamplerTo\(/);
});

test("the Drumroll lives in #/daw: Rack.svelte on rackops.js, shared with daw.html's rackview.js", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Rack from "\.\/Rack\.svelte"/);
  assert.match(d, /view === "rack"\}\s*<Rack \{project\}/);
  const r = read("ui/src/views/daw/Rack.svelte");
  assert.match(r, /web\/daw\/rackops\.js/);
  for (const f of ["usePattern", "addPattern", "removePattern", "cloneTrack", "rotateSteps"]) assert.ok(r.includes(f + "("), f);
  assert.match(r, /project\.removing\("Pattern deleted\."/, "a deleted pattern comes back with Undo");
  assert.match(r, /project\.removing\("Steps cleared\."/, "cleared steps come back with Undo");
  assert.ok(!/innerHTML/.test(r), "no string-built DOM");
  for (const f of ["web/daw/rackview.js", "web/daw/daw.js"]) assert.match(read(f), /from "\.\/rackops\.js"/, f);
  assert.ok(!/const noteName = /.test(read("web/daw/rackview.js")), "one copy of noteName");
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /this\.step = rackStep\(/);
  assert.ok(!/still in the classic DAW/.test(p), "the Drumroll and Roll are here now");
});

test("Chords and Script live in #/daw: Svelte views on chordops.js and scriptops.js, shared with daw.html", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Chords from "\.\/Chords\.svelte"/);
  assert.match(d, /import Script from "\.\/Script\.svelte"/);
  assert.match(d, /view === "chords"\}\s*<Chords \{project\} \/>/);
  assert.match(d, /view === "script"\}\s*<Script \{project\} \/>/);
  const c = read("ui/src/views/daw/Chords.svelte");
  for (const m of ["chordops.js", "chords.js"]) assert.ok(c.includes("web/daw/" + m), "uses " + m);
  assert.match(c, /project\.change\(/);
  assert.match(c, /project\.chordsToMidi\(/);
  assert.match(c, /project\.removing\("Chord deleted\."/, "a deleted chord comes back with Undo");
  const s = read("ui/src/views/daw/Script.svelte");
  assert.ok(s.includes("web/daw/scriptops.js"));
  assert.match(s, /project\.runScript\(/);
  assert.match(s, /project\.removing\("Script deleted\."/, "a deleted script comes back with Undo");
  for (const [n, x] of [["Chords", c], ["Script", s]]) { assert.ok(!/innerHTML/.test(x), n + ": no string-built DOM"); assert.ok(!/<select/.test(x), n + ": the app's Dropdown"); }
  assert.match(read("web/daw/chordview.js"), /from "\.\/chordops\.js"/);
  assert.match(read("web/daw/scriptview.js"), /from "\.\/scriptops\.js"/);
  assert.match(read("web/daw/daw.js"), /from "\.\/chordops\.js"/);
  assert.match(read("web/daw/daw.js"), /from "\.\/scriptops\.js"/);
  assert.ok(!/const ALT_TOKENS/.test(read("web/daw/chordview.js")), "one copy of the symbol rules");
  const p = read("ui/src/views/daw/project.svelte.ts");
  for (const f of ["sound(", "hearNotes(", "chordsToMidi(", "runScript("]) assert.ok(p.includes(f), f);
});

test("8/9: the DAW's sounds, bounces and friends are in the app's sidebar while #/daw is open", () => {
  const s = read("ui/src/shell/Sidebar.svelte");
  assert.match(s, /import DawRail from "..\/views\/daw\/DawRail.svelte"/);
  assert.match(s, /route\.view === "daw" && dawNow\.project/);
  assert.match(s, /<DawRail project=\{dawNow\.project\} \/>/);
  const r = read("ui/src/views/daw/DawRail.svelte");
  assert.match(r, /<SoundBrowser \{project\} \/>/, "the same SoundBrowser the Browser view shows");
  assert.match(r, /project\.fromSong\(\)/);
  assert.match(r, /project\.openVersion\(/);
  assert.match(r, /project\.people/);
  assert.match(r, /has_daw/);
  assert.ok(!/innerHTML/.test(r), "no string-built DOM");
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /dawNow\.project = project/);
});

test("8/9: every way into the DAW from the app opens #/daw", () => {
  for (const f of ["ui/src/shell/Sidebar.svelte", "ui/src/shell/Shell.svelte", "ui/src/views/Song.svelte", "ui/src/views/song/renders.ts"]) {
    const t = read(f);
    assert.ok(!t.includes("/daw.html"), f + " still opens daw.html");
    assert.match(t, /href\.daw\(/, f);
  }
  assert.ok(!read("ui/src/shell/Shell.svelte").includes("go.daw-next"), "one palette entry for the DAW");
});

test("8/9: undo and redo, files and bounce in #/daw, bounce code shared with daw.html", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  for (const f of ["undo()", "redo()", "openFile(", "saveMid()", "saveJson()", "bounce()", "fromSong()", "openVersion(", "startTogether("]) assert.ok(p.includes(f), f);
  assert.match(p, /this\.history\.record\(this\.snap\(\)/, "every change is an undo step");
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/bouncer\.js"/);
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/history\.js"/);
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /project\.undo\(\)/);
  assert.match(d, /project\.redo\(\)/);
  assert.match(d, /project\.bounce\(\)/);
  assert.match(d, /accept="\.mid,\.midi,\.json,\.txt"/);
  const js = read("web/daw/daw.js");
  assert.match(js, /from "\.\/bouncer\.js"/);
  assert.ok(!js.includes("new OfflineAudioContext(2, Math.ceil(secs * 44100)"), "one copy of the bounce render, in bouncer.js");
});
