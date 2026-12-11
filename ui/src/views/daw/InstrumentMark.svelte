<!-- The instrument mark: what a track's instrument looks like wherever it shows. A disc in the
     track's hue (soundops trackHue, the same hue as its Layout clips) with a glyph used only for
     instruments (soundops instrumentGlyph: inst-sample, inst-jsynth, inst-keys, inst-drums, inst-none).
     The chip (SoundPicker.svelte) wears it in the Roll, the drum grid, the Mixer and the Layout, and the
     instrument and Add windows show it before their title (instrumentSheet.ts, SheetHost's lead).

       <InstrumentMark hue={trackHue(i)} glyph={instrumentGlyph(soundOf(track))} size="sm" />   sm 22, md 28, lg 36 px
     A place can grow it with --imark (a length): the glyph keeps its share of the disc. -->
<script lang="ts">
  import Icon from "$ui/Icon.svelte";

  let { hue, glyph, size = "sm" }: { hue: number; glyph: string; size?: "sm" | "md" | "lg" } = $props();
  const px = $derived(size === "lg" ? 36 : size === "md" ? 28 : 22);
</script>

<span class="imark" style:--h={hue} style:--d="var(--imark, {px}px)" data-hue={hue} data-glyph={glyph} aria-hidden="true">
  <Icon name={glyph} size={Math.round(px * 0.62)} stroke={1.7} />
</span>

<style>
  .imark {
    flex: none; display: inline-grid; place-items: center; width: var(--d); height: var(--d); border-radius: 50%;
    background: hsl(var(--h) 70% 60% / 0.22); box-shadow: inset 0 0 0 1.5px hsl(var(--h) 75% 65%);
    color: hsl(var(--h) 80% 75%);
  }
  .imark :global(svg) { width: 62%; height: 62%; }
  :global(:root[data-theme="light"]) .imark {
    background: hsl(var(--h) 70% 50% / 0.16); box-shadow: inset 0 0 0 1.5px hsl(var(--h) 65% 42%);
    color: hsl(var(--h) 70% 30%);
  }
</style>
