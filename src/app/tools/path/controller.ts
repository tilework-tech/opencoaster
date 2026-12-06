import type { Camera, Renderer } from '../../../render/renderer';
import type { MapMessage } from '../../../worker/protocol';
import type { SimClient } from '../../../worker/sim-client';
import type { PathPiecePreview } from '../../../sim/map/map-commands';
import { PathResult, QueueLink } from '../../../sim/map/paths';
import type { PathPlacement } from '../../../sim/map/paths';
import { PATH_COST_CENTS, PathFlag, SLOPE_DIR_SHIFT } from '../../../sim/map/tile-map';
import { PATH_RAILINGS, pathAppearance, pathSurfaceAppearance } from '../../../sim/map/styles';
import type { PathRailing, PathStyle } from '../../../sim/map/styles';
import { formatMoney } from '../../../ui/format';
import type { FootpathControls } from '../../../ui/ui-types';
import { pathRefusalText } from '../path-feedback';
import { PathGhost, pathPieceGhosts } from './ghost';
import type { GhostItem } from './ghost';
import type { PickedPathElement } from './pick';
import { exitLevel, pathRunTiles, pieceBase, pieceSlope, stepCursor } from './run';
import type { PieceSlope, Tile } from './run';
import { DIRECTION_LABELS, SLOPE_LABELS } from './state';
import type { PathMode, PathToolState } from './state';

export interface PathToolDeps {
  sim: SimClient;
  state: PathToolState;
  camera: Camera;
  /** Draws the accepted and refused pieces in the world, at their depth. */
  renderer: Renderer;
  canvas: HTMLCanvasElement;
  /** Element the preview overlay is added to; it must cover the viewport. */
  overlay: HTMLElement;
  setStatus(text: string): void;
}

/** A footpath element of the current map: its base level and the direction it rises toward (-1 flat). */
interface MapPath {
  base: number;
  rises: number;
  edges: number;
}

/** Slope-direction bits of a path element's flags, as `PathFlag.Sloped` and `SLOPE_DIR_SHIFT` lay them out. */
function pathRises(flags: number): number {
  return flags & PathFlag.Sloped ? (flags & PathFlag.SlopeDir) >> SLOPE_DIR_SHIFT : -1;
}

/** The footpath elements stacked in a tile, lowest first. */
function pathsAt(map: MapMessage, tile: Tile): MapPath[] {
  const found: MapPath[] = [];
  for (let e = 0; e < map.pathCount; e++) {
    if (map.pathElements[e * 6] !== tile.x || map.pathElements[e * 6 + 1] !== tile.y) continue;
    found.push({
      base: map.pathElements[e * 6 + 2]!,
      rises: pathRises(map.pathElements[e * 6 + 3]!),
      edges: map.pathElements[e * 6 + 3]! & PathFlag.Edges,
    });
  }
  return found.sort((a, b) => a.base - b.base);
}

function tileKey(tile: Tile): string {
  return `${tile.x},${tile.y}`;
}

/**
 * Footpath construction on the map. The hovered tile, a dragged run, or the piece cursor is
 * previewed by the simulation, and the ghost draws exactly the pieces it would build. Release or
 * Build sends the same placements as one `placePathRun` command, which the sim judges in the same
 * order, so the laid pieces match the ghost.
 */
export class PathTool implements FootpathControls {
  private readonly ghost: PathGhost;
  private anchor: Tile | null = null;
  private anchorPath: { tile: Tile; base: number; rises: number } | null = null;
  /** Locked height level for a line-mode drag started on an elevated bridge; null hugs ground. */
  private dragLevel: number | null = null;
  private run: Tile[] = [];
  private hovered: Tile | null = null;
  private hoveredLevel: number | null = null;
  private previewSeq = 0;
  private pointer = { clientX: 0, clientY: 0 };
  private target: { x: number; y: number; level: number } | null = null;
  /**
   * Piece-mode anchor path the player clicked to branch/extend from: changing direction arrows or
   * rotating swings the preview around this tile at its exact exit level until a piece is built.
   */
  private pivot: { tile: Tile; base: number; rises: number; edges: number } | null = null;
  /** Pieces built from the current cursor, newest last, for Demolish last. */
  private history: Array<{ tile: Tile; z: number; level: number | null }> = [];

