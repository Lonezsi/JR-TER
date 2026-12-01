// thispc.js: the sounds on this PC, read through the JRITER desktop window's local endpoint.
//
//   desktopPair()        { port, key } when this page was opened by the desktop window, else null
//   pcSounds()           the linked folder's sounds, as Browser rows (src "pc:Drums/Kick.wav")
//   pcBytes(src)         one sound's bytes, straight from this PC
//   keepPcSound(s, have) the one-shot in the library for a This PC sound (uploads that one sound, once)
// Browsing and hearing upload nothing. A song never stores a "pc:" source: it would not play on any other
// device, so a sound that goes into a song is first kept in My one-shots (keepPcSound) and used from there.
// The window keeps its address and key in localStorage ("jriter.desktop", see ui/src/lib/desktop.svelte.ts);
// the endpoint refuses any other page, key or Host. Same origin as the library, so the DAW can read it.

export const PC = "pc:";
export const isPc = (src) => typeof src === "string" && src.startsWith(PC);
export const pcSrc = (rel) => PC + rel;
export const relOf = (src) => String(src).slice(PC.length);

export function desktopPair(storage) {
  try {
    const s = storage || globalThis.localStorage;
    const v = JSON.parse(s.getItem("jriter.desktop") || "null");
    if (v && Number.isInteger(v.port) && v.port > 0 && typeof v.key === "string" && v.key) return { port: v.port, key: v.key };
  } catch { /* no storage, or not JSON: a plain page */ }
  return null;
}

async function ask(path) {
  const p = desktopPair();
  if (!p) throw new Error("tray");
  let r;
  try { r = await fetch(`http://127.0.0.1:${p.port}${path}`, { cache: "no-store", headers: { "X-Jriter-Desktop": p.key } }); }
  catch { throw new Error("tray"); }
  if (!r.ok) throw new Error(r.status === 403 ? "tray" : "The tray app said " + r.status + ".");
  return r;
}

const bare = (n) => String(n).replace(/\.[^.]*$/, "").trim().split(/\s+/).join(" ").slice(0, 80);

export async function pcSounds() {
  const j = await (await ask("/samples")).json();
  return (j.sounds || []).map((x) => ({ kind: "oneshot", name: bare(x.name), file: x.name, folder: x.folder || "", src: pcSrc(x.path), seconds: 0, pc: true }));
}

export async function pcBytes(src) {
  return (await ask("/samples/file?path=" + encodeURIComponent(relOf(src)))).arrayBuffer();
}

// `have` is library.js mySamples(): a sound with the same folder and name is reused, not uploaded again.
export async function keepPcSound(sound, have) {
  const same = (have || []).find((x) => x.folder === sound.folder && x.name === sound.name);
  if (same) return same;
  const bytes = await pcBytes(sound.src);
  const r = await fetch("/api/samples", { method: "POST", credentials: "include", body: bytes, headers: {
    "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(sound.file || sound.name), "X-Folder": encodeURIComponent(sound.folder || ""), "X-Duration": "0" } });
  if (r.status === 401 || r.status === 403) throw new Error("Sign in to JR!TER to keep a sound from this PC.");
  if (!r.ok) throw new Error("The library would not take it (" + r.status + ").");
  const j = await r.json();
  return { kind: "oneshot", id: j.sample.id, name: j.sample.name || sound.name, folder: sound.folder || "", src: `/api/samples/${j.sample.id}/audio`, seconds: j.sample.duration || 0 };
}
