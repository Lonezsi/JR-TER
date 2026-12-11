<!-- A segmented control: a few exclusive choices in one capsule, with a thumb that slides
     to the chosen one. Arrow keys move it, as they do in a radio group, because that is
     what it is. -->
<script lang="ts" generics="T extends string">
  import Icon from "./Icon.svelte";
  import { tellTool } from "$lib/tooltell";

  interface Option { value: T; label: string; icon?: string; badge?: number | string | null; title?: string }
  let { options, value = $bindable(), onchange, size = "md", label = "", grow = false, stack = false, compact = false, captions = false, tips }: {
    options: Option[]; value: T; onchange?: (value: T) => void;
    size?: "sm" | "md"; label?: string; grow?: boolean;
    /** Icon over a small label: more options in less width (the song tabs on a phone). */
    stack?: boolean;
    /** On a phone, options with an icon show only the icon (the label is still their aria-label, and the tooltip). */
    compact?: boolean;
    /** Round icon buttons in the capsule, each with a tiny label under it, outside the capsule. */
    captions?: boolean;
    /** A short tip per option: shown the first time it is picked, and each time it is clicked while picked. */
    tips?: Partial<Record<T, string>>;
  } = $props();

  const index = $derived(Math.max(0, options.findIndex((o) => o.value === value)));
  let host = $state<HTMLElement>();
  let thumb = $state({ left: 0, width: 0, top: 0, height: 0, ready: false });

  function measure() {
    const node = host?.children[index + 1] as HTMLElement | undefined;   // +1: the thumb is first
    if (!node) return;
    // circles (captions): the thumb takes the button's own height and place, so the ring around it is even
    thumb = { left: node.offsetLeft, width: node.offsetWidth, top: node.offsetTop, height: node.offsetHeight, ready: true };
  }
  $effect(() => { void index; void options.length; measure(); });
  $effect(() => {
    if (!host) return;
    // the capsule and its buttons: a bar that narrows can shrink the buttons without the capsule changing size
    const watch = new ResizeObserver(measure);
    watch.observe(host);
    for (const b of host.querySelectorAll(":scope > button")) watch.observe(b);
    return () => watch.disconnect();
  });

  function pick(next: T) {
    if (next === value) { tellTool(`${label}:${next}`, tips?.[next], true); return; }
    value = next;
    onchange?.(next);
    tellTool(`${label}:${next}`, tips?.[next]);
  }
  function onkey(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(index + step + options.length) % options.length];
    pick(next.value);
    (host?.children[options.indexOf(next) + 1] as HTMLElement | undefined)?.focus();
  }
</script>

<div class="seg {size}" class:grow class:stack class:compact class:captions role="radiogroup" aria-label={label} bind:this={host} onkeydown={onkey} tabindex="-1">
  <span class="thumb" class:ready={thumb.ready} style:transform="translateX({thumb.left}px)" style:width="{thumb.width}px" style:top={captions && thumb.height ? `${thumb.top}px` : null} style:height={captions && thumb.height ? `${thumb.height}px` : null} style:bottom={captions && thumb.height ? "auto" : null}></span>
  {#each options as option (option.value)}
    <button type="button" role="radio" aria-checked={option.value === value} title={option.title} data-spring={option.value} aria-label={(compact || captions) && option.icon ? option.label : undefined}
            tabindex={option.value === value ? 0 : -1} class:on={option.value === value}
            onclick={() => pick(option.value)}>
      {#if option.icon}<Icon name={option.icon} size={size === "sm" ? 14 : 16} />{/if}
      {#if captions && option.icon}<span class="cap" aria-hidden="true">{option.label}</span>
      {:else}<span class:lab={!!option.icon}>{option.label}</span>{/if}
      {#if option.badge}<span class="badge">{option.badge}</span>{/if}
    </button>
  {/each}
</div>

<style>
  .seg {
    position: relative; display: inline-flex; padding: var(--s1); gap: 0;
    border-radius: var(--r-pill);
    background: rgba(0, 0, 0, 0.3); border: 1px solid var(--line);
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.4);
    max-width: 100%; overflow-x: auto; scrollbar-width: none;
    align-self: flex-start;
  }
  .seg::-webkit-scrollbar { display: none; }
  .seg.grow { display: flex; align-self: stretch; }
  .seg.grow button { flex: 1 1 0; }
  .thumb {
    position: absolute; top: var(--s1); bottom: var(--s1); left: 0; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--text) 13%, transparent);
    border: 1px solid var(--line-2);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 2px 8px rgba(0, 0, 0, 0.35);
    opacity: 0;
  }
  /* No transition until it has been placed once, or it slides in from the left edge. */
  .thumb.ready { opacity: 1; transition: transform 320ms var(--spring), width 320ms var(--spring); }
  button {
    position: relative; z-index: 1; flex: none;
    display: inline-flex; align-items: center; justify-content: center; gap: var(--s2);
    height: 30px; padding: 0 var(--s3); border-radius: var(--r-pill);
    font: 600 var(--t-sm)/1 var(--font); color: var(--text-2); white-space: nowrap;
    transition: color var(--fast);
  }
  .sm button { height: 28px; padding: 0 var(--s3); font-size: var(--t-xs); }
  @media (hover: hover) {
    button:hover { color: var(--text); }
  }
  button.on { color: var(--text); }
  /* something carried is held over this one: it is about to open */
  button:global([data-spring-wait]) { color: var(--text); animation: wait 600ms ease-in forwards; }
  @keyframes wait { to { background: color-mix(in srgb, var(--text) 16%, transparent); } }
  @media (prefers-reduced-motion: reduce) { button:global([data-spring-wait]) { animation: none; background: color-mix(in srgb, var(--text) 16%, transparent); } }
  .stack button { flex-direction: column; gap: var(--s1); height: 46px; padding: 0 2px; min-width: 0; font-size: var(--t-xs); }
  .stack { border-radius: var(--r-lg); }
  .stack .badge { position: absolute; top: 3px; left: calc(50% + 6px); }
  .stack .thumb { border-radius: var(--r-md); }
  @media (max-width: 600px) {
    .compact .lab { display: none; }
    .compact button { gap: 0; padding: 0 var(--s3); }
  }
  /* captions: circles in the capsule, a tiny label under each one (room for it kept below) */
  .captions { overflow: visible; margin-bottom: 13px; gap: 10px; padding-inline: 6px; }
  .captions button { width: 32px; height: 32px; padding: 0; gap: 0; }
  .cap {
    position: absolute; top: calc(100% + var(--s1) + 3px); left: 50%; translate: -50% 0;
    font: 600 10px/1 var(--font); color: var(--text-3); white-space: nowrap; pointer-events: none;
    transition: color var(--fast);
  }
  button.on .cap { color: var(--text-2); }
  .badge { min-width: 17px; height: 17px; font-size: var(--t-xs); padding: 0 var(--s1); }
  @media (pointer: coarse) { button { height: 40px; } .sm button { height: 40px; } .compact button { min-width: 40px; justify-content: center; } .stack button { height: 50px; } .captions { gap: 6px; } .captions button { width: 40px; height: 40px; } }
  /* Light: a white track pressed into the page, and a white thumb standing up out of it. */
  :global(html[data-theme="light"]) .seg { background: #FAF9FB; border-color: transparent; box-shadow: var(--neu-in); }
  :global(html[data-theme="light"]) .thumb { background: #FFFFFF; border-color: transparent; box-shadow: var(--neu-out-sm); }
</style>
