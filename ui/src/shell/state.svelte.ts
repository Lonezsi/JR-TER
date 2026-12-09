/* The shell's own state: whether the sidebar is put away, whether the palette is open,
 * what is waiting in the inbox. Kept apart from the components so a key, a menu or the
 * palette can change any of it without reaching into a component. */
import { store } from "$lib/util";
import { get } from "$lib/api";
import { has } from "$lib/app.svelte";
import type { Album, Message, Playlist, Render, Song } from "$lib/types";

const RAIL_KEY = "jriter.rail.shut";

/** What a page puts in the top bar on a phone, between the menu and New (the DAW: its name and actions). */
export const topBar = $state<{ content: import("svelte").Snippet | null }>({ content: null });

export const shell = $state({
  /** A deliberate choice on a wide screen, remembered per browser. */
  railShut: store.raw(RAIL_KEY) === "1",
  /** The phone's slide-over menu. Never remembered: it always starts out of the way. */
  drawer: false,
  palette: false,
  paletteSeed: "",
  /** The queue and A/B panel over the player. */
  nowPlaying: false,
  keys: false,
  /* The real answer from the first frame: starting false laid a phone out wide, then slid it in. */
  narrow: typeof window !== "undefined" && (window.innerWidth <= 900 || matchMedia("(max-width: 900px)").matches),
  waiting: 0,
  /** The inbox's notification: renders that arrived since you last opened the inbox. */
  fresh: 0,
  /** Messages (shares, joins, guest edits, notices) newer than the last time the Messages tab was open. */
  news: 0,
  messages: [] as Message[],
  /** The newest renders still waiting, for the sidebar. From the same answer as the count. */
  renders: [] as Render[],
  /** Every song, most recently touched first, for the sidebar's Songs section and pins. */
  songs: [] as Song[],
  albums: [] as Album[],
  playlists: [] as Playlist[],
  updateReady: false,
  updateNote: "",
});
if (typeof document !== "undefined") document.documentElement.toggleAttribute("data-narrow", shell.narrow);

/* Is this a phone sized window. One answer, asked of the window itself and written on
 * <html> for the stylesheet, so the layout numbers and the components always agree.
 * Watched three ways because each one is missed somewhere: a media query's change event
 * does not fire in every embedded browser, and a resize does not fire on a zoom. */
const NARROW = "(max-width: 900px)";
export function watchNarrow(): () => void {
  const query = matchMedia(NARROW);
  const set = () => {
    const narrow = query.matches || window.innerWidth <= 900;
    if (narrow !== shell.narrow) {
      shell.narrow = narrow;
      if (!narrow) shell.drawer = false;
    }
    document.documentElement.toggleAttribute("data-narrow", narrow);
  };
  set();
  query.addEventListener("change", set);
  window.addEventListener("resize", set);
  window.addEventListener("orientationchange", set);
  return () => {
    query.removeEventListener("change", set);
    window.removeEventListener("resize", set);
    window.removeEventListener("orientationchange", set);
  };
}

export function toggleRail() {
  if (shell.narrow) { shell.drawer = !shell.drawer; return; }
  shell.railShut = !shell.railShut;
  store.setRaw(RAIL_KEY, shell.railShut ? "1" : "0");
}

export function openPalette(seed = "") {
  shell.paletteSeed = seed;
  shell.palette = true;
}

/** How many renders are still waiting to be told what they are. Read from the server
 *  rather than counted in the page, because the desktop client adds to that list too. */
export async function refreshWaiting() {
  if (!has("renders")) { shell.waiting = 0; shell.fresh = 0; shell.renders = []; return; }
  try {
    const data = await get("/api/renders");
    const list: Render[] = data.renders || [];
    shell.waiting = data.waiting || 0;
    shell.renders = list.slice(0, 6);
    newest = list.reduce((m, r) => Math.max(m, Number(r.created_at) || 0), 0);
    // The first time on this browser, what is already waiting is not news.
    if (seenAt === null) inboxSeen();
    shell.fresh = list.filter((r) => (Number(r.created_at) || 0) > (seenAt ?? 0)).length;
  } catch { /* keep the old number */ }
}

/* What counts as new: arrived after the newest render you had when you last opened the
 * inbox. Per browser; a render that's still waiting stays in the inbox, it just stops
 * being a notification once you've seen it there. */
const SEEN = "jriter.inbox.seen";
let seenAt: number | null = store.get<number | null>(SEEN, null);
let newest = 0;
/** The inbox is open: everything in it now has been seen. */
export function inboxSeen() {
  if (seenAt !== null && seenAt >= newest) { shell.fresh = 0; return; }
  seenAt = newest;
  store.set(SEEN, seenAt);
  shell.fresh = 0;
}

/** The Inbox's Messages: who shared, joined or changed what. Worked out by the server from
 *  what already exists, so this is only a read. */
export async function refreshMessages() {
  try {
    const list: Message[] = (await get("/api/inbox/messages")).messages || [];
    shell.messages = list;
    msgNewest = list.reduce((m, x) => Math.max(m, Number(x.at) || 0), 0);
    // The first time on this browser, what is already there is not news.
    if (msgSeenAt === null) messagesSeen();
    shell.news = list.filter((x) => (Number(x.at) || 0) > (msgSeenAt ?? 0)).length;
  } catch { /* keep the old number */ }
}

const MSG_SEEN = "jriter.inbox.messages.seen";
let msgSeenAt: number | null = store.get<number | null>(MSG_SEEN, null);
let msgNewest = 0;
/** What was already seen before this look, so the tab can mark the rows that are new.
 *  A browser that never looked has no news: everything counts as seen. */
export const messagesSeenAt = () => msgSeenAt ?? Number.MAX_SAFE_INTEGER;
/** The Messages tab is open: everything in it now has been seen. */
export function messagesSeen() {
  if (msgSeenAt !== null && msgSeenAt >= msgNewest) { shell.news = 0; return; }
  msgSeenAt = msgNewest;
  store.set(MSG_SEEN, msgSeenAt);
  shell.news = 0;
}

export async function refreshSongs() {
  try {
    const list: Song[] = (await get("/api/songs")).songs || [];
    shell.songs = list.sort((a, b) => Number((b as any).updated_at || 0) - Number((a as any).updated_at || 0));
  } catch { /* keep */ }
}

export async function refreshAlbums() {
  if (!has("albums")) { shell.albums = []; return; }
  try { shell.albums = (await get("/api/albums")).albums || []; } catch { /* keep */ }
}

/** Playlists of your own. An album's own is reached through the album, which is where
 *  the songs in it are decided: listing it separately would be two doors to one room. */
export async function refreshPlaylists() {
  if (!has("playlists")) { shell.playlists = []; return; }
  try {
    shell.playlists = ((await get("/api/playlists")).playlists || []).filter((p: Playlist) => !p.album_id);
  } catch { /* keep */ }
}
