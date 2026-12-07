// The chord editor (Chords.svelte) opens over the Roll in the app's own dialog (lib/dialog's
// sheet), from the chords icon at the Roll's top right; an old #/daw?v=chords link opens the
// Roll with it, and so does a new empty project. One per project; leaving the DAW closes it.
import { sheet, sheets } from "$lib/dialog.svelte";
import Chords from "./Chords.svelte";
import type { DawProject } from "./project.svelte";

const ours = (project: DawProject) => sheets.stack.filter((s) => s.body === Chords && s.props?.project === project);

/** Open the chord editor for this project, unless it is already open. */
export function openChords(project: DawProject) {
  if (ours(project).length) return;
  return sheet({ title: "Chords", confirm: "", cancel: "Close", wide: true, body: Chords, props: { project } });
}

/** Leaving the DAW closes its chord editor. */
export function closeChords(project: DawProject) {
  for (const s of ours(project)) s.resolve(null);
}
