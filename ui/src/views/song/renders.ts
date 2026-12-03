/* A song's renders, as one menu. There is no Renders tab any more: Arrange picks which render
 * it arranges from this menu, and everything the old list did (play, make current, rename,
 * download, open in the DAW, delete, add one) is in here, each render with its own submenu. */
import type { MenuItem } from "$lib/menu.svelte";
import { go, href } from "$lib/router.svelte";
import { hidden } from "$lib/later.svelte";
import { has } from "$lib/app.svelte";
import { time, ymd } from "$lib/util";
import type { Version } from "$lib/types";
import type { SongStore } from "./song.svelte";
import * as act from "./actions";
import { troubleOf, versionName } from "./helpers";

export const rendersOf = (song: SongStore) =>
  [...song.versions].filter((v) => !hidden(`version:${v.id}`)).sort((a, b) => (b.n ?? 0) - (a.n ?? 0));

const nameOf = (v: Version) =>
  v.label || (v.filename ? v.filename.replace(/\.[a-z0-9]{2,4}$/i, "") : "") || versionName(v);

/** What you can do to one render. */
export function renderItems(song: SongStore, v: Version): MenuItem[] {
  const edit = !song.guest;
  const bad = troubleOf(v);
  const current = song.current?.id === v.id;
  return [
    { label: "Play", icon: "play", disabled: !!bad && bad.short !== "silent", run: () => song.playVersion(v) },
    edit ? { divider: true } : null,
    edit ? { label: current ? "Arranging this one" : "Arrange this one", icon: "star", disabled: current, run: () => act.makeCurrent(song, v) } : null,
    edit ? { label: "Rename the label", icon: "edit", run: () => act.renameLabel(song, v) } : null,
    { label: "Download", icon: "download", run: () => act.downloadVersion(song, v) },
    v.has_daw ? { label: "Open in the DAW", icon: "wave", run: () => go(`${href.daw(song.id)}?version=${encodeURIComponent(String(v.id))}`) } : null,
    edit ? { divider: true } : null,
    edit ? { label: "Delete", icon: "trash", danger: true, run: () => act.deleteVersion(song, v) } : null,
  ] as MenuItem[];
}

/** The render picker: which one Arrange works on, then adding and managing them. */
export function renderMenu(song: SongStore, add?: () => void): MenuItem[] {
  const edit = !song.guest;
  const rows = rendersOf(song);
  const cur = song.current?.id;
  return [
    { group: "Arrange which render" },
    ...rows.map((v) => {
      const bad = troubleOf(v);
      return {
        label: `${versionName(v)} · ${nameOf(v)}`, checked: v.id === cur,
        sub: [ymd(v.created_at), v.duration ? time(v.duration) : "", bad ? bad.short : ""].filter(Boolean).join(" · "),
        disabled: !edit && v.id !== cur,
        run: () => { if (edit && v.id !== cur) void act.makeCurrent(song, v); },
      };
    }),
    rows.length ? { divider: true } : null,
    edit && add ? { label: "Add a render", icon: "upload", run: add } : null,
    edit && has("renders") ? { label: "From the inbox", icon: "inbox", run: () => act.takeFromInbox(song) } : null,
    rows.length ? { label: "Each render", icon: "list", items: rows.map((v) => ({ label: `${versionName(v)} · ${nameOf(v)}`, items: renderItems(song, v) })) } : null,
  ] as MenuItem[];
}
