<!-- A range input with its filled part kept in step. `oninput` fires while dragging,
     `onchange` once on release: preview on the first, save on the second. Double click
     puts it back to `reset` when one is given, which is the gesture every mixer has.
     On a touch screen it takes only sideways drags (touch-action: pan-y): a swipe up or down
     scrolls the page, and if the browser took that swipe for a scroll after the touch had
     already moved the thumb, the value goes back to where it was. So no lock is needed. -->
<script lang="ts">
  let { value = $bindable(0), min = 0, max = 100, step = 1, label = "", accent = false,
        reset, disabled = false, oninput, onchange }: {
    value?: number; min?: number; max?: number; step?: number; label?: string; accent?: boolean;
    reset?: number; disabled?: boolean;
    oninput?: (value: number) => void; onchange?: (value: number) => void;
  } = $props();

  const fill = $derived(max > min ? ((value - min) / (max - min)) * 100 : 0);

  let was: number | null = null; // the value when a touch landed
  function touched(e: PointerEvent) { was = e.pointerType === "touch" ? value : null; }
  function scrolled() {           // pointercancel: the browser has taken the touch to scroll
    if (was === null) return;
    const back = was;
    was = null;
    if (value !== back) { value = back; oninput?.(back); onchange?.(back); }
  }
</script>

<input class="range" class:accent type="range" {min} {max} {step} {disabled} aria-label={label}
       style:--fill="{fill}%" style:touch-action="pan-y" bind:value
       onpointerdown={touched} onpointercancel={scrolled} onpointerup={() => (was = null)}
       oninput={() => oninput?.(value)} onchange={() => onchange?.(value)}
       ondblclick={() => { if (reset !== undefined) { value = reset; oninput?.(value); onchange?.(value); } }} />
