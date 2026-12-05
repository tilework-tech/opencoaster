import {
  SCENERY_BY_ID,
  sceneryFollowsTerrain,
  sceneryFootprint,
  sceneryTileSupportLevel,
} from '../sim/map/scenery';
import type { SceneryItem } from '../sim/map/scenery';
import type { Rotation } from './projection';
import type { MapData } from './renderer';
import { terrainEdgeFacesViewer, terrainLocalHeight, terrainTileCorners } from './terrain-geometry';
import type { TerrainCorner } from './terrain-geometry';

export interface FoundationSource {
  /** A missing item denotes a stall or facility. */
  item?: SceneryItem;
  facing: number;
}

export interface FoundationFace {
  kind: 'cap' | 'side';
  points: [TerrainCorner, TerrainCorner, TerrainCorner, TerrainCorner];
  /** Packed RGB masonry colour. */
  colour: number;
}

type FoundationMap = Pick<
  MapData,
  | 'width'
  | 'height'
  | 'heights'
  | 'slope'
  | 'waterLevel'
  | 'pathElements'
  | 'pathCount'
  | 'sceneryElements'
  | 'sceneryCount'
>;

const STONE_CAP = 0xa69e88;
const WALL_CAP = [0x87816e, 0x706d63];
const STONE_BODY = [
  [0x746e5b, 0x7b7563],
  [0x59594f, 0x616156],
];
const MORTAR = [0x625e51, 0x4d4e46];
const CAPSTONE_THICKNESS = 0.14;
const COURSE_HEIGHT = 0.43;
const JOINT = 0.035;
const NO_FOUNDATION: readonly FoundationFace[] = [];

/** Leave the lower floor open under modular roof/wall pieces installed over existing construction. */
function clearanceBelow(map: FoundationMap, x: number, y: number, base: number): boolean {
  const { pathElements, pathCount, sceneryElements, sceneryCount } = map;
  for (let i = 0; pathElements && i < (pathCount ?? 0) * 6; i += 6)
    if (pathElements[i] === x && pathElements[i + 1] === y && pathElements[i + 2] < base)
      return true;
  for (let i = 0; sceneryElements && i < (sceneryCount ?? 0) * 5; i += 5)
    if (sceneryElements[i] === x && sceneryElements[i + 1] === y && sceneryElements[i + 2] < base)
      return true;
  return false;
}

/** Adds a capstone and staggered stone courses to one straight segment of a plinth. */
function masonrySide(
  faces: FoundationFace[],
  a: TerrainCorner,
  b: TerrainCorner,
  groundA: number,
  groundB: number,
  side: number,
): void {
  const base = a.height;
  const low = Math.min(groundA, groundB);
  if (low >= base) return;
  const point = (t: number, z: number): TerrainCorner => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    height: Math.min(base, Math.max(z, groundA + (groundB - groundA) * t)),
  });
  const band = (left: number, right: number, top: number, bottom: number, colour: number) => {
    const start = Math.min(left, right);
    const finish = Math.max(left, right);
    const stops = [start, finish];
    for (const height of [top, bottom]) {
      const t = (height - groundA) / (groundB - groundA);
      if (t > start && t < finish) stops.push(t);
    }
    stops.sort((u, v) => u - v);
    for (let i = 1; i < stops.length; i++) {
      const p = point(stops[i - 1], top);
      const q = point(stops[i], top);
      const r = point(stops[i], bottom);
      const s = point(stops[i - 1], bottom);
      if (p.height !== s.height || q.height !== r.height)
        faces.push({ kind: 'side', points: [p, q, r, s], colour });
    }
  };
  band(0, 1, base, base - CAPSTONE_THICKNESS, WALL_CAP[side]);
  // Use world offsets so courses join across a long face and remain fixed as the camera turns.
  const alongA = a.x === b.x ? a.y : a.x;
  const alongB = a.x === b.x ? b.y : b.x;
  const min = Math.min(alongA, alongB);
  const max = Math.max(alongA, alongB);
  for (let top = base - CAPSTONE_THICKNESS, row = 0; top > low; top -= COURSE_HEIGHT, row++) {
    band(0, 1, top, top - JOINT, MORTAR[side]);
    const offset = (row % 2) / 4;
    for (let block = Math.floor((min - offset) * 2); block / 2 + offset < max; block++) {
      const from = Math.max(min, block / 2 + offset);
      const to = Math.min(max, (block + 1) / 2 + offset - JOINT);
      const fraction = (v: number) => (v - alongA) / (alongB - alongA);
      if (from < to)
        band(
          fraction(from),
          fraction(to),
          top - JOINT,
          top - COURSE_HEIGHT,
          STONE_BODY[side][block & 1],
        );
      // The tiny vertical joint shares the plane of its course.
      const end = Math.min(max, (block + 1) / 2 + offset);
      const joint = Math.max(from, to);
      if (joint < end)
        band(fraction(joint), fraction(end), top - JOINT, top - COURSE_HEIGHT, MORTAR[side]);
    }
  }
}

