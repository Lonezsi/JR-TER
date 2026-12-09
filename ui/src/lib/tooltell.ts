/* Tool tips: the short toast that says what a tool does. Shown the first time a tool is
 * picked in this page load, and again whenever it is clicked while already picked. */
import { toast } from "$lib/toast.svelte";

const told = new Set<string>();

export function tellTool(key: string, text: string | undefined, again = false) {
  if (!text) return;
  if (again || !told.has(key)) { told.add(key); toast(text); }
}
