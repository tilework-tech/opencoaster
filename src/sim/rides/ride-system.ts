import type { System } from '../core/system';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { RidePhase, RideState, recordRideRiders, updateRideRiderWindow } from './ride-store';
import { updateRideAge } from './ride-operations';
import { updateRideMaintenance } from './ride-maintenance';
import { RIDE_CATALOG, RideType } from './ride-types';

type FlatRideCueType = 'scream' | 'cheer' | 'launch' | 'brake';

interface FlatRideCuePoint {
  fraction: number;
  type: FlatRideCueType;
}

const FLAT_RIDE_AUDIO_CUES: Partial<Record<RideType, readonly FlatRideCuePoint[]>> = {
  [RideType.LaunchedFreefall]: [
    { fraction: 0.06, type: 'launch' },
    { fraction: 0.42, type: 'scream' },
    { fraction: 0.78, type: 'brake' },
  ],
  [RideType.RotoDrop]: [
    { fraction: 0.62, type: 'scream' },
    { fraction: 0.8, type: 'brake' },
  ],
  [RideType.SwingingShip]: [
    { fraction: 0.38, type: 'scream' },
    { fraction: 0.68, type: 'scream' },
  ],
  [RideType.SwingingInverterShip]: [
    { fraction: 0.36, type: 'scream' },
    { fraction: 0.66, type: 'cheer' },
  ],
  [RideType.TopSpin]: [
    { fraction: 0.34, type: 'scream' },
    { fraction: 0.64, type: 'cheer' },
  ],
  [RideType.Enterprise]: [{ fraction: 0.45, type: 'scream' }],
  [RideType.Twist]: [{ fraction: 0.46, type: 'scream' }],
  [RideType.MagicCarpet]: [{ fraction: 0.48, type: 'scream' }],
  [RideType.SpiralSlide]: [{ fraction: 0.5, type: 'cheer' }],
  [RideType.HauntedHouse]: [{ fraction: 0.5, type: 'scream' }],
};

function emitFlatRideAudio(world: Parameters<System['update']>[0], slot: number): void {
  const ride = world.rides.cols;
  const boarded = ride.boarded[slot];
  if (boarded <= 0) return;
  const cues = FLAT_RIDE_AUDIO_CUES[ride.typeId[slot] as RideType];
  if (!cues) return;
  const runTicks = ride.runTicks[slot];
  if (runTicks <= 1) return;
  const elapsed = runTicks - ride.phaseTicks[slot];
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    if (elapsed === Math.max(1, Math.floor(runTicks * cue.fraction))) {
      const rx = ride.rideX[slot];
      const ry = ride.rideY[slot];
      const x = rx * TILE_UNITS + TILE_UNITS / 2;
      const y = ry * TILE_UNITS + TILE_UNITS / 2;
      const z =
        (world.map.inBounds(rx, ry) ? world.map.heights[world.map.index(rx, ry)] : 0) * Z_STEP +
        Z_STEP * 2;
      world.audioEvents.push({
        id: ++world.audioEventSequence,
        type: cue.type,
        x,
        y,
        z,
        intensity: Math.min(100, 48 + boarded * 4),
      });
    }
  }
}

/** Books one finished trip carrying `riders` guests. Several trips can be out at once on a multi-train coaster. */
export function completeCycle(
  world: Parameters<System['update']>[0],
  slot: number,
  riders: number,
): void {
  const ride = world.rides.cols;
  ride.cyclesCompleted[slot]++;
  ride.guestsServed[slot] += riders;
  recordRideRiders(world, slot, riders);
  ride.boarded[slot] = Math.max(0, ride.boarded[slot] - riders);
}

/** Ends a ride cycle and counts the guests it served. */
export function finishCycle(world: Parameters<System['update']>[0], slot: number): void {
  const ride = world.rides.cols;
  completeCycle(world, slot, ride.boarded[slot]);
  ride.waitTicks[slot] = 0;
  ride.phaseTicks[slot] = 0;
  ride.boarded[slot] = 0;
  if (ride.state[slot] === RideState.Broken) {
    ride.phase[slot] = RidePhase.Broken;
  } else if (ride.state[slot] === RideState.Open) {
    ride.phase[slot] = RidePhase.Waiting;
  } else {
    ride.phase[slot] = RidePhase.Closed;
  }
}

export const rideSystem: System = {
  name: 'rides',
  update(world) {
    updateRideRiderWindow(world);
    updateRideAge(world);
    updateRideMaintenance(world);
    const ride = world.rides.cols;
    for (let slot = 0; slot < world.rides.count; slot++) {
      if (ride.phase[slot] === RidePhase.Broken) {
        if (ride.downtimeTicks[slot] < 0xffffffff) ride.downtimeTicks[slot]++;
        continue;
      }
      const definition = RIDE_CATALOG[ride.typeId[slot] as RideType];
      if (ride.state[slot] === RideState.Testing && !definition?.usesTrack) {
        if (ride.phaseTicks[slot] > 1) {
          ride.phaseTicks[slot]--;
        } else {
          ride.tested[slot] = 1;
          ride.state[slot] = RideState.Closed;
          ride.phase[slot] = RidePhase.Closed;
          ride.phaseTicks[slot] = 0;
        }
        continue;
      }
      if (definition?.usesTrack) continue;

      if (ride.phase[slot] === RidePhase.Loading) {
        if (ride.phaseTicks[slot] > 1) {
          ride.phaseTicks[slot]--;
        } else {
          ride.phase[slot] = RidePhase.Running;
          ride.phaseTicks[slot] = ride.runTicks[slot];
        }
        continue;
      }

      if (ride.phase[slot] === RidePhase.Running) {
        emitFlatRideAudio(world, slot);
        if (ride.phaseTicks[slot] > 1) {
          ride.phaseTicks[slot]--;
        } else if (ride.unloadTicks[slot] > 0) {
          ride.phase[slot] = RidePhase.Unloading;
          ride.phaseTicks[slot] = ride.unloadTicks[slot];
        } else {
          finishCycle(world, slot);
        }
        continue;
      }

      if (ride.phase[slot] === RidePhase.Unloading) {
        if (ride.phaseTicks[slot] > 1) {
          ride.phaseTicks[slot]--;
        } else {
          finishCycle(world, slot);
        }
        continue;
      }

      if (ride.state[slot] !== RideState.Open || ride.phase[slot] !== RidePhase.Waiting) continue;
      if (ride.calledMechanic[slot] !== 0) continue;
      if (ride.queueLength[slot] === 0) {
        ride.waitTicks[slot] = 0;
        continue;
      }
      if (ride.waitTicks[slot] < 0xffff) ride.waitTicks[slot]++;
      if (ride.waitTicks[slot] < ride.minWaitTicks[slot]) continue;

      const loadReached =
        ride.queueLength[slot] * 255 >= ride.capacity[slot] * ride.loadThreshold[slot];
      const maxWaitReached = ride.waitTicks[slot] >= ride.maxWaitTicks[slot];
      if (!loadReached && !maxWaitReached) continue;

      const boarded = Math.min(ride.capacity[slot], ride.queueLength[slot]);
      if (boarded === 0) continue;
      ride.boarded[slot] = boarded;
      ride.queueLength[slot] -= boarded;
      if (ride.loadTicks[slot] > 0) {
        ride.phase[slot] = RidePhase.Loading;
        ride.phaseTicks[slot] = ride.loadTicks[slot];
      } else {
        ride.phase[slot] = RidePhase.Running;
        ride.phaseTicks[slot] = ride.runTicks[slot];
      }
    }
  },
};