  constructor(private readonly deps: PathToolDeps) {
    this.ghost = new PathGhost(deps.overlay);
  }

  /** Hides the outline and clears the piece art drawn in the world. */
  private hidePreview(): void {
    this.ghost.hide();
    this.deps.renderer.setGhosts([]);
    this.target = null;
  }

  /** The tile and height level the last accepted preview piece would be built at, if any. */
  get buildTarget(): Readonly<{ x: number; y: number; level: number }> | null {
    return this.target;
  }

  get state(): Readonly<PathToolState> {
    return this.deps.state;
  }

  /** The locked height level of an elevated line-mode drag in progress, or null on ground. */
  activeDragLevel(): number | null {
    return this.anchor ? this.dragLevel : null;
  }

  setMode(mode: PathMode): void {
    this.deps.state.mode = mode;
    this.pivot = null;
    this.hoverEnd();
    this.deps.setStatus(
      mode === 'line'
        ? 'Lay line: drag across ground, or drag out from an elevated bridge to extend it in mid-air.'
        : 'Piece by piece: click any path or bridge to extend, or click a tile for a cursor.',
    );
    this.refreshPiece();
  }

  setStyle(style: PathStyle): void {
    this.deps.state.style = style;
    this.deps.setStatus(`Surface: ${pathSurfaceAppearance(style, false).label}.`);
    this.refreshHover();
    this.refreshPiece();
  }

  setQueueStyle(style?: PathStyle): void {
    this.deps.state.queueStyle = style;
    this.deps.setStatus(`Surface: ${pathSurfaceAppearance(style ?? 0, true).label}.`);
    this.refreshHover();
    this.refreshPiece();
  }

  setRailing(railing: PathRailing): void {
    this.deps.state.railing = railing;
    this.deps.setStatus(`Railing: ${PATH_RAILINGS[railing]?.label ?? 'Default'}.`);
    this.refreshHover();
    this.refreshPiece();
  }

  setQueue(queue: boolean): void {
    this.deps.state.queue = queue;
    this.deps.setStatus(
      queue
        ? 'Queue line on: build it from a ride entrance out to a path. Guests only walk it once they have chosen that ride, and it joins other paths at its open end only.'
        : 'Queue line off.',
    );
    this.refreshHover();
    this.refreshPiece();
  }

  setDirection(dir: number): void {
    const nextDir = dir & 3;
    this.deps.state.dir = nextDir;
    if (this.deps.state.mode === 'piece' && this.pivot) {
      const level = exitLevel(this.pivot.base, this.pivot.rises, nextDir);
      if (level !== null) {
        this.deps.state.cursor = stepCursor(this.pivot.tile, nextDir);
        this.deps.state.cursorLevel = level;
      }
    }
    this.deps.setStatus(`Facing ${DIRECTION_LABELS[nextDir]}.`);
    this.refreshPiece();
  }

  /** Rotates the piece-mode direction clockwise (bound to R/Z), swinging around any anchored pivot. */
  rotateDirection(): boolean {
    const { state } = this.deps;
    if (state.mode !== 'piece' || !state.cursor) return false;
    let nextDir = (state.dir + 1) & 3;
    if (this.pivot) {
      let openDir: number | null = null;
      let fallbackDir: number | null = null;
      for (let step = 1; step <= 4; step++) {
        const candidate = (state.dir + step) & 3;
        const level = exitLevel(this.pivot.base, this.pivot.rises, candidate);
        if (level === null) continue;
        if (fallbackDir === null) fallbackDir = candidate;
        const connected = (this.pivot.edges & (1 << candidate)) !== 0;
        if (!connected && !this.isPaved(stepCursor(this.pivot.tile, candidate), level)) {
          openDir = candidate;
          break;
        }
      }
      nextDir = openDir ?? fallbackDir ?? nextDir;
    }
    this.setDirection(nextDir);
    return true;
  }

  setSlope(slope: PieceSlope): void {
    this.deps.state.slope = slope;
    this.deps.setStatus(`Slope: ${SLOPE_LABELS[slope]}.`);
    this.refreshPiece();
  }

  announce(text: string): void {
    this.deps.setStatus(text);
  }

  /** Hides the preview and drops any drag in progress; called when the window closes. */
  leave(): void {
    this.dragCancel();
    this.pivot = null;
    this.hovered = null;
    this.hoveredLevel = null;
    this.hidePreview();
  }

