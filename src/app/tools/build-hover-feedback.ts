import type { ToolMode } from '../../ui/ui-types';
import type { TileGhost } from '../../ui/track-preview';
import { positionTooltip } from './tooltip-position';

const BUILD_TOOLS = new Set<ToolMode>([
  'land',
  'path',
  'scenery',
  'bin',
  'bench',
  'shelter',
  'queue-tv',
  'donation-box',
  'info-sign',
  'flowerbed',
  'lamp',
  'ride',
  'track',
]);

/** Red hover parcel shown whenever a build tool targets land the park cannot build on. */
export function buildHoverGhost(
  tool: ToolMode,
  tile: readonly [number, number] | null,
  mapWidth: number,
  mapHeight: number,
  buildable: Uint8Array | undefined,
): TileGhost | null {
  if (!BUILD_TOOLS.has(tool) || !tile) return null;
  const [x, y] = tile;
  if (x < 0 || y < 0 || x >= mapWidth || y >= mapHeight) return null;
  if (!buildable) return null;
  return buildable[y * mapWidth + x] ? null : { x, y };
}

export class BuildHoverFeedback {
  private readonly tip: HTMLDivElement;
  private x = 0;
  private y = 0;

  constructor(parent: HTMLElement) {
    this.tip = document.createElement('div');
    this.tip.className = 'build-hover-tip';
    this.tip.setAttribute('role', 'status');
    this.tip.hidden = true;
    parent.append(this.tip);
  }

  pointAt(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  /**
   * Shows the ownership warning for `ghost`, else `guide` (placement guidance: calm when the
   * placement works, amber when it would do nothing), else nothing.
   */
  update(ghost: TileGhost | null, guide: { text: string; serves: boolean } | null = null): void {
    const text = ghost ? 'Land not owned by park' : (guide?.text ?? null);
    this.tip.hidden = text === null;
    if (text === null) return;
    const tone = ghost ? '' : guide?.serves ? 'guide' : 'caution';
    if (this.tip.dataset.tone !== tone) this.tip.dataset.tone = tone;
    if (this.tip.textContent !== text) this.tip.textContent = text;
    positionTooltip(this.tip, this.x, this.y, {
      above: true,
      fallbackWidth: 196,
      fallbackHeight: 28,
    });
  }

  dispose(): void {
    this.tip.remove();
  }
}
