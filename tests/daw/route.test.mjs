// The DAW lives in the app as #/daw (task: DAW in Svelte, finished in 9/9: daw.html is gone).
// These hold the wiring: the route, the friends' door, the screen, Space, and that it plays
// through the one engine in web/daw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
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

test("router: a friend's door is #/shared/SHARE/daw/ID, both ids only", () => {
  const r = read("ui/src/lib/router.svelte.ts");
  assert.ok(r.includes('if (head === "shared" && a && b === "daw" && c) return id(a) && id(c) ? route("daw", { id: c, share: a }) : missing();'));
  assert.ok(r.indexOf('b === "daw"') < r.indexOf('if (head === "shared" && a) return'), "before the share page's own line");
  assert.match(r, /guestDaw: \(share: number \| string, song: number \| string\) => `#\/shared\/\$\{share\}\/daw\/\$\{song\}`/);
});

test("9/9: the classic DAW page is gone, and nothing in the app opens it", () => {
  for (const f of ["web/daw.html", "web/daw/daw.js", "web/daw/daw.css"]) assert.ok(!existsSync(join(root, f)), f + " is still there");
  const walk = (d) => readdirSync(join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + "/" + e.name) : [d + "/" + e.name]));
  for (const f of walk("ui/src")) assert.ok(!read(f).includes("/daw.html"), f + " still names /daw.html");
});

test("the build no longer makes /fx.js and /look.css for the classic page", () => {
  for (const f of ["ui/src/fx-mount.svelte.ts", "ui/src/styles/look.css"]) assert.ok(!existsSync(join(root, f)), f + " is still there");
  for (const f of ["ui/vite.config.ts", "tools/dev.py"]) {
    const s = read(f);
    for (const gone of ["fx.js", "look.css", "fx-mount", "fxStyles"]) assert.ok(!s.includes(gone), f + " still has " + gone);
  }
  assert.match(read("tools/ship_ui.mjs"), /"web\/fx\.js", "web\/look\.css"/, "ship_ui takes them off live");
});

