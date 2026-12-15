<!-- The DAW's Mixer, inside the app (#/daw?v=mixer), on the one
     project and the one sound graph (web/daw/mixer.js, mixgraph.js).

     Master first, then a strip per track (1, 2, 3...), then the buses ("inserts", as many as you
     add) and a dashed Insert tile to make another. Each strip is a thin dark well: its number and name, pan
     and width as knobs (width: 0 is mono, 100 as it is, 200 wide), a meter beside its fader, mute (and solo
     for a track), the routing arrow, and at the very foot a grip: drag it sideways (or Alt+Left/Right) to
     reorder the tracks among themselves, or the inserts among themselves (everything that points at a strip
     follows it: notes, clips, outputs, sends, sidechains, automation).
     Hold a strip's name or its arrow (or right click) while another is picked for the sidechain menu: duck
     the strip you hold under the picked one (a Sidechain or Multiband sidechain effect keyed by it). Pick a strip and every strip it can feed shows
     its arrow: click to send there (a track to a bus; the send's amount is the slider under the
     arrow; from a bus, click makes it the bus's output), double-click to make it the main output.
     A route that would go round in a loop is never offered.

     Beside the strips, the picked strip: where it goes, its plugins (Web Audio Modules, by their
     address), its sound scripts (DspCard, web/daw/dsp.js) and its effects. The effects are FxChain, the one effects editor the whole app uses;
     web/daw/fxops.js is the DAW's side of it. Model and maths: web/daw/mixer.js.

     Keys, as FL's mixer: Left and Right (or h and l) step through the strips; Ctrl+C and Ctrl+V
     copy one strip's effects onto another; Delete empties the picked strip's effects. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { tick as settle } from "svelte";
  import { overlay } from "$lib/glass/glass.svelte";
  import LensLight from "$lib/glass/LensLight.svelte";
  import Icon from "$ui/Icon.svelte";
  import { dropTarget } from "$lib/dragdrop.svelte";
  import { zoneTarget } from "./drops";
  import Slider from "$ui/Slider.svelte";
  import Switch from "$ui/Switch.svelte";
  import Knob from "$ui/Knob.svelte";
  import { reorder } from "../library/reorder";
  import Dropdown from "$ui/Dropdown.svelte";
  import FxChain from "$lib/fx/FxChain.svelte";
  import { DAW_ADDABLE } from "$lib/audio/rack";
  import { showMenu, contextMenu, type MenuItem } from "$lib/menu.svelte";
  import { DSP_PRESETS } from "../../../../web/daw/dsp.js";
  import DspCard from "./DspCard.svelte";
  import { channelOf, saved as savedChannels, save as saveChannel, forget as forgetChannel, clip, toFile, fromText, type Channel } from "./channels";
  import { prompt } from "$lib/dialog.svelte";
  import { newUnit } from "$lib/audio/rack";
  import type { SoundData } from "$lib/types";
  import { toast } from "$lib/toast.svelte";
  import { chainData, chainOps } from "../../../../web/daw/fxops.js";
  import { moveTrack } from "../../../../web/daw/pattern.js";
  import { FX, MAX_FX, MAX_BUSES, slot, moveBus, WAM_STATE_MAX, newFx, moveFx, ensureMix, addBus, removeBus, canRoute, wamUrl, pluginOrigin, ownCard,
           type MixFx, type Mixer as MixModel, type MixTrack } from "../../../../web/daw/mixer.js";
  import { allowed, allow, forget, sitesReady } from "../../../../web/daw/wamhost.js";
  import type { PluginStatus } from "../../../../web/daw/transport.js";
  import type { DawSong } from "../../../../web/daw/preview";
  import SoundPicker from "./SoundPicker.svelte";
  import type { DawProject } from "./project.svelte";

  let { project }: { project: DawProject } = $props();

  type Song = DawSong & { mixer: MixModel; tracks: MixTrack[] };
  type Kind = "m" | "t" | "b";
  interface Who { id: string; kind: Kind; i: number; obj: { volume?: number; pan?: number; mute?: boolean; solo?: boolean; out?: string; name?: string; sends?: number[]; fx: MixFx[] }; label: string }

  const db = (v: number) => (v <= 0.0005 ? "-∞" : (20 * Math.log10(v) >= 0 ? "+" : "") + (20 * Math.log10(v)).toFixed(1));
  const panWords = (p: number) => (Math.abs(p) < 0.01 ? "C" : Math.round(Math.abs(p) * 100) + (p < 0 ? "L" : "R"));
  const mixed = (): Song => ensureMix(project.song) as Song;

  // What an id points at: "m" the master, "t<i>" a track, "b<i>" a bus.
  function who(song: Song, id: string): Who | null {
    if (id === "m") return { id, kind: "m", i: -1, obj: song.mixer.master, label: "Master" };
    const i = +id.slice(1);
    if (id[0] === "b" && song.mixer.buses[i]) return { id, kind: "b", i, obj: song.mixer.buses[i], label: song.mixer.buses[i].name };
    if (id[0] === "t" && song.tracks[i]) return { id, kind: "t", i, obj: song.tracks[i], label: song.tracks[i].name };
    return null;
  }
  // Can `from` feed `to`? Any strip into any other (track or bus), never itself, never round a loop.
  const canFeed = (song: Song, from: string, to: string) => canRoute(song as never, from, to);

  // The picked strip. A pick that's gone (a track deleted elsewhere) falls back to the picked track.
  let pick = $state("t0");
  const cur = $derived.by(() => {
    void project.rev;
    const song = mixed();
    if (who(song, pick)) return pick;
    return song.tracks.length ? "t" + Math.min(project.sel, song.tracks.length - 1) : "m";
  });
  function pickStrip(id: string) {
    pick = id;
    if (id[0] === "t") project.sel = +id.slice(1);
  }

  // A plugin's status is the sound graph's; it changes without an edit, so look again now and then.
  let tick = $state(0);
  // Which sites are approved is the server's; until it has said, no plugin is called "blocked".
  let sitesKnown = $state(false);
  sitesReady().then(() => { sitesKnown = true; tick++; });
  // Opening the Mixer makes the sound graph match the song, so a saved plugin starts loading at once
  // (it used to wait for the next edit or a press of Play).
  onMount(() => { project.tp.syncGains(); });
  const stateWords: Record<string, string> = { loading: "Loading…", on: "Loaded", blocked: "Not allowed here yet", failed: "Would not load" };
  function statusOf(f: MixFx): { status: string; error: string; entry: PluginStatus | null } {
    const l = project.plugins();
    const x = l.find((p) => p.fx === f) || l.find((p) => p.fx.url === f.url) || null;
    if (x) return { status: x.status, error: x.error, entry: x };
    return { status: !f.url ? "empty" : allowed(f.url) ? "loading" : "blocked", error: "", entry: null };
  }

  // Everything on screen, read again on every edit.
  const view = $derived.by(() => {
    void project.rev; void tick; void project.playing; void sitesKnown;
    const song = mixed();
    const from = who(song, cur)!;
    const strip = (id: string, num: string | number) => {
      const w = who(song, id)!;
      const o = w.obj;
      const feeds = id !== "m" && (o.out || "m") !== "m" ? who(song, o.out!) : null;
      let route = null;
      if (canFeed(song, from.id, id)) {
        const main = (from.obj.out || "m") === id;
        const j = id[0] === "b" ? +id.slice(1) : -1;
        const send = from.kind === "t" && j >= 0 ? from.obj.sends?.[j] || 0 : 0;
        const tip = main ? "Main output of " + from.label
          : send > 0 ? "Sending from " + from.label + ". Click to stop, double-click to make it the main output"
          : from.kind === "t" && j >= 0 ? "Click to send " + from.label + " here, double-click to make it the main output"
          : "Click to make this the output of " + from.label;
        route = { on: main || send > 0, main, send, tip };
      }
      // is the picked strip the key of a sidechain effect on this one?
      const ducked = id !== from.id && o.fx.some((f) => (f.type === "sc" || f.type === "scmb") && f.src === from.id);
      return { id, num, kind: w.kind, label: w.label, volume: o.volume ?? 0.8, pan: o.pan ?? 0, width: (o as { width?: number }).width ?? 100, mute: !!o.mute, solo: !!o.solo,
               feeds: feeds ? feeds.label : "", route, ducked };
    };
    const strips = [strip("m", "M"), ...song.tracks.map((_, i) => strip("t" + i, i + 1)),
                    ...song.mixer.buses.map((_, i) => strip("b" + i, song.tracks.length + i + 1))];
    const outs = [{ value: "m", label: "Master" },
                  ...[...song.mixer.buses.map((b, i) => ({ value: "b" + i, label: b.name })),
                      ...song.tracks.map((t, i) => ({ value: "t" + i, label: (i + 1) + ". " + (t.name || "Track") }))]
                    .filter((o) => o.value === (from.obj.out || "m") || canFeed(song, from.id, o.value))];
    const plugins = from.obj.fx.map((f, i) => ({ f, i })).filter(({ f }) => f.type === "wam").map(({ f, i }) => {
      const st = statusOf(f);
      return { f, i, url: f.url || "", on: f.on, status: st.status, entry: st.entry,
               words: (f.name && st.status === "on" ? f.name : st.status === "empty" ? "No address yet" : stateWords[st.status] || "") + (st.error ? ": " + st.error : ""),
               blocked: sitesKnown && !!f.url && !allowed(f.url), trusted: sitesKnown && !!pluginOrigin(f.url) && allowed(f.url),
               host: pluginOrigin(f.url).replace(/^https?:\/\//, "") };
    });
    const scripts = from.obj.fx.map((f, i) => ({ f, i })).filter(({ f }) => f.type === "dsp").map(({ f, i }) => {
      const x = project.plugins().find((p) => p.fx.type === "dsp" && p.fx.id === f.id);
      return { f, i, problem: x && x.status === "failed" ? x.error : "" };
    });
    // the strips a sidechain effect on the picked strip may listen to: any that doesn't (through its own sound) come from it
    const keys = [...song.tracks.map((t, i) => ({ value: "t" + i, label: (i + 1) + ". " + (t.name || "Track") })),
                  ...song.mixer.buses.map((b, i) => ({ value: "b" + i, label: b.name }))].filter((k) => from.kind === "m" || canFeed(song, k.value, from.id));
    return { strips, keys, from, outs, plugins, scripts, buses: song.mixer.buses.length, full: from.obj.fx.length >= MAX_FX,
             data: chainData(from.obj.fx) as unknown as SoundData };
  });

  // A plugin that may still be loading: look again soon (a few tries at most, so one that never settles can't loop).
  let tries = 0;
  $effect(() => {
    if (!view.plugins.some((p) => p.url && allowed(p.url) && p.status === "loading")) { tries = 0; return; }
    if (tries++ >= 40) return;
    let gone = false;
    Promise.race([project.pluginsReady(), new Promise((r) => setTimeout(r, 250))]).then(() => { if (!gone) tick++; });
    return () => { gone = true; };
  });

  // The meters: -60 dB is an empty bar.
  const meter = (id: string) => {
    const l = project.levels;
    const d = !l ? -60 : id === "m" ? l.master : id[0] === "t" ? l.tracks[+id.slice(1)] ?? -60 : l.buses?.[+id.slice(1)] ?? -60;
    return Math.round(Math.max(0, Math.min(1, (d + 60) / 60)) * 100);
  };

  // ---- edits ---------------------------------------------------------------------------------------
  const edit = (id: string, fn: (w: Who, song: Song) => void) =>
    project.change(() => { const song = mixed(), w = who(song, id); if (w) fn(w, song); ensureMix(song); });
  const setVolume = (id: string, v: number) => edit(id, (w) => { w.obj.volume = v; });
  const setPan = (id: string, v: number) => edit(id, (w) => { w.obj.pan = v; });
  const setWidth = (id: string, v: number) => edit(id, (w) => { (w.obj as { width?: number }).width = v; });
  const widthWords = (v: number) => (v < 1 ? "Mono" : Math.round(v) + "%");
  const setSend = (to: string, v: number) => edit(cur, (w) => { if (w.kind === "t" && w.obj.sends) w.obj.sends[+to.slice(1)] = v; });
  const flip = (id: string, k: "mute" | "solo") => edit(id, (w) => { w.obj[k] = !w.obj[k]; });

  // A route arrow: wait a moment, since a second click makes it a double-click ("main output").
  let routeTimer: ReturnType<typeof setTimeout> | undefined;
  function routeClick(to: string) {
    clearTimeout(routeTimer);
    routeTimer = setTimeout(() => edit(cur, (w) => {
      if (w.kind === "t" && to[0] === "b") {
        const j = +to.slice(1);
        if ((w.obj.out || "m") === to) { w.obj.out = "m"; return; }
        w.obj.sends![j] = w.obj.sends![j] > 0 ? 0 : 0.8;
        return;
      }
      w.obj.out = (w.obj.out || "m") === to && to !== "m" ? "m" : to;
    }), 220);
  }
  function routeMain(to: string) {
    clearTimeout(routeTimer);
    const before = project.snap();
    let said = "";
    edit(cur, (w, song) => {
      w.obj.out = to;
      if (w.kind === "t" && to[0] === "b") w.obj.sends![+to.slice(1)] = 0;
      said = w.label + " goes to " + (who(song, to)?.label ?? "the master") + ".";
    });
    toast(said, "", { label: "Undo", run: () => project.restore(before) });
  }
  const anySolo = $derived(view.strips.some((x) => x.solo));
  const setOut = (to: string) => edit(cur, (w) => { w.obj.out = to; });

  // Drag a strip's grip: tracks move among tracks, inserts among inserts, and the picked strip stays picked.
  function moveStrip(kind: "t" | "b", from: number, to: number) {
    const was = pick, sel = project.sel;
    project.change((s) => { if (kind === "t") moveTrack(s as never, from, to); else moveBus(s as never, from, to); });
    if (was[0] === kind) pick = kind + slot(+was.slice(1), from, to);
    if (kind === "t") project.sel = slot(sel, from, to);
  }

  // Hold a strip (or its arrow) with another picked: duck it under the picked one. Again takes it off.
  function sidechain(toId: string, type: "sc" | "scmb") {
    const src = cur, before = project.snap();
    let said = "";
    edit(toId, (w, song) => {
      const l = w.obj.fx, at = l.findIndex((f) => (f.type === "sc" || f.type === "scmb") && f.src === src);
      const from = who(song, src)?.label ?? "the picked strip";
      if (at >= 0) { l.splice(at, 1); said = w.label + " no longer ducks under " + from + "."; }
      else if (l.length >= MAX_FX) said = "That's the max, " + MAX_FX + " effects on a strip.";
      else { l.push({ ...newFx(type), src }); said = w.label + " ducks under " + from + ". Set the amount in its effects."; }
    });
    toast(said, "", { label: "Undo", run: () => project.restore(before) });
    pick = toId; if (toId[0] === "t") project.sel = +toId.slice(1);
  }
  function holdMenu(s: { id: string; label: string; route: unknown }): MenuItem[] | null {
    if (!s.route || s.id === "m" && false) return null;
    const song = mixed(), from = view.from.label;
    const has = (t: string) => who(song, s.id)?.obj.fx.some((f) => f.type === t && f.src === cur);
    return [
      { group: from + " → " + s.label },
      { label: has("sc") ? "Stop ducking " + s.label : "Sidechain: duck " + s.label + " under " + from, icon: "bolt", run: () => sidechain(s.id, "sc") },
      { label: has("scmb") ? "Stop multiband ducking" : "Multiband sidechain under " + from, icon: "bolt", run: () => sidechain(s.id, "scmb") },
      { divider: true },
      { label: "Send " + from + " here", icon: "send", disabled: view.from.kind !== "t" || s.id[0] !== "b", run: () => routeClick(s.id) },
      { label: "Make this the output of " + from, icon: "route", run: () => routeMain(s.id) },
    ];
  }

  function newBus() {
    let made: number | null = null;
    project.change((s) => { made = addBus(s, "Insert " + (s.tracks.length + mixed().mixer.buses.length + 1)); });
    if (made !== null) pick = "b" + made;
  }
  function dropBus() {
    const w = view.from;
    if (w.kind !== "b") return;
    project.removing(w.label + " taken out.", (s) => { removeBus(s, w.i); });
    pick = "m";
  }
  // Renaming in place: the pencil turns the name into its field; Enter or leaving it keeps it, Escape doesn't.
  let naming = $state(false);
  let nameEl = $state<HTMLInputElement>();
  async function startNaming() { naming = true; await settle(); nameEl?.focus(); nameEl?.select(); }
  function named(keep: boolean) {
    if (!naming) return;
    naming = false;
    const n = (nameEl?.value || "").trim().slice(0, 40);
    if (keep && n && n !== view.from.label) edit(cur, (w) => { if (w.kind !== "m") w.obj.name = n; });
  }
  const outName = $derived(view.outs.find((o) => o.value === (view.from.obj.out || "m"))?.label ?? "Master");
  function outMenu(e: MouseEvent) {
    const now = view.from.obj.out || "m";
    showMenu([{ group: `${view.from.label} goes to` },
      ...view.outs.map((o) => ({ label: o.label, icon: o.value === "m" ? "volume" : "route", checked: o.value === now, run: () => setOut(o.value) }))],
      { anchor: e.currentTarget as Element });
  }

  // ---- plugins ------------------------------------------------------------------------------------
  const fxAt = (i: number, fn: (f: MixFx, list: MixFx[]) => void) => edit(cur, (w) => { const f = w.obj.fx[i]; if (f) fn(f, w.obj.fx); });
  function addPlugin() {
    edit(cur, (w) => { const l = w.obj.fx; if (l.length < MAX_FX) l.splice(l.filter((f) => f.type === "wam").length, 0, newFx("wam")); });
  }
  function setUrl(i: number, el: HTMLInputElement) {
    const u = el.value.trim(), ok = wamUrl(u);
    if (u && !ok) { toast("A plugin address starts with https:// (or http://localhost, or is a path on this server)."); el.value = view.from.obj.fx[i]?.url || ""; return; }
    fxAt(i, (f) => { if (f.url !== ok) { f.url = ok; f.name = ""; f.state = null; } });
  }
  function movePlugin(i: number, by: -1 | 1) {
    const n = view.plugins.length;
    if (i + by < 0 || i + by >= n) return;
    edit(cur, (w) => { moveFx(w.obj.fx, i, i + by); });
  }
  const dropPlugin = (i: number) =>
    project.removing("Plugin removed.", () => { const w = who(mixed(), cur); w?.obj.fx.splice(i, 1); ensureMix(mixed()); });
  // ---- sound scripts ------------------------------------------------------------------------------
  function addScript(anchor: Element) {
    const add = (name: string, code: string) => edit(cur, (w) => {
      const l = w.obj.fx;
      if (l.length >= MAX_FX) return;
      l.splice(l.filter(ownCard).length, 0, { ...newFx("dsp"), name, code });
    });
    showMenu([{ group: "Start from" }, ...DSP_PRESETS.map((p) => ({ label: p.name, sub: p.code.split("\n")[0].replace(/^#\s*/, ""), run: () => add(p.name, p.code) })),
              { divider: true }, { label: "Empty script", icon: "plus", run: () => add("Script", "# out = in * 0.5\n") }], { anchor });
  }
  function editScript(i: number, fn: (f: MixFx) => void, said?: string) {
    const before = said ? project.snap() : "";
    fxAt(i, (f) => fn(f));
    if (said) toast(said, "", { label: "Undo", run: () => project.restore(before) });
  }
  function moveScript(n: number, by: -1 | 1) {
    const a = view.scripts[n], b = view.scripts[n + by];
    if (!a || !b) return;
    edit(cur, (w) => { const l = w.obj.fx; [l[a.i], l[b.i]] = [l[b.i], l[a.i]]; });
  }
  const dropScript = (i: number) =>
    project.removing("Script removed.", () => { const w = who(mixed(), cur); w?.obj.fx.splice(i, 1); ensureMix(mixed()); });

  // A page's security policy is fixed when it loads and the server adds the approved sites to it, so approving
  // (or forgetting) a site reloads the page; the project is kept first.
  async function trustSite(url: string, host: string, yes: boolean) {
    const done = yes ? await allow(url) : await forget(url);
    if (!done) { toast("Could not " + (yes ? "keep that site" : "forget that site") + ". Try again."); return; }
    project.save();
    toast(yes ? "Allowed " + host + ". Loading the page again so its plugins can load." : "Stopped trusting " + host + ". Loading the page again.");
    setTimeout(() => location.reload(), 600);
  }

  // A plugin's own window. Escape or a press outside closes it; its settings are kept in the song then.
  let win = $state<{ f: MixFx; inst: NonNullable<PluginStatus["inst"]> } | null>(null);
  let winBody = $state<HTMLElement | null>(null);
  let winClose = $state<HTMLButtonElement | null>(null);
  let winNote = $state("");
  function openPlugin(p: { f: MixFx; entry: PluginStatus | null }) {
    if (!p.entry?.inst || win) return;
    win = { f: p.f, inst: p.entry.inst };
    winNote = "";
  }
  $effect(() => {
    const w = win, host = winBody;
    if (!w || !host) return;
    winClose?.focus();
    w.inst.gui().then((gui) => { if (gui) host.append(gui); else winNote = "This plugin has no window of its own."; })
      .catch((e: Error) => { winNote = "The plugin's window would not open: " + (e?.message || "unknown error"); });
  });
  async function closePlugin() {
    if (!win) return;
    const { f, inst } = win;
    win = null;
    let state: unknown = null;
    try { state = await inst.getState(); } catch { /* keeps the old settings */ }
    if (state == null) return;
    if (JSON.stringify(state).length > WAM_STATE_MAX) { toast("This plugin's settings are too big to keep in the song."); return; }
    project.change(() => { f.state = JSON.parse(JSON.stringify(state)); });
  }

  // ---- the channel: copy, paste, save and load a strip's volume, pan, width and effects (channels.ts) ----
  // The menu opens from the ⋯ by the strip's name, and with a right click or a long press on the name row.
  function putChannel(c: Channel, said: string) {
    const before = project.snap();
    edit(cur, (w) => {
      // fresh ids, so a pasted effect never shares one with the strip it came from; the master keeps its own limiter's
      w.obj.fx = (JSON.parse(JSON.stringify(c.fx)) as MixFx[]).slice(0, MAX_FX)
        .map((f) => ({ ...f, id: w.kind === "m" && f.id === "master" ? "master" : newUnit("gain").id }));
      if (typeof c.volume === "number") w.obj.volume = c.volume;
      if (typeof c.pan === "number" && w.kind !== "m") w.obj.pan = c.pan;
      if (typeof c.width === "number") (w.obj as { width?: number }).width = c.width;
    });
    toast(said, "", { label: "Undo", run: () => project.restore(before) });
  }
  function putEffects(c: Channel, said: string) { putChannel({ fx: c.fx }, said); }
  async function copyChannel() {
    const w = view.from, c = channelOf(w.obj);
    clip.channel = c; clip.from = w.label;
    try { await navigator.clipboard?.writeText(toFile(w.label, c)); } catch { /* the copy here still works */ }
    toast(`${w.label} copied: its level, pan, width and ${c.fx.length} ${c.fx.length === 1 ? "effect" : "effects"}.`);
  }
  async function pasteClipboard() {
    let text = "";
    try { text = (await navigator.clipboard?.readText()) || ""; } catch { /* not allowed: say so below */ }
    const got = fromText(text);
    if (!got) { toast("The clipboard has no channel in it. Copy one from a strip's menu first."); return; }
    putChannel(got.channel, `${got.name} pasted onto ${view.from.label}.`);
  }
  async function saveAs() {
    const w = view.from;
    const named = await prompt({ title: "Save this channel", placeholder: w.label, value: w.label, confirm: "Save" });
    if (!named?.trim()) return;
    try { await saveChannel(named.trim(), channelOf(w.obj)); toast(`Saved “${named.trim()}”. It's in every song now.`); }
    catch { toast("That channel could not be saved (too many plugins or scripts in it?)."); }
  }
  function toDisk() {
    const w = view.from;
    const blob = new Blob([toFile(w.label, channelOf(w.obj))], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${w.label.replace(/[\\/:*?"<>|]+/g, " ").trim() || "channel"}.channel.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function fromDisk() {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".json,application/json,text/plain";
    input.onchange = async () => {
      const f = input.files?.[0]; if (!f) return;
      const got = fromText(await f.text());
      if (!got) { toast(`${f.name} is not a JR!TER channel.`); return; }
      putChannel(got.channel, `${got.name} loaded onto ${view.from.label}.`);
    };
    input.click();
  }
  function channelMenu(): MenuItem[] {
    const w = view.from, list = savedChannels(), c = clip.channel;
    return [
      { group: `${w.label}: the channel` },
      { label: "Copy", sub: "level, pan, width and effects", icon: "copy", run: copyChannel },
      { label: c ? `Paste ${clip.from}` : "Paste", sub: c ? `${c.fx.length} ${c.fx.length === 1 ? "effect" : "effects"}, and its level, pan and width` : "copy a channel first", icon: "paste", disabled: !c, run: () => c && putChannel(c, `${clip.from} pasted onto ${w.label}.`) },
      { label: "Paste only the effects", icon: "paste", disabled: !c, run: () => c && putEffects(c, `${clip.from}'s effects pasted onto ${w.label}.`) },
      { label: "Paste from the clipboard", sub: "a channel copied as text, here or in another tab", icon: "paste", run: pasteClipboard },
      { divider: true },
      { label: "Save as a channel…", sub: "kept with your account, in every song", icon: "save", run: () => setTimeout(saveAs, 0) },
      list.length
        ? { label: "Load a saved channel", icon: "save", sub: `${list.length} saved`, run: () => setTimeout(() => showMenu([
            { group: "Saved channels" },
            ...list.map((p) => ({ label: p.name, sub: `${p.channel.fx.length} ${p.channel.fx.length === 1 ? "effect" : "effects"}`, run: () => putChannel(p.channel, `${p.name} loaded onto ${view.from.label}.`) })),
            { divider: true as const },
            ...list.map((p) => ({ label: `Delete “${p.name}”`, icon: "trash", danger: true, faint: true, run: () => forgetChannel(p.name).then(() => toast(`“${p.name}” deleted.`)) })),
          ], { anchor: moreBtn ?? document.body }), 0) }
        : { label: "Load a saved channel", sub: "none saved yet", icon: "save", disabled: true },
      { divider: true },
      { label: "Save to a file", sub: "a text file you can keep or share", icon: "download", run: toDisk },
      { label: "Load from a file…", icon: "upload", run: fromDisk },
    ];
  }
  let moreBtn = $state<HTMLElement>();

  // ---- the effects: FxChain on the picked strip's list ---------------------------------------------
  let lastShape = "";
  const ops = chainOps({
    list: () => who(mixed(), cur)?.obj.fx ?? [],
    change: (fn, how) => {
      if (how === "shape") lastShape = project.snap();
      project.change((s) => { fn(); ensureMix(s); });
    },
    toast: (text, undo) => {
      const before = lastShape;
      toast(text, "", undo && before ? { label: "Undo", run: () => project.restore(before) } : undefined);
    },
  });

  // ---- keys ------------------------------------------------------------------------------------------
  let board: MixFx[] | null = null;
  function onkey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (e.defaultPrevented || t.closest("input, textarea, [contenteditable], .chain, [role=dialog], [role=slider]")) return;
    const mod = e.ctrlKey || e.metaKey;
    const step = !mod && !e.altKey ? (e.key === "ArrowLeft" || e.key === "h" ? -1 : e.key === "ArrowRight" || e.key === "l" ? 1 : 0) : 0;
    if (step) {
      const ids = view.strips.map((s) => s.id), at = Math.max(0, ids.indexOf(cur));
      pickStrip(ids[Math.max(0, Math.min(ids.length - 1, at + step))]);
      e.preventDefault();
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-strip="${cur}"] .mx-name`)?.focus());
      return;
    }
    const w = view.from;
    const key = e.key.toLowerCase();
    if (mod && key === "c" && !getSelection()?.toString()) {
      board = JSON.parse(JSON.stringify(w.obj.fx));
      toast(`${board!.length} ${board!.length === 1 ? "effect" : "effects"} copied from ${w.label}.`);
      e.preventDefault();
    } else if (mod && key === "v" && board) {
      const copy = JSON.parse(JSON.stringify(board)).slice(0, MAX_FX);
      edit(cur, (x) => { x.obj.fx = copy; });
      e.preventDefault();
    } else if (!mod && (e.key === "Delete" || e.key === "Backspace") && w.obj.fx.some((f) => w.kind !== "m" || f.id !== "master")) {
      // The master's limiter stays: it is what keeps the mix from clipping.
      project.removing(`${w.label}: effects taken out.`, () => {
        const x = who(mixed(), cur);
        if (x) x.obj.fx = x.kind === "m" ? x.obj.fx.filter((f) => f.id === "master") : [];
        ensureMix(mixed());
      });
      e.preventDefault();
    }
  }

  // The plugin window arrives as the app's sheets do: it rises on a phone, scales in on a desktop.
  function arrive(_node: Element, { out = false } = {}) {
    const narrow = matchMedia("(max-width: 640px)").matches;
    return {
      duration: out ? 160 : 300,
      easing: cubicOut,
      css: (t: number) => narrow
        ? `transform: translateY(${(1 - t) * 100}%);`
        : `transform: translateY(${(1 - t) * 12}px) scale(${0.97 + t * 0.03}); opacity: ${t};`,
    };
  }
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && win) { e.preventDefault(); closePlugin(); } }} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="mixer" role="group" aria-label="Mixer" onkeydown={onkey} data-daw="mixer">
  {#snippet card(s: (typeof view.strips)[number])}
    <div class="strip" class:sel={s.id === cur} class:silent={s.kind !== "m" && (s.mute || (anySolo && !s.solo))} class:master={s.kind === "m"} class:bus={s.kind === "b"} class:dest={!!s.route}
         data-strip={s.id} data-reorder-item={s.kind === "m" ? undefined : ""} use:dropTarget={zoneTarget(project, "strip", s.id)}>
      <button class="mx-name" data-row role="option" aria-selected={s.id === cur} onclick={() => pickStrip(s.id)}
              use:contextMenu={() => holdMenu(s)}
              title={s.label + (s.feeds ? " → " + s.feeds : "")}>
        <span class="num">{s.num}</span><span class="label">{s.label}</span>
      </button>
      {#if s.id[0] === "t"}<div class="snd"><SoundPicker {project} track={Number(s.id.slice(1))} compact /></div>{:else}<div class="snd blank" aria-hidden="true"></div>{/if}
      {#if s.kind === "m"}
        <div class="pan blank" aria-hidden="true"></div>
      {:else}
        <div class="pan" data-tip="Pan: {panWords(s.pan)} (double click for centre)">
          <Knob value={s.pan} min={-1} max={1} step={0.01} reset={0} bipolar size={30} label="{s.label} pan" format={panWords} oninput={(v) => setPan(s.id, v)} />
        </div>
      {/if}
      <div class="pan" data-tip="Stereo width: {widthWords(s.width)} (0 is mono, double click for 100%)">
        <Knob value={s.width} min={0} max={200} step={1} reset={100} size={30} label="{s.label} width" format={widthWords} oninput={(v) => setWidth(s.id, v)} />
      </div>
      <div class="mid">
        <div class="meter" aria-hidden="true"><i style:height="{meter(s.id)}%"></i></div>
        <input class="range fader" type="range" min="0" max="1" step="0.01" value={s.volume}
               style:--fill="{s.volume * 100}%" aria-label="{s.label} volume" aria-valuetext="{db(s.volume)} dB"
               title="{s.label}: {db(s.volume)} dB"
               oninput={(e) => setVolume(s.id, +e.currentTarget.value)}
               ondblclick={() => setVolume(s.id, 0.8)} />
      </div>
      <span class="db">{db(s.volume)}</span>
      <div class="ms">
        {#if s.kind === "m"}
          <!-- the master's limiter is a card in its effects (pick the master to see it), not a word here -->
        {:else}
          <button class="msb" class:on={s.mute} aria-pressed={s.mute} aria-label="Mute {s.label}" title="Mute" onclick={() => flip(s.id, "mute")}>M</button>
          {#if s.kind === "t"}
            <button class="msb solo" class:on={s.solo} aria-pressed={s.solo} aria-label="Solo {s.label}" title="Solo" onclick={() => flip(s.id, "solo")}>S</button>
          {/if}
        {/if}
      </div>
      <span class="out" aria-hidden="true">{s.feeds ? "→ " + s.feeds : ""}</span>
      <div class="foot">
        {#if s.route}
          <button class="route" class:on={s.route.on} class:main={s.route.main} aria-pressed={s.route.on}
                  aria-label={s.route.tip} data-tip={s.route.tip + ". Hold for sidechain"} data-route={s.id}
                  use:contextMenu={() => holdMenu(s)}
                  onclick={() => routeClick(s.id)} ondblclick={() => routeMain(s.id)}>
            <Icon name="route" size={14} />
          </button>
          {#if s.route.send > 0 && !s.route.main}
            <div class="send" title="Send from {view.from.label}: {db(s.route.send)} dB">
              <Slider value={s.route.send} min={0} max={1} step={0.01} reset={0.8} accent label="Send from {view.from.label}"
                      oninput={(v) => setSend(s.id, v)} />
            </div>
          {/if}
        {/if}
        {#if s.ducked}<span class="scb" data-tip="{s.label} ducks under {view.from.label} (sidechain)"><Icon name="bolt" size={11} />sc</span>{/if}
      </div>
      {#if s.kind === "m"}
        <span class="grip blank" aria-hidden="true"></span>
      {:else}
        <button type="button" class="grip" data-handle aria-label="Drag {s.label} to reorder it, or Alt and the arrow keys" data-tip="Drag to reorder">
          <Icon name="drag" size={16} />
        </button>
      {/if}
    </div>
  {/snippet}
  <div class="strips" role="listbox" aria-label="Strips" aria-orientation="horizontal">
    {@render card(view.strips[0])}
    <div class="grp" use:reorder={{ move: (a, b) => moveStrip("t", a, b), axis: "x", scroll: ".strips" }}>
      {#each view.strips.filter((s) => s.kind === "t") as s (s.id)}{@render card(s)}{/each}
    </div>
    <div class="grp" use:reorder={{ move: (a, b) => moveStrip("b", a, b), axis: "x", scroll: ".strips" }}>
      {#each view.strips.filter((s) => s.kind === "b") as s (s.id)}{@render card(s)}{/each}
    </div>
    <button class="strip add" type="button" onclick={newBus} disabled={view.buses >= MAX_BUSES}
            aria-label="Add an insert (a bus)" data-tip="Add an insert (a bus) to group tracks or send to">
      <Icon name="plus" size={18} /><span>Insert</span>
    </button>
  </div>

  <aside class="side" aria-label="{view.from.label}: routing and effects" use:dropTarget={zoneTarget(project, "strip", cur)}>
    <!-- The name, and what you do to the strip itself: rename it in place (the pencil), send it
         somewhere (the arrow; the menu ticks where it goes now), take an insert out. -->
    <div class="who" use:contextMenu={() => (naming ? null : channelMenu())}>
      {#if naming}
        <input class="field sm" bind:this={nameEl} type="text" value={view.from.label} maxlength="40" aria-label="Name of {view.from.label}"
               onkeydown={(e) => { if (e.key === "Enter") named(true); else if (e.key === "Escape") { e.stopPropagation(); named(false); } }} onblur={() => named(true)} />
      {:else}
        <b class="who-name">{view.from.label}</b>
      {/if}
      {#if view.from.kind !== "m"}
        {#if !naming}<button class="icon-btn sm" onclick={startNaming} aria-label="Rename {view.from.label}" data-tip="Rename"><Icon name="edit" size={15} /></button>{/if}
        <button class="icon-btn sm" onclick={outMenu} aria-haspopup="menu" aria-label="Where {view.from.label} goes: {outName}" data-tip="Goes to {outName}"><Icon name="route" size={15} /></button>
      {/if}
      <span class="gap"></span>
      <button class="icon-btn sm" bind:this={moreBtn} onclick={(e) => showMenu(channelMenu(), { anchor: e.currentTarget })} aria-haspopup="menu"
              aria-label="{view.from.label}: copy, paste, save or load the channel" data-tip="Copy, paste, save or load this channel"><Icon name="more" size={16} /></button>
      {#if view.from.kind === "b"}
        <button class="icon-btn sm" onclick={dropBus} disabled={view.buses <= 2} aria-label="Take this insert out"
                data-tip="Take this insert out; what went into it goes to the master"><Icon name="trash" size={15} /></button>
      {/if}
    </div>

    {#if view.plugins.length}
      <ul class="plugins" aria-label="Plugins">
        {#each view.plugins as p, n (p.f.id)}
          <li class="plugin" class:off={!p.on}>
            <div class="prow">
              <Switch checked={p.on} label="Plugin {n + 1} on or off" onchange={() => fxAt(p.i, (f) => { f.on = !f.on; })} />
              <input class="field sm url" type="text" value={p.url} placeholder="https://… plugin address" spellcheck="false"
                     aria-label="Plugin address, slot {n + 1}" onchange={(e) => setUrl(p.i, e.currentTarget)} />
            </div>
            <div class="prow">
              <span class="pst" data-st={p.status}>{p.words}</span>
              <span class="gap"></span>
              {#if p.blocked}
                <button class="btn sm tint" onclick={() => trustSite(p.url, p.host, true)} title="Let your account load plugins from {p.host}. The page loads again once.">Allow {p.host}</button>
              {/if}
              {#if p.trusted}
                <button class="icon-btn sm" onclick={() => trustSite(p.url, p.host, false)} aria-label="Stop trusting {p.host}" title="Stop trusting {p.host}"><Icon name="lock" size={15} /></button>
              {/if}
              {#if p.status === "on"}
                <button class="icon-btn sm" onclick={() => openPlugin(p)} aria-label="Open the plugin" title="Open the plugin"><Icon name="external" size={15} /></button>
              {/if}
              <button class="icon-btn sm" onclick={() => movePlugin(p.i, -1)} disabled={n === 0} aria-label="Move up" title="Move up"><Icon name="arrow-up" size={15} /></button>
              <button class="icon-btn sm" onclick={() => movePlugin(p.i, 1)} disabled={n === view.plugins.length - 1} aria-label="Move down" title="Move down"><Icon name="arrow-down" size={15} /></button>
              <button class="icon-btn sm" onclick={() => dropPlugin(p.i)} aria-label="Remove the plugin" title="Remove"><Icon name="close" size={15} /></button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
    {#if view.scripts.length}
      <ul class="plugins" aria-label="Sound scripts">
        {#each view.scripts as s, n (s.f.id)}
          <DspCard f={s.f} {n} count={view.scripts.length} problem={s.problem}
                   onedit={(fn, said) => editScript(s.i, fn, said)} onmove={(by) => moveScript(n, by)} ondrop={() => dropScript(s.i)} />
        {/each}
      </ul>
    {/if}

    <div class="chain">
      {#key cur}
        <FxChain data={view.data} {ops} slot="A" addable={DAW_ADDABLE} keys={view.keys} focusKey={"jriter.daw.fx." + cur}
                 more={(anchor) => [
                   { label: "Plugin", sub: "A Web Audio Module, by its address", icon: "plug", disabled: view.full, run: addPlugin },
                   { label: "Sound script", sub: "A few lines that change or make the sound", icon: "dsp", disabled: view.full, run: () => setTimeout(() => addScript(anchor), 0) },
                 ]} />
      {/key}
    </div>
  </aside>
</div>

{#if win}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onpointerdown={(e) => { if (e.target === e.currentTarget) closePlugin(); }}>
    <div class="dim under-glass" transition:fade={{ duration: 160 }}></div>
    <div class="glass modal plugwin" use:overlay role="dialog" aria-modal="true" aria-label="Plugin: {win.inst.name}" tabindex="-1" data-keyplay in:arrive out:arrive={{ out: true }}>
      <LensLight />
      <div class="grab" aria-hidden="true"><span></span></div>
      <header class="who"><span class="kind">Plugin</span><b>{win.inst.name}</b><span class="gap"></span>
        <button class="icon-btn sm" bind:this={winClose} onclick={closePlugin} aria-label="Close" title="Close (Escape)"><Icon name="close" size={16} /></button>
      </header>
      <div class="gui" bind:this={winBody}>{winNote}</div>
    </div>
  </div>
{/if}

<style>
  .mixer { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 380px); gap: var(--s4); align-items: start; }
  .strips {
    display: flex; gap: var(--s1); overflow-x: auto; padding: var(--s1) var(--s1) var(--s3);
    scroll-snap-type: x proximity; overscroll-behavior-x: contain;
  }
  /* The groups only give reorder its parent: the strips lay out as if they were all in .strips. */
  .grp { display: contents; }
  /* A strip is a dark well, like the tool groups on the other tabs (Segmented.svelte): grey on dark. */
  .strip {
    flex: 0 0 54px; display: flex; flex-direction: column; align-items: center; gap: var(--s1);
    padding: var(--s1) 2px; border-radius: var(--r-md, 12px); scroll-snap-align: start; box-sizing: border-box;
    background: rgba(0, 0, 0, 0.3); border: 1px solid var(--line); box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.4);
    transition: background var(--fast), border-color var(--fast);
  }
  :global(html[data-theme="light"]) .strip { background: #FAF9FB; border-color: transparent; box-shadow: var(--neu-in); }
  @media (pointer: coarse) { .strip { flex-basis: 58px; } }
  .strip.master { background: rgba(0, 0, 0, 0.4); }
  .strip.sel { border-color: var(--accent-line); }
  /* off is dimmer, not marked: a muted strip, or one a solo elsewhere silences; it comes up while you reach for it */
  .strip.silent { opacity: 0.5; transition: opacity var(--fast); }
  .strip.silent:focus-within { opacity: 0.85; }
  @media (hover: hover) {
    .strip.silent:hover { opacity: 0.85; }
  }
  .strip:global(.lifted) { box-shadow: 0 8px 22px rgba(0, 0, 0, 0.45); opacity: 0.95; z-index: 5; }
  /* The Insert tile: the dashed look, at the end of the strips. */
  .strip.add {
    justify-content: center; gap: var(--s1); align-self: stretch; min-height: 120px; cursor: pointer; color: var(--text-3);
    background: transparent; border: 1px dashed var(--line-2); box-shadow: none; font: inherit; font-size: var(--t-xs, 11px);
  }
  :global(html[data-theme="light"]) .strip.add { background: transparent; box-shadow: none; border-color: var(--line-2); }
  .strip.add:disabled { opacity: 0.4; cursor: default; }
  @media (hover: hover) { .strip.add:not(:disabled):hover { color: var(--text); border-color: var(--accent-line); } }
  .strip.add:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .grip { margin-top: auto; display: grid; place-items: center; width: 100%; height: 24px; border: 0; background: none; color: var(--text-3); cursor: grab; touch-action: none; border-radius: 8px; padding: 0; }
  .grip.blank { cursor: default; }
  .grip:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (hover: hover) { .grip:not(.blank):hover { color: var(--text); } }
  @media (pointer: coarse) { .grip { height: 40px; } }
  .scb { display: inline-flex; align-items: center; gap: 2px; font-size: 10px; font-weight: 700; color: var(--accent-text); }
  .who { display: flex; align-items: center; gap: var(--s1); min-width: 0; min-height: 32px; }
  .who .field { flex: 1 1 auto; min-width: 0; max-width: 280px; font-weight: 600; }
  .who .gap { flex: 1; }
  .who-name { font-size: var(--t-md, 14px); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .mx-name {
    width: 100%; display: flex; flex-direction: column; align-items: center; gap: 2px;
    background: none; border: 0; color: var(--text-2); cursor: pointer; padding: var(--s1) 0; border-radius: 8px;
    font: inherit;
  }
  @media (pointer: coarse) { .mx-name { min-height: 40px; justify-content: center; } }
  .mx-name:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .num { font-size: var(--t-xs, 11px); color: var(--text-3); font-variant-numeric: tabular-nums; }
  .label { font-size: var(--t-sm); font-weight: 600; max-width: 50px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sel .label { color: var(--accent-text); }

  /* Every row of a strip has a fixed height, and a strip without that control (the master's pan, a bus's
     sound or solo) keeps the empty row: the same thing is at the same height on every strip. */
  .pan { width: 100%; display: grid; place-items: center; height: 34px; flex: none; }
  .snd { height: 34px; flex: none; display: grid; place-items: center; }
  @media (pointer: coarse) { .pan { height: 40px; } .snd { height: 44px; } }
  .mid { display: flex; align-items: stretch; gap: var(--s1); height: 150px; flex: none; }
  .meter { width: 6px; border-radius: 3px; background: var(--line-2); position: relative; overflow: hidden; }
  .meter i {
    position: absolute; left: 0; right: 0; bottom: 0; border-radius: 3px;
    background: linear-gradient(to top, var(--good, #3c9) 0 70%, var(--warn, #e9b23b) 85%, var(--bad) 100%);
    transition: height 60ms linear;
  }
  .fader {
    writing-mode: vertical-lr; direction: rtl; width: 22px; height: 100%;
  }
  .fader::-webkit-slider-runnable-track {
    width: 5px; height: 100%;
    background: linear-gradient(to top, var(--text) var(--fill), var(--line-2) var(--fill));
  }
  @media (pointer: coarse) { .fader { width: 32px; } }
  .fader::-webkit-slider-thumb { margin-top: 0; margin-left: -5.5px; border-radius: 5px; height: 12px; width: 16px; }
  .db { font-size: var(--t-xs, 11px); line-height: 14px; height: 14px; flex: none; color: var(--text-3); font-variant-numeric: tabular-nums; }
  .ms { display: flex; gap: var(--s1); height: 26px; flex: none; align-items: center; }
  .msb {
    width: 26px; height: 26px; border-radius: 7px; border: 1px solid var(--line-2); background: transparent;
    color: var(--text-2); font: inherit; font-size: var(--t-xs, 11px); font-weight: 700; cursor: pointer;
  }
  .msb.on { background: var(--bad-soft); color: var(--bad); border-color: transparent; }
  .msb.solo.on { background: var(--accent-soft); color: var(--accent-text); }
  /* A finger needs 40px: mute over solo, so two of them still fit a strip. */
  @media (pointer: coarse) {
    .ms { flex-direction: column; justify-content: flex-start; height: calc(80px + var(--s2)); gap: var(--s2); }
    .msb { width: 40px; height: 40px; }
  }
  .out { font-size: var(--t-xs, 11px); color: var(--text-3); height: 14px; line-height: 14px; flex: none; max-width: 50px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .foot { height: 56px; flex: none; display: flex; flex-direction: column; align-items: center; gap: var(--s1); }
  @media (pointer: coarse) { .foot { height: 84px; } }
  .route {
    width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--line-2); background: transparent;
    color: var(--text-3); cursor: pointer; display: grid; place-items: center; transition: background var(--fast), color var(--fast);
  }
  .route.on { color: var(--accent-text); background: var(--accent-soft); border-color: var(--accent-line); }
  /* where the picked strip goes: lit like any other on toggle, with a ring, not a solid blob */
  .route.main { color: var(--accent-text); background: var(--accent-soft); border-color: var(--accent-line); box-shadow: 0 0 0 2px var(--accent-soft); }
  @media (pointer: coarse) { .route { width: 40px; height: 40px; } }
  .send { width: 44px; }

  .side { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  .who { display: flex; align-items: center; gap: var(--s2); }
  .who b { font-size: var(--t-md, 14px); }
  .gap { flex: 1; }
  .row { display: flex; align-items: center; gap: var(--s2); }
  .row .field { flex: 1; min-width: 0; }
  .lbl { color: var(--text-3); font-size: var(--t-sm); }
  .plugins { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
  .plugin { display: flex; flex-direction: column; gap: var(--s2); padding: var(--s2); border-radius: 10px; background: color-mix(in srgb, var(--text) 4%, transparent); }
  .plugin.off { opacity: 0.6; }
  .prow { display: flex; align-items: center; gap: var(--s2); }
  .url { flex: 1; min-width: 0; }
  .pst { font-size: var(--t-sm); color: var(--text-3); }
  .pst[data-st="on"] { color: var(--text-2); }
  .pst[data-st="failed"] { color: var(--bad); }

  .scrim { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: var(--s4); }
  .dim { position: absolute; inset: 0; pointer-events: none; }
  .plugwin { max-width: min(92vw, 900px); max-height: min(88dvh, 760px); overflow: auto; padding: var(--s3) var(--s4); display: flex; flex-direction: column; gap: var(--s3); border-radius: var(--r-xl); }
  .grab { display: none; }
  @media (max-width: 640px) {
    .scrim { place-items: end stretch; padding: 0; }
    .plugwin { max-width: none; width: 100%; max-height: 92dvh; border-radius: var(--r-xl) var(--r-xl) 0 0; padding-bottom: calc(var(--s3) + var(--safe-b)); }
    .grab { display: grid; place-items: center; }
    .grab span { width: 38px; height: 5px; border-radius: 999px; background: var(--line-2); }
  }
  .kind { font-size: var(--t-xs, 11px); color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; }
  .gui { color: var(--text-3); font-size: var(--t-sm); }

  @media (max-width: 900px) {
    .mixer { grid-template-columns: minmax(0, 1fr); }
  }
  @media (prefers-reduced-motion: reduce) {
    .strip, .route, .meter i { transition: none; }
  }
</style>