  /** Remembers where the pointer is so the ghost label can follow it. */
  pointAt(clientX: number, clientY: number): void {
    this.pointer = { clientX, clientY };
  }

  /** Mouse hover in line mode previews the single piece under the pointer; null clears it. */
  hover(tile: Tile | null, level: number | null = null): void {
    const { state } = this.deps;
    if (!tile || state.mode !== 'line' || this.anchor) {
      this.hoverEnd();
      return;
    }
    if (this.hovered && tileKey(this.hovered) === tileKey(tile) && this.hoveredLevel === level)
      return;
    this.hovered = tile;
    this.hoveredLevel = level;
    this.show([tile], -1, level ?? undefined, level);
  }

  hoverEnd(): void {
    if (this.hovered === null) return;
    this.hovered = null;
    this.hoveredLevel = null;
    if (!this.anchor) this.hidePreview();
  }

  /** A drag in line mode starts on `tile`. Returns false in piece mode, where a drag pans instead. */
  dragStart(tile: Tile, pickedPath?: PickedPathElement | null): boolean {
    if (this.deps.state.mode !== 'line') return false;
    this.hoverEnd();
    this.anchor = tile;
    this.run = [tile];
    const startPath = this.resolvePathAt(tile, pickedPath);
    const ground = this.deps.sim.map ? this.groundLevel(tile) : 0;
    if (startPath && startPath.rises < 0 && startPath.base > ground) {
      this.dragLevel = startPath.base;
      this.anchorPath = { tile, base: startPath.base, rises: -1 };
    } else if (startPath && startPath.rises >= 0 && startPath.base + 1 > ground) {
      this.dragLevel = startPath.base + 1;
      this.anchorPath = { tile, base: startPath.base, rises: startPath.rises };
    } else {
      this.dragLevel = null;
      this.anchorPath = null;
    }
    if (this.dragLevel !== null) {
      this.deps.setStatus(
        `Extending elevated bridge at level ${this.dragLevel}: drag across open air and release to build.`,
      );
    }
    this.show(this.run, -1, this.dragLevel ?? undefined, this.dragLevel);
    return true;
  }

  /** The drag's end point moved to `tile`; the previewed run follows it. */
  dragMove(tile: Tile): void {
    if (!this.anchor) return;
    const next = pathRunTiles(this.anchor, tile);
    const end = next[next.length - 1]!;
    const current = this.run[this.run.length - 1]!;
    if (end.x === current.x && end.y === current.y) return;
    this.run = next;
    if (this.anchorPath && this.anchorPath.rises >= 0 && next.length >= 2) {
      const dx = next[1]!.x - this.anchor.x;
      const dy = next[1]!.y - this.anchor.y;
      const dir = dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3;
      const exit = exitLevel(this.anchorPath.base, this.anchorPath.rises, dir);
      if (exit !== null) {
        this.dragLevel = exit > this.groundLevel(this.anchor) ? exit : null;
      }
    }
    this.show(this.run, -1, this.dragLevel ?? undefined, this.dragLevel);
  }

  /** Lays the dragged run: exactly the pieces the ghost showed. */
  async dragEnd(): Promise<void> {
    if (!this.anchor) return;
    const run = this.run;
    const level = this.dragLevel;
    this.anchor = null;
    this.anchorPath = null;
    this.dragLevel = null;
    this.run = [];
    await this.lay(run, -1, level ?? undefined, level);
  }

  dragCancel(): void {
    this.anchor = null;
    this.anchorPath = null;
    this.dragLevel = null;
    this.run = [];
    this.previewSeq++;
    if (this.hovered === null) this.hidePreview();
  }

  /** A single tap in line mode lays one piece, judged and reported the same way as a run. */
  tap(tile: Tile, pickedPath?: PickedPathElement | null): void {
    if (this.deps.state.mode === 'piece') {
      if (this.lockOntoPathEnd(tile, pickedPath)) return;
      this.pivot = null;
      this.deps.state.cursor = tile;
      this.deps.state.cursorLevel = this.levelOfTap(tile, pickedPath);
      this.history = [];
      this.refreshPiece();
      this.deps.setStatus(`Cursor at ${tile.x}, ${tile.y}.`);
      return;
    }
    const level = pickedPath && pickedPath.elevated ? pickedPath.base : null;
    void this.lay([tile], -1, level ?? undefined, level);
  }

