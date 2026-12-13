# Working on JR!TER

**Every change is a release.** When work lands, add a change file `jriter/changes/<id>.json`
(`bump` minor for features, patch for fixes; a title and 2-5 plain notes written for the owner;
the format is in `jriter/changes/README.md`). **Never write a version into `devlog.json`
yourself:** Wh;le's runner runs `python tools/release.py --pending` when it merges, which gives
each file the next version and puts it on top of `jriter/devlog.json`. Working by hand, run it
before committing to `main`. The top entry *is* `jriter.__version__`, and the app shows the
list as the "what's new" popup and in Settings. No entry, no release. Updating the host
restarts the server when `.py` files or `devlog.json` change, so a note-only release still
shows its version.

**Before pushing to main, `node tools/precheck.mjs`.** It runs Foyer's `hover_guard --check` on
changed css/svelte/html, the change-file rule (at most 5 notes, no backslashes) and the DAW unit
tests, all in under a minute. `git config core.hooksPath tools/hooks` makes `git push` to main
run it (`tools/hooks/pre-push`); undo with `git config --unset core.hooksPath`.

**Branches.** `main` is the source (Python server, Spring server in `server/`, desktop app,
old vanilla `web/`). `live-4.3.0` is what the host runs: the same Python plus the built Svelte
UI in `web/assets/`. The host's updater follows the branch its checkout is on (`live-*`), so
never rename it. Put every release on both: commit on `main`, then bring the files to
`live-4.3.0` (`git checkout main -- <paths>` or cherry-pick), push, and `git pull` in
`C:\JR-TER`.

**The built bundle.** The Svelte source is `ui/` on `main`; `live-4.3.0` carries only what it
builds. **Fix the UI in `ui/src`, never in `web/assets/`.** A hand patch to the bundle is lost
at the next build from source: that is how Invite and Share broke three times (fixed in the
bundle in 4.37.1 and 4.37.2, gone again in 4.40.0). **Ship ui/ only with
`node tools/ship_ui.mjs`**: it builds `ui/` into a folder under `%LOCALAPPDATA%\Temp`, adds
main's `web/daw/`, `plugins*` and `release*`, runs `tools/look3_check.mjs` and
`tests/ui/dialogs.e2e.mjs` against it (the host's jar, JDK 21 and Edge), and only if both pass
prepares the `live-4.3.0` commit in a detached worktree (`web/assets` and `web/daw` replaced,
main's new devlog entries added). That is a dry run; add `--push` to push it (only from a clean checkout
already on `origin/main`), then back up and `git pull --ff-only` in `C:\JR-TER`. Bundle files
have content-hashed names, so they can be served `immutable`.

**The DAW (named D^W on screen; `daw` in code).** It lives in the app (`#/daw`, `#/daw/ID`, a friend's `#/shared/SHARE/daw/ID`;
`/daw.html` is gone since 4.66.0 and only redirects). The views are `ui/src/views/daw/`; the
engine is `web/daw/`, plain ES modules with no build step, imported with a `.d.ts` beside each.
The plan is in `docs/DAW.md`. `node --test tests/daw/*.test.mjs` runs its tests. The rhyme code's tests (`ui/src/lib/lyrics/`, which Node reads as TypeScript)
run with `node --experimental-strip-types --test tests/lyrics/*.test.mjs`. The Browser's sound reader (`ui/src/lib/audio/soundread.ts`) is tested the same way: `node --experimental-strip-types --test tests/audio/*.test.mjs`. `node tests/daw/e2e.mjs` runs every check in `tests/daw/e2e/`: each starts the jar on throwaway
data and drives `#/daw` in headless Edge, with real touch events on a phone-sized window (needs a ui
build in `web-next/` from `npm run build` in `ui/`; `node tests/daw/e2e.mjs roll` runs one); run it
before shipping anything that touches the DAW's UI, because screenshots can't tap. Screenshots missed two phone bugs that it found.

Never touch `data/`. Back up what you replace.

**Glass: always the shader, never a hand-made blur.** Anything that floats (a menu, popover,
card, toast, sheet) is `class="glass-2" use:lift use:overlay` (from `$lib/glass/glass.svelte`)
with `<LensLight />` as its first child and `position: fixed` in screen coordinates. `lift`
moves it to `#app`: a blur nested inside another glass pane (the transport, a `.card`) only
blurs its parent, so the page shows through it sharp, and a computed `backdrop-filter` does
not prove it works: look at text behind it; something that sits on the page (a bar, a pill in the top
bar) is `class="glass" use:pane`. Never write `background: var(--glass…)`, `rgba(…)`,
`backdrop-filter` or your own shadow for a pane: without `use:overlay`/`use:pane` the WebGL
glass doesn't know it's there, so it looks flat and the canvas flickers under it. Copy
`ui/MenuHost.svelte` (floating) or `shell/Shell.svelte`'s top-bar buttons (on the page).
Before calling UI done: `grep -rn "backdrop-filter" ui/src --include=*.svelte` must show
nothing outside `lib/glass` and comments.
