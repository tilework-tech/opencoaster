import { pickTile, project } from '../../render/projection';
import type { Camera, MapData, PathPieceGhost, SpriteGhost } from '../../render/renderer';
import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import {
  captureAreaBlueprint,
  estimateBlueprintCost,
  rotateAreaBlueprint,
  type AreaBlueprint,
  type BlueprintPreview,
} from '../../sim/map/area-blueprint';
import { SCENERY_BY_ID, SceneryResult } from '../../sim/map/scenery';
import { PathFlag, SLOPE_DIR_SHIFT } from '../../sim/map/tile-map';
import { formatMoney } from '../../ui/format';
import type { GameUI } from '../../ui/game-ui';
import type { SimClient } from '../../worker/sim-client';
import type { Tile } from './path/run';
import { sceneryPreviewGhost } from './scenery-preview';
import { positionTooltip } from './tooltip-position';

export type AreaBlueprintToolMode = 'select' | 'stamp';

export const MIN_BLUEPRINT_VERTICAL_OFFSET = -8;
export const MAX_BLUEPRINT_VERTICAL_OFFSET = 16;

const REFRESH_MS = 450;

export interface AreaBlueprintState {
  readonly mode: AreaBlueprintToolMode;
  readonly activeBlueprint: AreaBlueprint | null;
  readonly verticalOffset: number;
  readonly preview: BlueprintPreview | null;
  readonly dragging: boolean;
  readonly selectionSize: { width: number; height: number } | null;
}

export interface AreaBlueprintControllerDeps {
  parent: HTMLElement;
  canvas: HTMLCanvasElement;
  sim: SimClient;
  camera: Camera;
  gameUi: GameUI;
  viewport: { width: number; height: number };
  active: () => boolean;
}

/**
 * Drives the Area Blueprints tool:
 * - Select mode: click-drag a rectangular marquee on the map to copy paths, queues, walls,
 *   elevated roofs, pass-through arches, and small/large scenery into a blueprint.
 * - Stamp mode: live multi-tile ghost preview (paths + scenery), Z/R 90-degree CW rotation,
 *   vertical elevation offset, live total cost readout, and single-action atomic stamp + Undo.
 */
export class AreaBlueprintController {
  private readonly overlay: HTMLCanvasElement;
  private readonly tip: HTMLDivElement;
  private mode: AreaBlueprintToolMode = 'select';
  private activeBlueprint: AreaBlueprint | null = null;
  private verticalOffset = 0;
  private marquee: { start: Tile; end: Tile } | null = null;
  private hoverTile: Tile | null = null;
  private pointer = { x: 0, y: 0 };
  private preview: BlueprintPreview | null = null;
  private requestedKey = '';
  private requestedMap: unknown = null;
  private requestedAt = 0;
  private requestSeq = 0;
  private blueprintSeq = 1;
  private readonly listeners = new Set<(state: AreaBlueprintState) => void>();
  private readonly cornerOut = new Float64Array(2);

  constructor(private readonly deps: AreaBlueprintControllerDeps) {
    this.overlay = document.createElement('canvas');
    this.overlay.className = 'area-overlay blueprint-overlay';
    this.overlay.setAttribute('aria-hidden', 'true');
    this.tip = document.createElement('div');
    this.tip.className = 'area-tip blueprint-tip';
    this.tip.setAttribute('role', 'status');
    this.tip.hidden = true;
    deps.parent.append(this.overlay, this.tip);
  }

  state(): AreaBlueprintState {
    const selectionSize = this.marquee
      ? {
          width: Math.abs(this.marquee.end.x - this.marquee.start.x) + 1,
          height: Math.abs(this.marquee.end.y - this.marquee.start.y) + 1,
        }
      : null;
    return {
      mode: this.mode,
      activeBlueprint: this.activeBlueprint,
      verticalOffset: this.verticalOffset,
      preview: this.preview,
      dragging: this.marquee !== null,
      selectionSize,
    };
  }

