/* Tool tips: the short toast that says what a tool does. Picking a tool never says anything
 * (picking it is the point); clicking the tool that is already picked asks "what is this?",
 * and that is when it answers. */
import { toast } from "$lib/toast.svelte";

export function tellTool(_key: string, text: string | undefined, again = false) {
  if (text && again) toast(text);
}
