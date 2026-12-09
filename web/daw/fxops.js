// fxops.js: a mixer strip's effects as the effects chain sees them. The chain is FxChain, the
// one a song's Effects tab draws (ui/src/lib/fx/FxChain.svelte, drawn by the Mixer view); this is the DAW's side of it.
//
// A strip keeps its effects as mixer.js has them, { id, type, on, ...settings }, with plugins
// first and one EQ whose bands are its own. The chain wants a preset's shape: a rack of
// { id, kind, on, ...settings } and the EQ's bands beside it. chainData() makes that view;
// chainOps() takes the chain's edits back to the strip.
//
//   chainData(list)                       -> { rack, bands, rack_v: 2, ... }
//   chainOps({ list, change, toast })     -> FxChain's ops
//     list()          the strip's effects, read fresh each time
//     change(fn, how) does fn as an edit; how is "shape" (redraw) or "value" (a knob: one
//                     undo step for the whole gesture)
// Plugins (type "wam") and sound scripts ("dsp") are not in the chain: the mixer shows them above it.
import { MAX_FX, newFx, FX, ownCard } from "./mixer.js";
import { newId, MAX_BANDS } from "./rack.js";

const chainOf = (list) => list.filter((f) => !ownCard(f));

export function chainData(list) {
  const eq = list.find((f) => f.type === "eq");
  return {
    rack: chainOf(list).map(({ type, ...f }) => ({ ...f, kind: type })),
    bands: eq ? eq.bands : [], rack_v: 2, limiter: { on: false }, gain: 0, bypass: false,
  };
}

/** Put the chain back after the plugins, in the order given. */
function reorder(list, chain) {
  const own = list.filter(ownCard);
  list.splice(0, list.length, ...own, ...chain);
}

/**
 * Put an effect onto a strip's list from a drop or the Add dialog: { type: "wam" } an empty plugin slot,
 * { type: "dsp", name, code } a sound script, { type: <built-in> } an effect. Plugins and scripts go
 * after the ones already there (before the chain), as the Mixer's own buttons do.
 * Returns "" when it was added, otherwise the reason in plain words.
 */
export function addFxTo(list, what) {
  if (!what || typeof what.type !== "string") return "That is not an effect.";
  if (list.length >= MAX_FX) return `That's the max, ${MAX_FX} effects on a strip.`;
  if (what.type === "wam") {
    list.splice(list.filter((f) => f.type === "wam").length, 0, newFx("wam"));
    return "";
  }
  if (what.type === "dsp") {
    list.splice(list.filter(ownCard).length, 0, { ...newFx("dsp"), name: String(what.name || "Script").slice(0, 40), code: String(what.code || "# out = in\n") });
    return "";
  }
  if (!FX[what.type]) return "That is not an effect.";
  if (what.type === "eq" && list.some((f) => f.type === "eq")) return "There's already an equaliser in here.";
  list.push(newFx(what.type));
  return "";
}

export function chainOps({ list, change, toast }) {
  const find = (id) => list().find((f) => f.id === id && !ownCard(f));
  return {
    addUnit(kind) {
      const l = list();
      if (!FX[kind] || ownCard({ type: kind })) return null;
      if (l.length >= MAX_FX) { toast(`That's the max, ${MAX_FX} effects on a strip.`); return null; }
      if (kind === "eq" && l.some((f) => f.type === "eq")) { toast("There's already an equaliser in here."); return null; }
      const made = newFx(kind);
      change(() => { list().push(made); }, "shape");
      return made.id;
    },
    removeUnit(id) {
      change(() => { const l = list(), i = l.findIndex((f) => f.id === id); if (i >= 0) l.splice(i, 1); }, "shape");
      toast("Effect removed.", true);
    },
    moveUnit(id, by) {
      change(() => {
        const c = chainOf(list()), i = c.findIndex((f) => f.id === id), j = i + by;
        if (i < 0 || j < 0 || j >= c.length) return;
        [c[i], c[j]] = [c[j], c[i]];
        reorder(list(), c);
      }, "shape");
    },
    moveUnitTo(id, at) {
      change(() => {
        const c = chainOf(list()), from = c.findIndex((f) => f.id === id);
        if (from < 0) return;
        const [moved] = c.splice(from, 1);
        c.splice(Math.max(0, Math.min(c.length, from < at ? at - 1 : at)), 0, moved);
        reorder(list(), c);
      }, "shape");
    },
    toggleUnit(id) { change(() => { const f = find(id); if (f) f.on = !f.on; }, "shape"); },
    setUnit(id, key, value) {
      change(() => {
        const f = find(id);
        if (!f) return;
        // a sidechain effect's key: the strip it listens to ("" for none); mixer.js ensureMix drops one that would loop
        if (key === "src" && (f.type === "sc" || f.type === "scmb") && typeof value === "string" && (value === "" || /^[tb]\d{1,3}$/.test(value))) { f.src = value; f.on = true; return; }
        const pick = (FX[f.type].picks || {})[key];
        if (key in FX[f.type].params || (pick && pick[0].includes(value))) { f[key] = value; f.on = true; }
      }, "value");
    },
    editUnit(id, fn) {
      change(() => {
        const f = find(id);
        if (!f) return;
        const u = { ...f, kind: f.type };
        fn(u);
        for (const k of Object.keys(FX[f.type].params)) if (typeof u[k] === "number") f[k] = u[k];
        f.on = true;
      }, "value");
    },
    applyToUnit(id, values) {
      change(() => {
        const f = find(id);
        if (!f) return;
        if (f.type === "eq") f.bands = (Array.isArray(values.bands) ? values.bands : []).slice(0, MAX_BANDS).map((b) => ({ ...b, id: newId() }));
        else for (const [k, v] of Object.entries(values)) if (typeof v === "number" && k in FX[f.type].params) f[k] = v;
        f.on = true;
      }, "shape");
    },
    // The shared data: the EQ's bands live here (and the bypass, which a strip does not have).
    edit(fn) {
      change(() => {
        const d = chainData(list());
        fn(d);
        const eq = list().find((f) => f.type === "eq");
        if (eq) eq.bands = d.bands.slice(0, MAX_BANDS);
      }, "value");
    },
  };
}
