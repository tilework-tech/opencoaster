import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { RideInfo, RIDE_INFO_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import type { MapData } from './renderer';
import type { Rotation } from './projection';
import { rideCellArtByRide } from './ride-modules';
import { appendRideSlices } from './ride-modules/slices';

/** One tile-sized slice of a flat ride: the atlas key anchored at world (x, y, z). */
export interface RideCellDraw {
  key: string;
  rideId: number;
  /** Ride phase, which selects the animation frame of the slice. */
  phase: number;
  phaseProgress: number;
  colour: number;
  x: number;
  y: number;
  z: number;
  depth: number;
}

/** Whether a ride type is drawn as per-tile slices (non-track gentle and thrill rides). */
export function isSlicedRide(type: RideType): boolean {
  if (rideCellArtByRide.has(type)) return true;
  const def = RIDE_CATALOG[type];
  return (
    def !== undefined &&
    !def.usesTrack &&
    def.id !== RideType.GoKarts &&
    def.footprint.length > 0 &&
    (def.category === 'gentle' || def.category === 'thrill')
  );
}

/**
 * Draw list of every flat ride's footprint slices for one snapshot. Each slice is drawn at its own
 * tile's centre and draw key; per-pixel height (docs.md, "Occlusion model") layers things standing
 * in front of or behind part of a large ride.
 */
export class RideCellScene {
  readonly items: RideCellDraw[] = [];
  private count = 0;

  get length(): number {
    return this.count;
  }

  reset(): void {
    this.count = 0;
  }

  build(snapshot: Snapshot, map: MapData, rotation: Rotation): void {
    this.count = 0;
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
      if (!isSlicedRide(type)) continue;
      const phase = snapshot.rideInfo[o + RideInfo.Phase];
      const phaseProgress = snapshot.rideInfo[o + RideInfo.PhaseProgress];
      const colour = rideColourRgb(snapshot.rideInfo[o + RideInfo.VehicleColour]);
      const render = rideCellArtByRide.get(type) ?? appendRideSlices;
      const rideId = snapshot.rideInfo[o + RideInfo.Id]!;
      render(snapshot, o, map, rotation, (key, x, y, z, depth) =>
        this.push(key, rideId, phase, phaseProgress, colour, x, y, z, depth),
      );
    }
  }

  private push(
    key: string,
    rideId: number,
    phase: number,
    phaseProgress: number,
    colour: number,
    x: number,
    y: number,
    z: number,
    depth: number,
  ): void {
    let item = this.items[this.count];
    if (!item) {
      item = { key, rideId, phase, phaseProgress, colour, x, y, z, depth };
      this.items.push(item);
    } else {
      item.key = key;
      item.rideId = rideId;
      item.phase = phase;
      item.phaseProgress = phaseProgress;
      item.colour = colour;
      item.x = x;
      item.y = y;
      item.z = z;
      item.depth = depth;
    }
    this.count++;
  }
}
