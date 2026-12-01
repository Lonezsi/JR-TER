/* Desktop mode: this page is open in the JRITER.exe window, not in a browser tab.
 *
 * The window is opened at  #/?desktop=PORT-KEY. This module runs before anything else is
 * imported (main.ts lists it first), keeps the pair, and takes it out of the address before
 * the router reads it. After that the page can call the tray app on 127.0.0.1 with the key
 * in a header. The tray refuses anybody else: wrong key, wrong page, wrong Host.
 *
 * It is a mode of the same UI, not another UI: nothing here changes what the page does
 * outside the window, and nothing below runs when there is no key. */
import { takeDesktop } from "./desktopHash";

const STORE = "jriter.desktop";

export interface DesktopState {
  app: string;
  version: string;
  paused: boolean;
  interval: number;
  folders: { path: string; missing: boolean }[];
  last: { kind?: string; text?: string; at?: number };
  logon: boolean;
  fl: boolean;
  plugalyzer: boolean;
  jobs: { id: string; title: string; done: boolean }[];
  welcomed: boolean;
  setup: { fl_projects: string; fl_mode: string; samples_dir: string; samples_mode: string; guess_fl: string; guess_packs: string };
}

export const desktop = $state<{ on: boolean; port: number; key: string; state: DesktopState | null; reachable: boolean }>({
  on: false, port: 0, key: "", state: null, reachable: true,
});

function boot() {
  try {
    const got = takeDesktop(location.hash);
    if (got) {
      localStorage.setItem(STORE, JSON.stringify({ port: got.port, key: got.key }));
      history.replaceState(history.state, "", location.pathname + location.search + got.hash);
    }
    const saved = JSON.parse(localStorage.getItem(STORE) || "null");
    if (saved && Number.isInteger(saved.port) && typeof saved.key === "string" && saved.key) {
      desktop.on = true; desktop.port = saved.port; desktop.key = saved.key;
      document.documentElement.dataset.desktop = "";
    }
  } catch { /* no storage: it is a plain page */ }
}
boot();

async function send(path: string, init: RequestInit): Promise<any> {
  const res = await fetch(`http://127.0.0.1:${desktop.port}${path}`, {
    ...init, cache: "no-store",
    headers: { "X-Jriter-Desktop": desktop.key, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(res.status === 403 ? "forbidden" : (await res.json().catch(() => ({}))).error || String(res.status));
  return res.json();
}

/** Ask the tray app. Throws if it is not there or does not accept this window's key. */
export const peek = (path: string) => send(path, { method: "GET" });
export const call = (path: string, body: unknown = {}) => send(path, { method: "POST", body: JSON.stringify(body) });

/** A file from this PC as bytes (a one-shot the welcome asked to copy). Throws if the tray refuses. */
export async function fetchBytes(path: string): Promise<Blob> {
  const res = await fetch(`http://127.0.0.1:${desktop.port}${path}`, { cache: "no-store", headers: { "X-Jriter-Desktop": desktop.key } });
  if (!res.ok) throw new Error(String(res.status));
  return res.blob();
}

export async function refresh() {
  if (!desktop.on) return;
  try { desktop.state = await peek("/state"); desktop.reachable = true; }
  catch { desktop.reachable = false; }
}

if (desktop.on) {
  refresh();
  setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 5000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
}
