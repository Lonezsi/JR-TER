// wamhost.js: loads Web Audio Module (WAM 2) plugins into the mixer. A browser cannot run VST files,
// WAM is the web's version of them: a plugin is a script at an address that makes an audio node.
//
//   sitesReady()      a promise that settles once the approved sites have been read from the server
//   allowed(url)      may this account load that plugin? (same-server paths always; any other
//                     address only after allow() was pressed for its site)
//   allow(url)        approve the site of that address (a promise: true when the server kept it)
//   forget(url)       take it back (a promise, true when done)
//   loadPlugin(ctx, url, state) -> { node, name, getState(), gui(), destroy() }
//
// A plugin is someone else's code running in the page with your sign-in, so nothing loads
// until the person has approved its site. The approved sites are kept by the server, per
// account (/api/daw/plugin-sites), and are never part of a song. The server also puts them into
// the Content-Security-Policy of this account's app page, and a page's policy is fixed when it
// loads: so a site approved or forgotten now takes effect after a reload, which the caller does.
// The host side of WAM comes from ./vendor/wam/sdk.js (see the README beside it).
// Plugins are duck-typed: the module's default export has createInstance(groupId, ctx, state),
// and the instance has audioNode and, optionally, getState(), createGui(), destroy().
import { pluginOrigin } from "./mixer.js";

const API = "/api/daw/plugin-sites";
let sites = [];
let loaded = null;
// Signed out, or a guest library with no such endpoint: no sites, and nothing but this server's plugins.
const take = (r) => r.json().then((j) => { sites = Array.isArray(j && j.sites) ? j.sites : []; return true; });
export const sitesReady = () => (loaded ||= fetch(API, { credentials: "same-origin" })
  .then((r) => (r.ok ? take(r) : false)).catch(() => false).then(() => undefined));

export const allowed = (url) => {
  const o = pluginOrigin(url);
  return o === "" || sites.includes(o);
};
export async function allow(url) {
  const o = pluginOrigin(url);
  if (!o) return false;
  try {
    const r = await fetch(API, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ site: o }) });
    return r.ok && (await take(r));
  } catch { return false; }
}
export async function forget(url) {
  const o = pluginOrigin(url);
  if (!o) return false;
  try {
    const r = await fetch(API + "?site=" + encodeURIComponent(o), { method: "DELETE", credentials: "same-origin" });
    return r.ok && (await take(r));
  } catch { return false; }
}

// One WAM host group per audio context (the SDK adds its worklet once).
const groups = new WeakMap();
async function hostGroup(ctx) {
  if (!groups.has(ctx)) {
    groups.set(ctx, (async () => {
      try {
        const { initializeWamHost } = await import("./vendor/wam/sdk.js");
        // The SDK's worklet can wait on a suspended context; plugins that do not use the group still load without it.
        return await Promise.race([initializeWamHost(ctx).then((g) => g[0]), new Promise((r) => setTimeout(() => r(""), 4000))]);
      } catch { return ""; } // no AudioWorklet: simple plugins may still load
    })());
  }
  return groups.get(ctx);
}

export async function loadPlugin(ctx, url, state) {
  const group = await hostGroup(ctx);
  const mod = await import(/* @vite-ignore */ new URL(url, location.href).href);
  const W = mod.default;
  if (!W || typeof W.createInstance !== "function") throw new Error("That address is not a Web Audio Module.");
  const inst = await W.createInstance(group, ctx, state == null ? undefined : state);
  const node = inst && inst.audioNode;
  if (!node) throw new Error("The plugin made no audio.");
  return {
    node,
    name: String(inst.name || (inst.descriptor && inst.descriptor.name) || W.name || url).slice(0, 80),
    getState: async () => {
      if (typeof node.getState === "function") return node.getState();
      if (typeof inst.getState === "function") return inst.getState();
      return null;
    },
    gui: async () => (typeof inst.createGui === "function" ? inst.createGui() : null),
    destroy() {
      try { if (typeof inst.destroyGui === "function") inst.destroyGui(); } catch { /* gone anyway */ }
      try { if (typeof node.destroy === "function") node.destroy(); } catch { /* gone anyway */ }
    },
  };
}
