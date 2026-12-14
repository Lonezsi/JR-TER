# Where D^W is going

D^W is the DAW's name (picked by the owner, 2026-12-13). On screen it is always written D^W; code, routes and files keep `daw`.

**Phone layout.** One breakpoint, `max-width: 640px`, for every view (the Mixer's 900px aside rule is a tablet rule). Every view but the Mixer starts with exactly one view bar (the Mixer's strips start at the top, with the Insert tile after the last one), `.vbar` in `ui/src/styles/controls.css`: an optional `.lead` text, the view's controls, and `.vend` (its trays) at the right end. At 640px the `.lead` and `.vend` take the first row and the rest wraps under. The drum grid sits inside the Roll, so its own row is `.rbar`, not a second view bar. `tests/daw/e2e/layout.mjs` checks one bar per view at the same height at 375px.

**The piano roll works as FL's (4.54.0).** Tools P draw, B paint, D delete, E select, in the roll's own toolbar (`#rolltools`, built by `renderRollTools` in `daw.js`) with the snap. `picked` (a Set of note objects of the selected track) is the selection; a grabbed picked note moves or stretches them all (`drag.group`), Shift+drag copies first. The right button deletes, right-drag sweeps. The velocity lane is the bottom `velH()` pixels of the canvas. FL's keys are `rollKey` (only while the roll is the view); the group operations themselves are pure, in `rollops.js` (tested in `tests/daw/rollops.test.mjs`). Bounce moved to Ctrl+R, FL's export key.

**The sampler dialog (4.20.0).** A sample carries `cut`, `loop`, `env` {a,d,s,r} (`ENV` in `sampler.js`),
`pitch` (semitones) and `stretch` (0.25..4; positions are then in the stretched copy, made by `stretchedOf`
in `daw.js`). `playSlice` takes `{ env, loop }` and returns a voice that `cutVoice` can stop. The editor is a
dialog at the top of the page (`.ins-scrim`, in `samplerview.js`), opened by `samplerUI.edit()`; the tab is the
Browser. `knob.js` is the one knob control (`knob()`, `wireKnobs()`). `resample` in `daw.js` renders the set
sound offline and uploads it to One-shots/Resampled.

