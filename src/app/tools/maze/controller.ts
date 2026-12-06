import { SceneryItem, SCENERY_BY_ID } from '../../../sim/map/scenery';
import { Surface } from '../../../sim/map/tile-map';
import { arbitraryMazeRoute } from '../../../sim/rides/maze';
import {
  DEFAULT_MAZE_WALL_STYLE,
  isMazeWallScenery,
  mazeStyleDef,
} from '../../../sim/rides/maze-store';
import type { RideCommand } from '../../../sim/rides/ride-commands';
import { RideType } from '../../../sim/rides/ride-types';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE, snapshotMazeLayout } from '../../../worker/snapshot';
import type { Snapshot } from '../../../worker/snapshot';
import type { MapData, SpriteGhost } from '../../../render/renderer';
import type { Rotation } from '../../../render/projection';
import { rideCellSpriteKey, themedWallSpriteName } from '../../../render/world-art';

export type MazeToolMode = 'build' | 'fill' | 'bulldoze';

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;

function wallStored(map: MapData, x: number, y: number, edge: number): boolean {
  const elements = map.sceneryElements;
  for (let i = 0; elements && i < (map.sceneryCount ?? 0); i++) {
    const o = i * 5;
    if (
      elements[o] === x &&
      elements[o + 1] === y &&
      (elements[o + 3]! & 3) === edge &&
      isMazeWallScenery(elements[o + 4]!)
    )
      return true;
  }
  return false;
}

/** Whether the map shows a maze wall on edge `edge` of tile (x, y), stored on either side. */
export function mapHasMazeHedge(map: MapData, x: number, y: number, edge: number): boolean {
  return (
    wallStored(map, x, y, edge) || wallStored(map, x + DX[edge]!, y + DY[edge]!, (edge + 2) & 3)
  );
}

/**
 * Legacy tap helper: toggles a single interior wall on edge `edge` of tile (x, y).
 */
export function mazeWallCommand(
  map: MapData,
  rideId: number,
  x: number,
  y: number,
  edge: number,
): Extract<RideCommand, { type: 'setMazeWall' }> {
  return { type: 'setMazeWall', rideId, x, y, edge, on: !mapHasMazeHedge(map, x, y, edge) };
}

/** Builds a tileIndex -> wallMask map for a maze from the latest snapshot. */
export function snapshotMazeTileMap(
  snapshot: Snapshot | null,
  mapWidth: number,
  rideId: number,
): { style: number; tiles: Map<number, number> } {
  const layout = snapshotMazeLayout(snapshot, rideId);
  const tiles = new Map<number, number>();
  if (layout) {
    for (let i = 0; i + 2 < layout.tiles.length; i += 3) {
      tiles.set(layout.tiles[i + 1]! * mapWidth + layout.tiles[i]!, layout.tiles[i + 2]!);
    }
    return { style: layout.style, tiles };
  }
  return { style: DEFAULT_MAZE_WALL_STYLE, tiles };
}

export function mazeHasTile(
  snapshot: Snapshot | null,
  mapWidth: number,
  rideId: number,
  x: number,
  y: number,
): boolean {
  const { tiles } = snapshotMazeTileMap(snapshot, mapWidth, rideId);
  return tiles.has(y * mapWidth + x);
}

export function mazeTileIsAdjacent(
  tiles: ReadonlyMap<number, number>,
  mapWidth: number,
  mapHeight: number,
  x: number,
  y: number,
): boolean {
  if (tiles.size === 0) return true;
  for (let d = 0; d < 4; d++) {
    const nx = x + DX[d]!;
    const ny = y + DY[d]!;
    if (nx >= 0 && ny >= 0 && nx < mapWidth && ny < mapHeight && tiles.has(ny * mapWidth + nx))
      return true;
  }
  return false;
}

