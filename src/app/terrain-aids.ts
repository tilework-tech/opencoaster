import { worldToScreen } from '../render/projection';
import type { MapData } from '../render/renderer';
import { SCENERY_BY_ID, sceneryFootprint } from '../sim/map/scenery';
import type { SceneryItem } from '../sim/map/scenery';
import type { Rotation } from '../render/projection';
import { heightMarkPlacements } from '../render/height-marks';
import type { HeightMarkKind, HeightMarkMap } from '../render/height-marks';
import { terrainTileCorners } from '../render/terrain-geometry';

/** Where the construction marker stands: a tile and the level the next piece is built at. */
export interface ConstructionTarget {
  x: number;
  y: number;
  level: number;
}

/** Vertical stacking ruler & ground drop-guide shown for Shift-to-stack, Ctrl height-lock, or elevated scenery. */
export interface SceneryGuideTarget {
  x: number;
  y: number;
  /** Absolute placement level in map height levels. */
  level: number;
  /** Support ground level at the footprint. */
  groundLevel: number;
  item: SceneryItem;
  rotation: number;
  mode: 'shift' | 'ctrl' | 'elevated';
  refused?: boolean;
  badgeText?: string;
}

export interface TerrainAidFrame {
  map: (HeightMarkMap & Pick<MapData, 'sceneryElements' | 'scenerySignText'>) | null;
  hideSigns?: boolean;
  camera: { x: number; y: number; zoom: number; rotation: Rotation };
  viewport: { width: number; height: number };
  pixelRatio: number;
  heightMarks: boolean;
  construction: ConstructionTarget | null;
  sceneryGuide?: SceneryGuideTarget | null;
  inspectedTile?: readonly [number, number] | null;
}

const MARK_COLOURS: Record<HeightMarkKind, string> = {
  land: '#ffffff',
  path: '#ffe58a',
  water: '#a8e6ff',
};
const MARKER_COLOUR = 'rgba(255, 236, 120, 0.95)';
const MARKER_OUTLINE = 'rgba(10, 14, 8, 0.85)';
/** Levels the pole rises above the build level so it reads even when built at ground level. */
const POLE_FLAG = 3;
const MARKER_FILL = 'rgba(255, 236, 120, 0.18)';

/** Font size, in CSS pixels, of height numbers at a camera zoom. */
export function heightMarkFontSize(zoom: number): number {
  return Math.round(Math.max(9, Math.min(16, 10 * Math.sqrt(zoom))));
}

/**
 * Transparent canvas over the game view for the terrain-reading aids: small height numbers on
 * land, water and paths, and a vertical marker from the ground to the level being built at. It
 * redraws only when its inputs change.
 */
