import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import {
  PATH_ADDITION_FLAGS,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_QUEUE_TV,
  PathFlag,
} from '../../sim/map/tile-map';
import type { ToolMode } from '../../ui/game-ui';
import type { MapData, SpriteGhost } from '../../render/renderer';
import {
  pathAdditionBox,
  pathAdditionPlacements,
  pathAdditionGroundZ,
  pathAdditionView,
} from '../../render/ground-anchor';
import { pathAdditionSpriteName } from '../../render/world-art';
import { exhibitsServedFrom, type AmenityExhibit } from '../../sim/zoo/path-amenities';

const ADDITION_PAYLOADS: Partial<Record<ToolMode, number>> = {
  'queue-tv': PATH_QUEUE_TV,
  'donation-box': PATH_DONATION_BOX,
  'info-sign': PATH_INFO_SIGN,
};

const ADDITION_FLAGS: Partial<Record<ToolMode, number>> = {
  bench: PathFlag.Bench,
  bin: PathFlag.Bin,
  lamp: PathFlag.Lamp,
  shelter: PathFlag.Shelter,
};

export function pathAdditionPreviewGhosts(
  map: MapData,
  x: number,
  y: number,
  tool: ToolMode,
  rotation: number,
): SpriteGhost[] {
  const additionFlag = ADDITION_FLAGS[tool];
  const paths = map.pathElements;
  const data = ADDITION_PAYLOADS[tool] ?? 0;
  if ((!additionFlag && !data) || !paths) return [];
  const count = Math.min(map.pathCount ?? 0, paths.length / 6);
  for (let i = 0; i < count; i++) {
    const offset = i * 6;
    if (paths[offset] !== x || paths[offset + 1] !== y) continue;
    if (data & (PATH_DONATION_BOX | PATH_INFO_SIGN) && paths[offset + 3]! & PathFlag.Queue)
      return [];
    const flags = (paths[offset + 3]! & ~PATH_ADDITION_FLAGS) | (additionFlag ?? 0);
    const baseHeight = paths[offset + 2]!;
    if (additionFlag === PathFlag.Shelter) {
      const box = pathAdditionBox(additionFlag);
      return [
        {
          x,
          y,
          level: pathAdditionGroundZ(baseHeight, flags) / Z_STEP,
          sprite: pathAdditionSpriteName(additionFlag, rotation, 0),
          kind: 'path-addition' as const,
          tone: 'ok' as const,
          width: box.width,
          height: box.height,
        },
      ];
    }
    return pathAdditionPlacements(flags, baseHeight, data).map((placement) => ({
      x: x + placement.x / TILE_UNITS,
      y: y + placement.y / TILE_UNITS,
      tileX: x,
      tileY: y,
      level: placement.groundZ / Z_STEP,
      sprite: pathAdditionSpriteName(flags, pathAdditionView(placement.edge, rotation), data),
      kind: 'path-addition' as const,
      tone: 'ok' as const,
    }));
  }
  return [];
}

export interface AmenityHoverLabel {
  text: string;
  /** False when the amenity would serve no exhibit there; the tip is shown as a warning. */
  serves: boolean;
}

/**
 * Hover text for the Donation Box and Info Sign tools: the exhibits an amenity on footpath tile
 * `(x, y)` would serve, or why it would serve none. Null for other tools or a tile without a path.
 */
export function zooAmenityHoverLabel(
  map: MapData,
  exhibits: readonly AmenityExhibit[],
  x: number,
  y: number,
  tool: ToolMode,
): AmenityHoverLabel | null {
  if (tool !== 'donation-box' && tool !== 'info-sign') return null;
  const paths = map.pathElements;
  if (!paths) return null;
  const count = Math.min(map.pathCount ?? 0, paths.length / 6);
  // The tool targets the lowest path on the tile, as setPathAddition does.
  let flags = -1;
  let base = Infinity;
  for (let i = 0; i < count; i++) {
    const offset = i * 6;
    if (paths[offset] !== x || paths[offset + 1] !== y || paths[offset + 2]! >= base) continue;
    base = paths[offset + 2]!;
    flags = paths[offset + 3]!;
  }
  if (flags < 0) return null;
  if (flags & PathFlag.Queue)
    return { text: 'Needs an ordinary footpath, not a queue', serves: false };
  const served = exhibitsServedFrom(
    map.width,
    map.height,
    y * map.width + x,
    (dir) => (flags & (1 << dir)) !== 0,
    exhibits,
    tool === 'donation-box',
  );
  if (served.length === 0) return { text: 'Not next to an exhibit viewing area', serves: false };
  const names = served.map((exhibit) => exhibit.name).join(', ');
  const verb = tool === 'donation-box' ? 'Collects donations for' : 'Informs visitors of';
  return { text: `${verb} ${names}`, serves: true };
}
