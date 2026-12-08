/* What each part of the DAW takes when a sound or an effect is dropped on it (lib/dragdrop.svelte.ts).
 *
 *   rack     the drum grid: a sound becomes a drum channel
 *   roll     the piano roll: a sound or synth becomes an instrument, a MIDI file a pattern
 *   layout   the layout: the same, then you place it
 *   strip    a mixer strip (id "t3", "b0", "m"): an effect goes on it
 *   chip     a track's instrument chip: the sound replaces its instrument
 * zoneTarget() gives the object `use:dropTarget` wants. */
import type { Payload } from "$lib/dragdrop.svelte";
import type { DawProject } from "./project.svelte";

export type Zone = "rack" | "roll" | "layout" | "strip" | "chip";

const takes = (zone: Zone, p: Payload) =>
  zone === "rack" ? p.kind === "sound"
  : zone === "chip" ? p.kind === "sound" || p.kind === "jsynth"
  : zone === "strip" ? p.kind === "fx"
  : p.kind === "sound" || p.kind === "jsynth" || p.kind === "midi";

/** `arg` is the strip id for a strip, the track number for a chip. */
export function zoneTarget(project: DawProject, zone: Zone, arg?: string | number) {
  return {
    accepts: (p: Payload) => takes(zone, p),
    label: (p: Payload) =>
      zone === "rack" ? "Drum grid: new drum"
      : zone === "roll" ? (p.kind === "midi" ? "Roll: new pattern" : "Roll: new instrument")
      : zone === "layout" ? "Layout: place it"
      : zone === "strip" ? "Add to this strip"
      : "Swap its sound",
    drop(p: Payload) {
      if (zone === "rack" && p.kind === "sound") { project.swapTo = null; void project.addSampler(p.sound, { rack: true }); }
      else if (zone === "layout") void project.addToLayout(p);
      else if (zone === "roll") {
        if (p.kind === "sound") { project.swapTo = null; void project.addSampler(p.sound); }
        else if (p.kind === "jsynth") { project.swapTo = null; project.addJsynth(p.preset); }
        else if (p.kind === "midi") void project.midiToPattern(p.sound);
      } else if (zone === "strip" && p.kind === "fx") project.addEffect(String(arg), p);
      else if (zone === "chip") {
        const i = Number(arg);
        if (p.kind === "sound") void project.replaceWith(i, p.sound);
        else if (p.kind === "jsynth") project.setSound(i, { kind: "jsynth", preset: p.preset });
      }
    },
  };
}
