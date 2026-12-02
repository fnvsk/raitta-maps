const DRAG_SLOP_PX = 5;

function scroller(target: EventTarget | null): HTMLElement | null {
  let node = target instanceof Element ? target : null;
  while (node && node !== document.body) {
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return node;
    }
    node = node.parentElement;
  }
  return null;
}

export function installHorizontalScroll() {
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const row = scroller(event.target);
    if (!row) return;
    const max = row.scrollWidth - row.clientWidth;
    const next = Math.min(max, Math.max(0, row.scrollLeft + event.deltaY));
    if (next === row.scrollLeft) return;
    row.scrollLeft = next;
    event.preventDefault();
  };

  let drag: { row: HTMLElement; x: number; left: number; moved: boolean } | null = null;
  const onDown = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const row = scroller(event.target);
    if (row) drag = { row, x: event.clientX, left: row.scrollLeft, moved: false };
  };
  const onMove = (event: PointerEvent) => {
    if (!drag) return;
    const shift = event.clientX - drag.x;
    if (!drag.moved && Math.abs(shift) < DRAG_SLOP_PX) return;
    drag.moved = true;
    drag.row.scrollLeft = drag.left - shift;
    drag.row.style.cursor = 'grabbing';
  };
  const onUp = () => {
    if (!drag) return;
    drag.row.style.cursor = '';
    if (drag.moved) {
      const swallow = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    }
    drag = null;
  };

  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  return () => {
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
  };
}
