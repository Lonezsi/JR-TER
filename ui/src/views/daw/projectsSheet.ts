// The DAW's project list (Projects.svelte) opens over the DAW in the app's own dialog (lib/dialog's
// sheet), from the folder icon in the transport or the palette. One per project; leaving the DAW closes it.
import { sheet, sheets } from "$lib/dialog.svelte";
import Projects from "./Projects.svelte";
import type { DawProject } from "./project.svelte";

const ours = (project: DawProject) => sheets.stack.filter((s) => s.body === Projects && s.props?.project === project);

/** Open the project list, unless it is already open. */
export function openProjects(project: DawProject, importFile?: () => void) {
  if (ours(project).length) return;
  return sheet({ title: "DAW projects", confirm: "", cancel: "Close", body: Projects, props: { project, importFile } });
}

export function closeProjects(project: DawProject) {
  for (const s of ours(project)) s.resolve(null);
}