**Plugins (4.27.0).** A Plugin effect (`wam`, in `FX_TYPES`) loads a Web Audio Module (WAM 2) from an address:
`{ url, name, state }` in the effect chain, `url` https, http on this machine (localhost, 127.0.0.1) or a path on this
server (`wamUrl`), `state` the plugin's own settings (at most 64 KB). `wamhost.js` loads it (host SDK vendored in
`web/daw/vendor/wam/`) only for a site the person pressed Allow for. **Plugin sites (4.67.0):** the approved sites are
kept by the server per account (`PluginSites`, `/api/daw/plugin-sites`, `data/accounts/N/plugin-sites.json`), and `Door`
adds them (and `blob:` for the WAM worklet) to the Content-Security-Policy of that account's app page only; every other
page and account keeps the one policy with no outside scripts. A page's policy is fixed when it loads, so Allow and
Stop trusting reload the page. Test: `tests/daw/e2e/plugins.mjs` (a second origin, `localhost`, serves `test-wam2.js`).
`mixgraph.js` passes sound straight through until it is loaded, and
`mix.ready()` / `mix.plugins()` say how it went. The mixer card shows the address, a status, Allow and Open (the
plugin's own window, the same kind of dialog as the sampler); Bounce waits for plugins and says if one was left out.
Tests: `tests/daw/mixer.test.mjs`, `e2e-studio.mjs` with `web/daw/vendor/wam/test-gain.js`, and `e2e-measure.mjs` (analyses bounced audio: length, Keep pitch, a real WAM 2 plugin `test-wam2.js`, touch grip, Together with two browser contexts; prints `measured:` lines). See docs/VST.md.

**Routing, MIDI, the runway (4.19.0).** Song format v10: any number of buses (2..16, `addBus`, `removeBus`),
a send per bus on every track, and `out` on tracks and buses (`m` or `b<i>`); `cleanMixer` sends a bus that
would loop (`loops`) to the master. `mixgraph.js` builds buses on demand and rewires an output only when it
changes. `mixerview.js`: Master, inserts, buses; the picked strip's routing arrows sit under every strip it
can feed (click: send, double-click: main output), pan and sends are knobs. The browser lists MIDI files
(`.mid`, kind `midi`, stored with the one-shots, both servers); `midiToPattern` in `daw.js` puts one into
the open pattern, a dropped-on pattern number (`.rk-pats [data-pat]`) or a fresh pattern. The roll has a
runway of two bars past the pattern (`roomLen`, `grow`). User-facing names: Rack is the Roll's drum grid, Song the Layout.

**Carry, tap, hold.** Browser rows have no buttons. A row is carried with `ui/src/lib/dragdrop.svelte.ts` (`dragSource`,
`dropTarget`; pointer based so a thumb works): a mouse drags after 8px, a finger after a 350 ms hold (`web/daw/dragpick.js`
decides scroll or drag, tested in `tests/daw/dragpick.test.mjs`). The drop zones are in `views/daw/drops.ts`: the drum grid
and Roll and Layout take sounds, synths and MIDI files, a mixer strip takes effects, an instrument chip takes a sound and
replaces its instrument. A tap on a row opens `SoundDialogs.svelte` (Add as instrument, Add to layout; a MIDI file: Make a
pattern; an effect: add to the picked track); `project.tryOut` also hands the computer keyboard a throwaway track
(`project.keyTrack`). The Browser's Effects folder lists the mixer's effects, the sound scripts and an empty plugin slot;
`addFxTo` in `fxops.js` puts them on a strip. `SoundPicker.svelte` is the one instrument chip (Roll, drum grid, Layout,
Mixer): drop replaces, tap opens the sampler or synth window, hold or right click opens the replace menu. Every instrument wears one mark (`InstrumentMark.svelte`): a disc in its track's hue (`trackHue` in `soundops.js`, the same hue as its Layout clips) with a glyph used only for instruments (`instrumentGlyph`: inst-sample, inst-jsynth, inst-keys, inst-drums, inst-none). The chip wears it, and the instrument and Add windows show it before their title through the sheet's `lead` slot (`lib/dialog.svelte.ts`). The chip is the way into the instrument; there is no separate Instrument button, and `?v=sampler` opens the picked track's window. Menus take
`load` on an item (`lib/menu.svelte.ts`, drawn by `ui/MenuHost.svelte`): a submenu fetched when it opens, any depth, which
`soundMenu.ts` uses for One-shots, This PC and Samples. The Keys switch sits beside the tempo; a window with `data-keyplay`
(the Add and instrument windows, the plugin window) lets `KeyPlay.svelte` keep playing. A Browser row is one press: the name, the note or key and BPM pills and the length all sit inside its button, so a hold anywhere on it carries the sound and nothing selects as text. Hold a carried thing over a view tab (`use:springOpen` in `dragdrop.svelte.ts`, children marked `data-spring`) for 600 ms and that view opens; the new view's drop places light up. Every DAW tool group shows a short tip (`tips` on `ui/Segmented.svelte`, `lib/tooltell.ts`): the first time a tool is picked, and again each time it is clicked while picked. Test: `tests/daw/e2e/drag.mjs`.

**JR!TER's controls and the browser (4.18.0).** `web/daw/ui.js` fits the app's own controls onto the plain
HTML the views write: every `<select>` gets JR!TER's dropdown (the real select stays underneath, so `.value`
and `change` work as before), number fields get a stepper instead of the browser's spinners, sliders get the
filled track (`--fill`), and `[data-tip]` gets one readable tooltip. Since 4.28.0 `web/daw/daw.css` is the
one stylesheet (it replaced daw.css + views.css + polish.css): one glass layer for the room's panels, flat rows
inside them, the accent only for what is on or playing. Icons come from `web/daw/icons.js` (JR!TER's own
paths), never text symbols.
The Sampler is a tree (`samplerview.js`): One-shots (folders split on " / ") and Samples (waiting renders,
then each song). The pencil arranges one-shots: rename, drag to move, delete a folder (`changeSample` and
`each` in `library.js`; `PATCH /api/samples/ID` with `name`/`folder`).

