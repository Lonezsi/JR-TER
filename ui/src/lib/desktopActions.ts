/* What only the desktop can do. Each one is a call to the tray app (lib/desktop.svelte.ts);
 * the sidebar buttons, the palette and the sheets all go through here, so there is one
 * place that says what "Render an .flp" does. */
import { desktop, call, peek, refresh } from "./desktop.svelte";
import { sheet } from "./dialog.svelte";
import { toast } from "./toast.svelte";
import Folders from "../views/desktop/Folders.svelte";
import Job from "../views/desktop/Job.svelte";
import Plugins from "../views/desktop/Plugins.svelte";
import VstPick from "../views/desktop/VstPick.svelte";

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

export const openLog = () => tray("/log", {});

export async function setLogon(on: boolean) {
  await tray("/logon", { on });
  refresh();
}

export async function setPaused(on: boolean) {
  await tray("/pause", { on });
  refresh();
}