export class TerrainAidOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private lastKey = '';
  private lastMap: HeightMarkMap | null = null;
  private hasContent = false;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'terrain-aids';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is unavailable');
    this.ctx = ctx;
    parent.append(this.canvas);
  }

  draw(frame: TerrainAidFrame): void {
    const { map, camera, viewport, pixelRatio, heightMarks, construction } = frame;
    const sceneryGuide = frame.sceneryGuide ?? null;
    const inspectedTile = frame.inspectedTile ?? null;
    const signs = frame.hideSigns ? undefined : map?.scenerySignText;
    const active =
      map !== null &&
      (heightMarks ||
        construction !== null ||
        sceneryGuide !== null ||
        inspectedTile !== null ||
        signs !== undefined);
    if (!active && !this.hasContent) return;
    const key = [
      camera.x,
      camera.y,
      camera.zoom,
      camera.rotation,
      viewport.width,
      viewport.height,
      pixelRatio,
      heightMarks,
      frame.hideSigns,
      construction ? `${construction.x},${construction.y},${construction.level}` : '',
      sceneryGuide
        ? `${sceneryGuide.x},${sceneryGuide.y},${sceneryGuide.level},${sceneryGuide.groundLevel},${sceneryGuide.item},${sceneryGuide.rotation},${sceneryGuide.mode},${sceneryGuide.refused ? 1 : 0},${sceneryGuide.badgeText ?? ''}`
        : '',
      inspectedTile ? `${inspectedTile[0]},${inspectedTile[1]}` : '',
    ].join('|');
    if (map === this.lastMap && key === this.lastKey) return;
    this.lastMap = map;
    this.lastKey = key;
    const { canvas, ctx } = this;
    const width = Math.round(viewport.width * pixelRatio);
    const height = Math.round(viewport.height * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, viewport.width, viewport.height);
    this.hasContent = active;
    canvas.hidden = !active;
    if (!map) return;
    if (heightMarks) this.drawHeightMarks(map, camera, viewport);
    if (inspectedTile) this.drawInspectedTile(map, camera, viewport, inspectedTile);
    if (construction) this.drawConstructionMarker(map, camera, viewport, construction);
    if (sceneryGuide) this.drawSceneryGuide(map, camera, viewport, sceneryGuide);
    if (signs && map.sceneryElements && camera.zoom >= 0.6) {
      ctx.font = `600 ${heightMarkFontSize(camera.zoom)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(13, 20, 23, 0.93)';
      ctx.fillStyle = '#fff9da';
      for (const [index, text] of Object.entries(signs)) {
        const offset = Number(index) * 5;
        const [x, y, z, , id] = map.sceneryElements.subarray(offset, offset + 5);
        const item = SCENERY_BY_ID[id];
        if (!item?.sign) continue;
        const [sx, sy] = this.screen(map, camera, viewport, x + 0.5, y + 0.5, z + item.height);
        if (sx < -70 || sx > viewport.width + 70 || sy < 0 || sy > viewport.height + 15) continue;
        ctx.strokeText(text, sx, sy, 140);
        ctx.fillText(text, sx, sy, 140);
      }
    }
  }

  dispose(): void {
    this.canvas.remove();
  }

  private drawHeightMarks(
    map: HeightMarkMap,
    camera: TerrainAidFrame['camera'],
    viewport: TerrainAidFrame['viewport'],
  ): void {
    const { ctx } = this;
    ctx.font = `bold ${heightMarkFontSize(camera.zoom)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10, 14, 8, 0.85)';
    for (const mark of heightMarkPlacements(map, camera, viewport)) {
      ctx.fillStyle = MARK_COLOURS[mark.kind];
      ctx.strokeText(mark.text, mark.x, mark.y);
      ctx.fillText(mark.text, mark.x, mark.y);
    }
  }

  private screen(
    map: HeightMarkMap,
    camera: TerrainAidFrame['camera'],
    viewport: TerrainAidFrame['viewport'],
    x: number,
    y: number,
    z: number,
  ): [number, number] {
    const [wx, wy] = worldToScreen(x, y, z, camera.rotation, map);
    return [
      viewport.width / 2 + (wx - camera.x) * camera.zoom,
      viewport.height / 2 + (wy - camera.y) * camera.zoom,
    ];
  }

  private drawConstructionMarker(
    map: HeightMarkMap,
    camera: TerrainAidFrame['camera'],
    viewport: TerrainAidFrame['viewport'],
    target: ConstructionTarget,
  ): void {
    const { ctx } = this;
    const index = target.y * map.width + target.x;
    const mask = map.slope[index] ?? 0;
    const rise = ((mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1)) / 4;
    const ground = (map.heights[index] ?? 0) + rise;
    const at = (x: number, y: number, z: number) => this.screen(map, camera, viewport, x, y, z);
    const [gx, gy] = at(target.x + 0.5, target.y + 0.5, ground);
    const [tx, ty] = at(target.x + 0.5, target.y + 0.5, target.level);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.fillStyle = MARKER_FILL;
    ctx.strokeStyle = MARKER_COLOUR;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const corners = [
      at(target.x, target.y, target.level),
      at(target.x + 1, target.y, target.level),
      at(target.x + 1, target.y + 1, target.level),
      at(target.x, target.y + 1, target.level),
    ];
    corners.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const [hx, hy] = at(target.x + 0.5, target.y + 0.5, Math.max(ground, target.level) + POLE_FLAG);
    ctx.setLineDash([]);
    const pole = (): void => {
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(hx, hy);
      ctx.stroke();
    };
    ctx.strokeStyle = MARKER_OUTLINE;
    ctx.lineWidth = 5;
    pole();
    ctx.strokeStyle = MARKER_COLOUR;
    ctx.lineWidth = 2.5;
    pole();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const low = Math.min(ground, target.level);
    const high = Math.max(ground, target.level);
    for (let level = Math.ceil(low); level <= high; level++) {
      const [x, y] = at(target.x + 0.5, target.y + 0.5, level);
      ctx.moveTo(x - 4, y);
      ctx.lineTo(x + 4, y);
    }
    ctx.stroke();
    ctx.font = `bold ${heightMarkFontSize(camera.zoom)}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10, 14, 8, 0.85)';
    ctx.fillStyle = MARKER_COLOUR;
    ctx.strokeText(String(target.level), tx + 7, ty);
    ctx.fillText(String(target.level), tx + 7, ty);
  }

  private drawInspectedTile(
    map: HeightMarkMap,
    camera: TerrainAidFrame['camera'],
    viewport: TerrainAidFrame['viewport'],
    tile: readonly [number, number],
  ): void {
    const [tx, ty] = tile;
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return;
    const { ctx } = this;
    const idx = ty * map.width + tx;
    const corners = terrainTileCorners(tx, ty, map.heights[idx] ?? 0, map.slope[idx] ?? 0);
    const pts = corners.map((c) => this.screen(map, camera, viewport, c.x, c.y, c.height));
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 214, 92, 0.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(12, 18, 22, 0.85)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawSceneryGuide(
    map: HeightMarkMap,
    camera: TerrainAidFrame['camera'],
    viewport: TerrainAidFrame['viewport'],
    guide: SceneryGuideTarget,
  ): void {
    const def = SCENERY_BY_ID[guide.item];
    if (!def) return;
    const { ctx } = this;
    const at = (x: number, y: number, z: number) => this.screen(map, camera, viewport, x, y, z);
    const cells = sceneryFootprint(def, guide.rotation);
    const accent = guide.refused ? '#ff6b6b' : guide.mode === 'ctrl' ? '#ffd966' : '#6ef5e4';
    const fill = guide.refused
      ? 'rgba(255, 107, 107, 0.22)'
      : guide.mode === 'ctrl'
        ? 'rgba(255, 217, 102, 0.20)'
        : 'rgba(110, 245, 228, 0.20)';

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    let cxSum = 0;
    let cySum = 0;
    let cellCount = 0;

    // 1. Ground footprint diamond(s) hugging terrain corners
    for (const [dx, dy] of cells) {
      const tx = guide.x + dx;
      const ty = guide.y + dy;
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
      cxSum += tx + 0.5;
      cySum += ty + 0.5;
      cellCount++;
      const idx = ty * map.width + tx;
      const corners = terrainTileCorners(tx, ty, map.heights[idx] ?? 0, map.slope[idx] ?? 0);
      const pts = corners.map((c) => at(c.x, c.y, c.height));
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(10, 16, 20, 0.8)';
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Highlight the specific edge for edge walls on the ground footprint
      if (def.edgeWall) {
        const edge = guide.rotation & 3;
        const a = pts[(edge + 1) & 3]!;
        const b = pts[(edge + 2) & 3]!;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.strokeStyle = 'rgba(10, 16, 20, 0.9)';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }

    if (cellCount === 0) {
      ctx.restore();
      return;
    }

    const cx = cxSum / cellCount;
    const cy = cySum / cellCount;
    const anchorIdx = guide.y * map.width + guide.x;
    const anchorMask = map.slope[anchorIdx] ?? 0;
    const anchorRise =
      ((anchorMask & 1) +
        ((anchorMask >> 1) & 1) +
        ((anchorMask >> 2) & 1) +
        ((anchorMask >> 3) & 1)) /
      4;
    const groundZ = (map.heights[anchorIdx] ?? 0) + anchorRise;
    const [gx, gy] = at(cx, cy, groundZ);
    const [tx, ty] = at(cx, cy, guide.level);

    // 2. Elevated target footprint outline when airborne
    if (guide.level > guide.groundLevel) {
      for (const [dx, dy] of cells) {
        const x0 = guide.x + dx;
        const y0 = guide.y + dy;
        const ePts = [
          at(x0, y0, guide.level),
          at(x0 + 1, y0, guide.level),
          at(x0 + 1, y0 + 1, guide.level),
          at(x0, y0 + 1, guide.level),
        ];
        ctx.beginPath();
        ePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = 'rgba(10, 16, 20, 0.7)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
    }

    // 3. Vertical dashed drop-guide ruler from ground anchor up to elevated placement level
    if (guide.level > groundZ) {
      const drawDropLine = (): void => {
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      };
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(10, 16, 20, 0.88)';
      ctx.lineWidth = 4.2;
      drawDropLine();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.1;
      drawDropLine();

      // Integer elevation ticks along the ruler
      ctx.setLineDash([]);
      const firstTick = Math.ceil(groundZ);
      for (let lvl = firstTick; lvl <= guide.level; lvl++) {
        const [tickX, tickY] = at(cx, cy, lvl);
        const major = (lvl - Math.floor(guide.groundLevel)) % 2 === 0 || lvl === guide.level;
        const half = major ? 5 : 3;
        ctx.beginPath();
        ctx.moveTo(tickX - half, tickY);
        ctx.lineTo(tickX + half, tickY);
        ctx.strokeStyle = 'rgba(10, 16, 20, 0.85)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Ground anchor dot & elevated target dot
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.strokeStyle = 'rgba(10, 16, 20, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (guide.level > groundZ) {
      ctx.beginPath();
      ctx.arc(tx, ty, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // 4. Crisp elevation badge pill
    const delta = Math.max(0, guide.level - guide.groundLevel);
    const label =
      guide.badgeText ??
      (guide.mode === 'ctrl'
        ? `Locked Z ${guide.level} (+${delta})`
        : delta > 0
          ? `Height +${delta}`
          : `Ground (Z ${guide.level})`);
    const fontSize = Math.max(
      11,
      Math.min(13, Math.round(11.5 * Math.sqrt(Math.max(1, camera.zoom)))),
    );
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const textW = ctx.measureText(label).width;
    const padX = 7;
    const pillW = Math.ceil(textW + padX * 2);
    const pillH = fontSize + 8;
    const rawX = tx + 14;
    const pillX = Math.max(6, Math.min(viewport.width - pillW - 6, rawX));
    const pillY = Math.max(6, Math.min(viewport.height - pillH - 6, ty - pillH / 2));

    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 5);
    ctx.fillStyle = 'rgba(13, 21, 25, 0.92)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accent;
    ctx.fillText(label, pillX + padX, pillY + pillH / 2 + 0.5);
    ctx.restore();
  }
}
