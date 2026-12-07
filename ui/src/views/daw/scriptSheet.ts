// The note scripts (Script.svelte) open over the Roll in the app's own dialog (lib/dialog's
// sheet), from the script icon at the Roll's top right; an old #/daw?v=script link opens
// the Roll with it. One dialog per project; leaving the DAW closes it.
import { sheet, sheets } from "$lib/dialog.svelte";
import Script from "./Script.svelte";
import type { DawProject } from "./project.svelte";

// Matched by body too: the Chords dialog (chordSheet.ts) carries the same project.
const ours = (project: DawProject) => sheets.stack.filter((s) => s.body === Script && s.props?.project === project);

/** Open the script editor for this project, unless it is already open. */
export function openScript(project: DawProject) {
  if (ours(project).length) return;
  return sheet({ title: "Script", confirm: "", cancel: "Close", wide: true, body: Script, props: { project } });
}

/** Leaving the DAW closes its script dialog. */
export function closeScript(project: DawProject) {
  for (const s of ours(project)) s.resolve(null);
}
