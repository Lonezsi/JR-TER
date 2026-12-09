/* Drag to reorder, by pointer, and Alt+Up / Alt+Down from the keyboard.
 *
 * Put on a list whose direct children are each marked [data-reorder-item]; a child is
 * picked up by its [data-handle]. While dragging, the lifted row follows the pointer and
 * the rows it passes slide aside on a transform (nothing reflows, so it stays smooth);
 * only on release is the new order handed to `move`, after the row has settled into its
 * slot, so the data and the picture change in the same frame.
 *
 * `axis: "x"` is the same for a row of things side by side (the Mixer's strips): they slide on translateX, Alt+Left /
 * Alt+Right move one, and `scroll` names the ancestor that scrolls sideways (it follows the pointer near its edges).
 */
export interface ReorderOptions {
  move: (from: number, to: number) => void;
  enabled?: boolean;
  axis?: "x" | "y";
  /** Selector of the ancestor that scrolls (default: #scroller, which scrolls up and down). */
  scroll?: string;
}

export function reorder(node: HTMLElement, options: ReorderOptions) {
  let opts = options;
  const horiz = () => opts.axis === "x";
  const pos = (e: { clientX: number; clientY: number }) => (horiz() ? e.clientX : e.clientY);
  const tr = (d: number, extra = "") => `translate${horiz() ? "X" : "Y"}(${d}px)${extra}`;
  const items = () => Array.from(node.querySelectorAll<HTMLElement>(":scope > [data-reorder-item]"));

  interface Drag {
    from: number; to: number; list: HTMLElement[]; mid: number[]; height: number;
    startY: number; startScroll: number; scroller: HTMLElement | null; y: number; raf: number; id: number;
  }
  let drag: Drag | null = null;

  const scrolled = () => (drag?.scroller ? (horiz() ? drag.scroller.scrollLeft : drag.scroller.scrollTop) - drag.startScroll : 0);

  function place() {
    if (!drag) return;
    const d = drag;
    const dy = d.y - d.startY + scrolled();
    const lifted = d.list[d.from];
    lifted.style.transform = tr(dy, " scale(1.01)");
    const centre = d.mid[d.from] + dy;
    let to = 0;
    d.mid.forEach((m, i) => { if (i !== d.from && m < centre) to++; });
    d.to = to;
    d.list.forEach((el, i) => {
      if (i === d.from) return;
      const shift = d.from < to && i > d.from && i <= to ? -d.height
        : d.from > to && i >= to && i < d.from ? d.height : 0;
      el.style.transform = shift ? tr(shift) : "";
    });
  }

  function tick() {
    if (!drag) return;
    const d = drag;
    if (d.scroller) {
      const box = d.scroller.getBoundingClientRect();
      const edge = 70;
      const lo = horiz() ? box.left : box.top, hi = horiz() ? box.right : box.bottom;
      const up = d.y - (lo + edge), down = d.y - (hi - edge);
      const by = up < 0 ? -Math.min(18, (-up) / 4) : down > 0 ? Math.min(18, down / 4) : 0;
      if (horiz()) d.scroller.scrollLeft += by; else d.scroller.scrollTop += by;
      place();
    }
    d.raf = requestAnimationFrame(tick);
  }

  const onmove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.y = pos(e);
    place();
  };

  function finish(e: PointerEvent, cancelled: boolean) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    window.removeEventListener("pointermove", onmove);
    window.removeEventListener("pointerup", onup);
    window.removeEventListener("pointercancel", oncancel);
    const to = cancelled ? d.from : d.to;
    const lifted = d.list[d.from];
    // Settle into the slot, then let the data catch up in one frame.
    const rest = to === d.from ? 0
      : to > d.from ? d.mid[to] - d.mid[d.from] : d.mid[to] - d.mid[d.from];
    lifted.style.transition = "transform 180ms var(--spring), box-shadow 180ms";
    lifted.style.transform = tr(rest);
    // The click that ends a drag belongs to the drag, not to the row under it.
    const eat = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    node.addEventListener("click", eat, true);
    setTimeout(() => node.removeEventListener("click", eat, true), 60);
    setTimeout(() => {
      for (const el of d.list) { el.style.transition = "none"; el.style.transform = ""; el.classList.remove("lifted"); el.style.zIndex = ""; }
      if (to !== d.from) opts.move(d.from, to);
      requestAnimationFrame(() => { for (const el of d.list) el.style.transition = ""; });
    }, 190);
  }
  const onup = (e: PointerEvent) => finish(e, false);
  const oncancel = (e: PointerEvent) => finish(e, true);

  const ondown = (e: PointerEvent) => {
    if (opts.enabled === false || drag || e.button !== 0) return;
    const handle = (e.target as HTMLElement).closest("[data-handle]");
    const row = handle?.closest("[data-reorder-item]") as HTMLElement | null;
    if (!handle || !row || row.parentElement !== node) return;
    const list = items();
    const from = list.indexOf(row);
    if (from < 0 || list.length < 2) return;
    e.preventDefault();
    const rects = list.map((el) => el.getBoundingClientRect());
    const start = (r: DOMRect) => (horiz() ? r.left : r.top), size = (r: DOMRect) => (horiz() ? r.width : r.height);
    const stride = list.length > 1 ? Math.abs(start(rects[1]) - start(rects[0])) : size(rects[0]);
    drag = {
      from, to: from, list, mid: rects.map((r) => start(r) + size(r) / 2), height: stride || size(rects[from]),
      startY: pos(e), startScroll: 0, scroller: node.closest<HTMLElement>(opts.scroll || "#scroller"), y: pos(e), raf: 0, id: e.pointerId,
    };
    drag.startScroll = drag.scroller ? (horiz() ? drag.scroller.scrollLeft : drag.scroller.scrollTop) : 0;
    for (const el of list) el.style.transition = el === row ? "none" : "transform 200ms var(--spring)";
    row.classList.add("lifted");
    row.style.zIndex = "5";
    window.addEventListener("pointermove", onmove);
    window.addEventListener("pointerup", onup);
    window.addEventListener("pointercancel", oncancel);
    drag.raf = requestAnimationFrame(tick);
  };

  const onkey = (e: KeyboardEvent) => {
    const back = horiz() ? "ArrowLeft" : "ArrowUp", fwd = horiz() ? "ArrowRight" : "ArrowDown";
    if (opts.enabled === false || !e.altKey || (e.key !== back && e.key !== fwd)) return;
    const row = (e.target as HTMLElement).closest("[data-reorder-item]") as HTMLElement | null;
    if (!row || row.parentElement !== node) return;
    const list = items();
    const from = list.indexOf(row);
    const to = from + (e.key === back ? -1 : 1);
    if (to < 0 || to >= list.length) return;
    e.preventDefault();
    opts.move(from, to);
    // The list redraws in the new order; put the keyboard back on the row that moved.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const moved = items()[to]?.querySelector<HTMLElement>("[data-row]");
      moved?.focus();
    }));
  };

  node.addEventListener("pointerdown", ondown);
  node.addEventListener("keydown", onkey);
  return {
    update(next: ReorderOptions) { opts = next; },
    destroy() {
      node.removeEventListener("pointerdown", ondown);
      node.removeEventListener("keydown", onkey);
      if (drag) cancelAnimationFrame(drag.raf);
      window.removeEventListener("pointermove", onmove);
      window.removeEventListener("pointerup", onup);
      window.removeEventListener("pointercancel", oncancel);
    },
  };
}
