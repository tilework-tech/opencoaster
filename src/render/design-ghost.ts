import type { DesignPlan } from '../designs/planner';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL } from '../sim/core/constants';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType } from '../sim/rides/ride-types';
import { LIFT_RISE_LEVELS } from '../sim/track/pieces/water-transport';
import { MAX_TRACK_LEVEL } from '../sim/track/track-store';
import { rideTrackCells, supportOffset, supportStack } from './coaster-art';
import { rotateDirection } from './projection';
import type { Rotation } from './projection';
import type { MapData, SpriteGhost } from './renderer';
import { trackArtByRide } from './ride-modules';
import { designStationTiles, rideHutFacingForFootprint, rideHutSpriteKey } from './world-art';

export function designHutLevel(
  rideType: RideType,
  stationLevel: number,
  ground: number,
  exit: boolean,
): number {
  return RIDE_CATALOG[rideType].trackRules?.course === 'lift'
    ? stationLevel + (exit ? LIFT_RISE_LEVELS : 0)
    : ground;
}

/** Projects the planned layout into the same atlas frames and world anchors as completed rides. */
export function designGhostSprites(
  rideType: RideType,
  plan: DesignPlan,
  map: MapData,
  rotation: Rotation,
  tone: SpriteGhost['tone'],
): SpriteGhost[] {
  const sprites: SpriteGhost[] = [];
  const art = trackArtByRide.get(rideType);
  const stationTiles = designStationTiles(plan.commands);
  const add = (x: number, y: number, level: number, sprite: string) => {
    sprites.push({ x, y, level, sprite, kind: 'ride', tone });
  };
  for (const command of plan.commands) {
    if (command.type === 'placeTrack' && art) {
      const { pieceType, dir, mode, z } = command;
      const level = z / TRACK_STEPS_PER_LEVEL;
      const view = rotateDirection(dir, rotation);
      const cells = rideTrackCells(art, pieceType, dir, rotation, mode, 0);
      for (const [index, cell] of cells.entries()) {
        const x = command.x + cell.dx;
        const y = command.y + cell.dy;
        // Refused track still shows beyond the boundary, but has no ground for supports there.
        if (art.support && x >= 0 && y >= 0 && x < map.width && y < map.height) {
          const ground = map.heights[y * map.width + x];
          const stack = supportStack(
            pieceType,
            index,
            ground,
            Math.min(level, MAX_TRACK_LEVEL),
            art.railRise,
          );
          const [dx, dy] = supportOffset(pieceType, index, dir, art.railRise);
          const sx = x + dx / TILE_UNITS;
          const sy = y + dy / TILE_UNITS;
          if (stack.full || stack.quarters) add(sx, sy, ground, `${art.support}-base/view-${view}`);
          for (let i = 0; i < stack.full; i++)
            add(sx, sy, ground + i, `${art.support}-column/view-${view}`);
          if (stack.quarters)
            add(sx, sy, ground + stack.full, `${art.support}-cap${stack.quarters}/view-${view}`);
        }
        add(x, y, level, cell.key);
      }
    } else if (command.type === 'placeRideEntrance' || command.type === 'placeRideExit') {
      const { x, y } = command;
      const { x: sx, y: sy, level, dir } = plan.anchor;
      const exit = command.type === 'placeRideExit';
      const inMap = x >= 0 && y >= 0 && x < map.width && y < map.height;
      const ground = inMap ? map.heights[y * map.width + x] : level;
      const facing = rideHutFacingForFootprint(
        rideType,
        sx,
        sy,
        dir,
        x,
        y,
        0,
        undefined,
        stationTiles,
      );
      add(
        x,
        y,
        designHutLevel(rideType, level, ground, exit),
        rideHutSpriteKey(rideType, exit ? 'exit' : 'entrance', facing, rotation),
      );
    }
  }
  return sprites;
}
