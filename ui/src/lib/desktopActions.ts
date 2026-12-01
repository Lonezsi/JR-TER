/* What only the desktop can do. Each one is a call to the tray app (lib/desktop.svelte.ts);
 * the sidebar buttons, the palette and the sheets all go through here, so there is one
 * place that says what "Render an .flp" does. */
import { desktop, call, peek, refresh, fetchBytes } from "./desktop.svelte";
import { get, upload } from "./api";
import { sheet } from "./dialog.svelte";
import { toast } from "./toast.svelte";
import Folders from "../views/desktop/Folders.svelte";
import Job from "../views/desktop/Job.svelte";
import Plugins from "../views/desktop/Plugins.svelte";
import VstPick from "../views/desktop/VstPick.svelte";
import Setup from "../views/desktop/Setup.svelte";

/** Runs a call and says so, in a line, if the tray app would not do it. */
export async function tray<T = any>(path: string, body?: unknown): Promise<T | null> {
  try { return await (body === undefined ? peek(path) : call(path, body)); }
  catch {
    desktop.reachable = false;
    toast("The tray app did not answer. Open the library from its tray icon.", "bad");
    return null;
  }
}

export function openFolders() {
  return sheet({ title: "Watched folders", sub: "New renders in these go to your Inbox.", confirm: "", cancel: "Close", body: Folders });
}

export async function checkNow() {
  if (await tray("/check", {})) { toast("Checking the folders now."); setTimeout(refresh, 1500); }
}

export function openJob(id: string) {
  return sheet({ title: "Working", confirm: "", cancel: "Close", wide: true, body: Job, props: { id } });
}

export async function renderFlp() {
  const said = await tray<{ job: string | null }>("/render", {});
  if (said?.job) openJob(said.job);
}

export async function pluginsOfProject() {
  const said = await tray<{ projects: any[] | null }>("/plugins", {});
  if (said?.projects) sheet({ title: "Plugins of a project", confirm: "", cancel: "Close", wide: true, body: Plugins, props: { projects: said.projects } });
}

export async function vstRender() {
  const name = await sheet<string>({ title: "VST render", sub: "Pick a plugin, then a MIDI or wav file to play through it.", confirm: "", cancel: "Cancel", body: VstPick });
  if (!name) return;
  const said = await tray<{ job: string | null }>("/vst-render", { plugin: name });
  if (said?.job) openJob(said.job);
}

/** The welcome (first open) and, later, "This PC settings": the same sheet. */
export async function openSetup(welcome = false) {
  const answered = await sheet({
    title: welcome ? "Welcome to JRITER on this PC" : "This PC settings",
    sub: welcome ? "Two quick questions. You can change both later." : "Where your projects and sounds live, and what JRITER does with them.",
    confirm: "", cancel: "", body: Setup, props: { welcome },
  });
  // Closing the welcome without answering counts as "skip for now": it is not asked again.
  if (welcome && !answered) {
    await refresh();
    if (desktop.state && !desktop.state.welcomed) {
      await tray("/setup", { fl_projects: "", fl_mode: "leave", samples_dir: "", samples_mode: "leave" });
      refresh();
    }
  }
}

let copying = false;

/** Copies one-shots from the chosen folder into My one-shots, the ones the library does not have yet.
 *  The page does the uploading (the tray's own sign-in may not add one-shots). */
export async function copySamples(quiet = false) {
  if (copying) return;
  copying = true;
  try {
    type Sound = { path: string; folder: string; name: string };
    const said: { sounds: Sound[] } | null = quiet ? await peek("/samples").catch(() => null) : await tray<{ sounds: Sound[] }>("/samples");
    const sounds: Sound[] = said?.sounds ?? [];
    if (!sounds.length) { if (!quiet) toast("No new sounds to copy."); return; }
    // The library names a one-shot by its file name without the extension, spaces squeezed.
    const key = (folder: string, name: string) => folder + "|" + name.replace(/\.[^.]*$/, "").trim().split(/\s+/).join(" ").slice(0, 80);
    const have = new Set<string>(((await get("/api/samples")).samples ?? []).map((s: any) => key(s.folder, s.name)));
    const fresh = sounds.filter((s) => !have.has(key(s.folder, s.name)));
    let done = 0, failed = 0;
    for (const s of fresh) {
      try {
        const blob = await fetchBytes(`/samples/file?path=${encodeURIComponent(s.path)}`);
        await upload("/api/samples", blob, s.name, { "X-Folder": encodeURIComponent(s.folder) });
        done++;
        if (done % 25 === 0) toast(`Copied ${done} of ${fresh.length} sounds…`);
      } catch { failed++; }
    }
    if (done) toast(`Copied ${done} sound${done === 1 ? "" : "s"} into My one-shots.`);
    if (failed) toast(`${failed} sound${failed === 1 ? "" : "s"} could not be copied.`, "bad");
  } finally { copying = false; }
}

export const openLog = () => tray("/log", {});

export async function setLogon(on: boolean) {
  await tray("/logon", { on });
  refresh();
}

export async function setPaused(on: boolean) {
  await tray("/pause", { on });
  refresh();
}