  subscribe(listener: (state: AreaBlueprintState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setMode(mode: AreaBlueprintToolMode): void {
    if (mode === 'stamp' && !this.activeBlueprint) return;
    this.mode = mode;
    this.marquee = null;
    this.invalidatePreview();
    this.emit();
  }

  loadBlueprint(blueprint: AreaBlueprint, enterStamp = true): void {
    this.activeBlueprint = blueprint;
    this.verticalOffset = 0;
    this.marquee = null;
    if (enterStamp) this.mode = 'stamp';
    this.invalidatePreview();
    this.emit();
  }

  setActiveBlueprintName(name: string): void {
    if (!this.activeBlueprint) return;
    const trimmed = name.trim().slice(0, 48);
    if (!trimmed) return;
    this.activeBlueprint = { ...this.activeBlueprint, name: trimmed };
    this.emit();
  }

  rotateClockwise(): boolean {
    if (!this.deps.active() || this.mode !== 'stamp' || !this.activeBlueprint) return false;
    this.activeBlueprint = rotateAreaBlueprint(this.activeBlueprint, 1);
    this.invalidatePreview();
    this.deps.gameUi.setToolStatus(
      `Rotated ${this.activeBlueprint.name} (${this.activeBlueprint.width}×${this.activeBlueprint.height}).`,
    );
    this.emit();
    return true;
  }

  adjustVerticalOffset(delta: number): boolean {
    if (!this.activeBlueprint) return false;
    const next = Math.max(
      MIN_BLUEPRINT_VERTICAL_OFFSET,
      Math.min(MAX_BLUEPRINT_VERTICAL_OFFSET, this.verticalOffset + delta),
    );
    if (next === this.verticalOffset) return false;
    this.verticalOffset = next;
    this.invalidatePreview();
    this.emit();
    return true;
  }

  resetVerticalOffset(): void {
    if (this.verticalOffset === 0) return;
    this.verticalOffset = 0;
    this.invalidatePreview();
    this.emit();
  }

  hover(clientX: number, clientY: number): void {
    this.pointer = { x: clientX, y: clientY };
    this.hoverTile = this.tileAt(clientX, clientY);
  }

  leave(): void {
    if (this.marquee) return;
    this.hoverTile = null;
    this.preview = null;
    this.requestedKey = '';
  }

  /** Starts marquee selection drag when in Select mode; returns false in Stamp mode so pan works. */
  dragStart(clientX: number, clientY: number): boolean {
    if (this.mode !== 'select') return false;
    const tile = this.tileAt(clientX, clientY);
    if (!tile) return false;
    this.pointer = { x: clientX, y: clientY };
    this.marquee = { start: tile, end: tile };
    this.emit();
    return true;
  }

  dragMove(clientX: number, clientY: number): void {
    if (!this.marquee) return;
    this.pointer = { x: clientX, y: clientY };
    const tile = this.tileAt(clientX, clientY);
    if (tile) {
      this.marquee = { start: this.marquee.start, end: tile };
      this.hoverTile = tile;
      this.emit();
    }
  }

  dragEnd(): void {
    const m = this.marquee;
    this.marquee = null;
    if (!m) return;
    this.captureRectangle(m.start.x, m.start.y, m.end.x, m.end.y);
  }

  dragCancel(): void {
    this.marquee = null;
    this.emit();
  }

  tap(clientX: number, clientY: number): void {
    const tile = this.tileAt(clientX, clientY);
    if (!tile) {
      this.deps.gameUi.setToolStatus('Area Blueprints · click inside the park map.');
      return;
    }
    this.hoverTile = tile;
    if (this.mode === 'select') {
      this.captureRectangle(tile.x, tile.y, tile.x, tile.y);
      return;
    }
    if (!this.activeBlueprint) {
      this.deps.gameUi.setToolStatus('Drag a region to copy a blueprint first.');
      return;
    }
    this.deps.sim.command({
      type: 'stampBlueprint',
      x: tile.x,
      y: tile.y,
      verticalOffset: this.verticalOffset,
      blueprint: this.activeBlueprint,
    });
    this.deps.gameUi.setToolStatus(
      `Stamped ${this.activeBlueprint.name} at (${tile.x}, ${tile.y}). Press Ctrl+Z to undo.`,
    );
    this.invalidatePreview();
  }

  /** Updates worker preview, marquee/footprint overlay, and returns multi-tile renderer ghosts. */
  update(now: number): { paths: PathPieceGhost[]; sprites: SpriteGhost[] } {
    const empty = { paths: [] as PathPieceGhost[], sprites: [] as SpriteGhost[] };
    const map = this.deps.sim.map;
    if (!this.deps.active() || !map) {
      this.clearOverlay();
      this.tip.hidden = true;
      return empty;
    }

    if (this.mode === 'select') {
      this.drawSelectOverlay(map);
      return empty;
    }

    const bp = this.activeBlueprint;
    if (!bp || !this.hoverTile) {
      this.clearOverlay();
      this.tip.hidden = true;
      return empty;
    }

    if (map !== this.requestedMap) {
      this.requestedMap = map;
      this.requestedKey = '';
    }

    const ox = this.hoverTile.x;
    const oy = this.hoverTile.y;
    const key = `${ox}:${oy}:${this.verticalOffset}:${bp.width}:${bp.height}:${bp.paths.length}:${bp.scenery.length}:${bp.name}`;
    if (key !== this.requestedKey || now - this.requestedAt >= REFRESH_MS) {
      this.requestedKey = key;
      this.requestedAt = now;
      const seq = ++this.requestSeq;
      void this.deps.sim.previewBlueprint(ox, oy, this.verticalOffset, bp).then((result) => {
        if (seq !== this.requestSeq) return;
        this.preview = result;
        this.emit();
      });
    }

    this.drawStampOverlay(map, ox, oy, bp);
    return this.buildGhosts(map);
  }

  dispose(): void {
    this.overlay.remove();
    this.tip.remove();
  }

  private captureRectangle(x0: number, y0: number, x1: number, y1: number): void {
    const map = this.deps.sim.map;
    if (!map) return;
    const name = `Blueprint ${this.blueprintSeq}`;
    const captured = captureAreaBlueprint(map, x0, y0, x1, y1, name);
    if (!captured) {
      this.deps.gameUi.setToolStatus('No paths or scenery found in that selection.');
      this.emit();
      return;
    }
    this.blueprintSeq++;
    this.activeBlueprint = captured;
    this.verticalOffset = 0;
    this.mode = 'stamp';
    this.invalidatePreview();
    const totalPieces = captured.paths.length + captured.scenery.length;
    this.deps.gameUi.setToolStatus(
      `Captured ${totalPieces} pieces (${captured.width}×${captured.height}) — click to stamp, Z/R to rotate.`,
    );
    this.emit();
  }

  private buildGhosts(map: MapData): { paths: PathPieceGhost[]; sprites: SpriteGhost[] } {
    const preview = this.preview;
    if (!preview) return { paths: [], sprites: [] };
    const rotation = this.deps.camera.rotation;
    const affordable = preview.canAfford;

    const paths: PathPieceGhost[] = [];
    for (const p of preview.paths) {
      if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) continue;
      const ok = p.ok && affordable;
      let flags = p.edges;
      if (p.queue) flags |= PathFlag.Queue;
      if (p.dir >= 0) flags |= PathFlag.Sloped | (p.dir << SLOPE_DIR_SHIFT);
      paths.push({
        x: p.x,
        y: p.y,
        level: p.z,
        flags,
        surface: p.style,
        tone: ok ? 'ok' : 'refused',
      });
    }

    const sprites: SpriteGhost[] = [];
    for (const s of preview.scenery) {
      if (s.x < 0 || s.y < 0 || s.x >= map.width || s.y >= map.height) continue;
      const def = SCENERY_BY_ID[s.item];
      if (!def) continue;
      const tile = s.y * map.width + s.x;
      const ok = s.ok && affordable;
      sprites.push(
        sceneryPreviewGhost(
          {
            x: s.x,
            y: s.y,
            level: map.heights[tile]!,
            slopeMask: map.slope[tile]!,
            item: s.item,
            z:
              def.roof || def.edgeWall || s.baseLevel > map.heights[tile]!
                ? s.baseLevel
                : undefined,
            footprintLevel: s.baseLevel,
            rotation: s.rotation,
            viewRotation: rotation,
            primaryColor: s.primaryColour ?? 0,
            secondaryColor: s.secondaryColour ?? 0,
          },
          ok ? SceneryResult.Ok : SceneryResult.Blocked,
        ),
      );
    }

    return { paths, sprites };
  }

  private drawSelectOverlay(map: MapData): void {
    const ctx = this.prepareOverlay();
    if (!ctx) return;
    const rect = this.marquee
      ? {
          x0: Math.min(this.marquee.start.x, this.marquee.end.x),
          y0: Math.min(this.marquee.start.y, this.marquee.end.y),
          x1: Math.max(this.marquee.start.x, this.marquee.end.x),
          y1: Math.max(this.marquee.start.y, this.marquee.end.y),
        }
      : this.hoverTile
        ? {
            x0: this.hoverTile.x,
            y0: this.hoverTile.y,
            x1: this.hoverTile.x,
            y1: this.hoverTile.y,
          }
        : null;

    if (!rect) {
      this.tip.hidden = true;
      return;
    }

    this.drawIsoBox(
      ctx,
      map,
      rect.x0,
      rect.y0,
      rect.x1,
      rect.y1,
      this.marquee ? 'rgba(14, 165, 233, 0.22)' : 'rgba(14, 165, 233, 0.12)',
      '#38bdf8',
      true,
    );

    const w = rect.x1 - rect.x0 + 1;
    const h = rect.y1 - rect.y0 + 1;
    this.tip.hidden = false;
    this.tip.classList.remove('area-tip-bad');
    if (this.marquee) {
      const sample = captureAreaBlueprint(map, rect.x0, rect.y0, rect.x1, rect.y1);
      const count = sample ? sample.paths.length + sample.scenery.length : 0;
      this.tip.textContent = `Copy ${w}×${h} · ${count} ${count === 1 ? 'piece' : 'pieces'}`;
    } else {
      this.tip.textContent = 'Drag to copy region into Blueprint';
    }
    positionTooltip(this.tip, this.pointer.x, this.pointer.y);
  }

  private drawStampOverlay(map: MapData, ox: number, oy: number, bp: AreaBlueprint): void {
    const ctx = this.prepareOverlay();
    if (!ctx) return;
    const preview = this.preview;
    const valid =
      preview !== null &&
      preview.placeableCount > 0 &&
      preview.blockedCount === 0 &&
      preview.canAfford;
    const partial =
      preview !== null &&
      preview.placeableCount > 0 &&
      preview.blockedCount > 0 &&
      preview.canAfford;
    const fill = valid
      ? 'rgba(34, 197, 94, 0.14)'
      : partial
        ? 'rgba(245, 158, 11, 0.16)'
        : 'rgba(239, 68, 68, 0.18)';
    const stroke = valid ? '#22c55e' : partial ? '#f59e0b' : '#ef4444';

    this.drawIsoBox(ctx, map, ox, oy, ox + bp.width - 1, oy + bp.height - 1, fill, stroke, false);

    this.tip.hidden = false;
    const costCents = preview ? preview.totalCostCents : estimateBlueprintCost(bp);
    const total = bp.paths.length + bp.scenery.length;
    const okCount = preview ? preview.placeableCount : total;
    const bad = preview !== null && (!preview.canAfford || preview.placeableCount === 0);
    this.tip.classList.toggle('area-tip-bad', bad);
    if (preview && !preview.canAfford) {
      this.tip.textContent = `Need ${formatMoney(costCents)} · Insufficient funds`;
    } else if (preview && preview.placeableCount === 0) {
      this.tip.textContent = `Blocked (${bp.width}×${bp.height})`;
    } else {
      const zTag =
        this.verticalOffset !== 0
          ? ` · Z${this.verticalOffset > 0 ? '+' : ''}${this.verticalOffset}`
          : '';
      this.tip.textContent = `${formatMoney(costCents)} · ${okCount}/${total} pieces${zTag} · Z/R rotate`;
    }
    positionTooltip(this.tip, this.pointer.x, this.pointer.y);
  }

  private drawIsoBox(
    ctx: CanvasRenderingContext2D,
    map: MapData,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    fill: string,
    stroke: string,
    dashed: boolean,
  ): void {
    const cam = this.deps.camera;
    const vp = this.deps.viewport;
    const cx = vp.width / 2;
    const cy = vp.height / 2;
    const clampX = (x: number) => Math.max(0, Math.min(map.width - 1, x));
    const clampY = (y: number) => Math.max(0, Math.min(map.height - 1, y));

    const groundAtCorner = (gx: number, gy: number): number => {
      const tx = clampX(gx);
      const ty = clampY(gy);
      return map.heights[ty * map.width + tx]! * Z_STEP;
    };

    const corners: ReadonlyArray<readonly [number, number]> = [
      [x0, y0],
      [x1 + 1, y0],
      [x1 + 1, y1 + 1],
      [x0, y1 + 1],
    ];

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < corners.length; i++) {
      const [gx, gy] = corners[i]!;
      project(
        gx * TILE_UNITS,
        gy * TILE_UNITS,
        groundAtCorner(gx, gy),
        map.width,
        map.height,
        cam.rotation,
        this.cornerOut,
      );
      const sx = cx + (this.cornerOut[0]! - cam.x) * cam.zoom;
      const sy = cy + (this.cornerOut[1]! - cam.y) * cam.zoom;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    if (dashed) ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
  }

  private prepareOverlay(): CanvasRenderingContext2D | null {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.deps.viewport.width * dpr));
    const h = Math.max(1, Math.round(this.deps.viewport.height * dpr));
    if (this.overlay.width !== w) this.overlay.width = w;
    if (this.overlay.height !== h) this.overlay.height = h;
    const ctx = this.overlay.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.deps.viewport.width, this.deps.viewport.height);
    return ctx;
  }

  private clearOverlay(): void {
    const ctx = this.overlay.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
  }

  private invalidatePreview(): void {
    this.requestedKey = '';
    this.preview = null;
    this.requestSeq++;
  }

  private tileAt(clientX: number, clientY: number): Tile | null {
    const map = this.deps.sim.map;
    if (!map) return null;
    const rect = this.deps.canvas.getBoundingClientRect();
    const tile = pickTile(clientX - rect.left, clientY - rect.top, map, this.deps.camera, {
      width: rect.width,
      height: rect.height,
    });
    return tile ? { x: tile[0], y: tile[1] } : null;
  }

  private emit(): void {
    const current = this.state();
    for (const listener of this.listeners) listener(current);
  }
}