The DAW (`#/daw` in the app since 4.66.0, views in `ui/src/views/daw/`, engine in `web/daw/`; it was
the page `/daw.html` until then, and those links redirect) started as a MIDI player and a piano roll. The aim is
a studio that feels like FL Studio's workflow (rack, patterns, playlist, mixer) and is better
where a web app can be: it works with a thumb, its projects are plain text, it can be scripted,
it lives in a song's history, and it is shared on your own terms. It wears JR!TER's own glass
look, not FL's skin, and it doesn't use FL's name or art.

Every step is its own release (see `CLAUDE.md`), useful alone.

1. **Phone controls. Done in 4.4.0.** Tap, drag, resize, long-press to delete, pan with one
   finger, pinch to zoom, draw/erase/select tools, transport at the bottom, tracks as a
   strip, screen kept awake while playing. Logic in `web/daw/gestures.js` (tested).
1b. **Chord editor and note scripts. Done in 4.5.0.** The DAW opens on the chord editor
   (`web/daw/chords.js`, `chordview.js`): symbols from `C` to `C7#9b13/E`, inversions, drop 2/3,
   spread, voice leading, strum; **To MIDI** writes notes and is one way, nothing reads notes
   back into chords. The script view (`script.js`, `scriptview.js`) runs a small language of our
   own over the selected track: `each note:` / `each chord:`, `arp`, `strum`, `param` sliders.
   Six scripts ship with every song (Humanize, four arpeggios, Strum). The language is described
   at the top of `script.js`. Touch is tested for real: `node tests/daw/e2e.mjs` drives the page
   in an emulated phone (Edge needed).
2. **Channel rack and step sequencer. Done in 4.6.0.** Code: `web/daw/pattern.js` (patterns and
   steps, tested), `rackview.js` (the Rack tab). The song format is v3. Channels with 16-step rows, swing, per-step velocity
   and pitch. A pattern holds both steps and piano-roll notes; patterns 1..n with a picker. (Since song format v12 there are no steps: the Drumroll is a 16th grid over the same notes, and swing is a playback rule on notes on odd sixteenths.)
3. **Playlist / song mode. Done in 4.7.0.** Pattern clips on lanes along a timeline: tap to place,
   drag to move, drag the end to repeat, Split, hold to delete. Play runs the pattern or the whole
   song (`S`). Code: `web/daw/playlist.js` (clips and the notes they make, tested), `songview.js`
   (the Song tab). The song format is v4: `clips` and `mode`.
