import { project } from '../render/projection';
import type { Camera, MapData } from '../render/renderer';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { validateEntranceTile } from '../sim/editor/editor-commands';
import { MAP_BORDER, OWNED, SALE_LAND, SALE_RIGHTS } from '../sim/map/tile-map';
import { INWARD } from '../sim/scenario/park-approach';
import type { EntranceSide } from '../sim/scenario/scenario';

const CORNER_DX = [0, 1, 1, 0];
const CORNER_DY = [0, 0, 1, 1];

export type OwnershipBrushMode = 'owned' | 'sale-land' | 'sale-rights' | 'outside';
export type EditorStep2Tool = 'ownership' | 'entrance';

export interface EditorOverlayState {
  active: boolean;
  showOwnership: boolean;
  tool: EditorStep2Tool | null;
  brushMode: OwnershipBrushMode;
  brushSize: 1 | 3 | 5;
  entranceSide: EntranceSide;
  hoverTile: [number, number] | null;
  hoverClient: { x: number; y: number } | null;
  map: MapData | null;
  camera: Camera;
  viewport: { width: number; height: number };
  dpr: number;
}

const BRUSH_FILL: Record<OwnershipBrushMode, string> = {
  owned: 'rgba(66, 214, 114, 0.36)',
  'sale-land': 'rgba(246, 202, 68, 0.42)',
  'sale-rights': 'rgba(84, 198, 240, 0.38)',
  outside: 'rgba(180, 188, 198, 0.30)',
};

const BRUSH_STROKE: Record<OwnershipBrushMode, string> = {
  owned: '#54f088',
  'sale-land': '#ffd652',
  'sale-rights': '#66d6ff',
  outside: '#d4dce6',
};

const SIDE_LABELS: Record<EntranceSide, string> = {
  north: 'North',
  east: 'East',
  south: 'South',
  west: 'West',
};

/**
 * Isometric viewport overlay for Scenario Editor Step 2 (Park Borders & Gate).
 * Renders crisp translucent ownership tints (Owned / Land for Sale / Rights for Sale),
 * the live ownership brush footprint, and the green/red Park Entrance placement preview
 * identically across WebGL2 and Canvas2D.
 */