/** Computes the live tile count, wall style, and route summary for the Maze Construction UI. */
export function mazeStatsFromSnapshot(
  snapshot: Snapshot | null,
  mapWidth: number,
  mapHeight: number,
  rideId: number,
): {
  tileCount: number;
  style: number;
  routeSteps: number | null;
  deadEnds: number;
  hasEntrance: boolean;
  hasExit: boolean;
} {
  const { style, tiles } = snapshotMazeTileMap(snapshot, mapWidth, rideId);
  let hasEntrance = false;
  let hasExit = false;
  let entX = -1;
  let entY = -1;
  let extX = -1;
  let extY = -1;
  if (snapshot) {
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      if (snapshot.rideInfo[o + RideInfo.Id] !== rideId) continue;
      const flags = snapshot.rideInfo[o + RideInfo.Flags]!;
      hasEntrance = (flags & RideFlag.EntrancePlaced) !== 0;
      hasExit = (flags & RideFlag.ExitPlaced) !== 0;
      entX = snapshot.rideInfo[o + RideInfo.EntranceX]!;
      entY = snapshot.rideInfo[o + RideInfo.EntranceY]!;
      extX = snapshot.rideInfo[o + RideInfo.ExitX]!;
      extY = snapshot.rideInfo[o + RideInfo.ExitY]!;
      break;
    }
  }
  let routeSteps: number | null = null;
  let deadEnds = 0;
  if (hasEntrance && hasExit && tiles.size > 0 && mapWidth > 0 && mapHeight > 0) {
    const access = (gx: number, gy: number): number => {
      for (let d = 0; d < 4; d++) {
        const mx = gx + DX[d]!;
        const my = gy + DY[d]!;
        if (mx < 0 || my < 0 || mx >= mapWidth || my >= mapHeight) continue;
        const idx = my * mapWidth + mx;
        if (tiles.has(idx)) return idx;
      }
      return -1;
    };
    const start = access(entX, entY);
    const goal = access(extX, extY);
    if (start >= 0 && goal >= 0) {
      const route = arbitraryMazeRoute(mapWidth, mapHeight, tiles, start, goal);
      if (route) {
        routeSteps = route.cells.length;
        deadEnds = route.deadEnds;
      }
    }
  }
  return { tileCount: tiles.size, style, routeSteps, deadEnds, hasEntrance, hasExit };
}

/** Command emitted when clicking a tile/edge with the Maze Construction tool. */
export function mazeToolClickCommand(
  snapshot: Snapshot | null,
  map: MapData,
  rideId: number,
  mode: MazeToolMode,
  x: number,
  y: number,
  edge: number,
): RideCommand | null {
  const { tiles } = snapshotMazeTileMap(snapshot, map.width, rideId);
  const idx = y * map.width + x;
  const inMaze = tiles.has(idx);
  const nx = x + DX[edge]!;
  const ny = y + DY[edge]!;
  const neighborInMaze =
    nx >= 0 && ny >= 0 && nx < map.width && ny < map.height && tiles.has(ny * map.width + nx);

  if (mode === 'bulldoze') {
    return inMaze ? { type: 'mazeRemoveTile', rideId, x, y } : null;
  }
  if (mode === 'fill') {
    if (!inMaze) {
      return { type: 'mazeBuildTile', rideId, x, y, solid: true };
    }
    if (neighborInMaze) {
      return { type: 'setMazeWall', rideId, x, y, edge, on: true };
    }
    return null;
  }
  // mode === 'build'
  if (!inMaze) {
    return { type: 'mazeBuildTile', rideId, x, y };
  }
  if (neighborInMaze) {
    // Clicking an interior wall carves it open; clicking an already open edge leaves it open.
    return { type: 'setMazeWall', rideId, x, y, edge, on: false };
  }
  return null;
}

/** Command emitted for one step of dragging across adjacent tiles `(fromX, fromY) -> (toX, toY)`. */
export function mazeToolDragStepCommand(
  _snapshot: Snapshot | null,
  _map: MapData,
  rideId: number,
  mode: MazeToolMode,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): RideCommand | null {
  if (Math.abs(toX - fromX) + Math.abs(toY - fromY) !== 1) return null;
  if (mode === 'bulldoze') {
    return { type: 'mazeRemoveTile', rideId, x: toX, y: toY };
  }
  if (mode === 'fill') {
    // Place tile with solid walls if new AND fill the interior wall between (fromX, fromY) and (toX, toY).
    return {
      type: 'mazeBuildTile',
      rideId,
      x: toX,
      y: toY,
      carveFromX: fromX,
      carveFromY: fromY,
      solid: true,
    };
  }
  // mode === 'build': place tile if new AND auto-carve passage from (fromX, fromY) to (toX, toY)
  return {
    type: 'mazeBuildTile',
    rideId,
    x: toX,
    y: toY,
    carveFromX: fromX,
    carveFromY: fromY,
  };
}