/**
 * World-space masonry shared by placed objects and ghosts. Each exposed side starts at the
 * level underside and follows the terrain all the way down, splitting at the terrain diagonal
 * on inset faces. Shared interior edges of a multi-tile plinth have no wall.
 */
export function sceneryFoundation(
  map: FoundationMap,
  x: number,
  y: number,
  base: number,
  view: Rotation,
  source: FoundationSource,
): readonly FoundationFace[] {
  const item = source.item === undefined ? undefined : SCENERY_BY_ID[source.item];
  if (source.item !== undefined && (!item || sceneryFollowsTerrain(item))) return NO_FOUNDATION;
  const wall = item?.edgeWall === true;
  const facing = source.facing & 3;
  const isLarge = item?.footprint !== undefined;
  const anchor = y * map.width + x;
  if (!isLarge && base <= map.heights[anchor]) return NO_FOUNDATION;
  if (
    item &&
    (wall || item.roof) &&
    base > sceneryTileSupportLevel(item, map.heights[anchor], map.slope[anchor], facing) &&
    clearanceBelow(map, x, y, base)
  )
    return NO_FOUNDATION;

  const cells = isLarge ? sceneryFootprint(item, facing) : [[0, 0]];
  const minX = Math.min(...cells.map(([dx]) => dx));
  const maxX = Math.max(...cells.map(([dx]) => dx));
  const minY = Math.min(...cells.map(([, dy]) => dy));
  const maxY = Math.max(...cells.map(([, dy]) => dy));
  const half = item ? Math.min(0.46, Math.max(0.2, item.width / 128)) : 0.46;
  const faces: FoundationFace[] = [];
  for (const [dx, dy] of cells) {
    const tx = x + dx;
    const ty = y + dy;
    if (tx < 0 || tx >= map.width || ty < 0 || ty >= map.height) continue;
    const tile = ty * map.width + tx;
    const ground = map.heights[tile];
    if (base <= ground || (map.waterLevel?.[tile] ?? 0) > ground) continue;
    const corners = terrainTileCorners(tx, ty, ground, map.slope[tile]);
    let left = isLarge || item?.roof ? 0 : 0.5 - half;
    let right = 1 - left;
    let top = left;
    let bottom = right;
    if (wall) {
      // The straight wall models are centred just inside their tile edge.
      left = facing === 0 ? 0.83 : 0;
      right = facing === 2 ? 0.17 : 1;
      top = facing === 1 ? 0.83 : 0;
      bottom = facing === 3 ? 0.17 : 1;
    }
    const bounds = [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ] as const;
    const topPoints = bounds.map(([u, v]) => ({ x: tx + u, y: ty + v, height: base }));
    const levels = bounds.map(([u, v]) => terrainLocalHeight(corners, u, v, view));
    if (levels.some((height) => height < base) || map.slope[tile] !== 0)
      faces.push({
        kind: 'cap',
        points: [topPoints[0], topPoints[1], topPoints[2], topPoints[3]],
        colour: STONE_CAP,
      });

    const exterior = [dx === maxX, dy === maxY, dx === minX, dy === minY];
    for (let edge = 0; edge < 4; edge++) {
      if (!exterior[edge] || !terrainEdgeFacesViewer(edge, view)) continue;
      const start = (edge + 1) & 3;
      const end = (edge + 2) & 3;
      const [u0, v0] = bounds[start];
      const [u1, v1] = bounds[end];
      const line = (u: number, v: number) => (view & 1 ? u - v : u + v - 1);
      const first = line(u0, v0);
      const second = line(u1, v1);
      const stops = [topPoints[start], topPoints[end]];
      const bottomLevels = [levels[start], levels[end]];
      if (first * second < 0) {
        const t = first / (first - second);
        const u = u0 + (u1 - u0) * t;
        const v = v0 + (v1 - v0) * t;
        stops.splice(1, 0, { x: tx + u, y: ty + v, height: base });
        bottomLevels.splice(1, 0, terrainLocalHeight(corners, u, v, view));
      }
      const side = (edge + view) & 1;
      for (let span = 0; span + 1 < stops.length; span++)
        masonrySide(
          faces,
          stops[span],
          stops[span + 1],
          bottomLevels[span],
          bottomLevels[span + 1],
          side,
        );
    }
  }
  return faces;
}

const placedFoundations = new WeakMap<MapData, Map<string, readonly FoundationFace[]>>();

/** The renderer receives a new map snapshot when the terrain or its construction changes. */
export function placedSceneryFoundation(
  map: MapData,
  x: number,
  y: number,
  base: number,
  view: Rotation,
  source: FoundationSource,
): readonly FoundationFace[] {
  let cache = placedFoundations.get(map);
  if (!cache) {
    cache = new Map();
    placedFoundations.set(map, cache);
  }
  const key = `${x}:${y}:${base}:${view}:${source.item ?? 'stall'}:${source.facing}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const faces = sceneryFoundation(map, x, y, base, view, source);
  cache.set(key, faces);
  return faces;
}