test("9/9: friends work in #/daw through their share", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /constructor\(songId\?: string, share\?: string\)/);
  assert.match(p, /createTransport\(\{[\s\S]*?shareId: this\.share,/, "sounds come through the share");
  assert.match(p, /startTogether\(\{[\s\S]*?shareId: this\.share,/, "the project is the owner's, through the share");
  assert.match(p, /fetchSongParts\(apiPrefix\(this\.share\)/);
  assert.match(p, /keepBounce\(\{[^}]*api: apiPrefix\(this\.share\)/);
  assert.match(p, /isBlank: \(\) =>/, "a friend's first visit takes the owner's project as it is");
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /new DawProject\(untrack\(\(\) => params\.id\), untrack\(\(\) => params\.share\)\)/);
  assert.match(d, /href\.guestDaw\(share, songId\)/, "a view change keeps the friend's door");
  const r = read("ui/src/views/daw/DawRail.svelte");
  assert.match(r, /href\.guestDaw\(f\.id, songId\)/, "the friend chip copies the #/daw door");
  const b = read("ui/src/views/daw/SoundBrowser.svelte");
  assert.match(b, /soundsOf\(id, apiPrefix\(share\)\)/);
  assert.match(b, /You are in a friend's song/);
});

test("shell: the screen is mapped and Space plays the DAW there", () => {
  const s = read("ui/src/shell/Shell.svelte");
  assert.match(s, /import Daw from "..\/views\/daw\/Daw.svelte"/);
  assert.match(s, /daw: Daw/);
  assert.match(s, /route\.view === "daw"\) emit\("daw:toggle"\)/);
});

test("one engine: #/daw plays through transport.js and keeps the project with project.js", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/transport.js"/);
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/project.js"/);
});

test("the views keep their order and names (old ?view= links and saved views use them)", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  const ours = [...p.matchAll(/value: "(\w+)", label: "([^"]+)"/g)].map((m) => m[1] + ":" + m[2]);
  assert.deepEqual(ours, ["roll:Roll", "song:Layout", "mixer:Mixer", "render:Render"]);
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

test("the Mixer's routing rule is mixer.js's canRoute: any strip into any other, never a loop", () => {
  const m = read("ui/src/views/daw/Mixer.svelte");
  assert.match(m, /const canFeed = \(song: Song, from: string, to: string\) => canRoute\(song as never, from, to\);/);
  assert.match(m, /\.\.\.song\.tracks\.map\(\(t, i\) => \(\{ value: "t" \+ i/, "tracks are offered as outputs");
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

const TYPED = ["Layout.svelte", "AutoLanes.svelte", "DawRail.svelte", "Daw.svelte", "Render.svelte", "SoundDialogs.svelte", "SoundBrowser.svelte", "Instrument.svelte", "Rack.svelte", "Chords.svelte", "Script.svelte", "KeyPlay.svelte", "project.svelte.ts"];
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
  assert.match(d, /view === "roll"\}\s*<Roll \{project\}/);
  const r = read("ui/src/views/daw/Roll.svelte");
  for (const m of ["rolledit.js", "rollops.js", "snap.js", "gestures.js"]) assert.ok(r.includes(`web/daw/${m}`), "uses " + m);
  assert.match(r, /project\.change\(/, "edits go through the project (saved, synced to the sound)");
  assert.match(r, /project\.undoToast\(/);
  assert.ok(!/innerHTML/.test(r), "no string-built DOM");
  assert.ok(!/<select/.test(r), "the app's Dropdown, not a native select");
  const e = read("web/daw/rolledit.js");
  assert.ok(!/document\.|getElementById|innerHTML/.test(e), "rolledit.js has no screen in it");
});

test("the Roll keeps the highlight and snap storage keys people's settings are under", () => {
  const r = read("ui/src/views/daw/Roll.svelte");
  assert.ok(r.includes('"jriter-daw-highlight"'));
  assert.match(r, /saveSnap\(localStorage, \{ roll:/);
});

test("the sounds are in the sidebar and the instrument in a dialog, on the one project", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Render from "\.\/Render\.svelte"/);
  assert.match(d, /view === "render"\}\s*<Render \{project\}/);
  assert.ok(!d.includes("Sampler.svelte"), "the Browser tab is gone");
  const w0 = read("ui/src/views/daw/InstrumentWindow.svelte");
  assert.match(w0, /<Instrument \{project\}/);
  assert.match(w0, /<Jsynth \{project\}/);
  assert.ok(!read("ui/src/views/daw/Roll.svelte").includes('data-daw="openinstrument"'), "no bolt button: the instrument chip opens the instrument");
  assert.match(read("ui/src/views/daw/SoundPicker.svelte"), /project\.openInstrument\(track\)/);
  const b = read("ui/src/views/daw/SoundBrowser.svelte");
  for (const f of ["mySamples", "soundsOf", "waitingRenders", "uploadSamples", "changeSample", "removeSample", "restoreSample", "soundTree"]) assert.ok(b.includes(f + "("), f);
  assert.match(b, /jriter-daw-open/, "open folders are kept under the key they always were");
  assert.match(b, /toast\(`Deleted \$\{x\.name\}\.`, "", \{ label: "Undo"/, "a deleted sound comes back with Undo");
  const i = read("ui/src/views/daw/Instrument.svelte");
  for (const f of ["chop", "guessBpm"]) assert.ok(i.includes(f + "("), f);
  const w = read("ui/src/views/daw/SampleWave.svelte");
  for (const f of ["addSlice", "removeSliceNear"]) assert.ok(w.includes(f + "("), f);
  assert.match(i, /<SampleWave /, "the sampler and the Add window share one waveform");
  assert.match(read("ui/src/views/daw/AddWindow.svelte"), /<SampleWave /, "the Add window shows the sound's waveform");
  assert.match(i, /project\.change\(/, "edits go through the project (saved, synced to the sound)");
  assert.match(i, /project\.paintWith = /, "Place on the Layout hands the sound to the Layout");
  assert.match(read("ui/src/views/daw/Layout.svelte"), /project\.takePaint\(\)/);
  for (const f of ["SoundDialogs", "Render", "SoundBrowser", "Instrument"]) assert.ok(!/innerHTML/.test(read(`ui/src/views/daw/${f}.svelte`)), f + ": no string-built DOM");
  const p = read("ui/src/views/daw/project.svelte.ts");
  for (const f of ["hear(", "audition(", "addSampler(", "resample(", "midiToPattern("]) assert.ok(p.includes(f), f);
});

test("the app turns a sound into an instrument with samplerops.js", () => {
  assert.match(read("ui/src/views/daw/project.svelte.ts"), /addSamplerTo\(/);
});

test("the drum grid lives in the Roll: Rack.svelte on rackops.js, no Drumroll tab", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.ok(!/import Rack from/.test(d) && !/view === "rack"/.test(d), "Daw has no Rack tab");
  const roll = read("ui/src/views/daw/Roll.svelte");
  assert.match(roll, /import Rack from "\.\/Rack\.svelte"/);
  assert.match(roll, /rollViewOf/);
  assert.match(roll, /data-daw="rollmore"/);
  assert.match(roll, /id: "roll-drums"/);
  const r = read("ui/src/views/daw/Rack.svelte");
  assert.match(r, /web\/daw\/rackops\.js/);
  for (const f of ["duplicateTrack", "rotateNotes", "cellsOf", "toggleCell"]) assert.ok(r.includes(f + "("), f);
  const pp = read("ui/src/views/daw/PatternPicker.svelte");
  for (const f of ["addPattern", "removePattern", "renamePattern", "recolorPattern"]) assert.ok(pp.includes(f + "("), f);
  assert.match(pp, /project\.removing\(/, "a deleted pattern comes back with Undo");
  assert.ok(roll.includes("usePattern("), "the Roll opens the picked pattern");
  assert.match(r, /project\.removing\("Steps cleared\."/, "cleared steps come back with Undo");
  assert.ok(!/innerHTML/.test(r), "no string-built DOM");
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /this\.step = rackStep\(/);
  assert.ok(!/still in the classic DAW/.test(p), "the Drumroll and Roll are here now");
});

test("Chords and Script live in #/daw: Svelte views on chordops.js and scriptops.js", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  // Revamp 7/9: no Chords tab; the Roll's icon opens them in the app's dialog, ?v=chords opens the Roll with them,
  // and a new empty project opens on the Roll with them open.
  assert.ok(!/view === "chords"/.test(d), "no Chords tab");
  assert.ok(!/import Chords from/.test(d), "Chords come through chordSheet.ts");
  assert.match(d, /params\.v === "chords"\) untrack\(\(\) => \{ openChords\(project\); pickView\("roll"\)/);
  assert.match(d, /closeChords\(project\)/);
  assert.match(d, /const fresh = untrack\(\(\) => !params\.v && project\.isEmpty\(\)\)/);
  assert.match(d, /if \(fresh\) queueMicrotask\(\(\) => openChords\(project\)\)/);
  assert.match(d, /fresh \|\| !wide \? "roll" : "song"/);
  // Revamp 6/9: no Script tab; the Roll's icon opens it in the app's dialog, ?v=script opens the Roll with it.
  assert.ok(!/view === "script"/.test(d), "no Script tab");
  assert.match(d, /params\.v === "script"( \|\| [^?]*)? \? "roll"/);
  assert.match(d, /openScript\(project\)/);
  assert.match(d, /closeScript\(project\)/);
  const roll = read("ui/src/views/daw/Roll.svelte");
  assert.match(roll, /label: "Script"/);
  assert.match(roll, /openScript\(project\)/);
  assert.match(roll, /label: "Chords"/);
  assert.match(roll, /openChords\(project\)/);
  const ch = read("ui/src/views/daw/chordSheet.ts");
  assert.match(ch, /import Chords from "\.\/Chords\.svelte"/);
  assert.match(ch, /sheet\(\{[^}]*body: Chords/);
  // Both dialogs carry the same project: each finds its own by its body.
  assert.match(ch, /s\.body === Chords/);
  const sh = read("ui/src/views/daw/scriptSheet.ts");
  assert.match(sh, /import Script from "\.\/Script\.svelte"/);
  assert.match(sh, /sheet\(\{[^}]*body: Script/);
  assert.match(sh, /s\.body === Script/);
  const c = read("ui/src/views/daw/Chords.svelte");
  for (const m of ["chordops.js", "chords.js"]) assert.ok(c.includes("web/daw/" + m), "uses " + m);
  assert.match(c, /project\.change\(/);
  assert.match(c, /project\.chordsToMidi\(/);
  // Less on screen: three parts, one at a time; To MIDI closes the dialog.
  assert.match(c, /data-daw="chordpanel"/);
  for (const v of ["chord", "voicing", "progression"]) assert.ok(c.includes(`value: "${v}"`), "part " + v);
  assert.match(c, /close\?\.\(\)/);
  assert.match(c, /project\.removing\("Chord deleted\."/, "a deleted chord comes back with Undo");
  const s = read("ui/src/views/daw/Script.svelte");
  assert.ok(s.includes("web/daw/scriptops.js"));
  assert.match(s, /project\.runScript\(/);
  assert.match(s, /project\.removing\("Script deleted\."/, "a deleted script comes back with Undo");
  for (const [n, x] of [["Chords", c], ["Script", s]]) { assert.ok(!/innerHTML/.test(x), n + ": no string-built DOM"); assert.ok(!/<select/.test(x), n + ": the app's Dropdown"); }
  const p = read("ui/src/views/daw/project.svelte.ts");
  for (const f of ["sound(", "hearNotes(", "chordsToMidi(", "runScript("]) assert.ok(p.includes(f), f);
});

test("8/9: the DAW's sounds, bounces and friends are in the app's sidebar while #/daw is open", () => {
  const s = read("ui/src/shell/Sidebar.svelte");
  assert.match(s, /import DawRail from "..\/views\/daw\/DawRail.svelte"/);
  assert.match(s, /route\.view === "daw" && dawNow\.project/);
  assert.match(s, /<DawRail project=\{dawNow\.project\} \/>/);
  const r = read("ui/src/views/daw/DawRail.svelte");
  assert.match(r, /<SoundBrowser \{project\} \/>/, "the one SoundBrowser");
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

test("8/9: undo and redo, files and bounce in #/daw, the render in bouncer.js", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  for (const f of ["undo()", "redo()", "openFile(", "saveMid()", "exportText()", "bounce()", "fromSong()", "openVersion(", "startTogether("]) assert.ok(p.includes(f), f);
  assert.match(p, /this\.history\.record\(this\.snap\(\)/, "every change is an undo step");
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/bouncer\.js"/);
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/history\.js"/);
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /project\.undo\(\)/);
  assert.match(d, /project\.redo\(\)/);
  assert.match(d, /project\.bounce\(\)/);
  assert.match(d, /accept="\.mid,\.midi,\.json,\.txt"/);
  assert.ok(!read("ui/src/views/daw/project.svelte.ts").includes("new OfflineAudioContext(2, Math.ceil(secs * 44100)"), "one copy of the bounce render, in bouncer.js");
});

test("automation lanes live in #/daw's Layout: AutoLanes.svelte on automation.js, edits through the project", () => {
  const l = read("ui/src/views/daw/Layout.svelte");
  assert.match(l, /import AutoLanes from "\.\/AutoLanes\.svelte"/);
  assert.match(l, /<AutoLanes \{project\} \{BP\} \{step\}/);
  assert.match(l, /data-daw="layoutmore"/);
  assert.match(l, /showMenu\(/);
  assert.match(l, /targets\(song\)/);
  const a = read("ui/src/views/daw/AutoLanes.svelte");
  for (const n of ["targetSpec", "addPoint", "removePoint"]) assert.match(a, new RegExp("\\b" + n + "\\b"), n);
  assert.match(a, /project\.change\(/);
  assert.match(a, /project\.removing\("Point deleted\."/);
  assert.match(a, /project\.removing\("Lane removed\."/);
  assert.ok(!/localStorage|fetch\(/.test(a), "lanes save only through the project");
});

test("DAW New: in More and the palette, and the old project is kept before the new one goes in", () => {
  const d = read("ui/src/views/daw/Daw.svelte"), p = read("ui/src/views/daw/project.svelte.ts");
  assert.ok(d.includes('label: "New project"') && d.includes("project.newProject()") && d.includes('id: "daw.new"'));
  const body = p.slice(p.indexOf("newProject()"));
  assert.ok(body.indexOf("keepProject(") > 0 && body.indexOf("keepProject(") < body.indexOf("defaultSong()"));
});
