<!-- A track's instrument, as one chip wherever it shows: the Roll, the drum grid, the Mixer's strips and the
     Layout. Same look and same handling in all of them:
       drop a sound or a synth on it   replaces the instrument (notes, steps and the mixer strip stay)
       tap (the round chip), or tap the mark and name of the pill, or hold either
                                       opens the instrument: the sampler or the JR!TER synth, in a window
                                       (a built-in synth has no window, so the menu opens instead)
       the pill's arrow, right click,
       or hold the round chip          the replace menu: the synths, the JR!TER synth's presets, the
                                       sounds already in the song, then your one-shots, This PC and the
                                       samples as trees that load as you open them (soundMenu.ts)
     "Pick from the Browser" makes the next sound added there this track's. Undo (the toast's, or
     Ctrl+Z) brings the old sound back (web/daw/soundops.js).

       <SoundPicker {project} track={i} />           a chip with the sound's name
       <SoundPicker {project} track={i} compact />   only the instrument mark, for narrow rows
       <SoundPicker {project} track={i} list />      the Roll's: the arrow's menu lists the song's instruments (pick one to work on it),
                                                     then New instrument (any sound, as a new track), Duplicate and Swap this sound
                                                     (right click and hold still open the replace menu)
     Both wear the instrument mark (InstrumentMark.svelte): the track's hue and a glyph for its kind of sound. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";
  import InstrumentMark from "./InstrumentMark.svelte";
  import { showMenu, contextMenu, type MenuItem } from "$lib/menu.svelte";
  import { dropTarget } from "$lib/dragdrop.svelte";
  import { soundOf, trackHue, instrumentGlyph } from "../../../../web/daw/soundops.js";
  import type { DawProject } from "./project.svelte";
  import { zoneTarget } from "./drops";
  import { instrumentMenu, trackMenu } from "./soundMenu";

  let { project, track, compact = false, list = false }: { project: DawProject; track: number; compact?: boolean; list?: boolean } = $props();

  const now = $derived.by(() => {
    void project.rev;
    const t = project.song.tracks[track];
    return { name: t ? String(t.name) : "Track", sound: soundOf(t) };
  });
  const hue = $derived(trackHue(track));
  const glyph = $derived(instrumentGlyph(now.sound));

  const items = (): MenuItem[] => instrumentMenu(project, track);
  // The dropdown (the arrow, or a tap on a synth that has no window): in the Roll (list) the song's instruments, else the replace menu.
  function menuAt(e: MouseEvent) { e.stopPropagation(); showMenu(list ? trackMenu(project) : items(), { anchor: e.currentTarget as Element }); }
  // Tap: the sampler or synth window. A built-in synth (or no sound yet) has none: the menu.
  function tap(e: MouseEvent) {
    const t = project.song.tracks[track];
    if (t && (t.instrument === "sampler" || t.instrument === "jsynth")) { e.stopPropagation(); project.openInstrument(track); }
    else menuAt(e);
  }
  function key(e: KeyboardEvent) {
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); showMenu(items(), { anchor: e.currentTarget as Element }); }
  }
  const target = $derived(zoneTarget(project, "chip", track));
  const hasWindow = () => { const t = project.song.tracks[track]; return !!t && (t.instrument === "sampler" || t.instrument === "jsynth"); };

  // The pill: a long press on its open half opens the instrument too (the arrow half is the menu). A touch's own
  // long-press contextmenu is swallowed so it doesn't open the menu as well; a mouse's right click still does.
  let held: ReturnType<typeof setTimeout> | undefined, fired = false, touchy = false;
  function holdDown(e: PointerEvent) {
    touchy = e.pointerType !== "mouse"; fired = false;
    clearTimeout(held);
    if (e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY, el = e.currentTarget as HTMLElement;
    const cancel = (m: PointerEvent) => { if (m.type !== "pointermove" || Math.hypot(m.clientX - x0, m.clientY - y0) > 8) { clearTimeout(held); off(); } };
    const off = () => { el.removeEventListener("pointermove", cancel); el.removeEventListener("pointerup", cancel); el.removeEventListener("pointercancel", cancel); };
    el.addEventListener("pointermove", cancel); el.addEventListener("pointerup", cancel); el.addEventListener("pointercancel", cancel);
    held = setTimeout(() => { off(); fired = true; navigator.vibrate?.(10); if (hasWindow()) project.openInstrument(track); else showMenu(items(), { anchor: el }); }, 480);
  }
  function openHalf(e: MouseEvent) {
    if (fired) { fired = false; e.preventDefault(); return; }
    tap(e);
  }
  function rightClick(e: MouseEvent) {
    e.preventDefault(); e.stopPropagation();
    if (touchy) { touchy = false; return; }
    showMenu(items(), { anchor: e.currentTarget as Element });
  }
</script>

{#if compact}
  <button type="button" class="icon-btn sm pick chip round" style:--h={hue} aria-haspopup="menu" data-daw="sound" use:contextMenu={() => items()} use:dropTarget={target}
          aria-label="Instrument of {now.name}: {now.sound.label}" title="{now.sound.label}: tap to open, hold for other sounds, drop a sound here to replace it"
          onclick={tap} onkeydown={key}>
    <InstrumentMark {hue} {glyph} />
  </button>
{:else}
  <!-- the pill in two halves: the mark and name open the instrument, the arrow switches it -->
  <span class="field sm pick chip wide split" style:--h={hue} use:dropTarget={target}>
    <button type="button" class="half open" data-daw="sound" aria-label="Instrument of {now.name}: {now.sound.label}"
            data-tip={hasWindow() ? `Open ${now.sound.label}` : `${now.sound.label}: pick another sound`}
            onpointerdown={holdDown} onclick={openHalf} oncontextmenu={rightClick} onkeydown={key}>
      <InstrumentMark {hue} {glyph} /><span class="truncate">{now.sound.label}</span>
    </button>
    <button type="button" class="half arrow" aria-haspopup="menu" data-daw="soundmenu" aria-label={list ? "Instruments in this song" : `Switch the instrument of ${now.name}`}
            data-tip={list ? "Instruments in this song, or a new one" : "Switch to another sound (or drop one on the pill)"} onclick={menuAt} oncontextmenu={rightClick}>
      <Icon name="chev-down" size={13} />
    </button>
  </span>
{/if}

<style>
  .wide { display: inline-flex; align-items: stretch; min-width: 0; width: auto; max-width: 11rem; padding: 0; overflow: hidden; }
  .half { display: inline-flex; align-items: center; min-width: 0; height: 100%; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
  /* The mark sits as far from the left edge and from the name as from the top and the bottom: --ph is
     the pill's height, which the place that sizes it sets when it differs. In a tall pill (the bars' 42px
     and 50px) the mark grows with it, 14px short of the height, as the Pattern button's badge does. */
  .wide { --ph: 30px; --imark: max(22px, calc(var(--ph) - 14px)); --pin: calc((var(--ph) - var(--imark)) / 2); }
  @media (pointer: coarse) { .wide { --ph: 42px; } }
  .half.open { gap: var(--pin); padding: 0 var(--s2) 0 var(--pin); flex: 1 1 auto; text-align: left; -webkit-touch-callout: none; user-select: none; }
  .half.arrow { flex: none; padding: 0 var(--s2) 0 6px; color: var(--text-3); border-left: 1px solid hsl(var(--h, 200) 60% 55% / 0.35); }
  .half .truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media (hover: hover) { .half:hover { background: var(--hover); } .half.arrow:hover { color: var(--text); } }
  .half:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (pointer: coarse) { .half.arrow { padding: 0 10px 0 8px; } }
  .pick { flex: none; }
  /* An instrument chip is a pill edged in its track's hue, so it reads as that instrument wherever it sits. */
  .chip { border-radius: 999px; box-shadow: inset 0 0 0 1px hsl(var(--h, 200) 60% 55% / 0.6); }
  .round { padding: 0; justify-content: center; }
  /* in a bar the round chip is the bar's height: its mark grows the same way as the pill's */
  :global(.capbar) .round { --imark: max(22px, calc(var(--ctl, 30px) - 14px)); }  /* the global .chip is inline-flex: keep the mark in the middle of the round button */
</style>
