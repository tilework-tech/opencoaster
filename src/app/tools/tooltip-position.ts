const MARGIN = 4;
const DEFAULT_OFFSET_X = 14;
const DEFAULT_OFFSET_Y = 14;

export interface TooltipPositionOptions {
  offsetX?: number;
  offsetY?: number;
  fallbackWidth?: number;
  fallbackHeight?: number;
  /** Prefer placing above the pointer (e.g., ownership warnings so they never cover price/refusal tips). */
  above?: boolean;
  /** CSS selectors for visible tooltips this tooltip should sit below rather than overlap. */
  belowVisible?: readonly string[];
}

export interface ViewportRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Pure viewport-clamped tooltip coordinate calculation, shared by all cursor tooltips. */
export function computeTooltipPosition(
  clientX: number,
  clientY: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  options: {
    offsetX?: number;
    offsetY?: number;
    above?: boolean;
    avoidBelow?: readonly ViewportRect[];
  } = {},
): { left: number; top: number } {
  const offsetX = options.offsetX ?? DEFAULT_OFFSET_X;
  const offsetY = options.offsetY ?? DEFAULT_OFFSET_Y;
  const maxLeft = Math.max(MARGIN, viewportWidth - width - MARGIN);
  let left = clientX + offsetX;
  if (left + width > viewportWidth - MARGIN) {
    const flipped = clientX - offsetX - width;
    left = flipped >= MARGIN ? flipped : maxLeft;
  }
  left = Math.max(MARGIN, Math.min(maxLeft, left));

  const maxTop = Math.max(MARGIN, viewportHeight - height - MARGIN);
  let top: number;
  if (options.above) {
    const preferredAbove = clientY - height - 10;
    top = preferredAbove >= MARGIN ? preferredAbove : clientY + offsetY;
  } else {
    top = clientY + offsetY;
    if (options.avoidBelow) {
      for (const box of options.avoidBelow) {
        const horizOverlap = left < box.right + 4 && left + width > box.left - 4;
        const vertOverlap = top < box.bottom + 4 && top + height > box.top - 4;
        if (horizOverlap && vertOverlap) {
          top = Math.max(top, box.bottom + 4);
        }
      }
    }
    if (top + height > viewportHeight - MARGIN) {
      const flippedAbove = clientY - height - 10;
      if (flippedAbove >= MARGIN) top = flippedAbove;
    }
  }
  top = Math.max(MARGIN, Math.min(maxTop, top));
  return { left: Math.round(left), top: Math.round(top) };
}

/** Positions a fixed cursor tooltip inside the viewport without clipping or overlapping sibling tips. */
export function positionTooltip(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  options: TooltipPositionOptions = {},
): void {
  const vw = globalThis.window?.innerWidth || 1280;
  const vh = globalThis.window?.innerHeight || 800;
  const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
  const width = rect && rect.width > 0 ? rect.width : (options.fallbackWidth ?? 220);
  const height = rect && rect.height > 0 ? rect.height : (options.fallbackHeight ?? 26);

  const avoidBelow: ViewportRect[] = [];
  if (options.belowVisible && typeof document !== 'undefined') {
    for (const selector of options.belowVisible) {
      for (const node of document.querySelectorAll<HTMLElement>(selector)) {
        if (node === el || node.hidden) continue;
        const box = node.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) avoidBelow.push(box);
      }
    }
  }

  const { left, top } = computeTooltipPosition(clientX, clientY, width, height, vw, vh, {
    offsetX: options.offsetX,
    offsetY: options.offsetY,
    above: options.above,
    avoidBelow,
  });
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}