  /**
   * Piece mode: builds the piece the controls describe at the cursor, then moves the cursor to the
   * next tile at the height the piece ends. At a tile that already holds a footpath at the cursor's
   * level, Build instead continues from that path's end.
   */
  async build(): Promise<void> {
    const { state } = this.deps;
    const cursor = state.cursor;
    if (!cursor) {
      this.deps.setStatus('Click a tile to set the cursor first.');
      return;
    }
    const existing = this.existingAtCursor(cursor);
    if (existing) {
      this.continueFrom(cursor, existing);
      return;
    }
    const placement = this.pieceAt(cursor);
    const [piece] = await this.deps.sim.previewPaths([placement]);
    if (!piece) {
      this.deps.setStatus('The footpath preview did not arrive. Try again.');
      return;
    }
    if (piece.result !== PathResult.Ok) {
      this.deps.setStatus(`${cursor.x}, ${cursor.y}: ${pathRefusalText(piece.result)}`);
      return;
    }
    this.deps.sim.command({ type: 'placePathRun', placements: [placement] });
    this.pivot = null;
    this.history.push({ tile: cursor, z: piece.z, level: state.cursorLevel });
    const next = stepCursor(cursor, state.dir);
    state.cursor = next;
    state.cursorLevel = exitLevel(piece.z, piece.dir, state.dir);
    this.deps.setStatus(
      `Built at ${cursor.x}, ${cursor.y}. Cursor moved to ${next.x}, ${next.y}` +
        (state.cursorLevel === null
          ? ' (this piece rises sideways, so the next one starts on the ground).'
          : ` at level ${state.cursorLevel}.`),
    );
    this.refreshPiece();
  }

  /** Piece mode: removes the footpath at the cursor (or the pivoted elevated tile), refunding its cost. */
  remove(): void {
    const { state, sim } = this.deps;
    const cursor = state.cursor;
    if (!cursor) {
      this.deps.setStatus('Click a tile to set the cursor first.');
      return;
    }
    const existing = this.existingAtCursor(cursor);
    if (existing) {
      sim.command({ type: 'removePath', x: cursor.x, y: cursor.y, z: existing.base });
      this.deps.setStatus(`Removed the footpath at ${cursor.x}, ${cursor.y}.`);
      return;
    }
    if (this.pivot) {
      const target = this.pivot;
      this.pivot = null;
      sim.command({ type: 'removePath', x: target.tile.x, y: target.tile.y, z: target.base });
      state.cursor = target.tile;
      state.cursorLevel = target.base;
      this.deps.setStatus(`Removed the footpath at ${target.tile.x}, ${target.tile.y}.`);
      this.refreshPiece();
      return;
    }
    this.deps.setStatus(`No footpath at ${cursor.x}, ${cursor.y}.`);
  }

  /** Piece mode: takes back the piece built last and puts the cursor where it stood. */
  demolishLast(): void {
    const { state, sim } = this.deps;
    const last = this.history.pop();
    if (!last) {
      this.deps.setStatus('No piece built from this cursor to take back.');
      return;
    }
    sim.command({ type: 'removePath', x: last.tile.x, y: last.tile.y, z: last.z });
    state.cursor = last.tile;
    state.cursorLevel = last.level;
    this.deps.setStatus(`Took back the piece at ${last.tile.x}, ${last.tile.y}.`);
    this.refreshPiece();
  }

  /** Redraws the piece-mode preview after the window changes direction, slope, surface or cursor. */
  refreshPiece(): void {
    const { state } = this.deps;
    const cursor = state.cursor;
    if (state.mode !== 'piece' || !cursor) {
      if (this.anchor === null && this.hovered === null) this.hidePreview();
      return;
    }
    this.show(
      [cursor],
      pieceSlope(state.dir, state.slope),
      pieceBase(state.cursorLevel, state.slope),
      state.cursorLevel,
    );
  }

  dispose(): void {
    this.deps.renderer.setGhosts([]);
    this.ghost.dispose();
  }

  /** Re-previews the hovered tile after the surface or queue changes. */
  private refreshHover(): void {
    const tile = this.hovered;
    const level = this.hoveredLevel;
    if (tile === null) return;
    this.hovered = null;
    this.hoveredLevel = null;
    this.hover(tile, level);
  }