/** Checks client-side whether `(x, y)` looks valid to expand the maze onto for ghost colouring. */
function canExpandOntoTile(
  snapshot: Snapshot,
  map: MapData,
  tiles: ReadonlyMap<number, number>,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
  const idx = y * map.width + x;
  if (tiles.has(idx)) return true;
  if (!mazeTileIsAdjacent(tiles, map.width, map.height, x, y)) return false;
  if (snapshot.buildable[idx] !== 1) return false;
  const surface = map.surface[idx]!;
  if (surface === Surface.Water || surface === Surface.Path || surface === Surface.Queue)
    return false;
  if (map.slope[idx] !== 0) return false;
  if ((map.waterLevel?.[idx] ?? 0) > map.heights[idx]!) return false;
  if (tiles.size > 0) {
    const first = tiles.keys().next().value!;
    if (map.heights[idx] !== map.heights[first]) return false;
  }
  return true;
}

/** Builds live hover preview ghosts for the active Maze Construction mode in both renderers. */
export function mazeHoverGhosts(
  snapshot: Snapshot | null,
  map: MapData | null,
  rideId: number | null,
  mode: MazeToolMode,
  x: number,
  y: number,
  edge: number,
  rotation: Rotation,
): SpriteGhost[] {
  if (!snapshot || !map || rideId === null) return [];
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return [];
  const { style, tiles } = snapshotMazeTileMap(snapshot, map.width, rideId);
  const styleDef = mazeStyleDef(style);
  const idx = y * map.width + x;
  const inMaze = tiles.has(idx);
  const level = map.heights[idx] ?? 0;
  const wallItem = SCENERY_BY_ID[styleDef.item ?? SceneryItem.MazeHedge];
  const wallSprite = wallItem?.sprite ?? styleDef.sprite;

  if (mode === 'bulldoze') {
    if (!inMaze) return [];
    return [
      {
        sprite: rideCellSpriteKey(RideType.Maze, 13, 0, rotation, 0),
        kind: 'ride',
        x,
        y,
        level,
        tone: 'refused',
      },
    ];
  }

  const nx = x + DX[edge]!;
  const ny = y + DY[edge]!;
  const neighborInMaze =
    nx >= 0 && ny >= 0 && nx < map.width && ny < map.height && tiles.has(ny * map.width + nx);

  if (mode === 'fill') {
    if (inMaze) {
      if (!neighborInMaze) return [];
      return [
        {
          sprite: themedWallSpriteName(wallSprite, 0, (edge + rotation) & 3),
          kind: 'scenery',
          x,
          y,
          level,
          tone: 'ok',
          edgeWall: true,
        },
      ];
    }
    const valid = canExpandOntoTile(snapshot, map, tiles, x, y);
    const tone: 'ok' | 'refused' = valid ? 'ok' : 'refused';
    const ghosts: SpriteGhost[] = [
      {
        sprite: rideCellSpriteKey(RideType.Maze, 13, 0, rotation, 0),
        kind: 'ride',
        x,
        y,
        level,
        tone,
      },
    ];
    for (let d = 0; d < 4; d++) {
      ghosts.push({
        sprite: themedWallSpriteName(wallSprite, 0, (d + rotation) & 3),
        kind: 'scenery',
        x,
        y,
        level,
        tone,
        edgeWall: true,
      });
    }
    return ghosts;
  }

  // mode === 'build'
  if (inMaze) {
    if (!neighborInMaze) return [];
    // Highlight the interior wall that will be carved open (O(1) mask lookup).
    const mask = tiles.get(idx) ?? 0;
    const neighborMask = tiles.get(ny * map.width + nx) ?? 0;
    if ((mask & (1 << edge)) === 0 && (neighborMask & (1 << ((edge + 2) & 3))) === 0) return [];
    return [
      {
        sprite: themedWallSpriteName(wallSprite, 0, (edge + rotation) & 3),
        kind: 'scenery',
        x,
        y,
        level,
        tone: 'refused',
        edgeWall: true,
      },
    ];
  }

  const valid = canExpandOntoTile(snapshot, map, tiles, x, y);
  const tone: 'ok' | 'refused' = valid ? 'ok' : 'refused';
  const ghosts: SpriteGhost[] = [
    {
      sprite: rideCellSpriteKey(RideType.Maze, 13, 0, rotation, 0),
      kind: 'ride',
      x,
      y,
      level,
      tone,
    },
  ];
  // Preview perimeter walls on exposed sides of the new maze tile.
  for (let d = 0; d < 4; d++) {
    const ax = x + DX[d]!;
    const ay = y + DY[d]!;
    const touches =
      ax >= 0 && ay >= 0 && ax < map.width && ay < map.height && tiles.has(ay * map.width + ax);
    if (touches) continue;
    ghosts.push({
      sprite: themedWallSpriteName(wallSprite, 0, (d + rotation) & 3),
      kind: 'scenery',
      x,
      y,
      level,
      tone,
      edgeWall: true,
    });
  }
  return ghosts;
}
