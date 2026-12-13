<!-- Draws the context menu. Placed where it was asked for and then nudged to stay on
     screen. Arrow keys walk it, Enter runs, Escape closes; a letter jumps to the first
     item starting with it. Submenus open to the side, to any depth; one with `load` is fetched
     when it opens (a spinner line meanwhile) and kept while the menu stays open. ArrowRight opens
     one and moves into it, ArrowLeft or Escape closes the innermost. Where there is no room beside the row
     (a phone), the submenu opens over its parent with a Back row at its top. A menu taller than the space
     under it scrolls inside itself, and the page behind it doesn't scroll while a menu is open. -->
<script lang="ts">
  import { overlay } from "$lib/glass/glass.svelte";
  import { menu, closeMenu, clean, type MenuItem } from "$lib/menu.svelte";
  import Icon from "./Icon.svelte";
  import { tick } from "svelte";

  type Item = Exclude<MenuItem, null | undefined | false>;
  let node = $state<HTMLElement>();
  let at = $state({ x: 0, y: 0 });
  type Level = { items: Item[]; x: number; y: number; loading: boolean; failed: boolean; from: Item; over: boolean };
  let stack = $state<Level[]>([]);
  let cameFrom: Element | null = null;
  const loaded = new Map<object, Item[]>();

  const runnable = (item: Item): item is Extract<Item, { label: string }> => "label" in item;

  $effect(() => {
    const open = menu.open;
    stack = []; loaded.clear();
    if (!open) return;
    cameFrom = document.activeElement;
    at = { x: open.x, y: open.y };
    tick().then(() => {
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const pad = 8;
      let x = open.x, y = open.y;
      if (x + rect.width > innerWidth - pad) x = Math.max(pad, (open.anchor ? open.anchor.right : open.x) - rect.width);
      if (y + rect.height > innerHeight - pad) {
        y = open.anchor ? open.anchor.top - rect.height - 6 : innerHeight - rect.height - pad;
        if (y < pad) y = pad;
      }
      at = { x, y };
      (node.querySelector("[role^=menuitem]:not([disabled])") as HTMLElement | null)?.focus({ preventScroll: true });
    });
  });

  $effect(() => {
    if (!menu.open) return;
    const still = (e: Event) => { if (!(e.target as Element | null)?.closest?.(".menu")) e.preventDefault(); };
    addEventListener("wheel", still, { passive: false });
    addEventListener("touchmove", still, { passive: false });
    return () => { removeEventListener("wheel", still); removeEventListener("touchmove", still); };
  });

  function close(restore = true) {
    closeMenu();
    if (restore && cameFrom instanceof HTMLElement && cameFrom.isConnected) cameFrom.focus({ preventScroll: true });
  }

  const placeY = (top: number, n: number) => Math.max(8, Math.min(top - 6, innerHeight - Math.max(n, 1) * 36 - 16));

  /** Open a submenu beside the row, as level `depth` (0 is the first submenu); deeper ones are dropped. */
  async function openSub(item: Extract<Item, { label: string }>, row: HTMLElement, depth: number, focusIt: boolean) {
    const rect = row.getBoundingClientRect(), parent = row.closest(".menu")?.getBoundingClientRect() ?? rect;
    const width = 230, pad = 8;
    const right = rect.right - 4 + width <= innerWidth - pad, left = parent.left - width >= pad;
    const over = !right && !left;
    const x = right ? rect.right - 4 : left ? parent.left - width + 4 : Math.max(pad, Math.min(parent.left + 12, innerWidth - width - pad));
    const y = over ? Math.max(pad, Math.min(parent.top + 12, innerHeight - 200)) : placeY(rect.top, item.items?.length ?? 1);
    const level: Level = { items: clean(item.items ?? []), x, y, loading: false, failed: false, from: item, over };
    stack = [...stack.slice(0, depth), level];
    const mine = stack[depth];
    const known = loaded.get(item);
    if (item.load && known) mine.items = known;
    else if (item.load) {
      mine.loading = true;
      try {
        const got = clean(await item.load());
        loaded.set(item, got);
        if (stack[depth] === mine) { mine.items = got; if (!mine.over) mine.y = placeY(rect.top, got.length); }
      } catch { if (stack[depth] === mine) mine.failed = true; }
      if (stack[depth] === mine) mine.loading = false;
    }
    await tick();
    {
      const el = document.querySelectorAll<HTMLElement>(".menu")[depth + 1];
      const h = el?.getBoundingClientRect().height ?? 0;
      if (stack[depth] === mine && mine.y + h > innerHeight - 8) mine.y = Math.max(8, innerHeight - h - 8);
    }
    if (focusIt) {
      const lists = document.querySelectorAll<HTMLElement>(".menu");
      lists[depth + 1]?.querySelector<HTMLElement>("[role^=menuitem]:not([disabled])")?.focus({ preventScroll: true });
    }
  }
  /** Which level (0 the main list) an element is in. */
  const levelOf = (el: Element | null) => Array.from(document.querySelectorAll(".menu")).indexOf(el?.closest(".menu") as Element);

  async function run(item: Extract<Item, { label: string }>, event: MouseEvent | KeyboardEvent) {
    if (item.disabled) return;
    if (item.items || item.load) {
      const row = event.currentTarget as HTMLElement;
      return openSub(item, row, levelOf(row), event instanceof KeyboardEvent);
    }
    if (item.keep) { await item.run?.(); return; } // a step you repeat (zoom in): the menu stays
    close();
    await item.run?.();
  }

  /** Close the innermost submenu and give the focus back to the row that opened it. */
  function closeInner() {
    const lists = document.querySelectorAll<HTMLElement>(".menu");
    const at = Math.max(0, stack.length - 1);
    stack = stack.slice(0, -1);
    requestAnimationFrame(() => {
      const parent = lists[at];
      ((parent?.querySelector("[role^=menuitem][data-open]") ?? parent?.querySelector("[role^=menuitem]:not([disabled])")) as HTMLElement | null)?.focus({ preventScroll: true });
    });
  }

  function onkey(e: KeyboardEvent) {
    if (!menu.open) return;
    const scope = (e.target as Element | null)?.closest?.(".menu") || node;
    const items = Array.from(scope?.querySelectorAll<HTMLElement>("[role^=menuitem]:not([disabled])") || []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (stack.length) closeInner(); else close(); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); return; }
    if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); return; }
    if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); return; }
    if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); return; }
    if (e.key === "ArrowLeft" && stack.length) { e.preventDefault(); closeInner(); return; }
    if (e.key === "Tab") { e.preventDefault(); close(); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const hit = items.find((n) => n.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()));
      if (hit) { e.preventDefault(); hit.focus(); }
    }
  }
