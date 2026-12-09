<!-- The app's own dropdown: looks like a field, opens the app's menu (glass, checkmarks,
     the same on a phone as everywhere else) instead of the browser's native list. Use it
     wherever a <select> would go.

       <Dropdown value={x} options={[{ value: "a", label: "A", sub: "what it is" }]}
                 onchange={(v) => (x = v)} label="What this picks" /> -->
<script lang="ts" generics="T extends string | number">
  import Icon from "./Icon.svelte";
  import { showMenu } from "$lib/menu.svelte";

  interface Option { value: T; label: string; sub?: string; icon?: string; disabled?: boolean }
  let { value = $bindable(), options, onchange, label = "", size = "md", disabled = false, placeholder = "Choose…", block = false, quiet = false, icon = "", caption = "" }: {
    value: T; options: Option[]; onchange?: (value: T) => void;
    label?: string; size?: "sm" | "md"; disabled?: boolean; placeholder?: string;
    /** Take the whole width of its row. */
    block?: boolean;
    /** A small view setting (snap, highlight), not a value you fill in: no box, small text, an icon in front. */
    quiet?: boolean;
    /** An icon in front of the value (says what it sets when the value alone doesn't). */
    icon?: string;
    /** A small word over the value saying what it is ("Track", "Pattern"), for a picker whose value alone could be anything. */
    caption?: string;
  } = $props();

  const current = $derived(options.find((o) => o.value === value));

  function open(e: MouseEvent) {
    if (disabled) return;
    showMenu(options.map((o) => ({
      label: o.label, sub: o.sub, icon: o.icon, disabled: o.disabled, checked: o.value === value,
      run: () => { if (o.value === value) return; value = o.value; onchange?.(o.value); },
    })), { anchor: e.currentTarget as Element });
  }
</script>

<button type="button" class="dropdown-field {size}" class:field={!quiet} class:quiet class:block {disabled} aria-haspopup="menu" aria-label={label || undefined}
        title={quiet && label ? label + ": " + (current?.label ?? "") : current?.label} onclick={open}>
  {#if icon}<Icon name={icon} size={14} />{/if}
  {#if caption}<span class="capt"><small>{caption}</small><span class="truncate" class:empty={!current}>{current?.label ?? placeholder}</span></span>
  {:else}<span class="truncate" class:empty={!current}>{current?.label ?? placeholder}</span>{/if}
  <Icon name="chev-down" size={size === "sm" ? 13 : 15} />
</button>

<style>
  .dropdown-field {
    display: inline-flex; align-items: center; justify-content: space-between; gap: var(--s2);
    min-width: 0; max-width: 100%; text-align: left; cursor: pointer;
  }
  .dropdown-field.block { width: 100%; }
  .dropdown-field :global(svg) { flex: none; color: var(--text-3); }
  @media (hover: hover) {
    .dropdown-field:hover :global(svg) { color: var(--text-2); }
  }
  .empty { color: var(--text-3); }
  .capt { display: flex; flex-direction: column; min-width: 0; line-height: 1.1; }
  .capt small { color: var(--text-3); font-size: 10px; font-weight: 600; }
  .capt .truncate { font-size: var(--t-sm); }
  .quiet {
    height: 32px; padding: 0 var(--s2); gap: 6px; border: 0; border-radius: var(--r-sm); background: transparent;
    color: var(--text-2); font: inherit; font-size: var(--t-sm); justify-content: flex-start;
    transition: background var(--fast), color var(--fast);
  }
  .quiet:focus-visible { outline: 2px solid var(--accent-line); outline-offset: 1px; }
  @media (hover: hover) { .quiet:hover { background: var(--hover); color: var(--text); } }
  @media (pointer: coarse) { .quiet { height: 40px; } }
</style>
