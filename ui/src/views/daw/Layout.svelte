<!-- The Layout in #/daw: the song's playlist. Lanes along a bar timeline, clips on them.

     On the maths in web/daw/playlist.js and snap.js. Tap an empty spot to place the pattern you paint with, or an
     audio clip of a sampler track. Drag a clip to move it, its right end to repeat it, its left
     end to trim it; right click (or hold, on touch) deletes it, with Undo. Drag along the ruler to
     loop a range: drag its edges or middle, arrows nudge it, double-click or Delete clears it. A
     click on the ruler puts the song position there. The playhead is project.tp.songBeat().
     "Automate a knob" adds an automation lane under the clips (AutoLanes.svelte edits them).

     Not here yet (later slices): picking several clips, copy and paste, friends' pointers,
     pinch zoom. -->
<script lang="ts">
  import { tick, untrack } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import { dropTarget } from "$lib/dragdrop.svelte";
  import { zoneTarget } from "./drops";
  import { patternHue } from "../../../../web/daw/pattern.js";
  import PatternPicker from "./PatternPicker.svelte";
  import { addClip, addAudioClip, moveClip, resizeClip, stretchClip, unstretchClip, splitByTrack, trimClipStart, splitClip, removeClip, moveClips, duplicateClips, removeClips, songBars, setLoop, moveLoop, cleanLoop, MAX_LANES, MAX_BARS, QB, type Clip } from "../../../../web/daw/playlist.js";
  import { SONG_STEPS, stepFor, snapFloor, snapRound, loadSnap, saveSnap, label as snapLabel } from "../../../../web/daw/snap.js";
  import { clipBars } from "../../../../web/daw/sampler.js";
  import { usePattern } from "../../../../web/daw/pattern.js";
  import { targets, MAX_LANES as MAX_AUTO, type AutoLane } from "../../../../web/daw/automation.js";
  import { showMenu } from "$lib/menu.svelte";
  import { classify, type Sample } from "../../../../web/daw/gestures.js";
  import AutoLanes from "./AutoLanes.svelte";
  import Segmented from "$ui/Segmented.svelte";
  import { toast } from "$lib/toast.svelte";
  import { trackHue } from "../../../../web/daw/soundops.js";
  import type { DawProject, DawView } from "./project.svelte";

  let { project, onedit }: { project: DawProject; onedit: (view: DawView) => void } = $props();
  let layW = $state(0); // the Layout's width: narrow, the pattern picker shows only its badge
  // and narrower still, the picked clip's three actions fold into one capsule button (as the Roll's tools do)
  const foldClip = $derived(layW > 0 && layW < (matchMedia("(pointer: coarse)").matches ? 360 : 320));
  function clipMenu(e: MouseEvent) {
    if (!sel) return;
    showMenu([
      { group: "The picked clip" },
      { label: "Edit", sub: "its pattern in the Roll", icon: "roll", run: () => edit(selected) },
      { label: "Split", sub: "cut it in half", icon: "scissors", disabled: sel.length < 2 / QB, run: split },
      { label: "Delete", icon: "trash", danger: true, run: () => remove(selected) },
    ], { anchor: e.currentTarget as HTMLElement });
  }

  const BAR_PX = 36;   // one bar at zoom 1
  const MIN_PX = 16;   // auto snap: the finest step still this wide on screen
  const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
  // Two zooms: across (bars, zoom) and up and down (the lane height, LANE_PX = LANE0 * zoomY).
  const LANE0 = matchMedia("(pointer: coarse)").matches ? 48 : 40, ZY_MIN = 0.6, ZY_MAX = 2.5;
  let zoomY = $state(1);
  const LANE_PX = $derived(Math.round(LANE0 * zoomY));
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

  let zoom = $state(1);
  let snapSetting = $state(loadSnap(localStorage).song);
  let scrollW = $state(0);
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  let brush = $state<number | string>(untrack(() => project.takePaint()) ?? 0); // the Browser's "Place on the Layout" leaves one
  let selected = $state(-1);
  // A group of clips picked at once (Shift-drag on the ruler, or More's "Pick the clips in the loop"): indices
  // into song.clips. Dragging one of them moves them all; Delete, Duplicate and the arrows act on all of them
  // (playlist.js moveClips, duplicateClips, removeClips). Tapping any clip alone ends the group.
  let picked = $state<number[]>([]);
  // The bars a Shift-drag on the ruler picked: while they stay picked, Play loops them (project.spanLoop).
  let pickSpan = $state<{ from: number; to: number } | null>(null);
  $effect(() => { project.spanLoop = pickSpan; });
  $effect(() => () => { project.spanLoop = null; });
  function letGo() { picked = []; pickSpan = null; }
  const group = $derived(picked.length > 1);
  const pickedSet = $derived(new Set(picked));
  const pickedClips = (s: unknown) => picked.map((i) => ((s as { clips?: Clip[] }).clips || [])[i]).filter(Boolean) as Clip[];
  function pickBars(from: number, to: number) {
    const a = Math.min(from, to), b = Math.max(from, to);
    picked = clipsOf().map((c, i) => (c.start < b && c.start + c.length > a ? i : -1)).filter((i) => i >= 0);
    selected = picked.length === 1 ? picked[0] : -1;
    if (picked.length === 1) picked = [];
  }
  function dropGroup() {
    const n = picked.length;
    project.removing(`${n} clips deleted.`, (s) => removeClips(s, pickedClips(s)));
    letGo(); selected = -1;
  }
  function dupGroup() {
    let made: Clip[] = [];
    project.change((s) => { made = duplicateClips(s, pickedClips(s)); });
    const all = clipsOf();
    picked = made.map((m) => all.indexOf(m)).filter((i) => i >= 0);
  }
  function groupMenu(e: MouseEvent) {
    showMenu([
      { group: `${picked.length} picked clips` },
      { label: "Duplicate", sub: "right after them (Ctrl+B)", icon: "copy", run: dupGroup },
      { label: "Delete", sub: "Delete", icon: "trash", danger: true, run: dropGroup },
      { label: "Let go of them", sub: "Escape", icon: "close", run: letGo },
    ], { anchor: e.currentTarget as HTMLElement });
  }
  // What dragging a clip's end does: repeat the pattern (more of it) or stretch it (the same notes,
  // slower or faster). Alt while dragging does the other one.
  const ENDS_KEY = "jriter.layout.ends";
  let ends = $state<"repeat" | "stretch">(localStorage.getItem(ENDS_KEY) === "stretch" ? "stretch" : "repeat");
  const ENDS = [
    { value: "repeat" as const, label: "Repeat", icon: "tile", title: "Dragging a clip's end plays more of its pattern, again and again" },
    { value: "stretch" as const, label: "Stretch", icon: "stretch", title: "Dragging a clip's end stretches its notes: slower when longer, faster when shorter" },
  ];
  function setEnds(v: "repeat" | "stretch") { ends = v; localStorage.setItem(ENDS_KEY, v); }
  // Narrowest of all: Repeat/Stretch folds too, the current one in the knob, so the bar stays one row.
  const foldEnds = $derived(layW > 0 && layW < (matchMedia("(pointer: coarse)").matches ? 280 : 244));
  function endsMenu(e: MouseEvent) {
    showMenu([{ group: "Dragging a clip's end" }, ...ENDS.map((o) => ({ label: o.label, sub: o.value === "repeat" ? "plays more of its pattern" : "stretches its notes", icon: o.icon, checked: ends === o.value, run: () => setEnds(o.value) }))],
      { anchor: e.currentTarget as HTMLElement });
  }
  let scroller: HTMLDivElement | undefined = $state();
  let grid: HTMLDivElement | undefined = $state();
  let lanesEl: HTMLDivElement | undefined = $state();

  const BP = $derived(BAR_PX * zoom);
  /** How far clips snap, in beats (0 = to the sixteenth of a bar, the grid clips live on). */
  const step = $derived(stepFor(snapSetting, BP / 4, MIN_PX, SONG_STEPS));
  const stepBars = $derived(Math.max(1 / QB, (step || 0.25) / 4));

  type Shown = Clip & { i: number; name: string; hue: number; speed: string };
  // The song, read again after every change (project.rev). Clips are copied so the list redraws.
  const view = $derived.by(() => {
    void project.rev;
    const song = project.song;
    const raw = (song.clips as Clip[] | undefined) || [];
    const pats = (song.patterns as { name?: string }[] | undefined) || [];
    const patName = (k: number) => pats[k]?.name || `Pattern ${k + 1}`;
    const clips: Shown[] = raw.map((c, i) => ({
      ...c, i,
      name: c.track != null ? String(song.tracks[c.track]?.name ?? "Audio") : `${(c.pattern ?? 0) + 1}. ${patName(c.pattern ?? 0)}`,
      hue: c.track != null ? trackHue(c.track) : patternHue(project.song as never, c.pattern ?? 0),
      speed: c.span ? "×" + +(c.span / c.length).toFixed(2) : "",
    }));
    return {
      clips,
      paint: Array.from({ length: Math.max(1, pats.length) }, (_, k) => patName(k)),
      samplers: song.tracks.map((t, i) => (t.sample ? { i, name: String(t.name) } : null)).filter((x) => x !== null),
      lanes: clamp(Math.max(4, ...raw.map((c) => c.lane + 2)), 4, MAX_LANES),
      bars: clamp(Math.ceil(songBars(song)) + 8, 16, MAX_BARS),
      loop: cleanLoop(song.loop),
    };
  });
  const paint = $derived.by(() => {
    if (typeof brush === "string") return view.samplers.some((s) => `t${s.i}` === brush) ? brush : 0;
    return clamp(brush, 0, view.paint.length - 1);
  });
  const sel = $derived(view.clips[selected]);
  const every = $derived(BP >= 60 ? 1 : BP >= 24 ? 4 : 16);
  const snapChoices = $derived([
    { value: "auto", label: snapLabel("auto", step) },
    ...SONG_STEPS.map((s) => ({ value: s.id, label: s.label })),
    { value: "none", label: "None" },
  ]);
  const showHead = $derived(project.head >= 0 && project.mode === "song");

  // Where a pointer is on the timeline: bars (fractional) and the lane under it.
  function where(e: { clientX: number; clientY: number }) {
    const g = grid!.getBoundingClientRect(), l = lanesEl!.getBoundingClientRect();
    return { bar: (e.clientX - g.left) / BP, lane: clamp(Math.floor((e.clientY - l.top) / LANE_PX), 0, MAX_LANES - 1) };
  }
  const clipsOf = () => (project.song.clips as Clip[] | undefined) || [];
  /** A drag moves the song in place; the screen follows, and it is saved once at the end. */
  const moved = () => { project.rev++; };

  // ---- clips ---------------------------------------------------------------------------
  function place(e: MouseEvent) {
    if ((e.target as Element).closest(".clip")) return;
    const { bar, lane } = where(e), sb = step / 4;
    const at = Math.max(0, sb > 0 ? snapFloor(bar, sb) : Math.floor(bar * QB) / QB);
    const b = paint;
    project.change((s) => {
      if (typeof b === "string") { const t = +b.slice(1); selected = addAudioClip(s, t, lane, at, clipBars(s.tracks[t].sample, s.bpm)); return; }
      if (!((s.patterns as unknown[] | undefined) || []).length) usePattern(s, 0); // an old song: make its pattern list
      selected = addClip(s, b, lane, at);
    });
  }

  function remove(i: number) {
    project.removing("Clip deleted.", (s) => removeClip(s, i));
    selected = -1; letGo();
  }

  function edit(i: number) {
    const c = clipsOf()[i];
    if (!c) return;
    if (c.track != null) return project.openInstrument(c.track);
    if (c.pattern !== project.song.pattern) project.change((s) => usePattern(s, c.pattern ?? 0));
    onedit("roll");
  }
  function split() {
    const c = clipsOf()[selected];
    if (!c) return;
    project.change((s) => { splitClip(s, selected, c.start + Math.max(1 / QB, Math.round((c.length / 2) * QB) / QB)); });
  }

  type Drag = { grp?: { lane: number; start: number }[]; i: number; kind: "move" | "start" | "end"; id: number; x0: number; y0: number; bar0: number; start0: number; len0: number; off0: number; span0: number; stretch: boolean; moved: boolean; before: string };
  let drag: Drag | null = null;
  let hold: ReturnType<typeof setTimeout> | undefined;

  function clipDown(e: PointerEvent, i: number) {
    const c = clipsOf()[i];
    if (!c) return;
    if (e.button === 2) { e.preventDefault(); remove(i); return; } // FL: right click deletes
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!pickedSet.has(i)) letGo();
    selected = i;
    if (c.pattern != null) brush = c.pattern;
    const t = e.target as Element;
    const kind = t.closest(".end") ? "end" : t.closest(".start") ? "start" : "move";
    drag = { grp: group && pickedSet.has(i) && kind === "move" ? pickedClips(project.song as never).map((x) => ({ lane: x.lane, start: x.start })) : undefined, i, kind, id: e.pointerId, x0: e.clientX, y0: e.clientY, bar0: where(e).bar, start0: c.start, len0: c.length, off0: c.offset || 0, span0: c.span || 0, stretch: (ends === "stretch") !== e.altKey, moved: false, before: project.snap() };
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
    clearTimeout(hold);
    // A long press deletes on touch only: a mouse has its right button for that.
    if (kind === "move" && e.pointerType !== "mouse") hold = setTimeout(() => {
      if (drag && !drag.moved) { const d = drag; drag = null; navigator.vibrate?.(12); remove(d.i); }
    }, 460);
  }
  function clipMove(e: PointerEvent) {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
    d.moved = true; clearTimeout(hold);
    const s = project.song, at = where(e), db = at.bar - d.bar0, sb = step / 4;
    // Snap the result, not the movement: a clip that started off the grid lands on it.
    const snapped = (bars: number) => (sb > 0 ? snapRound(bars, sb) : bars);
    if (d.kind === "start") {
      const c = clipsOf()[d.i]; c.start = d.start0; c.length = d.len0; c.offset = d.off0; again(c, d.span0);
      trimClipStart(s, d.i, Math.min(snapped(d.start0 + db) - d.start0, d.len0 - stepBars));
    } else if (d.kind === "end") {
      // from where the drag began each time, so passing 1:1 on the way never loses the stretch
      const c = clipsOf()[d.i]; c.length = d.len0; again(c, d.span0);
      const len = Math.max(stepBars, snapped(d.len0 + db));
      if (d.stretch) stretchClip(s, d.i, len); else resizeClip(s, d.i, len);
    }
    else if (d.grp) {
      // the group: back to where it began, then moved as one by how far the held clip went (snapped)
      const g = pickedClips(s as never), c = clipsOf()[d.i];
      g.forEach((x, k) => { x.lane = d.grp![k].lane; x.start = d.grp![k].start; });
      moveClips(g, at.lane - c.lane, snapped(d.start0 + db) - d.start0);
    }
    else moveClip(s, d.i, at.lane, snapped(d.start0 + db));
    moved();
  }
  function again(c: Clip, span: number) { if (span) c.span = span; else delete c.span; }
  function clipUp(e: PointerEvent) {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    clearTimeout(hold); drag = null;
    if (d.moved && project.snap() !== d.before) project.change(() => {});
  }

  async function clipKey(e: KeyboardEvent, i: number) {
    const s = project.song, c = clipsOf()[i], k = e.key;
    if (!c) return;
    if (group && pickedSet.has(i)) {
      const d = k === "ArrowRight" || k === "ArrowDown" ? 1 : -1;
      if (k === "Delete" || k === "Backspace") { e.preventDefault(); return dropGroup(); }
      if (k === "Escape") { e.preventDefault(); letGo(); return; }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "b") { e.preventDefault(); return dupGroup(); }
      if (k === "ArrowLeft" || k === "ArrowRight") { e.preventDefault(); project.change((s2) => moveClips(pickedClips(s2 as never), 0, d * stepBars)); return; }
      if (k === "ArrowUp" || k === "ArrowDown") { e.preventDefault(); project.change((s2) => moveClips(pickedClips(s2 as never), d, 0)); return; }
    }
    if (k === "Delete" || k === "Backspace") { e.preventDefault(); return remove(i); }
    if (k === "Enter") { e.preventDefault(); return edit(i); }
    const d = k === "ArrowRight" || k === "ArrowDown" ? 1 : -1;
    if (k === "ArrowLeft" || k === "ArrowRight") project.change(() => {
      if (e.altKey) trimClipStart(s, i, d > 0 ? Math.min(stepBars, c.length - stepBars) : -stepBars);
      else if (e.shiftKey && ends === "stretch") stretchClip(s, i, c.length + d * stepBars);
      else if (e.shiftKey) resizeClip(s, i, c.length + d * stepBars);
      else moveClip(s, i, c.lane, c.start + d * stepBars);
    });
    else if (k === "ArrowUp" || k === "ArrowDown") project.change(() => moveClip(s, i, c.lane + d, c.start));
    else return;
    e.preventDefault(); selected = i;
    await tick();
    grid?.querySelector<HTMLElement>(`[data-daw-clip="${i}"]`)?.focus();
  }

  // ---- the loop range on the ruler -------------------------------------------------------
  type LDrag = { kind: string; id: number; x0: number; bar0: number; from0: number; to0: number; moved: boolean; before: string };
  let ldrag: LDrag | null = null;

  function clearLoop() { project.removing("Loop cleared.", (s) => { delete s.loop; }); }
  function rulerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const l = view.loop, bar0 = where(e).bar;
    pickSpan = null; // a new press on the ruler lets go of the picked bars
    // Shift: pick the clips in the bars dragged over, instead of setting the loop
    const kind = e.shiftKey ? "pick" : (e.target as HTMLElement).closest<HTMLElement>("[data-loop]")?.dataset.loop || "draw";
    ldrag = { kind, id: e.pointerId, x0: e.clientX, bar0, from0: l ? l.from : bar0, to0: l ? l.to : bar0, moved: false, before: project.snap() };
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
  }
  function rulerMove(e: PointerEvent) {
    const d = ldrag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved && Math.abs(e.clientX - d.x0) < 4) return;
    d.moved = true;
    const s = project.song, db = where(e).bar - d.bar0, sb = step / 4, sm = stepBars;
    const snapped = (x: number) => (sb > 0 ? snapRound(x, sb) : Math.round(x * QB) / QB);
    if (d.kind === "pick") {
      const a = snapped(d.bar0), b = snapped(d.bar0 + db);
      pickBars(a, b);
      pickSpan = Math.abs(b - a) > 0 ? { from: Math.max(0, Math.min(a, b)), to: Math.max(a, b) } : null;
      return;
    }
    if (d.kind === "draw") setLoop(s, snapped(d.bar0), snapped(d.bar0 + db));
    else if (d.kind === "from") setLoop(s, Math.min(snapped(d.from0 + db), d.to0 - sm), d.to0);
    else if (d.kind === "to") setLoop(s, d.from0, Math.max(snapped(d.to0 + db), d.from0 + sm));
    else { s.loop = { from: d.from0, to: d.to0 }; moveLoop(s, snapped(d.from0 + db) - d.from0); }
    moved();
  }
  function rulerUp(e: PointerEvent) {
    const d = ldrag;
    if (!d || e.pointerId !== d.id) return;
    ldrag = null;
    // A click on the ruler (no drag) puts the song position there, as in FL.
    if (!d.moved) { if (d.kind === "draw" || d.kind === "pick") project.setCue(Math.max(0, d.bar0) * 4); return; }
    if (d.kind === "pick") return;
    if (project.snap() !== d.before) project.change(() => {});
  }
  async function loopKey(e: KeyboardEvent, kind: string) {
    const l = view.loop, k = e.key, sm = stepBars;
    if (!l) return;
    if (k === "Delete" || k === "Backspace") { e.preventDefault(); return clearLoop(); }
    if (k !== "ArrowLeft" && k !== "ArrowRight") return;
    e.preventDefault(); e.stopPropagation();
    const d = k === "ArrowRight" ? sm : -sm;
    project.change((s) => {
      if (kind === "from") setLoop(s, Math.min(l.from + d, l.to - sm), l.to);
      else if (kind === "to") setLoop(s, l.from, Math.max(l.to + d, l.from + sm));
      else moveLoop(s, d);
    });
    await tick();
    grid?.querySelector<HTMLElement>(`[data-loop="${kind}"]`)?.focus();
  }

  // ---- zoom: buttons and Ctrl+wheel; the bar under the middle (or the pointer) stays put --
  async function setZoom(z: number, anchorX?: number) {
    z = clamp(z, ZOOMS[0], ZOOMS[ZOOMS.length - 1]);
    if (z === zoom) return;
    const sc = scroller;
    if (!sc) { zoom = z; return; }
    const r = sc.getBoundingClientRect(), ax = anchorX == null ? r.width / 2 : anchorX - r.left;
    const bar = (sc.scrollLeft + ax) / BP;
    zoom = z;
    await tick();
    sc.scrollLeft = Math.max(0, bar * BP - ax);
  }
  function setZoomY(z: number) { zoomY = clamp(z, ZY_MIN, ZY_MAX); }
  function zoomBy(dir: number) {
    const i = ZOOMS.findIndex((z) => z >= zoom - 1e-9);
    setZoom(ZOOMS[clamp((i < 0 ? ZOOMS.length - 1 : i) + dir, 0, ZOOMS.length - 1)]);
  }
  $effect(() => {
    const sc = scroller;
    if (!sc) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (e.shiftKey) { const d = e.deltaY || e.deltaX; setZoomY(zoomY * (d < 0 ? 1.15 : 1 / 1.15)); return; }
      setZoom(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX);
    };
    // Two fingers: spread sideways for more bars or fewer, up and down for taller or shorter
    // lanes (gestures.js reads each axis apart). Touch events, so the page's own panning is
    // stopped only while two fingers are down; one finger still scrolls.
    let pin: { z0: number; zy0: number; samples: Sample[] } | null = null;
    const feed = (e: TouchEvent, type: Sample["type"]) => { for (const t of e.changedTouches) pin!.samples.push({ id: t.identifier, x: t.clientX, y: t.clientY, t: e.timeStamp, type }); };
    const tstart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      pin = { z0: zoom, zy0: zoomY, samples: [] };
      for (const t of e.touches) pin.samples.push({ id: t.identifier, x: t.clientX, y: t.clientY, t: e.timeStamp, type: "down" });
    };
    const tmove = (e: TouchEvent) => {
      if (!pin || e.touches.length !== 2) return;
      e.preventDefault();
      feed(e, "move");
      const k = classify(pin.samples);
      if (k.kind !== "pinch") return;
      setZoom(pin.z0 * (k.scaleX ?? k.scale), k.x);
      setZoomY(pin.zy0 * (k.scaleY ?? 1));
    };
    const tend = (e: TouchEvent) => { if (e.touches.length < 2) pin = null; };
    sc.addEventListener("wheel", wheel, { passive: false });
    sc.addEventListener("touchstart", tstart, { passive: true });
    sc.addEventListener("touchmove", tmove, { passive: false });
    sc.addEventListener("touchend", tend); sc.addEventListener("touchcancel", tend);
    return () => {
      sc.removeEventListener("wheel", wheel);
      sc.removeEventListener("touchstart", tstart); sc.removeEventListener("touchmove", tmove);
      sc.removeEventListener("touchend", tend); sc.removeEventListener("touchcancel", tend);
    };
  });
  // ---- automation: the knobs grouped by strip (a track, a bus, the master), so the list is short; a picked one gets a
  // lane under the clips, and a knob that already has one is greyed out -------------------------------------------
  function automationItems() {
    const song = project.song, have = (song.automation as AutoLane[] | undefined) || [];
    const used = new Set(have.map((l) => l.target)), full = have.length >= MAX_AUTO;
    const strips = new Map<string, { label: string; disabled: boolean; run: () => void }[]>();
    for (const t of targets(song)) {
      const cut = t.label.indexOf(": "), strip = cut > 0 ? t.label.slice(0, cut) : "Song", knob = cut > 0 ? t.label.slice(cut + 2) : t.label;
      if (!strips.has(strip)) strips.set(strip, []);
      strips.get(strip)!.push({
        label: knob, disabled: full || used.has(t.id),
        run: () => project.change((s) => { const list = ((s.automation as AutoLane[] | undefined) ||= []); list.push({ target: t.id, points: [] }); }),
      });
    }
    return [...strips].map(([label, items]) => ({ label, items, hint: items.some((i) => !i.disabled) ? undefined : "all lanes in" }));
  }
  function layoutMore(e: MouseEvent) {
    const cur = snapChoices.find((o) => o.value === snapSetting);
    const c = sel, k = c ? (c.pattern ?? -1) : typeof paint === "number" ? paint : -1;
    const pname = k >= 0 ? view.paint[k] : "";
    showMenu([
      ...(view.loop ? [{ label: "Pick the clips in the loop", icon: "select", sub: "then move, duplicate or delete them together", run: () => pickBars(view.loop!.from, view.loop!.to) }, { divider: true as const }] : []),
      ...(c && c.track == null ? [
        { group: "The picked clip" },
        { label: "Render to audio", icon: "render", id: "clip-render", sub: "Bounce it to a sound, and play that", run: () => project.renderClip(selected) },
        c.span ? { label: "Play at normal speed", icon: "tile", id: "clip-unstretch", hint: c.speed, run: () => project.change((s) => unstretchClip(s, selected)) } : null,
      ] : []),
      ...(k >= 0 ? [
        { label: "One pattern per instrument", icon: "split", id: "pattern-split", sub: `Each track of ${pname} its own pattern`, run: () => splitPattern(k) },
        { divider: true as const },
      ] : []),
      { label: "Automate", icon: "automation", sub: "Draw how a knob moves over time", items: automationItems() },
      { divider: true },
      { label: "Snap", icon: "magnet", hint: cur?.label, items: snapChoices.map((o) => ({ label: o.label, checked: o.value === snapSetting, run: () => pickSnap(String(o.value)) })) },
      { label: "Zoom", icon: "zoom-in", hint: `${Math.round(zoom * 100)}% × ${Math.round(zoomY * 100)}%`, items: [
        { label: "Wider", icon: "zoom-in", hint: "Ctrl+wheel", keep: true, run: () => zoomBy(1) },
        { label: "Narrower", icon: "zoom-out", keep: true, run: () => zoomBy(-1) },
        { label: "Taller lanes", icon: "rows-taller", hint: "Ctrl+Shift+wheel", keep: true, run: () => setZoomY(zoomY * 1.25) },
        { label: "Shorter lanes", icon: "rows-shorter", keep: true, run: () => setZoomY(zoomY / 1.25) },
        { label: "Back to 100%", run: () => { setZoom(1); setZoomY(1); } },
      ] },
    ], { anchor: e.currentTarget as Element });
  }

  function splitPattern(k: number) {
    const before = project.snap();
    let made: number[] = [];
    project.change((s) => { made = splitByTrack(s, k); });
    if (!made.length) return toast("That pattern plays only one instrument; nothing to split.");
    toast(`Split into ${made.length + 1} patterns, one per instrument, each on its own lane.`, "", { label: "Undo", run: () => project.restore(before) });
  }
  function pickSnap(v: string) { snapSetting = v; saveSnap(localStorage, { song: v }); }
