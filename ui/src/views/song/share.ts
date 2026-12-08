/* The share flow: who, then (for a link) the link itself. */
import { get, post, attempt } from "$lib/api";
import { emit } from "$lib/bus";
import { sheet } from "$lib/dialog.svelte";
import { toast } from "$lib/toast.svelte";
import type { SongStore } from "./song.svelte";
import ShareSheet from "./ShareSheet.svelte";
import LinkSheet from "./LinkSheet.svelte";

export async function shareSong(song: SongStore) {
  if (!song.song) return;
  const state = await attempt(() => get(`/api/shares?song=${song.id}`));
  if (!state) return;
  const answer = await sheet<{ handle: string; as_name: string; listen?: boolean; expires_at?: number }>({
    title: `Share ${song.song.title}`,
    sub: "Give them the song to work on, or a link that only lets anyone listen. Nothing else of yours is open, "
       + "and what a friend edits becomes their own copy rather than changing yours.",
    confirm: "", cancel: "",
    body: ShareSheet, props: { people: state.people || [], already: state.shares || [] },
  });
  if (!answer) return;
  if (answer.listen) {
    const made = await attempt(() => post(`/api/songs/${song.id}/listen-links`, { expires_at: answer.expires_at }));
    if (!made) return;
    emit("shares:changed");
    await sheet({
      title: "Send this link",
      sub: "Anyone with it can listen to this song, without signing in. Nothing else of yours is open to them.",
      confirm: "", cancel: "", body: LinkSheet, props: { url: location.origin + made.path, again: true },
    });
    toast("Link made");
    return;
  }
  const made = await attempt(() => post("/api/shares", {
    song: Number(song.id), handle: answer.handle, as_name: answer.as_name,
  }), answer.handle ? "Shared." : "");
  if (!made) return;
  emit("shares:changed");
  if (!made.token) return;
  await sheet({
    title: "Send this link",
    sub: "Whoever opens it gets this song: they only type their name, and that makes them an account here. It works once.",
    confirm: "", cancel: "", body: LinkSheet, props: { url: location.origin + made.path },
  });
  toast("Link made");
}