  /**
   * Previews `tiles` with the given slope argument and draws the result. Tiles that already hold a
   * footpath are shown as paved and left out of the preview. Only the newest request may draw.
   */
  private show(tiles: Tile[], slope: number, z?: number, entry: number | null = null): void {
    const seq = ++this.previewSeq;
    this.draw(tiles, null, entry);
    const unpaved = tiles.filter((tile) => !this.isPaved(tile, entry));
    if (unpaved.length === 0) return;
    const placements = unpaved.map((tile) => this.placement(tile, slope, z));
    void this.deps.sim.previewPaths(placements).then((pieces) => {
      if (seq !== this.previewSeq) return;
      this.draw(tiles, pieces, entry);
    });
  }

  /** Draws `tiles`; `pieces` answers the unpaved ones in order, or null while still waiting. */
  private draw(tiles: Tile[], pieces: PathPiecePreview[] | null, entry: number | null): void {
    const map = this.deps.sim.map;
    if (!map) return;
    let answer = 0;
    const items: GhostItem[] = tiles.map((tile) => {
      if (this.isPaved(tile, entry)) return { tile, tone: 'paved' };
      const piece = pieces?.[answer++];
      if (!piece) return { tile, tone: 'pending' };
      return { tile, tone: piece.result === PathResult.Ok ? 'ok' : 'refused', piece };
    });
    const rect = this.deps.canvas.getBoundingClientRect();
    this.ghost.show(
      items,
      map,
      this.deps.camera,
      rect,
      this.pointer,
      this.labelFor(items),
      this.deps.state.mode === 'piece' && items.length === 1 ? this.deps.state.dir : undefined,
    );
    const { style, queue, queueStyle, railing } = this.deps.state;
    this.deps.renderer.setGhosts(
      pathPieceGhosts(
        items,
        map,
        pathAppearance(queue ? (queueStyle ?? style) : style, railing),
        queue,
      ),
    );
    const last = items[items.length - 1];
    this.target =
      last?.tone === 'ok' && last.piece
        ? { x: last.tile.x, y: last.tile.y, level: last.piece.z }
        : null;
  }

  /** The label at the cursor: the reason the last tile is refused, or the cost of the buildable ones. */
  private labelFor(items: GhostItem[]): { text: string; tone: 'ok' | 'refused' } | null {
    const last = items[items.length - 1]!;
    if (last.tone === 'pending') return null;
    if (last.tone === 'paved') {
      const elevatedLevel = this.anchor ? this.dragLevel : this.hoveredLevel;
      if (
        elevatedLevel !== null &&
        this.deps.sim.map &&
        elevatedLevel > this.groundLevel(last.tile)
      ) {
        return {
          text: `Elevated bridge (level ${elevatedLevel}) · Drag out to extend`,
          tone: 'ok',
        };
      }
      return { text: 'A footpath is already here.', tone: 'refused' };
    }
    if (last.tone === 'refused')
      return { text: pathRefusalText(last.piece!.result), tone: 'refused' };
    const buildable = items.filter((item) => item.tone === 'ok').length;
    const levelTag = this.anchor && this.dragLevel !== null ? ` · level ${this.dragLevel}` : '';
    const cost = `${buildable} tile${buildable === 1 ? '' : 's'} · ${formatMoney(buildable * PATH_COST_CENTS)}${levelTag}`;
    const queued = items.filter((item) => item.tone === 'ok' && item.piece?.queue);
    if (queued.length === 0) return { text: cost, tone: 'ok' };
    const link = queued.reduce((bits, item) => bits | item.piece!.link, 0);
    const entrance =
      link & QueueLink.Entrance ? 'links to a ride entrance' : 'no ride entrance yet';
    const openEnd = link & QueueLink.OpenEnd ? 'open end joins the path' : 'open end not on a path';
    return { text: `${cost} · ${entrance} · ${openEnd}`, tone: 'ok' };
  }

