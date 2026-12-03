import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { SceneryItem } from '../../sim/map/scenery';
import { mazeRoute } from '../../sim/rides/maze';
import { RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import { rideFootprintTiles } from '../../sim/rides/ride-footprint';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import { RideInfo } from '../../worker/snapshot';
import { rotateTile } from '../projection';
import { mazeWalkerSpriteKey } from '../world-art';
import { appendRideSlices } from './slices';
import type { RideCellRenderer } from './types';

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;
/** Walkers drawn through an open maze, spread along the route behind the leader. */
const WALKERS = 4;
/** Share of the route (in permille) between one walker and the next. */
const WALKER_SPACING = 140;
const PROGRESS_MAX = 1000;

/**
 * Draws a Hedge Maze: its floor slices, then guests walking the shortest route from the entrance
 * to the exit while the maze runs. The hedges themselves are wall scenery drawn with the map.
 */
export const renderMaze: RideCellRenderer = (snapshot, offset, map, rotation, append) => {
  appendRideSlices(snapshot, offset, map, rotation, append);
  const info = snapshot.rideInfo;
  if (info[offset + RideInfo.State] !== RideState.Open) return;
  if (info[offset + RideInfo.Phase] !== RidePhase.Running) return;
  const tiles = rideFootprintTiles(
    RIDE_CATALOG[RideType.Maze],
    info[offset + RideInfo.RideX],
    info[offset + RideInfo.RideY],
    info[offset + RideInfo.Dir],
  );
  const x0 = Math.min(...tiles.map(([x]) => x));
  const y0 = Math.min(...tiles.map(([, y]) => y));
  const width = Math.max(...tiles.map(([x]) => x)) - x0 + 1;
  const height = Math.max(...tiles.map(([, y]) => y)) - y0 + 1;
  const inside = (x: number, y: number) => x >= x0 && y >= y0 && x < x0 + width && y < y0 + height;
  const access = (x: number, y: number): number => {
    for (let dir = 0; dir < 4; dir++)
      if (inside(x + DX[dir], y + DY[dir])) return x + DX[dir] - x0 + (y + DY[dir] - y0) * width;
    return -1;
  };
  const start = access(info[offset + RideInfo.EntranceX], info[offset + RideInfo.EntranceY]);
  const goal = access(info[offset + RideInfo.ExitX], info[offset + RideInfo.ExitY]);
  if (start < 0 || goal < 0) return;

  const hedges = new Set<number>();
  const elements = map.sceneryElements;
  for (let i = 0; elements && i < (map.sceneryCount ?? 0); i++) {
    const o = i * 5;
    if (elements[o + 4] !== SceneryItem.MazeHedge) continue;
    const x = elements[o];
    const y = elements[o + 1];
    const edge = elements[o + 3] & 3;
    hedges.add((y * map.width + x) * 4 + edge);
    hedges.add(((y + DY[edge]) * map.width + x + DX[edge]) * 4 + ((edge + 2) & 3));
  }
  const route = mazeRoute(
    width,
    height,
    (cell, dir) =>
      hedges.has(((y0 + ((cell / width) | 0)) * map.width + x0 + (cell % width)) * 4 + dir),
    start,
    goal,
  );
  if (!route) return;

  const cells = route.cells;
  const base = info[offset + RideInfo.BaseLevel];
  const progress = info[offset + RideInfo.PhaseProgress];
  for (let walker = 0; walker < WALKERS; walker++) {
    const share = progress - walker * WALKER_SPACING;
    if (share < 0) break;
    const along = (Math.min(share, PROGRESS_MAX) / PROGRESS_MAX) * (cells.length - 1);
    const step = Math.min(cells.length - 2, Math.floor(along));
    const from = cells[Math.max(0, step)];
    const to = cells[Math.min(cells.length - 1, step + 1)];
    const t = cells.length < 2 ? 0 : along - step;
    const fx = from % width;
    const fy = (from / width) | 0;
    const tx = to % width;
    const ty = (to / width) | 0;
    const cx = x0 + fx + (tx - fx) * t + 0.5;
    const cy = y0 + fy + (ty - fy) * t + 0.5;
    const heading = tx > fx ? 0 : ty > fy ? 1 : tx < fx ? 2 : 3;
    const [rx, ry] = rotateTile(Math.floor(cx), Math.floor(cy), map.width, map.height, rotation);
    append(
      mazeWalkerSpriteKey(heading, rotation),
      Math.round(cx * TILE_UNITS),
      Math.round(cy * TILE_UNITS),
      base * Z_STEP,
      2 * (rx + ry + 1) - base,
    );
  }
};