4. **Mixer. Done in 4.8.0.** A strip per track: pan, two sends (Reverb and Delay buses), insert effects
   (EQ, compressor, drive, delay, reverb from a generated impulse), a master with effects and a fixed
   limiter, meters. Code: `web/daw/mixer.js` (model and maths, tested), `mixgraph.js` (the Web Audio graph),
   `mixerview.js` (the Mixer tab). The song format is v5: per-track `pan`, `sends`, `fx` and a `mixer`.
   `rack.js` is the one effects engine (a copy of JR!TER's `ui/` rack.ts + eq.ts + responseOf); the mixer moves onto it in
   the rack 2-5 tasks, and `ui/` should import it once its source is committed.
5. **Sampler and audio clips. Done in 4.9.0.** A take, vocal take or waiting render from the library
   becomes a sampler track (`instrument: "sampler"`, with a `sample` on the track). The Sampler tab
   (Alt+7) lists the library's sounds, draws the waveform, trims it by dragging the ends, and
   chops it: Chop 4/8/16 or hold on the waveform to add or remove a cut; then root plays piece 1,
   root+1 piece 2, and so on (no cuts: every key plays it, pitched). Place puts it on the Song tab
   as an audio clip (a clip with `track` instead of `pattern`), through the track's mixer strip.
   Code: `web/daw/sampler.js` (model and maths, tested), `library.js` (asks `/api/songs`, versions,
   vocals, renders), `samplerview.js`. Stretching to the tempo came in 5d.
5d. **Tempo. Done in 4.15.0.** A sampler sound can carry the tempo it was played at (`sample.bpm`, 20..400, 0 = off;
   Tempo box in the Sampler, Guess reads it from the trim as whole bars) and `sample.warp`: `time` (Keep pitch, default) or
   `pitch` (like tape). Audio clips on the Song tab then play at the song tempo; notes are not affected. `clipRate`, `guessBpm`,
   `clipPlay` in `sampler.js`; `stretch.js` is a WSOLA time-stretch, run once per sound and ratio when you press Play or
   Bounce (main thread). Existing clip lengths are not changed when you set a tempo; new clips use `clipBars`.
6. **Automation and more script. Done in 4.10.0.** Automation lanes on the Song tab: "+ Automate" lists
   every knob (a track's volume, pan, sends and each insert effect setting, the master, the two buses);
   tap a lane to add a point, drag it, hold it to delete it, arrows on a focused point. Playback feeds the
   mixer the value at the playhead every tick. Code: `web/daw/automation.js` (model and maths, tested),
   `ui/src/views/daw/AutoLanes.svelte` (the lanes, in #/daw's Layout since 4.68.0; the classic `autolanes.js` went with daw.html). The song format is v7: `automation`. Script additions in `script.js`:
   `euclid HITS of STEPS step X [rotate Y]`, `scale minor D` with `snap`, `shift`, `degree`, and
   `use "Kick" as kick` with `playing`, `starts`, `lowest`, `highest`. Three scripts ship for them.
7. **Into the song. Bounce done in 4.11.0.** `#/daw/ID` (then `/daw.html?song=ID`) opens the DAW for a library song
   with its own saved project. Bounce (B, in More) renders offline (`bounce.js` writes the .wav) and
   uploads it as a new version of that song; without a song it goes to the waiting renders, and if
   the library can't take it, it downloads. The song page has a DAW tab (a hand patch of the built
   bundle until `ui/` is here). **7b, done in 4.14.0:** Bounce also saves the project text on the
   version (`versions.daw`, both servers; `GET/PUT /api/versions/<id>/daw`; the versions list only
   says `has_daw`). `#/daw/ID?version=VID` or a Bounces chip in the sidebar opens it (undoable). The song page's
   render menu has "Open in the D^W" for a render that has a project (`renderItems` in `ui/src/views/song/renders.ts`).
5b. **Your one-shots, and snap. Done in 4.13.0.** Sounds you bring from your computer live in the library
   (`jriter/modules/samples.py`, Spring `SamplesController.java`, table `samples`; `GET/POST /api/samples`,
   `PATCH/DELETE /api/samples/ID`, `POST /api/samples/ID/restore`, `GET /api/samples/ID/audio`; delete only hides).
   The Sampler tab's first choice, My one-shots (`samplerview.js`, `library.js` mySamples/uploadSamples), adds files or a
   folder, filters, and makes a sampler instrument (+ Inst) or a rack channel (+ Rack, or + Sample in the rack).
   `sample.oneshot` plays the whole sound whatever the note length (`gateFor` in `sampler.js`). Snap lives in
   `web/daw/snap.js` (tested): a setting is Auto, a step or None; Auto picks the finest straight step that is still
   wide enough to hit, so it follows the zoom. It is a view setting kept in localStorage `jriter-daw-snap`
   (`roll` and `song`), not in the project. The Song tab zooms and clips sit on sixteenths of a bar (format v8).
   A guest's access to one-shots: see 8b.
8. **Together. Done in 4.12.0.** A song's project is stored on the server (`jriter/modules/daw.py`, Spring
   `DawController.java`, table `daw_projects` with a revision): `GET`/`PUT /api/songs/ID/daw` and
   `POST /api/songs/ID/daw/here` (who is in the project and their cursor, in memory, gone after 12 s).
   A save names the revision it grew from; a stale one gets the current text back and the browser joins the two
   with `web/daw/merge.js` (`merge3`, tested; the same thing changed by both: yours wins). `web/daw/together.js`
   saves 400 ms after a change and polls once a second. A friend opens `#/shared/SHARE/daw/ID` (until 4.66.0 `/daw.html?song=ID&share=SHARE`), which
   goes through the share's own door (`/api/shared/SHARE/on/songs/ID/daw`); their saves are in the song's
   history and can be undone. The owner's sidebar lists the friends the song is shared with; a chip copies the link.
   **8b, done in 4.16.0:** friends' cursors show on the Song tab too (`.sl-who` in `songview.js`, `people()`).
   A guest fetches sampler sounds through the share's door (`soundUrl` in `together.js`; the project keeps the owner's
   paths) and their Sampler lists only this song's takes and vocals. `GET /api/samples/ID/audio` is open to a guest
   only for a one-shot the song's DAW project uses (`sharing.py` and `SharingController.java`, kind `sample`).
   Not yet: a friend's own one-shots, and takes from the owner's other songs, in a shared song.

