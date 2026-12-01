/**
 * Minimal pointer-based drag-to-reorder. Rows need `data-row`, drag handles `data-drag`.
 * Works with touch on iOS (handles use `touch-action: none`).
 */
export function makeSortable(container: HTMLElement, onMove: (from: number, to: number) => void) {
  container.addEventListener("pointerdown", (e) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-drag]");
    if (!handle || !container.contains(handle)) return;
    const row = handle.closest<HTMLElement>("[data-row]");
    if (!row) return;
    e.preventDefault();
    const rows = [...container.querySelectorAll<HTMLElement>(":scope > [data-row]")];
    const from = rows.indexOf(row);
    if (from < 0) return;
    const rects = rows.map((r) => r.getBoundingClientRect());
    const h = rects[from].height;
    const startY = e.clientY;
    let to = from;
    row.classList.add("dragging");
    handle.setPointerCapture(e.pointerId);

    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      row.style.transform = `translateY(${dy}px)`;
      const center = rects[from].top + h / 2 + dy;
      to = from;
      for (let i = 0; i < from; i++) {
        if (center < rects[i].top + rects[i].height / 2) {
          to = i;
          break;
        }
      }
      for (let i = rects.length - 1; i > from; i--) {
        if (center > rects[i].top + rects[i].height / 2) {
          to = i;
          break;
        }
      }
      rows.forEach((r, i) => {
        if (i === from) return;
        let shift = 0;
        if (from < to && i > from && i <= to) shift = -h;
        if (to < from && i >= to && i < from) shift = h;
        r.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      rows.forEach((r) => (r.style.transform = ""));
      row.classList.remove("dragging");
      if (to !== from) onMove(from, to);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
}