  /**
   * Lays the unpaved tiles of `tiles` as one batch. The sim judges them in order, exactly as the
   * ghost did, and skips the ones it cannot place; the status reports what was laid.
   */
  private async lay(
    tiles: Tile[],
    slope: number,
    z?: number,
    entry: number | null = null,
  ): Promise<void> {
    this.previewSeq++;
    const unpaved = tiles.filter((tile) => !this.isPaved(tile, entry));
    this.hidePreview();
    if (unpaved.length === 0) {
      const elevated = entry !== null && this.deps.sim.map && entry > this.groundLevel(tiles[0]!);
      this.deps.setStatus(
        elevated
          ? `Elevated footpath at ${tiles[0]!.x}, ${tiles[0]!.y} (level ${entry}). Drag out to extend the bridge, or switch to Piece by piece.`
          : tiles.length === 1
            ? `A footpath is already at ${tiles[0]!.x}, ${tiles[0]!.y}.`
            : 'This run is already a footpath.',
      );
      return;
    }
    const placements = unpaved.map((tile) => this.placement(tile, slope, z));
    const pieces = await this.deps.sim.previewPaths(placements);
    if (pieces.length !== placements.length) {
      this.deps.setStatus('The footpath preview did not arrive. Try again.');
      return;
    }
    const laid = pieces.filter((piece) => piece.result === PathResult.Ok).length;
    const refused = pieces.find((piece) => piece.result !== PathResult.Ok);
    if (laid > 0) this.deps.sim.command({ type: 'placePathRun', placements });
    if (laid === 0) {
      this.deps.setStatus(`No footpath laid: ${pathRefusalText(refused!.result)}`);
      return;
    }
    const skipped = placements.length - laid;
    const count = `${laid} footpath tile${laid === 1 ? '' : 's'}`;
    if (placements.length === 1) {
      const { x, y } = placements[0]!;
      this.deps.setStatus(`Laid footpath at ${x}, ${y} for ${formatMoney(PATH_COST_CENTS)}.`);
      return;
    }
    this.deps.setStatus(
      skipped === 0
        ? `Laid ${count} for ${formatMoney(laid * PATH_COST_CENTS)}.`
        : `Laid ${count}; ${skipped} skipped: ${pathRefusalText(refused!.result)}`,
    );
  }

  private placement(tile: Tile, slope: number, z?: number): PathPlacement {
    const { state } = this.deps;
    return {
      x: tile.x,
      y: tile.y,
      slope,
      style: state.queue ? (state.queueStyle ?? state.style) : state.style,
      railing: state.railing,
      queue: state.queue,
      ...(z === undefined ? {} : { z }),
    };
  }

  /** The piece the piece-mode controls describe at `tile`, entered at the cursor level. */
  private pieceAt(tile: Tile): PathPlacement {
    const { state } = this.deps;
    return this.placement(
      tile,
      pieceSlope(state.dir, state.slope),
      pieceBase(state.cursorLevel, state.slope),
    );
  }

  /** Height level of the ground of `tile`. */
  private groundLevel(tile: Tile): number {
    const map = this.deps.sim.map!;
    return map.heights[tile.y * map.width + tile.x]!;
  }

  /** The footpath already at `tile` on the level a piece entered at `entry` would use, if any. */
  private existingPath(tile: Tile, entry: number | null): MapPath | null {
    const map = this.deps.sim.map;
    if (!map) return null;
    const level = entry ?? this.groundLevel(tile);
    return pathsAt(map, tile).find((path) => path.base === level) ?? null;
  }

  private existingAtCursor(cursor: Tile): MapPath | null {
    return this.existingPath(cursor, this.deps.state.cursorLevel);
  }

  private isPaved(tile: Tile, entry: number | null = null): boolean {
    return this.existingPath(tile, entry) !== null;
  }

  /** Resolves the specific path element at `tile`, preferring an explicit elevated pick or highest bridge. */
  private resolvePathAt(tile: Tile, pickedPath?: PickedPathElement | null): MapPath | null {
    if (pickedPath && pickedPath.x === tile.x && pickedPath.y === tile.y) {
      return { base: pickedPath.base, rises: pickedPath.rises, edges: pickedPath.edges };
    }
    const map = this.deps.sim.map;
    if (!map) return null;
    const paths = pathsAt(map, tile);
    if (paths.length === 0) return null;
    const ground = this.groundLevel(tile);
    const highest = paths[paths.length - 1]!;
    if (highest.base > ground) return highest;
    return paths.length === 1 ? paths[0]! : null;
  }