The project format is `jriter-daw` JSON (version 11; see `web/daw/midi.js` `songToText`). Old
files keep opening: a version 1 or 2 file becomes one pattern (a version 3 file has no clips), and gets the default chords and scripts if it has none.

Rack 2 (4.30.0): the mixer's EQ is rack.js's parametric EQ (`fx.bands`, up to 24, `cleanBands`); an old 3-band EQ converts in `cleanFx` (`oldEqBands`) and automation lanes on its low/mid/high are dropped.
Rack 3 (4.31.0): a Limiter effect (`limiter`: threshold, ceiling, attack, release) from rack.js; the master's fixed limiter is the same code (`MASTER_LIMITER` in mixer.js: -1 dB, -1 dB, 3 ms, 100 ms), so mixgraph.js has none of its own.
Rack 4 (4.32.0): the mixer's EQ card draws its curve and you shape it on it (`web/daw/eqview.js`, a port of the Sound tab's EqCanvas.svelte: press adds a band, drag, wheel for Q, double-click removes, keys); only the picked band shows knobs. (Gone in Rack 6: the mixer draws the Sound tab's own panel.)
Rack 5 (4.33.0): comp, drive (was dist), delay and reverb come from rack.js too, so the DAW keeps no effect code of its own (`mixgraph.js` only calls `buildUnit`). Song format version 11: files older than that convert once on opening (`upgradeOldFx` in mixer.js): seconds to ms, 0..1 to %, `dist` to `drive` (amount matched by the curve slope, the level difference on Output), mix keeps the old wet:dry balance, automation lanes follow.
Rack 6 (4.55.0): one effects engine and one effects panel. `web/daw/rack.js` is the only copy of the effects code: the app's `ui/src/lib/audio/rack.ts` and `eq.ts` re-export it (typed by `rack.d.ts`). The mixer's effects are the app's own FxChain, the panel a song's Effects tab draws: the Mixer view (`ui/src/views/daw/Mixer.svelte`) imports it and `fxops.js` directly, inside the app, so your saved effect presets are the same ones (the `/fx.js` and `/look.css` the build made for the classic `daw.html` went in 4.67.1). `web/daw/fxops.js` is the DAW's side: a strip's `{id, type, on, ...}` list seen as a rack, and FxChain's edits written back. A strip has one EQ (an old song's second EQ joins the first: in series they add up, so it sounds the same) and plugins (WAM) run first, above the panel, with their own cards. The DAW's element-level CSS stays out of the panel (`:where(:not(.mx-fxbox *))`), and its keys do too.
Revamp 1 (DAW revamp 1/9): one sound picker, `ui/src/views/daw/SoundPicker.svelte`, on the track's row wherever it shows: the Roll's bar, each Drumroll channel, each Mixer track strip and the Layout's clip tools (the picked audio clip's track, else the picked track). It lists the synth's sounds (`SYNTHS`; the JR!TER synth's presets join there), the samples already in the song, your one-shots, and Pick from the Browser (the next Inst there swaps that track's sound: `project.swapTo`). The swap is `setSound` in `web/daw/soundops.js`: only `instrument` and `sample` change (and an automatic name), so notes, steps, pattern notes, the key and the mixer strip stay; going to a synth drops the sample unless Layout audio clips still play it. One edit, so the toast's Undo and Ctrl+Z bring the old sound back. Tests: `tests/daw/soundops.test.mjs`, e2e roll and rack.

Revamp 3 (DAW revamp 3/9): the JR!TER synth. A track with `instrument: "jsynth"` plays `web/daw/jsynth.js`, and every setting is plain JSON in `track.synth` (three oscillators with wave, octave, detune and level; unison voices and spread; noise; filter type, cutoff, resonance and envelope amount; amp and filter ADSR; an LFO with a destination; glide; mono or poly). The top of jsynth.js is the recipe card for each field and its range; `cleanJsynth` fills in and clamps anything missing, so a hand-edited song file never breaks. The song file keeps it as an optional `synth` on the track (no format version bump: an older DAW plays such a track as a piano). Playback goes `transport.voiceOn` to `synth.js` to `createJsynth`, so Play, the preview on the song page and Bounce all use it. Six starting sounds (`PRESETS`) are in the sound picker, and in the Browser under JR!TER synth, where Inst adds one as a track. The editor is `ui/src/views/daw/Jsynth.svelte`, beside the Browser in place of the sampler's Instrument when the picked track is a jsynth; it is built from `PARAMS`, with the app's Slider as the knob (`web/daw/knob.js` went with daw.html in 9/9). Tests: `tests/daw/jsynth.test.mjs`, e2e browser.

Revamp 5 (DAW revamp 5/9): one Roll tab. The Drumroll tab is gone; the Roll has a switch at its top right (`data-daw="rollview"`, `role="switch"`) between the piano roll and the drum grid (`Rack.svelte`, still `data-daw="rack"`). The choice is per track: an optional `roll: "piano" | "drums"` on the track in the song file (no version bump); without it `rollViewOf` in `web/daw/rackops.js` says drums for drum channels and one-shot samples, piano otherwise. The grid lists only the tracks set to drums (each keeps its real track number); flipping is an ordinary edit, so Undo brings the old view back. An old `?v=rack` link opens the Roll on the first drum channel. Velocity and pitch drag by mouse and by finger in the grid. Tests: `tests/daw/rackops.test.mjs`, `midi.test.mjs`, `route.test.mjs`, e2e rack and roll.

**Sound scripts.** script.js lets you write how notes change; a sound script is the same idea for the sound itself. It is a mixer insert of type `dsp` (shown as Script): `{ id, type: "dsp", on, name, code, values }` in the strip's `fx`, plain text in the song file. The text runs once per sample and channel in an AudioWorklet. It changes audio (`out = tanh(in * drive / 10)`) or makes it (leave `in` out and use `osc()`, `noise()`). The language, described at the top of `web/daw/dsp.js`:
`param NAME = V [LO..HI]` (a slider, at most 16), `keep NAME = V` (a variable that keeps its value from one sample to the next, one per channel), `NAME = expr` (a variable for this sample), `out = expr` (what the channel plays; left alone it is `in`, so an empty script passes sound through) and `if expr: statement`. It reads `in`, `left`, `right`, `ch`, `t`, `sr`, `pi`; it has the usual maths functions and some that remember (`osc saw square tri lowpass highpass delay hold`, one state per place in the script and per channel).
There is no eval: `dsp.js` parses the text into a tree of small functions, as `script.js` does, so a script from a friend's song can do nothing but shape samples. Output that is not a number becomes 0 and everything is held to plus or minus 4 so a typo can't hurt ears; a script is at most 4000 characters.
`dsp.js` has no imports so the same file is both the module the app imports (parsing, errors, sliders, tests) and the worklet module (`registerProcessor("jriter-dsp")` at its bottom). `mixgraph.js` loads it once per audio context, passes sound through until it is ready, and puts it in `mix.ready()`, so Bounce (an OfflineAudioContext) waits for it and renders the same sound. Like plugins, scripts come first on a strip with their own cards above the effects chain (`ownCard` in mixer.js). A script that fails to compile passes sound through and the card shows the line.
Next, not built yet: script instruments, where a script plays the notes of a track (`note`, `velocity`, `gate`) instead of an effect.

**Reading sounds.** The Browser hears each sound once and labels it (`ui/src/lib/audio/soundread.ts`, pure and tested by `tests/audio/soundread.test.mjs`; `soundreads.svelte.ts` queues the reads as rows scroll into view and keeps them in localStorage `jriter-daw-reads`, keyed by src). A sound is a one-shot (few hits, short) or a loop (many hits, long); the file name breaks a tie. A one-shot gets a note by YIN pitch tracking, a loop a key (chromagram against Krumhansl-Kessler profiles) and a tempo (`beats.ts` `tempoOf`, snapped to whole bars). Every read has a `fit` from 0 to 1 and the label is drawn at opacity 0.2 up to 1 by it (`opacityOf`). Only a sure read (fit 0.6 or more) is acted on: `sampleOf(sound, read)` then sets the sampler's `root` or `bpm`. The Browser search takes `note:C#3` (no octave: any), `key:Am`, `bpm:124` (within 3) and `type:loop|oneshot`. Sounds over 60 s are read only when opened in the Add window.

**Mixer round two (4.97.0).** Strips are thin dark wells (`Mixer.svelte`), pan and the new `width` (0..200, 0 mono, 100 as is; `mixer.js` cleans it on tracks, buses and the master, `mixgraph.js` builds one rack.js width stage per strip before its pan) are `ui/Knob.svelte` dials. A grip at the foot of each strip reorders it (`library/reorder.ts` with `axis: "x"`): `moveTrack` in `pattern.js` and `moveBus` in `mixer.js` remap everything that points at a strip (notes in every pattern, clips, outputs, sends, `src`, automation). Three effects are the mixer's own (`DAW_ADDABLE`): `lfo` (volume, pan or a low-pass filter, free or synced, built in rack.js), and `sc` and `scmb` (Sidechain and Multiband sidechain: `fx.src` names the strip, "t<i>" or "b<i>", whose sound before its fader is the key). The two ducking ones run in an AudioWorklet, `duck-worklet.js` (the maths is a plain module, tested in `tests/daw/duck.test.mjs`; multiband is a Linkwitz-Riley split at 250 Hz and 4 kHz with a depth per band). `mixer.js` counts a `src` as an edge (`feeds`), so `breakLoops` clears one that would loop. Holding a strip's name or arrow, with another picked, offers the sidechain menu. On a phone an effect that can't be edited yet shows a lock, "Hold to edit" and a dashed outline (`FxChain.svelte`); holding it half a second edits it. The Roll bar's pattern and instrument become textless buttons under 520px (`PatternPicker` and `SoundPicker` `compact`).
