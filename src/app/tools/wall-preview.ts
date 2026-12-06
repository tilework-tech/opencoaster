import { renderedScenery } from '../../render/barrier-art';
import { sceneryBox } from '../../render/ground-anchor';
import type { Rotation } from '../../render/projection';
import type { MapData, SpriteGhost } from '../../render/renderer';
import { placedSceneryKey, sceneryDrawZ, scenerySpriteSlope } from '../../render/world-art';
import { Z_STEP } from '../../sim/core/constants';
import {
  sceneryFollowsTerrain,
  sceneryTileSupportLevel,
  SCENERY_BY_ID,
} from '../../sim/map/scenery';
import { DIR_DX, DIR_DY, OWNED, RIGHTS_OWNED } from '../../sim/map/tile-map';
import { BarrierId, newBarrierData, withGateState } from '../../sim/zoo/barriers';
import type { WallPlacement, WallPreview } from '../../sim/map/wall-preview';
import type { SimClient } from '../../worker/sim-client';

export function wallGhosts(
  map: MapData,
  previews: readonly WallPreview[],
  view: Rotation,
): SpriteGhost[] {
  const ghosts: SpriteGhost[] = [];
  for (const { x, y, edge, base, item, valid } of previews) {
    const definition = renderedScenery(item);
    if (!definition) continue;
    const tile = y * map.width + x;
    const ground = map.heights[tile];
    const slope = map.slope[tile];
    const spriteSlope = scenerySpriteSlope(definition, ground, slope, base);
    ghosts.push({
      x,
      y,
      level: sceneryDrawZ(definition, ground, slope, base, view) / Z_STEP,
      ...sceneryBox(definition),
      sprite: placedSceneryKey(definition, x, y, edge, spriteSlope, view),
      kind: 'scenery',
      ...(!sceneryFollowsTerrain(definition) && {
        foundation: { item: definition.id, facing: edge },
      }),
      edgeWall: true,
      tone: valid ? 'ok' : 'refused',
    });
  }
  return ghosts;
}

function wallKey(x: number, y: number, edge: number): string {
  return `${x}:${y}:${edge}`;
}

/** Projects the current span immediately. The worker supplies the complete placement checks. */
function draftWalls(map: MapData, placements: readonly WallPlacement[]): WallPreview[] {
  const existing = new Map<string, Omit<WallPreview, 'valid'>>();
  if (map.sceneryElements && placements.some((piece) => piece.type === 'setGate')) {
    const rows = map.sceneryElements;
    for (let row = 0; row < (map.sceneryCount ?? 0) * 5; row += 5) {
      const item = rows[row + 4];
      if (item >= 0) continue;
      const x = rows[row];
      const y = rows[row + 1];
      const edge = rows[row + 3] & 3;
      const key = wallKey(x, y, edge);
      if (!existing.has(key)) existing.set(key, { x, y, edge, base: rows[row + 2], item });
    }
  }

  return placements.map((piece) => {
    const { x, y } = piece;
    const tile = y * map.width + x;
    const base = map.heights[tile];
    let wall: Omit<WallPreview, 'valid'>;
    let canApply = true;
    if (piece.type === 'placeScenery') {
      const item = SCENERY_BY_ID[piece.item];
      if (!item) return { x, y, edge: piece.rotation, base, item: piece.item, valid: false };
      wall = {
        x,
        y,
        edge: piece.rotation,
        base: piece.z ?? sceneryTileSupportLevel(item, base, map.slope[tile], piece.rotation),
        item: piece.item,
      };
    } else if (piece.type === 'placeBarrier') {
      wall = {
        x,
        y,
        edge: piece.edge,
        base,
        item: -1 - newBarrierData(piece.barrierId, false, false),
      };
    } else {
      const edge = piece.edge;
      const barrier =
        existing.get(wallKey(x, y, edge)) ??
        existing.get(wallKey(x + DIR_DX[edge], y + DIR_DY[edge], edge ^ 2));
      canApply = !!barrier || !piece.open;
      wall = barrier
        ? { ...barrier, item: -1 - withGateState(-1 - barrier.item, piece.gate, piece.open) }
        : {
            x,
            y,
            edge,
            base,
            item: -1 - newBarrierData(piece.barrierId ?? BarrierId.Wood, piece.gate, piece.open),
          };
    }
    const ownership = map.ownership?.[wall.y * map.width + wall.x];
    return {
      ...wall,
      valid: canApply && (ownership === undefined || (ownership & (OWNED | RIGHTS_OWNED)) !== 0),
    };
  });
}

/** Keeps at most one validation request in flight as the cursor moves across the park. */
export class WallRunPreview {
  private request: WallPlacement[] | null = null;
  private map: MapData | null = null;
  private result: readonly WallPreview[] = [];
  private pending = false;
  private requestedAt = -Infinity;

  constructor(private readonly sim: SimClient) {}

  update(placements: WallPlacement[] | null, map: MapData | null, view: Rotation, now: number) {
    if (placements !== this.request || map !== this.map) {
      this.map = map;
      this.request = placements;
      this.result = placements && map ? draftWalls(map, placements) : [];
      this.requestedAt = -Infinity;
    }
    if (!placements || !map) return [];
    if (!this.pending && now - this.requestedAt >= 500) {
      this.pending = true;
      this.requestedAt = now;
      void this.sim.previewWalls(placements).then((result) => {
        this.pending = false;
        if (this.request === placements && this.map === map && result.length > 0)
          this.result = result;
      });
    }
    return wallGhosts(map, this.result, view);
  }
}