</script>

<svelte:window onkeydowncapture={onkey} onresize={() => close(false)} onblur={() => close(false)} />

{#snippet list(items: Item[], depth: number)}
  {#each items as item}
    {#if "divider" in item}
      <div class="divider" role="separator"></div>
    {:else if "group" in item}
      <div class="group">{item.group}</div>
    {:else if runnable(item)}
      <button role={item.checked === undefined ? "menuitem" : item.toggle ? "menuitemcheckbox" : "menuitemradio"}
              aria-checked={item.checked === undefined ? undefined : item.checked ? "true" : "false"}
              class="entry" class:danger={item.danger} class:faint={item.faint} disabled={item.disabled} data-menu={item.id}
              onclick={(e) => run(item, e)}
              data-open={stack[depth]?.from === item ? "" : undefined}
              onkeydown={(e) => { if (e.key === "ArrowRight" && (item.items || item.load)) run(item, e); }}>
        <span class="mark" aria-hidden="true">
          {#if item.checked}<Icon name="check" size={15} />{:else if item.icon}<Icon name={item.icon} size={15} />{/if}
        </span>
        <span class="label">{item.label}{#if item.sub}<span class="sub">{item.sub}</span>{/if}</span>
        {#if item.tag}<span class="tag" style:--h={item.tag.hue} title={item.tag.label}><span class="sr">{item.tag.label}</span><span aria-hidden="true">{item.tag.text}</span></span>{/if}
        {#if item.items || item.load}<Icon name="chev-right" size={14} />{:else if item.hint}<span class="hint">{item.hint}</span>{/if}
      </button>
    {/if}
  {/each}
{/snippet}

{#if menu.open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onpointerdown={() => close(false)} oncontextmenu={(e) => { e.preventDefault(); close(false); }}></div>
  <div class="menu glass-2" use:overlay role="menu" bind:this={node} style:left="{at.x}px" style:top="{at.y}px">
    <div class="rows">{@render list(menu.open.items, 0)}</div>
  </div>
  {#each stack as level, d}
    <div class="menu glass-2" class:over={level.over} use:overlay role="menu" style:left="{level.x}px" style:top="{level.y}px">
      {#if level.over}
        <button role="menuitem" class="entry back" onclick={closeInner}>
          <span class="mark"><Icon name="chev-left" size={15} /></span><span class="label">{"label" in level.from ? level.from.label : "Back"}</span>
        </button>
        <div class="divider" role="separator"></div>
      {/if}
      <div class="rows">
        {#if level.loading}<div class="group" role="status">Loading…</div>
        {:else if level.failed}<div class="group">Could not load this.</div>
        {:else if !level.items.length}<div class="group">Nothing here.</div>
        {:else}{@render list(level.items, d + 1)}{/if}
      </div>
    </div>
  {/each}
{/if}

<style>
  /* Only catches the click that closes the menu: no dim and no blur behind a menu. */
  .scrim { position: fixed; inset: 0; z-index: 800; touch-action: none; }
  .menu.over { box-shadow: 0 12px 40px rgb(0 0 0 / 0.45); }
  .entry.back { color: var(--text-2); flex: none; }
  .rows { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; }
  .menu {
    position: fixed; z-index: 801; min-width: 210px; max-width: min(320px, 92vw);
    /* The rows scroll, not the menu: the glass edge is the menu's ::after, and in a box that
       scrolls it would scroll away with the rows. A submenu's Back row stays put above them. */
    max-height: calc(100dvh - 16px); display: flex; flex-direction: column; overflow: hidden;
    padding: var(--s1); border-radius: var(--r-md);
    animation: pop 140ms var(--ease) both; transform-origin: top left;
  }
  .entry {
    display: flex; align-items: center; gap: var(--s3); width: 100%;
    min-height: 32px; padding: var(--s1) var(--s3) var(--s1) var(--s2); border-radius: 8px;
    text-align: left; font-size: var(--t-sm); font-weight: 600; color: var(--text);
  }
  /* The row under the pointer is a quiet step up, not a block of accent: the menu is chrome,
     and full-accent rows were the loudest thing on screen (and hard to read). The keyboard's
     row adds a thin accent edge, so it is never lost. */
  .entry:focus-visible { background: var(--pressed); color: var(--text); outline: none; }
@media (hover: hover) {
  .entry:hover { background: var(--pressed); color: var(--text); outline: none; }
}
  .entry:focus-visible { box-shadow: inset 0 0 0 1px var(--accent-line); }
  .entry.danger { color: var(--bad); }
  .entry.danger:focus-visible { background: var(--bad-soft); color: var(--bad); }
  @media (hover: hover) {
    .entry.danger:hover { background: var(--bad-soft); color: var(--bad); }
  }
  .entry:disabled { opacity: 0.4; pointer-events: none; }
  .entry.faint:not(:hover):not(:focus-visible) { opacity: 0.5; }
  /* the pattern picker's swatch, small (PatternPicker.svelte .sw) */
  .tag { flex: none; display: inline-grid; place-items: center; min-width: 16px; height: 16px; padding: 0 3px; border-radius: 4px;
    font: 700 10px/1 var(--font); font-variant-numeric: tabular-nums; color: #fff; background: hsl(var(--h) 55% 42%); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .mark { width: 16px; flex: none; display: grid; place-items: center; }
  .label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hint { font: 600 var(--t-xs)/1 var(--mono); color: var(--text-3); flex: none; }
  /* Shortcut hints mean nothing on a phone. */
  :global(html[data-narrow]) .hint { display: none; }
  .label .sub { display: block; font-size: var(--t-xs); font-weight: 500; color: var(--text-3); margin-top: 1px; }
  .entry:focus-visible .label .sub { color: var(--text-2); }
  @media (hover: hover) {
    .entry:hover .label .sub { color: var(--text-2); }
  }
  .divider { height: 1px; flex: none; margin: var(--s1) var(--s2); background: var(--line-2); }
  .rows > * { flex: none; }
  .group { padding: var(--s2) var(--s3) var(--s1); font: 600 var(--t-xs)/1.2 var(--font);
 color: var(--text-3);
           overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media (pointer: coarse) { .entry { min-height: 42px; font-size: var(--t-md); } }
</style>
