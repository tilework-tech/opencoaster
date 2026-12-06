/** Pure layout rules for floating windows. Below `MOBILE_MAX_WIDTH + 1` px windows become bottom sheets. */

export const MOBILE_MAX_WIDTH = 699;
export const MOBILE_QUERY = `(max-width: ${MOBILE_MAX_WIDTH}px)`;
/** Phones in either orientation: narrow screens, and short touch screens (landscape phones). */
export const COMPACT_QUERY = `${MOBILE_QUERY}, (max-height: 500px) and (pointer: coarse)`;

const GRAB = 40;
export const MIN_WINDOW_HEIGHT = 160;

export function isMobileWidth(width: number): boolean {
  return width <= MOBILE_MAX_WIDTH;
}

/** Fastest speed the sim runs while track is being built. */
export const BUILD_SPEED_CAP = 2;

export function effectiveGameSpeed(speed: number, constructionActive: boolean): number {
  return constructionActive ? Math.min(speed, BUILD_SPEED_CAP) : speed;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Viewport dimensions and desktop chrome insets, in CSS pixels. */
export interface DesktopArea extends Size {
  top: number;
  bottom: number;
}

export type WindowBounds = Point & Size;

export interface WindowPlacement extends Point {
  height?: number;
}

export function overlaps(a: WindowBounds, b: WindowBounds): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** Default window width the cascade assumes when a window does not state its own. */
export const DEFAULT_WINDOW_WIDTH = 380;

export function cascadePosition(
  index: number,
  area: DesktopArea,
  windowWidth = DEFAULT_WINDOW_WIDTH,
): Point {
  const step = 32;
  const slots = Math.max(
    1,
    Math.floor(
      Math.min(area.height - area.top - area.bottom - 220, area.width - windowWidth - 20) / step,
    ),
  );
  const slot = index % slots;
  return {
    x: Math.max(16, area.width - windowWidth - slot * step - 8),
    y: area.top + 10 + slot * step,
  };
}

/** Chooses a visible corner farthest from the pointer so new windows leave the map target clear. */
export function positionAwayFromPoint(
  fallback: Point,
  size: Size,
  point: Point,
  area: DesktopArea,
  occupied: readonly WindowBounds[] = [],
  titles: readonly WindowBounds[] = [],
  contentHeight = MIN_WINDOW_HEIGHT,
): WindowPlacement {
  const candidates = [
    { x: 16, y: area.top + 10 },
    { x: area.width - size.width - 16, y: area.top + 10 },
    { x: 16, y: area.height - area.bottom - size.height - 10 },
    { x: area.width - size.width - 16, y: area.height - area.bottom - size.height - 10 },
  ].map((candidate) => clampPosition(candidate.x, candidate.y, size, area));
  const vertical =
    point.y <= area.top + 180
      ? candidates.filter((candidate) => candidate.y > area.height / 3)
      : candidates.filter((candidate) => candidate.y <= area.height / 3);
  const free = candidates.filter(
    (candidate) => !occupied.some((rect) => overlaps({ ...candidate, ...size }, rect)),
  );
  const clear = free.filter(
    (candidate) =>
      point.x < candidate.x - 24 ||
      point.x > candidate.x + size.width + 24 ||
      point.y < candidate.y - 24 ||
      point.y > candidate.y + size.height + 24,
  );
  if (!free.length) {
    const scanned =
      scanForFreeSlot(size, area, occupied) ??
      (titles.length ? scanForFreeSlot(size, area, titles) : null);
    if (scanned) return scanned;
    for (const obstacles of [occupied, titles]) {
      if (!obstacles.length) continue;
      for (let height = size.height; height > MIN_WINDOW_HEIGHT;) {
        height = Math.max(MIN_WINDOW_HEIGHT, height - 24);
        const compact = scanForFreeSlot({ width: size.width, height }, area, obstacles);
        if (compact) return { ...compact, height };
      }
    }
    // A shallow pane can fit above another header even when the standard window height cannot.
    if (titles.length) {
      const height = Math.min(MIN_WINDOW_HEIGHT, contentHeight);
      const compact = scanForFreeSlot({ width: size.width, height }, area, titles, 0);
      if (compact) return { ...compact, height };
    }
  }
  const preferred = vertical.filter((candidate) => clear.includes(candidate));
  const options = preferred.length
    ? preferred
    : clear.length
      ? clear
      : free.length
        ? free
        : [clampPosition(fallback.x, fallback.y, size, area)];
  return options.reduce((best, candidate) => {
    const distance = (at: Point): number =>
      Math.hypot(at.x + size.width / 2 - point.x, at.y + size.height / 2 - point.y);
    return distance(candidate) > distance(best) ? candidate : best;
  });
}

/** Scans the usable area in 24 px steps for the first spot that touches no occupied rectangle. */
function scanForFreeSlot(
  size: Size,
  area: DesktopArea,
  occupied: readonly WindowBounds[],
  topMargin = 10,
): Point | null {
  const step = 24;
  const maxX = area.width - size.width - 8;
  const maxY = area.height - area.bottom - size.height - 4;
  for (let x = 8; x <= maxX; x += step)
    for (let y = area.top + topMargin; y <= maxY; y += step) {
      if (!occupied.some((rect) => overlaps({ x, y, ...size }, rect))) return { x, y };
    }
  return null;
}

/** Keeps at least `GRAB` px of the title bar on screen, and the bar below the toolbar. */
export function clampPosition(x: number, y: number, size: Size, area: DesktopArea): Point {
  const maxY = Math.max(area.top, area.height - area.bottom - size.height - 4);
  return {
    x: Math.min(area.width - GRAB, Math.max(GRAB - size.width, x)),
    y: Math.min(maxY, Math.max(area.top, y)),
  };
}

/** Keeps a window's full width inside the desktop viewport when restoring or resizing. */
export function clampFullyInView(x: number, y: number, size: Size, area: DesktopArea): Point {
  const margin = 8;
  const maxX = Math.max(margin, area.width - size.width - margin);
  const maxY = Math.max(area.top, area.height - area.bottom - size.height - 4);
  return {
    x: Math.min(maxX, Math.max(margin, x)),
    y: Math.min(maxY, Math.max(area.top, y)),
  };
}
