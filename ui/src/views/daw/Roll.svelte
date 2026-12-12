<!-- The Roll, in #/daw: the piano roll, or (the switch at its top right, remembered per track) the drum grid
     (Rack.svelte). Beside the switch, the chords icon opens the chord editor (chordSheet.ts) and the script icon the note scripts (scriptSheet.ts), each in a dialog. The piano roll is a canvas with the keys on the left, a
     ruler on top and the velocity lane underneath. Draw (P), Slice (C), Delete (D) and Select (E)
     work as FL's do, and Chop (Ctrl+U, the picked notes' tray, More) cuts notes into a rhythm with a live preview; the right mouse button deletes in every tool; Alt lets go of the snap. A phone
     gets the same: one finger works the tool, two pan and zoom, a long press deletes.

     What a note edit does lives in web/daw/rolledit.js (no screen in it, tested in Node); this
     file draws, turns pointer events into cells, and every edit goes through project.change(). -->
<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "$ui/Icon.svelte";
  import { dropTarget } from "$lib/dragdrop.svelte";
  import { zoneTarget } from "./drops";
  import Segmented from "$ui/Segmented.svelte";
  import Dropdown from "$ui/Dropdown.svelte";
  import Slider from "$ui/Slider.svelte";
  import { showMenu } from "$lib/menu.svelte";
  import PatternPicker from "./PatternPicker.svelte";
  import { usePattern } from "../../../../web/daw/pattern.js";
  import { toast } from "$lib/toast.svelte";
  import { tellTool } from "$lib/tooltell";
  import { createRollEdit } from "../../../../web/daw/rolledit.js";
  import { SCALES, rowKind, noteName, NAMES, CHOP_PATTERNS, parseChop } from "../../../../web/daw/rollops.js";
  import { glideFrom, ribbonLine, ribbonOutline, VIB_DEFAULT, type Glide } from "../../../../web/daw/glide.js";
  import { ROLL_STEPS, stepFor, autoStep, label as snapLabel, loadSnap, saveSnap } from "../../../../web/daw/snap.js";
  import { classify, type Sample } from "../../../../web/daw/gestures.js";
  import { loopLen } from "../../../../web/daw/transport.js";
  import { rollViewOf } from "../../../../web/daw/rackops.js";
  import SoundPicker from "./SoundPicker.svelte";
  import Rack from "./Rack.svelte";
  import { openScript } from "./scriptSheet";
  import { openChords } from "./chordSheet";
  import type { DawProject, DawView } from "./project.svelte";

  /** Shown only when it fits whole: a cut-off "1 track · 4 b" is worse than nothing. */
  function wholeOrNone(node: HTMLElement, _text?: string) {
    const check = () => { node.style.visibility = node.scrollWidth > node.clientWidth + 1 ? "hidden" : ""; };
    const ro = new ResizeObserver(check); ro.observe(node); check();
    return { update: check, destroy() { ro.disconnect(); } };
  }
  let { project, onedit, facts = "" }: { project: DawProject; onedit: (view: DawView) => void; facts?: string } = $props();
  // Under this width the pattern and instrument are textless buttons (see .rbar.narrow below).
  const NARROW = 520;
  let rollW = $state(0);
  const narrow = $derived(rollW > 0 && rollW < NARROW);
  // Too narrow even for the four tools side by side (a split screen, a very small phone): they fold into one button.
  // (the widths at which pattern, sound, the four tools and More stop fitting on one row: touch controls are bigger)
  const tiny = $derived(rollW > 0 && rollW < (matchMedia("(pointer: coarse)").matches ? 318 : 276));

  // Piano roll or drum grid: each track remembers its own choice (track.roll, rackops.rollViewOf).
  // With no track yet the choice just lives here.
  let emptyView = $state<"piano" | "drums">("piano");
  const drums = $derived.by(() => { void project.rev; const t = project.song.tracks[project.sel]; return t ? rollViewOf(t) === "drums" : emptyView === "drums"; });
  function flip() {
    const t = project.song.tracks[project.sel] as unknown as { roll?: string } | undefined;
    if (!t) { emptyView = drums ? "piano" : "drums"; return; }
    const to = drums ? "piano" : "drums";
    project.change(() => { t.roll = to; });
  }

  const COARSE = matchMedia("(pointer: coarse)").matches;
  const GUTTER = 44, RULER = 18, ROW0 = COARSE ? 24 : 14, VEL_DEFAULT = COARSE ? 56 : 64, VEL_MIN = 36, VEL_KEY = "jriter.roll.velh";
  // The velocity lane's height: dragged at its top edge (the line between the notes and the lane), kept per browser.
  let velH = $state((() => { try { const v = Number(localStorage.getItem(VEL_KEY)); return v >= VEL_MIN && v <= 600 ? v : VEL_DEFAULT; } catch { return VEL_DEFAULT; } })());
  const velMax = () => Math.max(VEL_MIN, Math.round((H || 400) * 0.6));
  function setVelH(v: number, keep = true) {
    velH = Math.round(Math.max(VEL_MIN, Math.min(velMax(), v)));
    if (keep) try { if (velH === VEL_DEFAULT) localStorage.removeItem(VEL_KEY); else localStorage.setItem(VEL_KEY, String(velH)); } catch { /* storage off */ }
    redraw++;
  }
  function velGrip(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement, y0 = e.clientY, h0 = velH;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setVelH(h0 - (m.clientY - y0), false);
    const up = () => { setVelH(velH); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  }
  const HL_KEY = "jriter-daw-highlight";

  type Tool = "draw" | "slice" | "erase" | "select";
  const TOOLS = [
    { value: "draw", label: "Draw", icon: "pen", title: "Draw: click to place a note, drag to move it (P)" },
    { value: "slice", label: "Slice", icon: "knife", title: "Slice: click a note to cut it there, drag up or down to cut every note the line crosses (C)" },
    { value: "erase", label: "Delete", icon: "eraser", title: "Delete: click or sweep over notes (D). The right button deletes in every tool" },
    { value: "select", label: "Select", icon: "select", title: "Select: drag a box, Shift adds (E). Ctrl+drag selects in any tool" },
  ] as const;
  const TOOL_TIPS: Record<Tool, string> = {
    draw: "Draw: tap a square to add a note, drag one to move it, tap one twice to delete it.",
    slice: "Slice: tap a note to cut it in two, or drag a line up or down across several. For a rhythm, pick notes and Chop them.",
    erase: "Delete: tap a note, or sweep over several.",
    select: "Select: tap notes to pick them, or drag a box. Picked notes get their own buttons.",
  };

  let tool = $state<Tool>("draw");
  const TOOL_SHORT: Record<Tool, string> = { draw: "place and move notes", slice: "cut notes in two", erase: "tap or sweep notes away", select: "pick notes to change together" };
  function toolMenu(e: MouseEvent) {
    showMenu([{ group: "Tool" }, ...TOOLS.map((t) => ({ label: t.label, sub: TOOL_SHORT[t.value], icon: t.icon, hint: COARSE ? undefined : t.title.match(/\(([A-Z])\)/)?.[1], checked: tool === t.value, run: () => setTool(t.value) }))],
      { anchor: e.currentTarget as Element });
  }
  // The keys come here; the tool bar's own clicks tell through Segmented (same key, so one tip).
  function setTool(t: Tool) {
    const again = tool === t;
    tool = t;
    tellTool(`Tool:${t}`, TOOL_TIPS[t], again);
  }

  const snapSet = loadSnap(localStorage);
  let snapSetting = $state(snapSet.roll);
  // Two zooms: across (time, zoom) and up and down (the row height, ROW = ROW0 * zoomY).
  let zoom = 1, zoomY = 1, ROW = ROW0, scrollX = 0, scrollY = 0;
  let autoNow = $state("Auto");
  const pxBeat = () => 64 * zoom;
  const step = () => stepFor(snapSetting, pxBeat(), COARSE ? 22 : 14, ROLL_STEPS);
  const minLen = () => step() || 1 / 16;
  const snapOptions = $derived([
    { value: "auto", label: autoNow },
    ...ROLL_STEPS.map((s) => ({ value: s.id, label: s.label })),
    { value: "none", label: "None" },
  ]);
  const showSnap = () => { autoNow = snapLabel("auto", step()); };

  // What lights the rows: the plain piano keys, or a scale. Kept per browser.
  let hl = $state<{ type: string; root: number }>((() => {
    try {
      const v = JSON.parse(localStorage.getItem(HL_KEY) || "null");
      return v && (v.type === "keys" || SCALES[v.type]) ? { type: v.type, root: Number(v.root) || 0 } : { type: "keys", root: 0 };
    } catch { return { type: "keys", root: 0 }; }
  })());
  function setHl(next: { type: string; root: number }) {
    hl = next;
    try { localStorage.setItem(HL_KEY, JSON.stringify(hl)); } catch { /* storage off: it lasts until reload */ }
  }
  const hlOptions = [{ value: "keys", label: "Piano keys" }, ...Object.keys(SCALES).map((k) => ({ value: k, label: k[0].toUpperCase() + k.slice(1) }))];
  const rootOptions = NAMES.map((n, i) => ({ value: i, label: n }));
  function rollMore(e: MouseEvent) {
    showMenu([
      { group: "Notes as" },
      { label: "Piano roll", id: "roll-piano", icon: "roll", checked: !drums, run: () => { if (drums) flip(); } },
      { label: "Drum grid", id: "roll-drums", icon: "steps", checked: drums, run: () => { if (!drums) flip(); } },
      ...(drums ? [] : [
        { divider: true as const },
        { label: "Snap", icon: "magnet", hint: snapOptions.find((o) => o.value === snapSetting)?.label,
          items: snapOptions.map((o) => ({ label: o.label, checked: o.value === snapSetting, run: () => { snapSetting = String(o.value); saveSnap(localStorage, { roll: snapSetting }); showSnap(); } })) },
        { label: "Highlight", icon: "highlight", hint: hlOptions.find((o) => o.value === hl.type)?.label,
          items: hlOptions.map((o) => ({ label: o.label, checked: o.value === hl.type, run: () => setHl({ ...hl, type: String(o.value) }) })) },
        hl.type !== "keys" ? { label: "Root note", icon: "pitch", hint: NAMES[hl.root],
          items: rootOptions.map((o) => ({ label: o.label, checked: o.value === hl.root, run: () => setHl({ ...hl, root: o.value }) })) } : null,
        { label: "Zoom", icon: "zoom-in", hint: `${Math.round(zoom * 100)}% × ${Math.round(zoomY * 100)}%`, items: [
          { label: "Wider", icon: "zoom-in", hint: "+, Ctrl+wheel", keep: true, run: () => setZoom(zoom * 1.25) },
          { label: "Narrower", icon: "zoom-out", hint: "−", keep: true, run: () => setZoom(zoom / 1.25) },
          { label: "Taller rows", icon: "rows-taller", hint: "Alt++, Ctrl+Shift+wheel", keep: true, run: () => setZoomY(zoomY * 1.25) },
          { label: "Shorter rows", icon: "rows-shorter", hint: "Alt+−", keep: true, run: () => setZoomY(zoomY / 1.25) },
          { label: "Back to 100%", run: () => { setZoom(1); setZoomY(1); } },
        ] },
      ]),
      { divider: true as const },
      drums || !narrow ? null : { label: "Note type", icon: noteType === "glide" ? "glide" : "note-plain", hint: noteType === "glide" ? "Glide" : "Normal",
        items: NOTE_TYPES.map((t) => ({ label: t.label, icon: t.icon, checked: noteType === t.value, run: () => setNoteType(t.value) })) },
      drums ? null : { label: "Chop", sub: "Cut the picked notes (or all) into a rhythm", icon: "chop", hint: COARSE ? undefined : "Ctrl+U", run: () => openChop() },
      drums ? null : { label: "Chords", sub: "Build a progression and write it into a track", icon: "chords", run: () => openChords(project) },
      { label: "Script", sub: "Run or edit a note script on this track", icon: "script", run: () => openScript(project) },
    ], { anchor: e.currentTarget as Element });
  }

  // How notes are handled (every note is the same kind): Normal, or Glide, where a note's tips shape
  // its slide (glide.js) and picked notes show the curve and vibrato handles. Next to the tools when
  // they have room, in More when they don't. Kept per browser.
  const TYPE_KEY = "jriter-daw-notetype";
  let noteType = $state<"normal" | "glide">((() => { try { return localStorage.getItem(TYPE_KEY) === "glide" ? "glide" : "normal"; } catch { return "normal"; } })());
  function setNoteType(t: "normal" | "glide") { noteType = t; try { localStorage.setItem(TYPE_KEY, t); } catch { /* storage off */ } }
  const NOTE_TYPES = [
    { value: "normal", label: "Normal", icon: "note-plain", title: "Notes: drag an end to make it longer or shorter" },
    { value: "glide", label: "Glide", icon: "glide", title: "Slides: drag a note's start tip up or down to slide into it. Pick notes to shape the curve and add vibrato" },
  ] as const;

  const edit = createRollEdit({
    glidy: () => noteType === "glide",
    rowPx: () => ROW, bpm: () => (project.song as unknown as { bpm: number }).bpm,
    song: () => project.song as never,
    sel: () => project.sel,
    step, minLen, pxBeat, coarse: COARSE,
    change: (fn) => project.change(fn),
    preview: (t, n) => project.preview(t, n),
    snap: () => project.snap(),
    undoToast: (text, before) => project.undoToast(text, before),
  });

  let cv = $state<HTMLCanvasElement>();
  let stage = $state<HTMLDivElement>();
  let W = 0, H = 0;
  let pickedCount = $state(0);
  // every picked note is glidy: the tray's Glide button is lit and makes them normal
  const anyGlide = $derived.by(() => { void pickedCount; void project.rev; return edit.pickedNotes().some((n) => n.glide); });
  let redraw = $state(0); // bumped when only the screen changed (picks, box, scroll)
  let hover: { beat: number; pitch: number } | null = null;

  const tracks = $derived.by(() => { void project.rev; return project.song.tracks.map((t, i) => ({ value: i, label: `${i + 1}. ${t.name || "Track"}` })); });
  const track = () => project.song.tracks[project.sel];
  const roomLen = () => edit.roomLen();
  const NH = () => Math.max(ROW * 4, H - velH);
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  function range(): [number, number] {
    let lo = 36, hi = 96;
    for (const t of project.song.tracks) for (const n of (t.notes as { pitch: number }[]) || []) { lo = Math.min(lo, n.pitch - 2); hi = Math.max(hi, n.pitch + 2); }
    return [clamp(lo, 0, 127), clamp(hi, 0, 127)];
  }
  function clampScroll() {
    const [lo, hi] = range();
    scrollX = clamp(scrollX, 0, Math.max(0, roomLen() * pxBeat() - (W - GUTTER)));
    scrollY = clamp(scrollY, 0, Math.max(0, (hi - lo + 1) * ROW - (NH() - RULER)));
  }
  const refresh = () => { pickedCount = edit.pickedNotes().length; redraw++; };

  // ---- drawing ----
  function draw() {
    if (!cv || !W) return;
    const g = cv.getContext("2d")!;
    if (reveal && H) { reveal = false; revealNotes(range()[1]); }
    clampScroll();
    const cs = getComputedStyle(cv), css = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
    const fg = css("--text", "#fff"), acc = css("--accent", "#FAA8B8"), grid = css("--line", "#333"), bar = css("--line-2", "#666");
    const mute = css("--text-3", "#888"), well = css("--well", "rgba(0,0,0,.3)"), ink = "#16080C", blk = /^#[0-4]/i.test(fg) ? "rgba(0,0,0,0.07)" : "rgba(0,0,0,0.2)"; // a light page needs a lighter shade
    const [lo, hi] = range(), pb = pxBeat(), nh = NH(), song = project.song;
    // Which rows are on screen (top-bottom pitch), for the browser checks.
    cv.dataset.rows = `${hi - Math.floor(scrollY / ROW)}-${hi - Math.floor((scrollY + nh - RULER) / ROW) + 1}`;
    const y = (p: number) => RULER + (hi - p) * ROW - scrollY, x = (b: number) => GUTTER + b * pb - scrollX;
    g.clearRect(0, 0, W, H);
    g.save(); g.beginPath(); g.rect(0, RULER, W, nh - RULER); g.clip();
    g.font = "11px system-ui, sans-serif"; g.textBaseline = "middle";
    for (let p = hi; p >= lo; p--) {
      const yy = y(p);
      if (yy > nh || yy + ROW < RULER) continue;
      const kind = rowKind(p, hl);
      if (kind === "black" || kind === "out") { g.fillStyle = blk; g.fillRect(GUTTER, yy, W - GUTTER, ROW); if (kind === "out") g.fillRect(GUTTER, yy, W - GUTTER, ROW); }
      if (kind === "root") { g.fillStyle = acc; g.globalAlpha = 0.09; g.fillRect(GUTTER, yy, W - GUTTER, ROW); g.globalAlpha = 1; }
      const marked = hl.type === "keys" ? p % 12 === 0 : kind === "root";
      if (marked) { g.fillStyle = bar; g.fillRect(GUTTER, yy + ROW - 1, W - GUTTER, 1); }
      else { g.globalAlpha = 0.45; g.fillStyle = grid; g.fillRect(GUTTER, yy + ROW - 1, W - GUTTER, 1); g.globalAlpha = 1; }
    }
    const total = loopLen(song as never), room = roomLen();
    let ls = step() || autoStep(pb, 14, ROLL_STEPS);
    while (ls * pb < 6) ls *= 2;
    for (let i = 0; i * ls <= room + 1e-9; i++) {
      const b = i * ls, xx = x(b);
      if (xx < GUTTER - 1 || xx > W) continue;
      // a bar line (every 4th beat) shows; the beats and steps between are a whisper
      const isBar = Math.abs(b / 4 - Math.round(b / 4)) < 1e-6;
      g.fillStyle = isBar ? bar : grid; g.globalAlpha = isBar ? 1 : 0.4;
      g.fillRect(Math.round(xx), RULER, 1, nh - RULER);
      g.globalAlpha = 1;
    }
    const pale = /^#[0-4]/i.test(fg);
    g.fillStyle = pale ? "rgba(0,0,0,0.06)" : "rgba(0,0,0,0.25)"; g.fillRect(x(total), 0, W, nh);
    if (total < room && x(total) < W) {
      g.fillStyle = acc; g.globalAlpha = 0.5; g.fillRect(Math.round(x(total)) - 1, 0, 2, nh); g.globalAlpha = 1;
      g.fillStyle = mute; g.fillText("+ place a note to grow the pattern", x(total) + 8, nh - 10);
    }
    g.fillStyle = pale ? "rgba(0,0,0,0.12)" : "rgba(0,0,0,0.45)"; g.fillRect(x(room), 0, W, nh);
    const any = edit.picked.size > 0;
    song.tracks.forEach((t, ti) => {
      const here = ti === project.sel;
      for (const n of t.notes as { pitch: number; start: number; length: number; velocity: number }[]) {
        const xx = x(n.start), ww = Math.max(3, n.length * pb), yy = y(n.pitch);
        if (xx + ww < GUTTER || xx > W || yy + ROW < RULER || yy > nh) continue;
        if (here && ((n as { glide?: Glide }).glide && glideFrom(t.notes as never, n as never) !== null || (n as { vib?: unknown }).vib)) continue; // drawn as a ribbon below
        const on = here && edit.picked.has(n as never);
        const x0 = Math.max(xx, GUTTER), w0 = ww - (x0 - xx) - 1;
        g.globalAlpha = here ? (any && !on ? 0.3 : 0.45 + 0.55 * (n.velocity / 127)) : 0.16;
        g.fillStyle = here ? acc : fg;
        g.fillRect(x0, yy + 1, w0, ROW - 2);
        if (on) { g.globalAlpha = 1; g.strokeStyle = fg; g.lineWidth = 1.5; g.strokeRect(x0 + 0.75, yy + 1.75, w0 - 1.5, ROW - 3.5); }
        if (here && w0 > 26 && ROW >= 14) {
          g.globalAlpha = 0.85; g.fillStyle = ink; g.font = "600 9.5px system-ui, sans-serif";
          g.fillText(noteName(n.pitch), x0 + 4, yy + ROW / 2);
          g.font = "11px system-ui, sans-serif";
        }
      }
    });
    g.globalAlpha = 1;
    // Glidy notes (and notes with vibrato) are a ribbon that goes where the pitch goes: from the note
    // before into this one along the curve, with the vibrato's wave on it. The picked glidy notes
    // show the curve's two dots: drag one and every picked one takes the same shape.
    const curT = song.tracks[project.sel], focusN = edit.focus;
    glideDots = [];
    if (curT) {
      const notes = curT.notes as { pitch: number; start: number; length: number; velocity: number; glide?: Glide; vib?: [number, number] }[];
      const mid = (p: number) => y(p) + ROW / 2, spb = 60 / (song.bpm || 120), th = ROW - 2;
      for (const n of notes) {
        const on = edit.picked.has(n as never), shaping = noteType === "glide" && (on || n === focusN);
        const from = n.glide ? glideFrom(notes, n) : null, ribbon = from !== null || !!n.vib;
        const xx = x(n.start), ww = Math.max(3, n.length * pb);
        if (xx + ww < GUTTER || xx > W) continue;
        if (!ribbon && !shaping) { // a plain note, drawn as a box above; in Glide, a mark where its slide is grabbed
          if (noteType === "glide") { g.globalAlpha = 0.7; g.fillStyle = fg; g.beginPath(); g.arc(xx, mid(n.pitch), COARSE ? 4 : 2, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
          continue;
        }
        const dur = n.length * spb;
        // the middle line, and the band around it turned with it (the same shape a press lands on, rolledit.js)
        const pts = ribbonLine(n, from, dur, x, mid, Math.round(clamp(ww / 2, 12, 400)));
        const end = pts[pts.length - 1];
        if (ribbon) {
        g.beginPath();
        ribbonOutline(pts, th).forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath();
        g.globalAlpha = any && !on ? 0.3 : 0.45 + 0.55 * (n.velocity / 127); g.fillStyle = acc; g.fill();
        if (on) { g.globalAlpha = 1; g.strokeStyle = fg; g.lineWidth = 1.5; g.stroke(); }
        if (ww > 26 && ROW >= 14) { g.globalAlpha = 0.85; g.fillStyle = ink; g.font = "600 9.5px system-ui, sans-serif"; g.textAlign = "right"; g.fillText(noteName(n.pitch), end[0] - 4, end[1]); g.textAlign = "left"; g.font = "11px system-ui, sans-serif"; }
        }
        if (shaping) {
          // the ends you can move: where the slide begins and where it lands
          g.globalAlpha = 1; g.fillStyle = ink; g.strokeStyle = fg; g.lineWidth = 1.5;
          // grab here: a ring at each tip, big enough for a finger on touch screens
          for (const p of [pts[0], end]) { g.beginPath(); g.arc(p[0], p[1], COARSE ? 8 : 4, 0, Math.PI * 2); g.fill(); g.stroke(); }
          // vibrato: a little wave above the end. Its height is the depth, its width the speed; drag its dot
          const [depth, rate] = n.vib ?? [0, VIB_DEFAULT[1]];
          const below = mid(n.pitch) - vibDy(100) < RULER + 8; // no room above: it hangs below instead
          const hx = end[0] - vibDx(rate), hy = mid(n.pitch) + (below ? 1 : -1) * vibDy(depth);
          g.globalAlpha = 0.85; g.strokeStyle = fg; g.lineWidth = 1.25; g.beginPath();
          const amp = depth ? 2 + depth / 25 : 0, cyc = 1 + rate / 4;
          for (let i = 0; i <= 24; i++) { const t = i / 24, px = hx + t * (end[0] - hx), py = hy - amp * Math.sin(t * cyc * 2 * Math.PI); if (i) g.lineTo(px, py); else g.moveTo(px, py); }
          g.stroke();
          g.setLineDash([2, 3]); g.globalAlpha = 0.45; g.beginPath(); g.moveTo(end[0], hy); g.lineTo(end[0], end[1] + (below ? 1 : -1) * th / 2); g.stroke(); g.setLineDash([]);
          g.globalAlpha = 1; g.fillStyle = depth ? fg : ink; g.strokeStyle = fg; g.lineWidth = 1.5;
          g.beginPath(); g.rect(hx - 4.5, hy - 4.5, 9, 9); g.fill(); g.stroke();
          if (dotDrag && dotDrag.which === 0 && dotDrag.n === n) {
            g.fillStyle = fg; g.font = "600 10px system-ui, sans-serif"; g.textAlign = "right";
            g.fillText(depth ? `${depth}c · ${rate.toFixed(1)} Hz` : "No vibrato", hx - 8, hy + 3); g.textAlign = "left"; g.font = "11px system-ui, sans-serif";
          }
          glideDots.push({ x: hx, y: hy, which: 0, n, from: from ?? n.pitch, below });
        }
        if (shaping && n.glide && from !== null) {
          const [x1, y1, x2, y2] = n.glide;
          const p1: [number, number] = [x(n.start + x1 * n.length), mid(from + (n.pitch - from) * y1)];
          const p2: [number, number] = [x(n.start + x2 * n.length), mid(from + (n.pitch - from) * y2)];
          g.globalAlpha = 0.6; g.lineWidth = 1; g.strokeStyle = fg;
          g.beginPath(); g.moveTo(xx, mid(from)); g.lineTo(...p1); g.moveTo(xx + ww, mid(n.pitch)); g.lineTo(...p2); g.stroke();
          g.globalAlpha = 1;
          for (const [i, p] of [p1, p2].entries()) {
            g.fillStyle = fg; g.strokeStyle = ink; g.lineWidth = 1.5;
            g.beginPath(); g.arc(p[0], p[1], COARSE ? 7 : 5, 0, Math.PI * 2); g.fill(); g.stroke();
            glideDots.push({ x: p[0], y: p[1], which: (i + 1) as 1 | 2, n, from });
          }
        }
      }
      g.globalAlpha = 1;
    }
    // Keys held while recording: a note growing from where it was pressed to the playhead.
    if (project.held.length && project.beat >= 0) {
      const now = project.beat;
      for (const h of project.held) {
        if (h.track !== project.sel) continue;
        const len = Math.max(0.05, now >= h.from ? now - h.from : now + total - h.from);
        const xx = x(h.from), yy = y(h.pitch), ww = Math.max(3, len * pb);
        g.globalAlpha = 0.9; g.strokeStyle = acc; g.fillStyle = acc; g.lineWidth = 1.5;
        g.fillRect(Math.max(xx, GUTTER), yy + 1, ww, ROW - 2);
        g.globalAlpha = 1; g.strokeStyle = fg; g.strokeRect(Math.max(xx, GUTTER) + 0.75, yy + 1.75, ww - 1.5, ROW - 3.5);
      }
      g.globalAlpha = 1;
    }
    const box = edit.box;
    if (box) {
      const bx0 = x(Math.min(box.b0, box.b1)), bx1 = x(Math.max(box.b0, box.b1));
      const by0 = y(Math.max(box.p0, box.p1)), by1 = y(Math.min(box.p0, box.p1)) + ROW;
      g.fillStyle = acc; g.globalAlpha = 0.12; g.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
      g.globalAlpha = 0.9; g.strokeStyle = acc; g.lineWidth = 1; g.strokeRect(bx0 + 0.5, by0 + 0.5, bx1 - bx0 - 1, by1 - by0 - 1);
      g.globalAlpha = 1;
    }
    // the Slice line: where it cuts, over the rows it reaches
    const cut = edit.cut;
    if (cut) {
      const cx = Math.round(x(cut.beat)), cy0 = y(Math.max(cut.p0, cut.p1)), cy1 = y(Math.min(cut.p0, cut.p1)) + ROW;
      g.fillStyle = fg; g.globalAlpha = 0.9; g.fillRect(cx - 1, cy0 - 4, 2, cy1 - cy0 + 8); g.globalAlpha = 1;
    }
    const head = project.beat;
    if (head >= 0) { g.fillStyle = acc; g.fillRect(Math.round(x(head)), 0, 2, H); }
    const cur = song.tracks[project.sel];
    if (cur && !(cur.notes as unknown[]).length && !project.playing) {
      g.globalAlpha = 0.8; g.fillStyle = mute; g.font = "13px system-ui, sans-serif"; g.textAlign = "center";
      g.fillText(COARSE ? "Tap a square to add a note" : "Click a square to add a note", GUTTER + (W - GUTTER) / 2, nh / 2);
      g.textAlign = "left"; g.globalAlpha = 1; g.font = "11px system-ui, sans-serif";
    }
    // The keyboard on the left: always the real keys; with a scale, its notes are named.
    g.clearRect(0, RULER, GUTTER, nh - RULER);
    for (let p = hi; p >= lo; p--) {
      const yy = y(p);
      if (yy > nh || yy + ROW < RULER) continue;
      const black = [1, 3, 6, 8, 10].includes(p % 12), kind = rowKind(p, hl);
      g.fillStyle = black ? (/^#[0-4]/i.test(fg) ? "rgba(0,0,0,0.16)" : "rgba(0,0,0,0.35)") : grid; g.fillRect(0, yy, GUTTER, ROW - 1);
      if (kind === "root") { g.fillStyle = acc; g.globalAlpha = 0.35; g.fillRect(GUTTER - 3, yy, 3, ROW - 1); g.globalAlpha = 1; }
      const named = hl.type === "keys" ? p % 12 === 0 || p % 12 === 7 : kind === "root";
      if (named) { g.fillStyle = kind === "root" ? acc : mute; g.fillText(noteName(p), 6, yy + ROW / 2); }
    }
    g.restore();
    // The ruler: bar numbers, and the range Select is dragging on it.
    g.clearRect(0, 0, W, RULER);
    g.fillStyle = well; g.fillRect(GUTTER, 0, W - GUTTER, RULER);
    g.fillStyle = grid; g.fillRect(GUTTER, RULER - 1, W - GUTTER, 1);
    g.save(); g.beginPath(); g.rect(GUTTER, 0, W - GUTTER, RULER); g.clip();
    const span = edit.span;
    if (span) {
      const a = x(Math.min(span.b0, span.b1)), b = x(Math.max(span.b0, span.b1));
      g.fillStyle = acc; g.globalAlpha = 0.35; g.fillRect(a, 0, b - a, RULER); g.globalAlpha = 1;
    }
    g.font = "10.5px system-ui, sans-serif"; g.textBaseline = "middle";
    const every = pb * 4 < 28 ? 4 : 1;
    for (let b0 = 0; b0 * 4 <= room; b0++) {
      const xx = Math.round(x(b0 * 4));
      if (xx > W) break;
      g.fillStyle = bar; g.fillRect(xx, RULER - 7, 1, 7);
      if (b0 % every === 0 && b0 * 4 < room) { g.fillStyle = mute; g.fillText(String(b0 + 1), xx + 4, RULER / 2); }
    }
    if (head >= 0) { g.fillStyle = acc; g.fillRect(Math.round(x(head)) - 3, 0, 6, 4); }
    g.restore();
    // The velocity lane: a stem per note of this track, as tall as it is loud.
    const top = nh, h = H - top;
    g.clearRect(0, top, W, h);
    g.fillStyle = well; g.fillRect(0, top + 2, W, h - 2);
    g.fillStyle = grid; g.fillRect(0, top + 1, W, 1);
    // (its name is the .lanepick button over the gutter: Velocity or Fine pitch)
    const fineLane = laneWhat === "fine";
    // empty, it says what it is for, the way the grid says how to start
    if (cur && !(cur.notes as unknown[]).length && h > 28) {
      g.save(); g.fillStyle = mute; g.globalAlpha = 0.8; g.font = "12px system-ui, sans-serif"; g.textAlign = "center";
      g.fillText(fineLane ? "How far off its pitch each note plays. Draw a note, then drag up for sharp, down for flat"
        : "How hard each note plays. Draw a note and its bar appears here", GUTTER + (W - GUTTER) / 2, top + h / 2);
      g.restore();
    }
    if (cur && fineLane) {
      // fine pitch: in tune is the middle line; a stem goes up for sharp, down for flat, a full half-lane is 100 cents
      const mid = top + 2 + (h - 2) / 2, half = (h - 14) / 2;
      g.fillStyle = grid; g.fillRect(GUTTER, Math.round(mid), W - GUTTER, 1);
      g.save(); g.beginPath(); g.rect(GUTTER, top, W - GUTTER, h); g.clip();
      for (const n of cur.notes as { start: number; fine?: number }[]) {
        const xx = Math.round(x(n.start));
        if (xx < GUTTER - 4 || xx > W) continue;
        const c = n.fine || 0, dy = (c / 100) * half, on = edit.picked.has(n as never);
        g.globalAlpha = any && !on ? 0.35 : c ? 1 : 0.5;
        g.fillStyle = any && !on ? fg : acc;
        g.fillRect(xx, Math.min(mid, mid - dy), 2, Math.max(1, Math.abs(dy)));
        g.fillRect(xx - 2, mid - dy - 2, 6, 4);
      }
      g.restore(); g.globalAlpha = 1;
    } else if (cur) {
      const lane = h - 12;
      g.save(); g.beginPath(); g.rect(GUTTER, top, W - GUTTER, h); g.clip();
      for (const n of cur.notes as { start: number; velocity: number }[]) {
        const xx = Math.round(x(n.start));
        if (xx < GUTTER - 4 || xx > W) continue;
        const vh = Math.max(2, (n.velocity / 127) * lane), on = edit.picked.has(n as never);
        g.globalAlpha = any && !on ? 0.35 : 1;
        g.fillStyle = any && !on ? fg : acc;
        g.fillRect(xx, top + h - 4 - vh, 2, vh);
        g.fillRect(xx - 2, top + h - 4 - vh - 2, 6, 4);
      }
      g.restore(); g.globalAlpha = 1;
    }
  }

  function resize() {
    if (!cv) return;
    const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
    W = r.width; H = r.height;
    cv.width = Math.max(1, Math.round(W * d)); cv.height = Math.max(1, Math.round(H * d));
    cv.getContext("2d")!.setTransform(d, 0, 0, d, 0, 0);
    draw();
  }
  $effect(() => {
    if (!stage) return;
    const watch = new ResizeObserver(resize);
    watch.observe(stage);
    return () => watch.disconnect();
  });
  // Notes that just arrived (To MIDI's new track, or the picked track's first notes from a script):
  // the next draw scrolls them into view if they are off screen (a phone shows only a few rows).
  // Opening a project or picking another track keeps the view as it was.
  let reveal = false, seen: { tracks: number; sel: number; count: number } | null = null;
  $effect(() => {
    void project.rev;
    const now = { tracks: project.song.tracks.length, sel: project.sel, count: ((track()?.notes as unknown[] | undefined) || []).length };
    const was = seen; seen = now;
    if (!was || !now.count) return;
    const newTrack = now.tracks > was.tracks && now.sel === now.tracks - 1, firstNotes = now.sel === was.sel && !was.count;
    if (newTrack || firstNotes) { reveal = true; redraw++; }
  });
  function revealNotes(hi: number) {
    const ps = ((track()?.notes as { pitch: number }[] | undefined) || []).map((n) => n.pitch);
    if (!ps.length) return;
    const rows = Math.floor((NH() - RULER) / ROW), top = hi - Math.floor(scrollY / ROW), bottom = top - rows + 1;
    const lo = Math.min(...ps), up = Math.max(...ps);
    if (up <= top && lo >= bottom) return; // all already on screen
    if (up - lo + 1 > rows && ps.some((p) => p <= top && p >= bottom)) return; // too many to fit, and some show
    scrollY = (hi - (lo + up) / 2) * ROW - (NH() - RULER) / 2;
  }
  // Anything that changed the song, the playhead, the picks or the look: draw again.
  $effect(() => {
    void project.rev; void project.pos; void project.held.length; void project.sel; void project.playing; void redraw; void hl.type; void hl.root; void snapSetting;
    draw();
  });
  // Another track means other notes: nothing stays picked.
  let lastSel = -1;
  $effect(() => { if (project.sel !== lastSel) { lastSel = project.sel; edit.unpick(); refresh(); } });
  $effect(() => { if (project.sel >= project.song.tracks.length) project.sel = Math.max(0, project.song.tracks.length - 1); });
  // Notes that are gone (an Undo, another tab) aren't picked any more.
  $effect(() => { void project.rev; const k = edit.pickedNotes().length; if (k !== pickedCount) pickedCount = k; });

  // ---- pointer: pixels to cells ----
  // The glide curve's dots (drawn by draw()), and dragging one: every note that shows dots takes the new shape.
  // which: 1 and 2 are the curve's dots, 0 the vibrato handle (above the note's end: up is deeper, left is faster)
  type GNote = { pitch: number; start: number; length: number; vib?: [number, number] };
  let glideDots: { x: number; y: number; which: 0 | 1 | 2; n: GNote; from: number; below?: boolean }[] = [];
  let dotDrag: { which: 0 | 1 | 2; n: GNote; from: number; below?: boolean } | null = null;
  const vibDx = (rate: number) => 14 + rate * 4, vibDy = (depth: number) => ROW / 2 + 12 + depth * 0.4;
  function dotAt(e: PointerEvent) {
    const p = rel(e), reach = e.pointerType === "mouse" ? 10 : 22;
    let best: (typeof glideDots)[number] | null = null, bd = reach;
    for (const d of glideDots) { const k = Math.hypot(d.x - p.x, d.y - p.y); if (k < bd) { bd = k; best = d; } }
    return best;
  }
  function dotMove(e: PointerEvent) {
    if (!dotDrag) return;
    const p = rel(e), [, hi] = range(), { n, from, which } = dotDrag;
    if (which === 0) { // vibrato: measured from the note's end, as drawn
      const endX = GUTTER + (n.start + n.length) * pxBeat() - scrollX, midY = RULER + (hi - n.pitch) * ROW - scrollY + ROW / 2;
      const depth = Math.round(clamp(((dotDrag.below ? p.y - midY : midY - p.y) - ROW / 2 - 12) / 0.4, 0, 100)), rate = Math.round(clamp((endX - p.x - 14) / 4, 0.5, 12) * 10) / 10;
      edit.setVib(edit.glideOwners() as never, depth, rate);
      refresh(); return;
    }
    const beat = (p.x - GUTTER + scrollX) / pxBeat(), pitchF = hi - (p.y - RULER + scrollY - ROW / 2) / ROW;
    edit.setGlidePoint(edit.glideOwners() as never, which as 1 | 2, (beat - n.start) / n.length, (pitchF - from) / (n.pitch - from));
    refresh();
  }

  function cell(e: { clientX: number; clientY: number }) {
    const r = cv!.getBoundingClientRect(), [lo, hi] = range();
    const beat = (e.clientX - r.left - GUTTER + scrollX) / pxBeat();
    const v = (e.clientY - r.top - RULER + scrollY) / ROW, pitch = hi - Math.floor(v);
    return { beat, pitch: clamp(pitch, lo, hi), pf: hi - v + 0.5 };
  }
  const rel = (e: { clientX: number; clientY: number }) => { const r = cv!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const inGutter = (e: PointerEvent) => rel(e).x < GUTTER;
  const inLane = (e: PointerEvent) => rel(e).y > NH();
  const inRuler = (e: PointerEvent) => rel(e).y < RULER;
  function keyPreview(e: PointerEvent) { const t = track(); if (t) project.preview(t, { pitch: cell(e).pitch, velocity: 90 }); }
  const velOf = (e: PointerEvent) => {
    const top = NH(), h = H - top;
    if (laneWhat === "fine") return ((top + 2 + (h - 2) / 2 - rel(e).y) / ((h - 14) / 2)) * 100;
    return ((top + h - 4 - rel(e).y) / (h - 12)) * 127;
  };
  const beatX = (e: PointerEvent) => (rel(e).x - GUTTER + scrollX) / pxBeat();
  const tol = () => 4 / pxBeat();
  function laneDown(e: PointerEvent) { edit.velDown(beatX(e), velOf(e), tol(), laneWhat, e.shiftKey); refresh(); }
  // What the lane under the notes edits: how loud (velocity) or how far off the pitch (fine, in cents).
  const LANE_KEY = "jriter.roll.lane";
  let laneWhat = $state<"velocity" | "fine">((() => { try { return localStorage.getItem(LANE_KEY) === "fine" ? "fine" : "velocity"; } catch { return "velocity"; } })());
  function setLane(w: "velocity" | "fine") { laneWhat = w; try { if (w === "fine") localStorage.setItem(LANE_KEY, w); else localStorage.removeItem(LANE_KEY); } catch { /* storage off */ } redraw++; }
  function laneMenu(e: MouseEvent) {
    showMenu([{ group: "The lane shows" },
      { label: "Velocity", sub: "how hard each note plays", icon: "velocity", checked: laneWhat === "velocity", run: () => setLane("velocity") },
      { label: "Fine pitch", sub: "cents sharp or flat, per note", icon: "cents", checked: laneWhat === "fine", run: () => setLane("fine") }],
      { anchor: e.currentTarget as Element });
  }
  function laneMove(e: PointerEvent) { edit.velMove(beatX(e), velOf(e), tol()); refresh(); }

  function mouseDown(e: PointerEvent) {
    if (!track() || (e.button !== 0 && e.button !== 2)) return;
    if (inGutter(e)) return keyPreview(e);
    cv!.setPointerCapture(e.pointerId);
    if (inLane(e)) { if (e.button === 0) laneDown(e); return; }
    const dot = e.button === 0 && !inRuler(e) ? dotAt(e) : null;
    if (dot) { dotDrag = dot; return; }
    const c = cell(e), mod = e.ctrlKey || e.metaKey;
    if (inRuler(e)) {
      // the ruler picks a time range with any tool: the strip along the top is always "select these bars"
      if (e.button === 0) { edit.rulerDown(c, e.shiftKey || mod); refresh(); }
      return;
    }
    edit.down(c, { tool, button: e.button, shift: e.shiftKey, ctrl: mod, alt: e.altKey });
    refresh();
  }
  function endDrag() { dotDrag = null; edit.up(); refresh(); }

  // Touch: tap, drag, long press and pinch, told apart by gestures.js.
  const fingers = new Set<number>();
  let gs: Sample[] = [], touch: { c?: { beat: number; pitch: number }; hit?: unknown; ruler?: boolean; lane?: boolean; x0?: number; y0?: number; started?: boolean; done?: boolean } | null = null;
  let pinch: { zoom0: number; zy0: number; sx0: number; sy0: number; beat0: number | null; row0: number | null } | null = null;
  let longTimer: ReturnType<typeof setTimeout> | 0 = 0;
  const sample = (e: PointerEvent, type: Sample["type"]) => gs.push({ id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type });
  function touchEnd() { clearTimeout(longTimer); touch = null; pinch = null; gs = []; }
  function touchDown(e: PointerEvent) {
    if (!track()) return;
    if (!fingers.size) gs = [];
    fingers.add(e.pointerId); sample(e, "down");
    cv!.setPointerCapture(e.pointerId);
    if (fingers.size >= 2) {
      clearTimeout(longTimer);
      const m = edit.dragMode;
      if (m && m !== "box" && m !== "slice") return; // already moving notes: leave it be
      edit.cancel();
      touch = null; pinch = { zoom0: zoom, zy0: zoomY, sx0: scrollX, sy0: scrollY, beat0: null, row0: null };
      refresh();
      return;
    }
    if (inGutter(e)) { keyPreview(e); touch = null; return; }
    if (inLane(e)) { touch = { lane: true }; laneDown(e); return; }
    const dot = inRuler(e) ? null : dotAt(e);
    if (dot) { dotDrag = dot; touch = null; return; }
    const c = cell(e), ruler = inRuler(e);
    touch = { c, hit: ruler ? null : edit.hit(c, true), ruler, x0: scrollX, y0: scrollY, started: false, done: false };
  }
  function touchMove(e: PointerEvent) {
    if (!fingers.has(e.pointerId)) return;
    if (dotDrag) { dotMove(e); return; }
    sample(e, "move");
    if (pinch) {
      const k = classify(gs);
      if (k.kind !== "pinch") return;
      const r = cv!.getBoundingClientRect();
      // the beat and the row under the fingers stay under them: spread sideways for time, up and down for rows
      if (pinch.beat0 === null) pinch.beat0 = (k.x - k.dx - r.left - GUTTER + pinch.sx0) / pxBeat();
      if (pinch.row0 === null) pinch.row0 = (k.y - k.dy - r.top - RULER + pinch.sy0) / ROW;
      zoom = clamp(pinch.zoom0 * (k.scaleX ?? k.scale), 0.25, 4);
      zoomY = clamp(pinch.zy0 * (k.scaleY ?? 1), ZY_MIN, ZY_MAX); ROW = ROW0 * zoomY;
      scrollX = pinch.beat0 * pxBeat() - (k.x - r.left - GUTTER);
      scrollY = pinch.row0 * ROW - (k.y - r.top - RULER);
      showSnap(); redraw++; return;
    }
    if (!touch || touch.done) return;
    if (touch.lane) { if (edit.dragging) laneMove(e); return; }
    const k = classify(gs);
    if (k.kind !== "drag") return;
    if (!touch.started) {
      touch.started = true; clearTimeout(longTimer);
      const c = touch.c!;
      if (touch.ruler) edit.rulerDown(c, false);
      else if (tool === "erase" || tool === "slice") edit.down(c, { tool, button: 0 });
      else if (touch.hit) edit.down(c, { tool: tool === "select" ? "select" : "draw", button: 0, fat: true });
      else if (tool === "select") edit.down(c, { tool, button: 0 });
      refresh();
    }
    if (edit.dragging) { edit.move(cell(e), { alt: false }); refresh(); }
    else { scrollX = touch.x0! - k.dx; scrollY = touch.y0! - k.dy; redraw++; }
  }
  function touchUp(e: PointerEvent, cancelled: boolean) {
    if (!fingers.delete(e.pointerId)) return;
    if (dotDrag) { dotDrag = null; touchEnd(); refresh(); return; }
    sample(e, cancelled ? "cancel" : "up");
    if (pinch) { if (!fingers.size) touchEnd(); return; }
    const t = touch;
    edit.up();
    if (t && t.ruler && !t.started && classify(gs).kind === "tap") edit.unpick();
    // a finger that let go without moving: a tap, however long it held (there is no long press)
    else if (t && !t.lane && !t.ruler && !t.done && !t.started && (classify(gs).kind === "tap" || (!cancelled && classify(gs).kind === "none" && !!t.hit))) edit.tap(t.c!, tool);
    refresh();
    touchEnd();
  }

  $effect(() => {
    if (!cv) return;
    const el = cv;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.altKey) { edit.wheelVel(cell(e), e.deltaY); refresh(); return; }
      if (e.ctrlKey && e.shiftKey) { const d = e.deltaY || e.deltaX; setZoomY(zoomY * (d < 0 ? 1.15 : 1 / 1.15)); return; }
      if (e.ctrlKey) { setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); return; }
      if (e.shiftKey) scrollX += e.deltaY; else { scrollY += e.deltaY; scrollX += e.deltaX; }
      redraw++;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });
  function setZoom(z: number) { zoom = clamp(z, 0.25, 4); showSnap(); redraw++; }
  const ZY_MIN = 0.6, ZY_MAX = 3;
  /** Taller or shorter rows, keeping the row in the middle of the view where it is. */
  function setZoomY(z: number) {
    const mid = (scrollY + (NH() - RULER) / 2) / ROW;
    zoomY = clamp(z, ZY_MIN, ZY_MAX); ROW = ROW0 * zoomY;
    scrollY = mid * ROW - (NH() - RULER) / 2;
    redraw++;
  }

  // ---- Chop: the picked notes (or all of the track's) cut by a rhythm, shown as you change it ----
  // FL's Chop: a pattern, how fast it runs (Time), how much of the pattern's loudness and pitch the
  // pieces take (Levels), and whether it runs on the grid or from each note's start. The pattern is
  // text (rollops.js parseChop), so you can write your own; the presets fill it in.
  const SPEEDS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 3 / 2, 2, 3, 4];
  const SPEED_WORDS = ["×1/4", "×1/3", "×1/2", "×2/3", "×1", "×1.5", "×2", "×3", "×4"];
  const CHOP_OWN = "jriter-chop-own";
  const chopDefault = () => ({ pattern: "1/8", text: "1/8", speed: 4, level: 100, absolute: true });
  let chop = $state<null | { pattern: string; text: string; speed: number; level: number; absolute: boolean; error: string; count: number }>(null);
  const chopOptions = [...CHOP_PATTERNS.map((p) => ({ value: p.id, label: p.label })), { value: "own", label: "Your own" }];
  function openChop() {
    if (drums || chop) return;
    if (!edit.chopStart()) { toast("No notes to chop: draw some first."); return; }
    project.holdHistory(true);
    chop = { ...chopDefault(), error: "", count: 0 };
    showChop();
  }
  function showChop() {
    if (!chop) return;
    const got = parseChop(chop.text);
    if (!got.steps) { chop.error = got.error; return; }
    chop.error = "";
    chop.count = edit.chopShow(got.steps, { speed: SPEEDS[chop.speed], level: chop.level / 100, absolute: chop.absolute });
    if (!edit.chopping) { chop = null; project.holdHistory(false); } // the track changed under it (an Undo)
    refresh();
  }
  function pickChop(id: string) {
    if (!chop) return;
    chop.pattern = id;
    chop.text = id === "own" ? (localStorage.getItem(CHOP_OWN) || "1/16 1/16 -1/8") : CHOP_PATTERNS.find((p) => p.id === id)!.text;
    showChop();
  }
  function typeChop(text: string) {
    if (!chop) return;
    chop.text = text;
    const preset = CHOP_PATTERNS.find((p) => p.text === text.trim());
    chop.pattern = preset ? preset.id : "own";
    if (!preset) { try { localStorage.setItem(CHOP_OWN, text); } catch { /* storage off */ } }
    showChop();
  }
  function resetChop() { if (!chop) return; Object.assign(chop, chopDefault()); showChop(); }
  function acceptChop() {
    const k = edit.chopAccept();
    project.holdHistory(false);
    chop = null; refresh();
    if (k) toast(`Chopped into ${k} notes. Ctrl+Z takes it back.`);
  }
  function cancelChop() { edit.chopCancel(); project.holdHistory(false); chop = null; refresh(); }
  $effect(() => () => project.holdHistory(false)); // the Roll closes with Chop open
  // another track, or the drum grid: the chop is let go, the notes as they were
  $effect(() => { void project.sel; void drums; if (untrack(() => chop)) untrack(() => cancelChop()); });
  function chopKeys(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelChop(); }
    else if (e.key === "Enter" && !(e.target as HTMLElement).closest("button, [role=listbox]")) { e.preventDefault(); e.stopPropagation(); acceptChop(); }
  }

  // ---- FL's keys, only while the roll has the focus ----
  const rollStep = () => step() || 0.25;
  function onkey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (drums || e.defaultPrevented || t.closest("input, textarea, [contenteditable], [role=dialog]") || !track()) return;
    const k = e.key, lk = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    let done = true;
    if (ctrl && !e.altKey) {
      const map: Record<string, () => void> = {
        a: () => edit.pickAll(), d: () => edit.unpick(), c: () => toastCount(edit.act("copy"), "copied"),
        u: () => openChop(), x: () => edit.act("cut"), v: () => edit.act("paste", 0, hover ? hover.beat : null), b: () => edit.act("dup"), q: () => edit.act("quantize"),
      };
      if (!map[lk] || e.shiftKey) return;
      map[lk]();
    } else if (e.altKey) return;
    else if (k === "Delete" || k === "Backspace") edit.act("delete");
    else if (!ctrl && lk === "p") setTool("draw");
    else if (!ctrl && lk === "c") setTool("slice");
    else if (!ctrl && lk === "d") setTool("erase");
    else if (!ctrl && lk === "e") setTool("select");
    else if (e.altKey && (k === "+" || k === "=")) setZoomY(zoomY * 1.25);
    else if (e.altKey && k === "-") setZoomY(zoomY / 1.25);
    else if (k === "+" || k === "=") setZoom(zoom * 1.25);
    else if (k === "-") setZoom(zoom / 1.25);
    else if (edit.picked.size && (k === "ArrowUp" || k === "ArrowDown")) edit.act("up", (k === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 12 : 1));
    else if (edit.picked.size && (k === "ArrowLeft" || k === "ArrowRight")) edit.act("left", (k === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 4 : rollStep()));
    else if (edit.picked.size && k === "Escape") edit.unpick();
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); refresh(); }
  }
  const toastCount = (n: number, what: string) => { if (n) toast(`${n} ${n === 1 ? "note" : "notes"} ${what}.`); };
  const act = (what: string, arg = 0) => { edit.act(what, arg); refresh(); };
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="roll" bind:clientWidth={rollW} role="group" aria-label={drums ? "Drum grid" : "Piano roll"} data-daw="roll" onkeydown={onkey} use:dropTarget={zoneTarget(project, "roll")}>
  <!-- Three rows on a phone, one wrapping row on a wide screen: what you edit (track, its sound, the
       chords/script/grid trio), how (the tool), and the view (pattern, snap, highlight). -->
  <!-- Few things in sight: what you edit (the pattern and the track's sound), the tool, and one More (⋯) for the
       rest, each one click away: piano roll or drum grid, snap, highlight, chords and script. -->
  <div class="rbar capbar" class:narrow class:tight={tiny && rollW < 250}>
    <div class="duo">
      <span class="cp"><PatternPicker {project} compact={narrow} value={(project.song as unknown as { pattern?: number }).pattern || 0}
                     onpick={(k) => { if (k !== ((project.song as unknown as { pattern?: number }).pattern || 0)) project.change((s) => usePattern(s as never, Number(k))); }} /><span class="cap" aria-hidden="true">Pattern</span></span>
      {#if tracks.length}<span class="snd cp"><SoundPicker {project} track={project.sel} compact={narrow} list /><span class="cap" aria-hidden="true">{narrow ? "Sound" : "Instrument"}</span></span>{/if}
    </div>
    <div class="rest">
    {#if !drums}
      {#if tiny}
        <!-- too narrow for four: the tools fold into one button wearing the current tool; it opens the other three -->
        {@const cur = TOOLS.find((t) => t.value === tool) ?? TOOLS[0]}
        <!-- the same capsule as the four, holding only the current one, with a small arrow: it opens the rest -->
        <span class="cp"><button class="foldcap" aria-haspopup="menu" aria-label="Tool: {cur.label}" data-daw="toolpick" onclick={toolMenu}>
            <span class="knob"><Icon name={cur.icon} size={14} /></span><Icon name="chev-down" size={10} /></button><span class="cap" aria-hidden="true">{cur.label}</span></span>
      {:else}
        {#if !narrow}<span class="tool"><Segmented size="sm" captions label="Note type" value={noteType} options={[...NOTE_TYPES]} onchange={(t) => setNoteType(t)} /></span>{/if}
        <span class="tool"><Segmented size="sm" captions label="Tool" value={tool} options={TOOLS.map((t) => ({ ...t, title: COARSE ? t.title.replace(/ \([A-Z]\)/, "") : t.title }))} tips={TOOL_TIPS} onchange={(t) => (tool = t)} /></span>
      {/if}
    {/if}
    <span class="room">{#if facts}<span class="facts" data-daw="facts" use:wholeOrNone={facts}>{facts}</span>{/if}</span>
    <span class="cp more"><button class="icon-btn sm" aria-haspopup="menu" aria-label="More for the Roll" data-daw="rollmore" data-tip="Roll or grid, snap, highlight, chords, script" onclick={rollMore}>
      <Icon name="more" size={18} />
    </button><span class="cap" aria-hidden="true">More</span></span>
    </div>
  </div>
    {#if pickedCount && !drums}
        <span class="picked tray" role="group" aria-label="Picked notes" data-daw="picked">
          <span class="count">{pickedCount} {pickedCount === 1 ? "note" : "notes"}</span>
          <button class="icon-btn" data-tip="Up a semitone (Up, Shift+Up an octave)" aria-label="Up a semitone" onclick={() => act("up", 1)}><Icon name="arrow-up" size={16} /></button>
          <button class="icon-btn" data-tip="Down a semitone (Down, Shift+Down an octave)" aria-label="Down a semitone" onclick={() => act("up", -1)}><Icon name="arrow-down" size={16} /></button>
          <button class="icon-btn" data-tip="Duplicate after them (Ctrl+B)" aria-label="Duplicate" onclick={() => act("dup")}><Icon name="copy" size={16} /></button>
          <button class="icon-btn" data-tip="Quantize the starts to the snap (Ctrl+Q)" aria-label="Quantize" onclick={() => act("quantize")}><Icon name="quantize" size={16} /></button>
          {#if anyGlide}<button class="icon-btn" data-tip="Take their slides off" aria-label="Take the slides off"
                  onclick={() => act("glide", 0)}><Icon name="glide" size={16} /></button>{/if}
          {#if !chop}<button class="icon-btn" data-tip="Chop them into a rhythm (Ctrl+U)" aria-label="Chop" onclick={openChop}><Icon name="chop" size={16} /></button>{/if}
          <button class="icon-btn" data-tip="Delete them (Delete)" aria-label="Delete" onclick={() => act("delete")}><Icon name="trash" size={16} /></button>
          <button class="icon-btn" data-tip="Deselect (Ctrl+D)" aria-label="Deselect" onclick={() => { edit.unpick(); refresh(); }}><Icon name="close" size={16} /></button>
        </span>
    {/if}
  {#if chop && !drums}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="chopbar tray" role="group" aria-label="Chop" data-daw="chop" onkeydown={chopKeys}>
      <div class="chop-row">
        <span class="chop-name"><Icon name="chop" size={15} />Chop</span>
        <Dropdown size="sm" label="Chop pattern" value={chop.pattern} options={chopOptions} onchange={(v) => pickChop(String(v))} />
        <input class="field chop-text" type="text" spellcheck="false" aria-label="The pattern, as text" value={chop.text}
               data-tip="One step per word: 1/16, 1/8. (dotted), 1/8t (triplet), -1/16 (a gap), 1/16:60 (60% as loud), 1/16^12 (an octave up)"
               oninput={(e) => typeChop(e.currentTarget.value)} />
      </div>
      <div class="chop-row">
        <label class="chop-k" data-tip="How fast the pattern runs: left is faster, right is slower">Time
          <span class="chop-s"><Slider label="Chop time" min={0} max={SPEEDS.length - 1} step={1} reset={4} value={chop.speed} oninput={(v) => { chop!.speed = v; showChop(); }} /></span>
          <b class="num">{SPEED_WORDS[chop.speed]}</b></label>
        <label class="chop-k" data-tip="How much the pieces take the pattern's loudness and pitch, against the notes' own">Levels
          <span class="chop-s"><Slider label="Chop levels" min={0} max={100} step={1} reset={100} value={chop.level} oninput={(v) => { chop!.level = v; showChop(); }} /></span>
          <b class="num">{chop.level}%</b></label>
        <Segmented size="sm" label="Where the pattern starts" value={chop.absolute ? "grid" : "note"}
                   options={[{ value: "grid", label: "Grid", title: "Every note follows one pattern, on the grid" }, { value: "note", label: "Each note", title: "Each note starts the pattern where it starts" }]}
                   onchange={(v) => { chop!.absolute = v === "grid"; showChop(); }} />
        <span class="gap"></span>
        <span class="chop-n" aria-live="polite">{chop.error ? "" : `${chop.count} notes`}</span>
        <button class="icon-btn" data-tip="Back to the start settings" aria-label="Reset" onclick={resetChop}><Icon name="refresh" size={16} /></button>
        <button class="icon-btn" data-tip="Leave the notes as they were (Esc)" aria-label="Cancel" onclick={cancelChop}><Icon name="close" size={16} /></button>
        <button class="icon-btn on" data-tip="Keep the chop (Enter)" aria-label="Accept" disabled={!!chop.error} onclick={acceptChop}><Icon name="check" size={16} /></button>
      </div>
      {#if chop.error}<p class="chop-err" role="alert">{chop.error}</p>{/if}
    </div>
  {/if}
  <div class="stage" class:off={drums} bind:this={stage}>
    <!-- the line between the notes and the velocity lane: drag it (or arrow keys) to give the lane more or less room; a double click resets it -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable separator is the ARIA window splitter) -->
    <div class="velgrip" role="separator" aria-orientation="horizontal" aria-label="Velocity lane height" tabindex="0"
         aria-valuemin={VEL_MIN} aria-valuemax={velMax()} aria-valuenow={velH} data-tip="Drag to resize the velocity lane"
         style:bottom="calc({velH}px - var(--gh))" onpointerdown={velGrip} ondblclick={() => setVelH(VEL_DEFAULT)}
         onkeydown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setVelH(velH + (e.key === "ArrowUp" ? 12 : -12)); } }}></div>
    <button class="lanepick" type="button" style:height="{velH}px" aria-haspopup="menu" data-daw="lanepick" onclick={laneMenu}
            aria-label="The lane shows {laneWhat === 'fine' ? 'fine pitch' : 'velocity'}. Change it" data-tip="What this lane edits: velocity or fine pitch">
      {laneWhat === "fine" ? "Pitch" : "Vel"}<Icon name="chev-down" size={10} /></button>
    <canvas bind:this={cv} tabindex="0" aria-label="Notes: click a square to add one" data-daw="roll-canvas"
            onpointerdown={(e) => { cv?.focus({ preventScroll: true }); if (e.pointerType === "mouse") mouseDown(e); else touchDown(e); }}
            onpointermove={(e) => { hover = cell(e); if (e.pointerType === "mouse") cv!.style.cursor = dotDrag || dotAt(e) ? (dotDrag?.which === 0 || (!dotDrag && dotAt(e)?.which === 0) ? "move" : "pointer") : inRuler(e) || inLane(e) || inGutter(e) ? "" : edit.cursorAt(cell(e)) ?? "";
              if (e.pointerType !== "mouse") touchMove(e); else if (dotDrag) dotMove(e); else if (edit.dragging) {
              if (edit.dragMode === "vel") laneMove(e); else { edit.move(cell(e), { alt: e.altKey }); refresh(); } } }}
            onpointerleave={() => { hover = null; }}
            onpointerup={(e) => { if (e.pointerType === "mouse") endDrag(); else touchUp(e, false); }}
            onpointercancel={(e) => { if (e.pointerType === "mouse") endDrag(); else touchUp(e, true); }}
            oncontextmenu={(e) => e.preventDefault()}></canvas>
  </div>
  {#if drums}<Rack {project} {onedit} />{/if}
</div>

<style>
  .roll { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; flex: 1; }
  /* One look at every width: the pattern, the instrument, the tool circles and More are all
     --ctl tall (the tool capsule) with a caption under each. Too narrow for one row, the bar
     wraps as two groups: pattern and instrument, then the tools with More (.rest), so More is
     never left alone. The row gap leaves room for the captions. */
  /* the bar itself, its captions and its round buttons are the shared .capbar (controls.css) */
  /* Narrow (a phone, under NARROW px of Roll): the pattern and the instrument lose their names and are plain
     buttons (the pattern's number on its colour, the instrument's mark; tap the mark to open it, hold for the other
     sounds), and the bar spreads its four things over the row with the same gap between each. The names are in the
     aria-labels and tooltips. */
  .rbar.narrow { justify-content: space-between; }
  .rbar.narrow .duo { flex: 0 0 auto; max-width: none; gap: var(--s2); }
  .rbar.narrow .room { display: none; }
  .rbar.narrow .rest { flex: 0 1 auto; flex-wrap: nowrap; }
  .rbar :global(.chip.round) { width: var(--ctl); height: var(--ctl); }
  /* a phone: one row (pattern, sound, the four tools, More), so the gaps close up and the tools touch */
  .rbar.narrow { flex-wrap: nowrap; column-gap: var(--s1); }
  /* the thumb keeps the same inset at the sides as at top and bottom ((--ctl - 38px circle - border) / 2);
     the room comes out of More, an icon that needs no full-size circle */
  .rbar.narrow .rest :global(.seg.captions) { gap: 0; padding-inline: calc((var(--ctl) - 40px) / 2); }
  .rbar.narrow .more > :global(.icon-btn) { width: 36px; }
  .rbar.narrow :global(.patpick.compact) { width: var(--ctl); min-width: 0; padding: 0; justify-content: center; }
  .rbar.narrow .rest, .rbar.narrow .duo { gap: var(--s1); }
  /* a phone: the four tool circles give 2px each (the facts' spacer is gone, above) */
  .rbar.narrow .rest { justify-content: space-between; flex: 1; }
  .rbar.narrow .rest :global(.seg.captions button) { width: 38px; height: 38px; }
  /* the narrowest: controls.css .capbar.tight, with the gap this bar's own rules would otherwise win */
  .rbar.narrow.tight { column-gap: 3px; }
  .rbar.narrow.tight .duo, .rbar.narrow.tight .rest { gap: 3px; }
  /* wrap is the last resort (narrower than the closed-up tools and More): More goes under, never off the card */
  .rest { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--s2); row-gap: 22px; flex: 1 1 auto; min-width: 0; }
  .rest .tool, .rest .more { flex-shrink: 0; }
  /* More stays at the bar's right end even when it is alone (the drum grid has no tools) */
  .rest .more { margin-left: auto; }
  /* Very narrow: the tool circles close up, so the tools and More still fit side by side. */
  .roll { container: roll / inline-size; }
  @container roll (max-width: 300px) { .rest :global(.seg.captions) { gap: 2px; padding-inline: 4px; } .rest { gap: var(--s1); } }
  .rbar :global(.patpick), .rbar :global(.chip.split) { height: var(--ctl); }
  .rbar :global(.patpick .what) { display: none; }
  .rbar :global(.chip.split) { --ph: var(--ctl); }
  /* Only in room that is left over: a flex basis of 0 never makes the bar wrap, and it hides when it would be cut. */
  /* .room is the space between the tools and More. The facts are absolute inside it, so they
     never add to the bar's width (or make it wrap); they show only where they fit whole. */
  /* the names are labels, not values: the smaller size, so more of them shows */
  .rbar :global(.patpick .truncate), .rbar :global(.chip.split .truncate) { font-size: var(--t-xs); }
  /* the pattern and the sound stay side by side, however narrow: both shrink, the names cut short */
  /* Wraps only when even shortened names don't fit: the pair counts as 160px when the bar
     decides to wrap, grows up to its full names, and the names cut short below that. */
  .duo { display: flex; gap: var(--s2); min-width: 0; flex: 100 1 160px; max-width: max-content; }
  /* Narrow, the pattern gives way first: the instrument keeps its name longer. */
  .duo > .cp:first-child { flex: 0 3 auto; min-width: 0; }
  .duo :global(.patpick) { flex: 0 1 auto; min-width: 72px; max-width: 200px; }
  .duo .snd { flex: 0 1 auto; min-width: 0; display: flex; }
  .duo .snd > :global(*) { min-width: 0; max-width: 100%; overflow: hidden; }
  .flip.on { color: var(--accent); }
  .stage.off { display: none; }
  .count { color: var(--text-2); font-size: var(--t-sm); font-variant-numeric: tabular-nums; }
  .picked { gap: 2px; align-self: flex-start; max-width: 100%; overflow-x: auto; }
  .picked .count { padding: 0 var(--s2); }
  .picked .icon-btn.on { color: var(--accent-text); background: var(--accent-soft); }
  .chopbar { display: flex; flex-direction: column; gap: var(--s2); padding: var(--s2) var(--s3); min-width: 0; border-radius: var(--r-md); }
  .chop-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s3); min-width: 0; }
  .chop-name { display: inline-flex; align-items: center; gap: var(--s1); font-size: var(--t-sm); font-weight: 600; color: var(--text-2); }
  .chop-text { flex: 1 1 180px; min-width: 0; font-family: var(--mono, ui-monospace, monospace); font-size: var(--t-xs); }
  .chop-k { display: inline-flex; align-items: center; gap: var(--s2); font-size: var(--t-xs); color: var(--text-2); }
  .chop-s { width: 96px; display: inline-flex; }
  .chop-k .num { min-width: 34px; font-variant-numeric: tabular-nums; color: var(--text); }
  .chop-n { font-size: var(--t-xs); color: var(--text-3); font-variant-numeric: tabular-nums; }
  .chopbar .gap { flex: 1; }
  .chopbar .icon-btn.on { color: var(--accent-text); }
  .chop-err { margin: 0; font-size: var(--t-xs); color: var(--bad); }
  /* the lane's name over the gutter, a quiet word with a small arrow: it picks what the lane edits */
  .lanepick { position: absolute; left: 0; bottom: 0; width: 44px; z-index: 2; display: flex; align-items: center; justify-content: center; gap: 1px;
    padding: 0; border: 0; background: none; color: var(--text-3); font: 500 10px/1 var(--font); cursor: pointer; transition: color var(--fast); }
  .lanepick:focus-visible { color: var(--text); }
  @media (hover: hover) {
    .lanepick:hover { color: var(--text); }
  }
  .velgrip { --gh: 6px; position: absolute; left: 44px; right: 0; height: 12px; z-index: 2; cursor: row-resize; touch-action: none; }
  .velgrip::after { content: ""; position: absolute; left: 0; right: 0; top: 5px; height: 2px; border-radius: 1px; background: transparent; transition: background var(--fast); }
  .velgrip:focus-visible::after, .velgrip:active::after { background: var(--accent); }
  @media (hover: hover) {
    .velgrip:hover::after { background: var(--accent); }
  }
  .velgrip:focus-visible { outline: none; }
  @media (pointer: coarse) { .velgrip { --gh: 12px; height: 24px; } .velgrip::after { top: 11px; background: var(--line-2); } }
  .stage { position: relative; height: clamp(320px, 56vh, 640px); min-width: 0; border-radius: var(--r-md); overflow: hidden; background: var(--well-2); border: 1px solid var(--line); }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: none; cursor: crosshair; user-select: none; -webkit-user-select: none; }
  canvas:focus-visible { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--accent) 60%, transparent); }
</style>