export class EditorIsoOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tip: HTMLDivElement;
  private readonly pt = new Float64Array(2);
  private width = 0;
  private height = 0;
  private dpr = 1;
  private visible = false;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'editor-iso-overlay';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D canvas for editor overlay.');
    this.ctx = ctx;

    this.tip = document.createElement('div');
    this.tip.className = 'editor-cursor-tip';
    this.tip.setAttribute('role', 'status');
    this.tip.hidden = true;

    parent.append(this.canvas, this.tip);
  }

  hide(): void {
    if (this.visible) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.canvas.hidden = true;
      this.visible = false;
    }
    this.tip.hidden = true;
  }

  dispose(): void {
    this.canvas.remove();
    this.tip.remove();
  }

  draw(state: EditorOverlayState): void {
    const { active, showOwnership, map, camera, viewport, dpr } = state;
    if (!active || !showOwnership || !map || viewport.width <= 0 || viewport.height <= 0) {
      this.hide();
      return;
    }

    if (!this.visible) {
      this.canvas.hidden = false;
      this.visible = true;
    }

    const bw = Math.max(1, Math.round(viewport.width * dpr));
    const bh = Math.max(1, Math.round(viewport.height * dpr));
    if (this.canvas.width !== bw || this.canvas.height !== bh || this.dpr !== dpr) {
      this.canvas.width = bw;
      this.canvas.height = bh;
      this.width = viewport.width;
      this.height = viewport.height;
      this.dpr = dpr;
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const ownership = map.ownership;
    const halfW = viewport.width / 2;
    const halfH = viewport.height / 2;
    const pad = 72 * camera.zoom;

    const projectVertex = (vx: number, vy: number, level: number): [number, number] => {
      project(
        vx * TILE_UNITS,
        vy * TILE_UNITS,
        level * Z_STEP,
        map.width,
        map.height,
        camera.rotation,
        this.pt,
      );
      return [
        halfW + (this.pt[0]! - camera.x) * camera.zoom,
        halfH + (this.pt[1]! - camera.y) * camera.zoom,
      ];
    };

    const traceTile = (tx: number, ty: number): [number, number][] | null => {
      const idx = ty * map.width + tx;
      const h = map.heights[idx]!;
      const slope = map.slope[idx]!;
      const pts: [number, number][] = [];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let c = 0; c < 4; c++) {
        const p = projectVertex(tx + CORNER_DX[c]!, ty + CORNER_DY[c]!, h + ((slope >> c) & 1));
        pts.push(p);
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }
      if (maxX < -pad || minX > viewport.width + pad || maxY < -pad || minY > viewport.height + pad)
        return null;
      return pts;
    };

    const fillPoly = (pts: [number, number][], fill: string, stroke?: string, lineWidth = 1.5) => {
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      ctx.lineTo(pts[1]![0], pts[1]![1]);
      ctx.lineTo(pts[2]![0], pts[2]![1]);
      ctx.lineTo(pts[3]![0], pts[3]![1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    };

    // 1. Draw translucent colored ownership tiles across the viewport.
    if (ownership) {
      const ownedPath = new Path2D();
      const landPath = new Path2D();
      const rightsPath = new Path2D();
      for (let ty = MAP_BORDER; ty < map.height - MAP_BORDER; ty++) {
        for (let tx = MAP_BORDER; tx < map.width - MAP_BORDER; tx++) {
          const flags = ownership[ty * map.width + tx]!;
          if (flags === 0) continue;
          const pts = traceTile(tx, ty);
          if (!pts) continue;
          const target =
            flags & OWNED
              ? ownedPath
              : flags & SALE_LAND
                ? landPath
                : flags & SALE_RIGHTS
                  ? rightsPath
                  : null;
          if (!target) continue;
          target.moveTo(pts[0]![0], pts[0]![1]);
          target.lineTo(pts[1]![0], pts[1]![1]);
          target.lineTo(pts[2]![0], pts[2]![1]);
          target.lineTo(pts[3]![0], pts[3]![1]);
          target.closePath();
        }
      }
      ctx.fillStyle = 'rgba(58, 198, 108, 0.22)';
      ctx.fill(ownedPath);
      ctx.strokeStyle = 'rgba(104, 240, 148, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke(ownedPath);

      ctx.fillStyle = 'rgba(244, 198, 66, 0.26)';
      ctx.fill(landPath);

      ctx.fillStyle = 'rgba(84, 196, 238, 0.24)';
      ctx.fill(rightsPath);
    }

    // 2. Highlight the existing Park Entrance tile with a crisp amber beacon.
    if (
      map.entranceX !== undefined &&
      map.entranceY !== undefined &&
      map.entranceX >= 0 &&
      map.entranceY >= 0 &&
      map.entranceX < map.width &&
      map.entranceY < map.height
    ) {
      const gatePts = traceTile(map.entranceX, map.entranceY);
      if (gatePts) {
        fillPoly(gatePts, 'rgba(255, 174, 52, 0.28)', '#ffb845', 2.2);
      }
    }

    // 3. Draw active tool hover preview (Ownership Brush or Place Park Entrance).
    if (!state.hoverTile) {
      this.tip.hidden = true;
      return;
    }

    const [hx, hy] = state.hoverTile;
    if (state.tool === 'ownership') {
      const half = Math.floor(state.brushSize / 2);
      const fill = BRUSH_FILL[state.brushMode];
      const stroke = BRUSH_STROKE[state.brushMode];
      for (let dy = -half; dy <= half; dy++) {
        for (let dx = -half; dx <= half; dx++) {
          const tx = hx + dx;
          const ty = hy + dy;
          if (
            tx < MAP_BORDER ||
            ty < MAP_BORDER ||
            tx >= map.width - MAP_BORDER ||
            ty >= map.height - MAP_BORDER
          )
            continue;
          const pts = traceTile(tx, ty);
          if (pts) fillPoly(pts, fill, stroke, 2);
        }
      }
      this.tip.hidden = true;
    } else if (state.tool === 'entrance') {
      const check = validateEntranceTile(map, hx, hy, state.entranceSide);
      const pts = traceTile(hx, hy);
      if (pts) {
        fillPoly(
          pts,
          check.ok ? 'rgba(64, 224, 118, 0.44)' : 'rgba(242, 74, 62, 0.44)',
          check.ok ? '#5cff96' : '#ff6b60',
          2.5,
        );

        // Draw outward approach preview strip and directional arrow.
        const [inDx, inDy] = INWARD[state.entranceSide];
        const outDx = -inDx;
        const outDy = -inDy;
        const gateIdx = hy * map.width + hx;
        const gateLevel = map.heights[gateIdx]!;

        // Approach strip tiles toward the map edge.
        if (check.ok) {
          ctx.save();
          ctx.setLineDash([5, 4]);
          for (
            let ax = hx + outDx, ay = hy + outDy;
            ax >= 0 && ay >= 0 && ax < map.width && ay < map.height;
            ax += outDx, ay += outDy
          ) {
            const aPts = traceTile(ax, ay);
            if (aPts) fillPoly(aPts, 'rgba(92, 255, 150, 0.16)', 'rgba(92, 255, 150, 0.65)', 1.2);
          }
          ctx.restore();
        }

        // Crisp arrow pointing outward (direction guests walk in from / gate front).
        const [cx, cy] = projectVertex(hx + 0.5, hy + 0.5, gateLevel + 0.25);
        const [tx, ty] = projectVertex(
          hx + 0.5 + outDx * 0.9,
          hy + 0.5 + outDy * 0.9,
          gateLevel + 0.25,
        );
        const angle = Math.atan2(ty - cy, tx - cx);
        ctx.save();
        ctx.strokeStyle = check.ok ? '#ffffff' : '#ffe2df';
        ctx.fillStyle = check.ok ? '#ffffff' : '#ffe2df';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        const head = 8;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - head * Math.cos(angle - 0.5), ty - head * Math.sin(angle - 0.5));
        ctx.lineTo(tx - head * Math.cos(angle + 0.5), ty - head * Math.sin(angle + 0.5));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (state.hoverClient) {
        this.tip.textContent = check.ok
          ? `Place Park Entrance (Facing ${SIDE_LABELS[state.entranceSide]}) · R to rotate`
          : (check.reason ?? 'Cannot place Park Entrance here');
        this.tip.classList.toggle('is-bad', !check.ok);
        this.tip.style.left = `${Math.max(8, Math.min(viewport.width - 280, state.hoverClient.x + 16))}px`;
        this.tip.style.top = `${Math.max(8, Math.min(viewport.height - 48, state.hoverClient.y + 16))}px`;
        this.tip.hidden = false;
      } else {
        this.tip.hidden = true;
      }
    } else {
      this.tip.hidden = true;
    }
  }
}