</script>

<div class="layout" data-daw="layout" bind:clientWidth={layW} use:dropTarget={zoneTarget(project, "layout")}>
  <!-- What a tap places (a pattern, or an audio clip) and the selected clip's sound; then snap, and the
       clip, zoom and automation buttons. The same Pattern picker as the Roll's. -->
  <!-- Few things in sight, like the Roll's: what a tap places and its sound, the picked clip's own buttons only while
       a clip is picked, and one More (⋯) for the rest: automation (by strip, then knob), snap and zoom. -->
  <div class="ltop capbar" class:tight={foldEnds} role="toolbar" aria-label="Clip tools">
    <div class="duo">
      <span class="cp"><PatternPicker {project} compact={layW > 0 && layW <= 460} value={paint} onpick={(v) => (brush = v)}
                     extra={view.samplers.map((t) => ({ value: `t${t.i}`, label: `Audio: ${t.name}`, icon: "wave" }))} /><span class="cap" aria-hidden="true">Pattern</span></span>
    </div>
    {#if foldEnds}
      {@const cur = ENDS.find((o) => o.value === ends) ?? ENDS[0]}
      <span class="cp" data-daw="ends"><button class="foldcap" aria-haspopup="menu" aria-label="Clip ends: {cur.label}" onclick={endsMenu}>
          <span class="knob"><Icon name={cur.icon} size={14} /></span><Icon name="chev-down" size={10} /></button><span class="cap" aria-hidden="true">{cur.label}</span></span>
    {:else}
      <span class="tool" data-daw="ends"><Segmented size="sm" captions label="Clip ends" value={ends} options={ENDS} tips={{ repeat: "Repeat: drag a clip's end to play more of its pattern, again and again.", stretch: "Stretch: drag a clip's end to stretch its notes, slower when longer." }} onchange={(v) => setEnds(v)} /></span>
    {/if}
    {#if group}
      <!-- several picked: their actions, the same capsule (folded when narrow), captioned with how many -->
      {#if foldClip}
        <span class="cp onclip"><button class="foldcap" aria-haspopup="menu" aria-label="{picked.length} picked clips" data-daw="groupfold" onclick={groupMenu}>
            <span class="knob num">{picked.length}</span><Icon name="chev-down" size={10} /></button><span class="cap" aria-hidden="true">{picked.length} clips</span></span>
      {:else}
        <span class="capsule onclip" role="group" aria-label="{picked.length} picked clips" data-daw="group">
          <button class="cb" onclick={dupGroup} data-tip="Duplicate them right after (Ctrl+B)" aria-label="Duplicate the picked clips"><Icon name="copy" size={14} /><span class="cap" aria-hidden="true">Copy</span></button>
          <button class="cb danger" onclick={dropGroup} data-tip="Delete them (Delete)" aria-label="Delete the picked clips"><Icon name="trash" size={14} /><span class="cap" aria-hidden="true">Delete</span></button>
          <button class="cb" onclick={letGo} data-tip="Let go of them (Escape)" aria-label="Let go of the picked clips"><Icon name="close" size={14} /><span class="cap" aria-hidden="true">{picked.length} clips</span></button>
        </span>
      {/if}
    {:else if sel}
      <!-- the picked clip's actions, in the Roll's tool capsule (controls.css .capsule); narrow, folded to one -->
      {#if foldClip}
        <span class="cp onclip"><button class="foldcap" aria-haspopup="menu" aria-label="The picked clip" data-daw="clipfold" onclick={clipMenu}>
            <span class="knob"><Icon name="roll" size={14} /></span><Icon name="chev-down" size={10} /></button><span class="cap" aria-hidden="true">Clip</span></span>
      {:else}
        <span class="capsule onclip" role="group" aria-label="The picked clip">
          <button class="cb" onclick={() => edit(selected)} data-tip="Edit this clip's pattern in the Roll (Enter)" aria-label="Edit the clip"><Icon name="roll" size={14} /><span class="cap" aria-hidden="true">Edit</span></button>
          <button class="cb" disabled={sel.length < 2 / QB} onclick={split} data-tip="Cut the clip in half" aria-label="Split the clip"><Icon name="scissors" size={14} /><span class="cap" aria-hidden="true">Split</span></button>
          <button class="cb danger" onclick={() => remove(selected)} data-tip="Delete the clip (Delete)" aria-label="Delete the clip"><Icon name="trash" size={14} /><span class="cap" aria-hidden="true">Delete</span></button>
        </span>
      {/if}
    {/if}
    <span class="cp more"><button class="icon-btn sm" aria-haspopup="menu" aria-label="More for the Layout" data-daw="layoutmore" data-tip="Render or split the clip, automate, snap, zoom" onclick={layoutMore}>
      <Icon name="more" size={18} />
    </button><span class="cap" aria-hidden="true">More</span></span>
  </div>

  <!-- data-swipe: a sideways drag in here (the loop, a clip) is the Layout's, never the sidebar's, even when the song fits and nothing scrolls -->
  <div class="scroll" bind:this={scroller} bind:clientWidth={scrollW} data-swipe>
    <div class="grid" bind:this={grid} style="--bar:{BP}px;--lane:{LANE_PX}px;width:{view.bars * BP}px">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="ruler" title="Drag to loop a range, Shift-drag to pick the clips there (Play loops them while picked), click to start there" data-daw="ruler"
           onpointerdown={rulerDown} onpointermove={rulerMove} onpointerup={rulerUp} onpointercancel={rulerUp}
           ondblclick={() => { if (view.loop) clearLoop(); }} oncontextmenu={(e) => e.preventDefault()}>
        {#each { length: view.bars } as _, b (b)}<span class="n">{b % every === 0 ? b + 1 : ""}</span>{/each}
        {#if pickSpan}
          <!-- the picked bars: Play loops them while they stay picked -->
          <div class="pickspan" data-daw="pickspan" style="left:{pickSpan.from * BP}px;width:{(pickSpan.to - pickSpan.from) * BP}px" title="Picked bars: Play loops them until you let go"></div>
        {/if}
        {#if view.loop}
          {@const L = view.loop}
          <div class="loop" data-loop="move" data-daw="loop" tabindex="0" role="slider" aria-valuenow={L.from + 1} aria-valuetext="bar {L.from + 1} to {L.to + 1}" style="left:{L.from * BP}px;width:{(L.to - L.from) * BP}px"
               aria-label="Loop, bar {L.from + 1} to {L.to + 1}. Arrows move it, Delete clears it" title="Loop: drag to move, double-click to clear"
               onkeydown={(e) => loopKey(e, "move")}>
            <span class="edge a" data-loop="from" role="slider" tabindex="0" aria-label="Loop start" aria-valuenow={L.from + 1} onkeydown={(e) => loopKey(e, "from")}></span>
            <span class="edge b" data-loop="to" role="slider" tabindex="0" aria-label="Loop end" aria-valuenow={L.to + 1} onkeydown={(e) => loopKey(e, "to")}></span>
          </div>
        {/if}
      </div>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="lanes" bind:this={lanesEl} style="height:{view.lanes * LANE_PX}px" onclick={place} title="Click to place the pattern you paint with">
        <!-- empty, it says how to start, the way the Roll does; it stays in view however far you scroll -->
        {#if !view.clips.length}<p class="lhint" style:width="{scrollW}px"><span>{coarse ? "Tap" : "Click"} a lane to place <b>{typeof paint === "number" ? view.paint[paint] : "the sound"}</b> there</span></p>{/if}
        {#if view.loop}<div class="band" style="left:{view.loop.from * BP}px;width:{(view.loop.to - view.loop.from) * BP}px"></div>{/if}
        {#each view.clips as c (c.i)}
          <button class="clip" class:audio={c.track != null} class:sel={c.i === selected || pickedSet.has(c.i)} data-daw-clip={c.i}
                  style="left:{c.start * BP}px;top:{c.lane * LANE_PX}px;width:{c.length * BP}px;--h:{c.hue}"
                  aria-label="{c.name}{c.track != null ? ', audio' : ''}{c.speed ? `, stretched ${c.speed}` : ''}, bar {c.start + 1}, {c.length} bars"
                  onpointerdown={(e) => clipDown(e, c.i)} onpointermove={clipMove} onpointerup={clipUp} onpointercancel={clipUp}
                  onkeydown={(e) => clipKey(e, c.i)} oncontextmenu={(e) => e.preventDefault()} onfocus={() => (selected = c.i)}>
            <span class="start"></span>
            <span class="name">{#if c.track != null}<Icon name="wave" size={12} />{/if}{c.name}{#if c.speed}<span class="speed">{c.speed}</span>{/if}</span>
            <span class="end"></span>
          </button>
        {/each}
      </div>
      <AutoLanes {project} {BP} {step} />
      <div class="head" data-daw="head" aria-hidden="true" hidden={!showHead}
           style="transform:translateX({showHead ? (project.head / 4) * BP : 0}px)"></div>
    </div>
  </div>
</div>

<style>
  /* narrow (the container query below): the picker is its badge only, the Roll's look (Roll.svelte .patpick.compact) */
  .ltop :global(.patpick.compact) { width: var(--ctl); min-width: 0; padding: 0; justify-content: center; }
  .layout { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
  /* The same bar as the Roll's: the shared .capbar (controls.css), --ctl tall with a caption under each. */
  .ltop :global(.patpick) { height: var(--ctl); }
  .ltop :global(.patpick .what) { display: none; }
  .ltop :global(.patpick .truncate) { font-size: var(--t-xs); }
  /* the pattern shrinks (its name cut short) before anything wraps */
  .duo { display: flex; gap: var(--s2); min-width: 0; flex: 0 1 auto; }
  .ltop .tool { flex: none; }
  .clip .speed { flex: none; margin-left: auto; padding-left: var(--s1); font-size: 10px; opacity: .75; font-variant-numeric: tabular-nums; }
  /* sized to its name like the Roll's, never stretched across the bar */
  .duo > .cp:first-child { flex: 0 3 auto; min-width: 0; }
  .duo :global(.patpick) { flex: 0 1 auto; min-width: 72px; max-width: 200px; }
  .ltop .onclip { flex: none; }
  .knob.num { font: 600 11px/1 var(--font); font-variant-numeric: tabular-nums; }
  /* the narrowest: controls.css .capbar.tight, with the gap this bar's own rules would otherwise win */
  .ltop.tight { column-gap: 3px; }
  .ltop.tight .duo, .ltop.tight .rest { gap: 3px; }
  .ltop .more { margin-left: auto; flex: none; }
  /* Narrow (a phone): one row, like the Roll's. The pattern is its badge, the gaps tighten, and a picked
     clip's three buttons come in before More at a touch smaller, so nothing is squeezed or pushed off. */
  .layout { container: layout / inline-size; }
  @container layout (max-width: 460px) {
    .ltop { column-gap: var(--s1); }
    .ltop .duo { flex: none; }
  }
  .snap { display: inline-flex; align-items: center; gap: var(--s2); }

  .scroll {
    overflow: auto; max-height: 60vh; border-radius: var(--r-md);
    border: 1px solid var(--line); background: var(--well, transparent);
    overscroll-behavior-x: contain;
  }
  .grid { position: relative; min-width: 100%; }
  .lhint { position: sticky; left: 0; height: 100%; margin: 0; display: grid; place-items: center; pointer-events: none;
    font-size: var(--t-sm); color: var(--text-3); }
  .lhint b { color: var(--text-2); font-weight: 600; }
  .ruler {
    position: sticky; top: 0; z-index: 3; display: flex; height: 26px;
    background: var(--surface); border-bottom: 1px solid var(--line);
    cursor: col-resize; touch-action: none; user-select: none;
  }
  .ruler .n {
    flex: none; width: var(--bar); padding-left: 3px; overflow: visible; white-space: nowrap;
    font-size: var(--t-xs); line-height: 26px; color: var(--text-3); font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .loop {
    position: absolute; top: 3px; bottom: 3px; border-radius: var(--r-sm);
    background: var(--accent-soft); border: 1px solid var(--accent-line); cursor: grab;
  }
  .pickspan {
    position: absolute; top: 3px; bottom: 3px; border-radius: var(--r-sm); pointer-events: none;
    border: 1.5px dashed var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .loop:focus-visible, .edge:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .edge { position: absolute; top: -1px; bottom: -1px; width: 8px; cursor: ew-resize; }
  .edge.a { left: -4px; border-left: 3px solid var(--accent); }
  .edge.b { right: -4px; border-right: 3px solid var(--accent); }

  .lanes {
    position: relative; touch-action: pan-x pan-y; cursor: copy;
    background-image:
      linear-gradient(to right, var(--line-2) 1px, transparent 1px),
      linear-gradient(to right, color-mix(in srgb, var(--line) 40%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in srgb, var(--line) 55%, transparent) 1px, transparent 1px);
    background-size: calc(var(--bar) * 4) 100%, var(--bar) 100%, 100% var(--lane);
  }
  .band { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--accent) 8%, transparent); pointer-events: none; }

  .clip {
    position: absolute; height: calc(var(--lane) - 6px); margin-top: 3px; min-width: 6px;
    display: flex; align-items: center; overflow: hidden;
    border-radius: var(--r-sm); padding: 0;
    background: hsl(var(--h) 62% 55% / 0.32); border: 1px solid hsl(var(--h) 60% 58% / 0.85);
    color: var(--text); font: 600 var(--t-xs)/1 var(--font); text-align: left;
    cursor: grab; touch-action: none; user-select: none;
    transition: box-shadow var(--fast);
  }
  .clip.audio { border-style: dashed; }
  .clip.sel { box-shadow: 0 0 0 2px var(--accent); z-index: 1; }
  .clip:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .clip .name { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: var(--s1); padding: 0 var(--s1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  .clip .start, .clip .end { flex: none; align-self: stretch; width: 8px; cursor: ew-resize; }
  .clip .end { background: linear-gradient(to left, hsl(var(--h) 60% 58% / 0.5), transparent); }
  @media (pointer: coarse) { .clip .start, .clip .end { width: 14px; } }

  .head {
    position: absolute; top: 0; bottom: 0; left: 0; width: 2px; z-index: 4; pointer-events: none;
    background: var(--accent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .head[hidden] { display: none; }
  @media (prefers-reduced-motion: reduce) { .clip { transition: none; } }
</style>