  /**
   * A tap that lands on a picked elevated path or a tile whose paths float above the ground sets
   * the cursor at that elevated height; elsewhere the cursor starts on the ground.
   */
  private levelOfTap(tile: Tile, pickedPath?: PickedPathElement | null): number | null {
    const map = this.deps.sim.map;
    if (!map) return null;
    if (pickedPath && pickedPath.x === tile.x && pickedPath.y === tile.y && pickedPath.elevated) {
      return pickedPath.base;
    }
    const paths = pathsAt(map, tile);
    if (paths.length === 0 || paths.some((path) => path.base === this.groundLevel(tile)))
      return null;
    return paths[paths.length - 1]!.base;
  }

  /**
   * Locks piece mode onto a path end (ground or elevated, even when another path passes below)
   * OR onto ANY elevated bridge tile (0-edge isolated, 1-edge end, or 2+ edge corner/middle) so
   * the preview immediately aims onto an adjacent open-air tile at that exact bridge height.
   */
  private lockOntoPathEnd(tile: Tile, pickedPath?: PickedPathElement | null): boolean {
    const map = this.deps.sim.map;
    if (!map) return false;
    const path = this.resolvePathAt(tile, pickedPath);
    if (!path) return false;
    const ground = this.groundLevel(tile);
    const elevated = path.base > ground;
    const edges = path.edges;
    const isSingleEnd = edges !== 0 && (edges & (edges - 1)) === 0;
    const { state } = this.deps;

    if (isSingleEnd) {
      let connected = 0;
      while ((edges & (1 << connected)) === 0) connected++;
      const direction = (connected + 2) & 3;
      const level = exitLevel(path.base, path.rises, direction);
      if (level !== null) {
        const next = stepCursor(tile, direction);
        state.dir = direction;
        state.cursor = next;
        state.cursorLevel = level;
        this.pivot = { tile, base: path.base, rises: path.rises, edges: path.edges };
        this.history = [];
        this.refreshPiece();
        this.deps.setStatus(
          `Locked onto path end at ${tile.x}, ${tile.y}: next piece at ${next.x}, ${next.y}, level ${level}.`,
        );
        return true;
      }
    }

    if (!elevated) return false;

    const candidates = [0, 1, 2, 3].map((offset) => (state.dir + offset) & 3);
    const chooseDir = (): number | null => {
      for (const d of candidates) {
        if ((edges & (1 << d)) !== 0) continue;
        const level = exitLevel(path.base, path.rises, d);
        if (level === null) continue;
        if (!this.isPaved(stepCursor(tile, d), level)) return d;
      }
      for (const d of candidates) {
        if ((edges & (1 << d)) !== 0) continue;
        if (exitLevel(path.base, path.rises, d) !== null) return d;
      }
      for (const d of candidates) {
        if (exitLevel(path.base, path.rises, d) !== null) return d;
      }
      return null;
    };
    const direction = chooseDir();
    if (direction === null) return false;
    const level = exitLevel(path.base, path.rises, direction)!;
    const next = stepCursor(tile, direction);
    state.dir = direction;
    state.cursor = next;
    state.cursorLevel = level;
    this.pivot = { tile, base: path.base, rises: path.rises, edges: path.edges };
    this.history = [];
    this.refreshPiece();
    this.deps.setStatus(
      `Locked onto elevated path at ${tile.x}, ${tile.y} (level ${level}): next piece at ${next.x}, ${next.y}. Use arrows or R/Z to rotate.`,
    );
    return true;
  }

  /** Build on a tile that is already a footpath: the cursor moves on from that path's far edge. */
  private continueFrom(cursor: Tile, path: MapPath): void {
    const { state } = this.deps;
    const level = exitLevel(path.base, path.rises, state.dir);
    if (level === null) {
      this.deps.setStatus(
        `The footpath at ${cursor.x}, ${cursor.y} rises sideways, so it cannot continue ${DIRECTION_LABELS[state.dir]}.`,
      );
      return;
    }
    const next = stepCursor(cursor, state.dir);
    state.cursor = next;
    state.cursorLevel = level;
    this.deps.setStatus(
      `Continuing from ${cursor.x}, ${cursor.y}: cursor at ${next.x}, ${next.y}, level ${level}.`,
    );
    this.refreshPiece();
  }
}
