import {
  hasIndependentMotion,
  MOTION_CARS,
  moveIndependentCar,
  TROUGH_LIMIT_Q8,
} from './car-motion';
import type { World } from '../core/world';
import type { System } from '../core/system';
import { RIDE_CATALOG } from '../rides/ride-types';
import type { RideType } from '../rides/ride-types';
import { RideMode } from '../rides/ride-modes';
import {
  GO_KART_LANE_SWING,
  effectiveRaceLaps,
  goKartGridPlacement,
  goKartTargetSpeedQ8,
} from '../rides/go-karts';
import {
  enterHireLakeRoam,
  getHireLakeNav,
  HireBoatPhase,
  hireBoatFreeRoamPhase,
  isHireBoatFreeRoaming,
  maybeRescueLegacyHireBoat,
  stepHireLakeBoat,
} from '../rides/boat-hire';
import { countSceneryNear } from './track-elements';
import { calculateTrackedRideRatings } from './vehicle-ratings';
import { TILE_SHIFT, TILE_UNITS, Z_STEP } from '../core/constants';
import { setRideRatings, VehicleState } from './vehicle-store';
import { golfDwellTicks, golfPuttsForHole } from './golf-putting';
import {
  shuttleMirrorQ8,
  syncVehicleTracks,
  VehicleSegmentFlag,
  VehicleTrackRegistry,
} from './vehicle-track';
import { VehicleKind } from './vehicle-kind';
import { COLLISION_SPEED_Q8, kmhToSpeedQ8, OPEN_END_SAFE_SPEED_Q8 } from './speed-units';
import { CRASH_VFX_EMITTED_SENTINEL, emitCrashVfxAndAudio } from '../rides/coaster-crash';
import type { VehicleTrack } from './vehicle-track';

export { VehicleState } from './vehicle-store';
export {
  VehicleSegmentFlag,
  VehicleTrackRegistry,
  createVehicleTrack,
  createVehicleTrackFromPath,
  syncVehicleTracks,
} from './vehicle-track';
export type { VehicleTrack, VehicleTrackInput } from './vehicle-track';
export { VehicleKind } from './vehicle-kind';
export { calculateTrackedRideRatings } from './vehicle-ratings';

const Q8 = 256;
const GRAVITY_Q8 = 32;
/** Rolling friction is kept in Q10 (quarter Q8 steps) so heavy trains lose speed gradually. */
const FRICTION_SCALE = 4;
const ROLLING_FRICTION_Q10_AT_1024 = 16;
/** Mass of one rider, added to the train's mass while it is loaded. */
export const PASSENGER_MASS = 80;
/** Length of one car along the track, in Q8 world units. */
export const CAR_LENGTH_Q8 = 48 * Q8;
const STATION_BRAKE_DECEL_Q8 = 320;
const HOLD_BRAKE_DECEL_Q8 = 320;
const ARRIVAL_CREEP_Q8 = 128;
const DRAG_DIVISOR = 1 << 22;
const LIFT_SPEED_Q8 = 1280;
const DROP_SCREAM_SPEED = kmhToSpeedQ8(12);
const WATER_CURRENT_SPEED_Q8 = 768;
const LAUNCH_SPEED_Q8 = 4096;
const LAUNCH_ACCEL_Q8 = 96;
const BRAKE_SPEED_Q8 = 512;
const STATION_DRIVE_Q8 = 512;
const BRAKE_DECEL_Q8 = 160;
const OPEN_BLOCK_SPEED_Q8 = 4 * Q8;
const STALL_TICKS = 80;
/** A cable lift hauls at three times chain-lift speed (RCT2's Giga cable outruns its chain). */
const CABLE_LIFT_SPEED_Q8 = 3 * LIFT_SPEED_Q8;
/** Cars cross a reverser's turntable at walking pace. */
const REVERSER_SPEED_Q8 = 768;
/** Ticks a holding brake keeps a train before releasing it (RCT2 holds for about 90). */
export const HOLD_TICKS = 90;
/** Largest swing of hanging cars, Q8 of the sine of the swing angle (a quarter turn). */
const MAX_SWING_Q8 = 256;
const MAX_SPIN_RATE = 4096;
/** Downward ballistic acceleration (Q8 world units/tick^2) for a train flying off an open end. */
const BALLISTIC_GRAVITY_Q8 = 128;
/** Minimum upward velocity kick (Q8 world units/tick) for low/flat launch ends so the arc is visible. */
const FLAT_FLYOFF_MIN_VZ_Q8 = 768;
/** Upper safety cap on ballistic flight ticks before forced impact. */
const MAX_FLYING_TICKS = 90;

/** Marks a train crashed at (x, y, z) and immediately emits explosion VFX and SFX. */
function triggerTrainCrash(world: World, slot: number, x: number, y: number, z: number): void {
  const cols = world.vehicles.cols;
  cols.x[slot] = x;
  cols.y[slot] = y;
  cols.z[slot] = z;
  cols.speed[slot] = 0;
  cols.state[slot] = VehicleState.Crashed;
  cols.holdTicks[slot] = CRASH_VFX_EMITTED_SENTINEL;
  emitCrashVfxAndAudio(world, x, y, z, cols.passengers[slot] > 0);
}

/** Detaches a high-speed train off an open track end along its outgoing tangent vector. */
function launchOffOpenEnd(
  world: World,
  track: VehicleTrack,
  slot: number,
  exitSegment: number,
  speedQ8: number,
  testing: boolean,
): void {
  const cols = world.vehicles.cols;
  const p = exitSegment * 3;
  const ex = track.points[p + 3];
  const ey = track.points[p + 4];
  const ez = track.points[p + 5];
  const dx = ex - track.points[p];
  const dy = ey - track.points[p + 1];
  const dz = ez - track.points[p + 2];
  const len = Math.max(1, track.segmentLengths[exitSegment]);
  const vxQ8 = Math.trunc((dx * speedQ8) / len);
  const vyQ8 = Math.trunc((dy * speedQ8) / len);
  let vzQ8 = Math.trunc((dz * speedQ8) / len);

  const tx = ex >> TILE_SHIFT;
  const ty = ey >> TILE_SHIFT;
  const groundZ = world.map.inBounds(tx, ty) ? world.map.heightAt(ex, ey) : 0;
  if (vzQ8 <= 0 && ez <= groundZ + Z_STEP) {
    vzQ8 = Math.max(vzQ8, FLAT_FLYOFF_MIN_VZ_Q8);
  }

  cols.x[slot] = ex;
  cols.y[slot] = ey;
  cols.z[slot] = ez;
  cols.speed[slot] = speedQ8;
  cols.carMotion2[slot] = vxQ8;
  cols.carMotion3[slot] = vyQ8;
  cols.carMotion4[slot] = vzQ8;
  cols.carMotion5[slot] = (testing ? 1 : 0) | (track.reversedSegments[exitSegment] ? 2 : 0);
  cols.holdTicks[slot] = 0;
  cols.lastSegment[slot] = exitSegment;
  cols.state[slot] = VehicleState.FlyingOff;

  world.audioEvents.push({
    id: ++world.audioEventSequence,
    type: 'scream',
    x: ex,
    y: ey,
    z: ez,
    intensity: 100,
  });
}

/** Advances a detached train along its ballistic arc until terrain/water impact triggers explosion. */
function advanceFlyingTrain(world: World, slot: number): void {
  const cols = world.vehicles.cols;
  const vxQ8 = cols.carMotion2[slot];
  const vyQ8 = cols.carMotion3[slot];
  const vzQ8 = cols.carMotion4[slot] - BALLISTIC_GRAVITY_Q8;
  cols.carMotion4[slot] = vzQ8;

  const nx = cols.x[slot] + Math.trunc(vxQ8 / Q8);
  const ny = cols.y[slot] + Math.trunc(vyQ8 / Q8);
  const nz = cols.z[slot] + Math.trunc(vzQ8 / Q8);
  cols.x[slot] = nx;
  cols.y[slot] = ny;
  cols.z[slot] = nz;
  cols.holdTicks[slot] = Math.min(0xfffe, cols.holdTicks[slot] + 1);
  if (cols.carMotion5[slot] & 1) cols.elapsedTicks[slot]++;
  cols.speed[slot] = Math.min(0xffff, integerSqrt(vxQ8 * vxQ8 + vyQ8 * vyQ8 + vzQ8 * vzQ8));

  const map = world.map;
  const tx = nx >> TILE_SHIFT;
  const ty = ny >> TILE_SHIFT;
  const outOfBounds = !map.inBounds(tx, ty);
  let impactZ = 0;
  if (!outOfBounds) {
    const tile = map.index(tx, ty);
    const groundZ = map.heightAt(nx, ny);
    const waterLevel = map.waterLevel[tile]!;
    const waterZ = waterLevel > map.heights[tile]! ? waterLevel * Z_STEP : -1;
    impactZ = Math.max(groundZ, waterZ);
  }

  const impacted =
    outOfBounds ||
    cols.holdTicks[slot] >= MAX_FLYING_TICKS ||
    (cols.holdTicks[slot] >= 2 && nz <= impactZ);
  if (!impacted) return;

  let cx = nx;
  let cy = ny;
  let cz = Math.max(impactZ, nz);
  if (outOfBounds) {
    cx = Math.max(TILE_UNITS >> 1, Math.min((map.width - 1) * TILE_UNITS + (TILE_UNITS >> 1), nx));
    cy = Math.max(TILE_UNITS >> 1, Math.min((map.height - 1) * TILE_UNITS + (TILE_UNITS >> 1), ny));
    const cTile = map.index(cx >> TILE_SHIFT, cy >> TILE_SHIFT);
    const waterLevel = map.waterLevel[cTile]!;
    const waterZ = waterLevel > map.heights[cTile]! ? waterLevel * Z_STEP : -1;
    cz = Math.max(map.heightAt(cx, cy), waterZ);
  }
  triggerTrainCrash(world, slot, cx, cy, cz);
}

function integerSqrt(value: number): number {
  if (value <= 0) return 0;
  let x = value;
  let y = Math.floor((x + 1) / 2);
  while (y < x) {
    x = y;
    y = Math.floor((x + Math.floor(value / x)) / 2);
  }
  return x;
}

function segmentAt(track: VehicleTrack, positionQ8: number): number {
  const cumulative = track.cumulativeLengthsQ8;
  let low = 0;
  let high = cumulative.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (positionQ8 >= cumulative[mid]) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Segment under the car `offsetQ8` behind the head; before the start it wraps on loops. */
function carSegment(track: VehicleTrack, positionQ8: number, offsetQ8: number): number {
  let at = positionQ8 - offsetQ8;
  if (at < 0) at = track.loop ? at + track.totalLengthQ8 : 0;
  return segmentAt(track, Math.min(at, track.totalLengthQ8 - 1));
}

function slopeAcceleration(track: VehicleTrack, segment: number): number {
  const point = segment * 3;
  const dz = track.points[point + 5] - track.points[point + 2];
  return Math.trunc((-dz * GRAVITY_Q8) / track.segmentLengths[segment]);
}

function curveGQ8(speedQ8: number, curvatureQ8: number, shift: number): number {
  return Math.trunc((speedQ8 * speedQ8 * curvatureQ8) / (Q8 * GRAVITY_Q8 * (1 << shift)));
}

function verticalGravityGQ8(track: VehicleTrack, segment: number): number {
  const point = segment * 3;
  const dx = track.points[point + 3] - track.points[point];
  const dy = track.points[point + 4] - track.points[point + 1];
  const horizontalLength = integerSqrt(dx * dx + dy * dy);
  return Math.trunc((horizontalLength * Q8) / track.segmentLengths[segment]);
}

/** Signed sideways force after rotating into the banked track's frame. */
function sidewaysForceQ8(track: VehicleTrack, segment: number, speed: number): number {
  const side = curveGQ8(speed, track.lateralCurvatureQ8[segment], track.curvatureShift);
  const normal =
    verticalGravityGQ8(track, segment) +
    curveGQ8(speed, track.verticalCurvatureQ8[segment], track.curvatureShift);
  return (
    Math.trunc((side * track.bankCosQ8[segment]) / Q8) -
    Math.trunc((normal * track.bankSinQ8[segment]) / Q8)
  );
}

function leavesTrough(track: VehicleTrack, segment: number, speed: number): boolean {
  return (
    track.crashable &&
    track.vehicle === VehicleKind.Bobsled &&
    track.lateralCurvatureQ8[segment] !== 0 &&
    Math.abs(sidewaysForceQ8(track, segment, speed)) > TROUGH_LIMIT_Q8
  );
}

function sampleForces(
  world: World,
  track: VehicleTrack,
  slot: number,
  segment: number,
  speed: number,
): boolean {
  const cols = world.vehicles.cols;
  const orientationSign = track.invertedSegments[segment] ? -1 : 1;
  const sinB = track.bankSinQ8[segment];
  const cosB = track.bankCosQ8[segment];
  const normalG =
    verticalGravityGQ8(track, segment) +
    curveGQ8(speed, track.verticalCurvatureQ8[segment], track.curvatureShift);
  const sideG = curveGQ8(speed, track.lateralCurvatureQ8[segment], track.curvatureShift);
  // Specific force in the rider's frame: the track normal and its sideways axis are rolled by the
  // bank angle, so a rolling piece such as a corkscrew moves gravity between seat and side.
  const verticalG =
    (Math.trunc((normalG * cosB) / Q8) + Math.trunc((sideG * sinB) / Q8)) * orientationSign;
  const signedLateralG = Math.trunc((sideG * cosB) / Q8) - Math.trunc((normalG * sinB) / Q8);
  // Cars swinging out on their pivot take up the sideways force they swing with.
  const lateralG = Math.abs(
    track.vehicle === VehicleKind.Swinging ? signedLateralG - cols.swing[slot] : signedLateralG,
  );
  const boundedVerticalG = Math.max(-0x8000, Math.min(0x7fff, verticalG));
  const boundedLateralG = Math.min(0xffff, lateralG);
  cols.maxVerticalGQ8[slot] = Math.max(cols.maxVerticalGQ8[slot], boundedVerticalG);
  cols.minVerticalGQ8[slot] = Math.min(cols.minVerticalGQ8[slot], boundedVerticalG);
  cols.maxLateralGQ8[slot] = Math.max(cols.maxLateralGQ8[slot], boundedLateralG);
  return verticalG <= 0;
}

function controlSpeed(flags: number, speed: number, timeQ8 = Q8, arriving = false): number {
  if (flags & VehicleSegmentFlag.WaterCurrent && !(flags & VehicleSegmentFlag.StationDrive))
    speed = Math.max(speed, WATER_CURRENT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.StationDrive && !arriving)
    return Math.max(speed, STATION_DRIVE_Q8);
  if (flags & VehicleSegmentFlag.CableLift) return Math.max(speed, CABLE_LIFT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.ChainLift) return Math.max(speed, LIFT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.WaterLift) return Math.max(speed, LIFT_SPEED_Q8);
  if (flags & VehicleSegmentFlag.Launch) {
    return Math.min(LAUNCH_SPEED_Q8, speed + Math.trunc((LAUNCH_ACCEL_Q8 * timeQ8) / Q8));
  }
  if (flags & VehicleSegmentFlag.Brake) {
    return Math.min(
      speed,
      Math.max(BRAKE_SPEED_Q8, speed - Math.trunc((BRAKE_DECEL_Q8 * timeQ8) / Q8)),
    );
  }
  if (flags & VehicleSegmentFlag.Reverser) {
    return Math.min(
      speed,
      Math.max(REVERSER_SPEED_Q8, speed - Math.trunc((BRAKE_DECEL_Q8 * timeQ8) / Q8)),
    );
  }
  if (flags & VehicleSegmentFlag.Block) return Math.min(speed, OPEN_BLOCK_SPEED_Q8);
  return speed;
}

/** Acceleration rate of racing go-karts toward their target speed, in Q8 units per tick. */
const GO_KART_ACCEL_Q8 = 96;
/** Lateral steering rate (swing units per tick) when go-karts change lanes to overtake. */
const GO_KART_STEER_RATE = 10;
/** Lookahead distance for go-kart overtaking lane changes. */
const GO_KART_OVERTAKE_RANGE_Q8 = Math.round(CAR_LENGTH_Q8 * 2.8);
/** Maximum park news items retained when announcing a race winner. */
const RACE_NEWS_LIMIT = 32;

function goKartTargetLaps(world: World, rideId: number): number {
  const rideSlot = world.rides.idToSlot[rideId];
  if (rideSlot < 0) return 1;
  if (world.rides.cols.mode[rideSlot] !== RideMode.Race) return 1;
  return effectiveRaceLaps(world.rides.cols.raceLaps[rideSlot]);
}

function goKartArrivingStopQ8(track: VehicleTrack, kartIndex: number, position: number): number {
  const { trackPosQ8 } = goKartGridPlacement(track, kartIndex);
  const start = track.stationSegment >= 0 ? track.cumulativeLengthsQ8[track.stationSegment] : 0;
  const end = track.stationEndQ8 >= 0 ? track.stationEndQ8 : track.totalLengthQ8;
  // Keep the stop point ahead of the arriving kart inside the station runway.
  if (trackPosQ8 >= start && trackPosQ8 <= end && trackPosQ8 >= position) return trackPosQ8;
  return Math.max(position, end);
}

/** Handles lap crossing, race-winner announcement, and station arrival for racing go-karts. */
function handleGoKartLapCrossing(
  world: World,
  track: VehicleTrack,
  slot: number,
  segment: number,
): boolean {
  const cols = world.vehicles.cols;
  const minLapDistance = Math.floor(track.totalLengthQ8 * 0.65);
  if (cols.distanceTravelled[slot] < minLapDistance) return false;

  cols.completedCircuits[slot]++;
  cols.distanceTravelled[slot] = 0;
  cols.dispatchTicks[slot] = 0;

  const targetLaps = goKartTargetLaps(world, track.rideId);
  if (cols.completedCircuits[slot] < targetLaps) return false;

  const rideSlot = world.rides.idToSlot[track.rideId];
  if (rideSlot >= 0 && world.rides.cols.mode[rideSlot] === RideMode.Race) {
    let winnerAlreadyDeclared = false;
    for (let other = 0; other < world.vehicles.count; other++) {
      if (other === slot || cols.rideId[other] !== track.rideId) continue;
      if (
        cols.completedCircuits[other] >= targetLaps ||
        cols.state[other] === VehicleState.Arriving ||
        cols.state[other] === VehicleState.Unloading
      ) {
        winnerAlreadyDeclared = true;
        break;
      }
    }
    if (!winnerAlreadyDeclared) {
      const point = segment * 3;
      world.audioEvents.push({
        id: ++world.audioEventSequence,
        type: 'cheer',
        x: track.points[point],
        y: track.points[point + 1],
        z: track.points[point + 2],
        intensity: 85,
      });
      const kartNum = (cols.spin[slot] & 0xff) + 1;
      const items = world.economy.parkNews;
      items.push({
        tick: world.tick,
        awardId: 0,
        text: `Kart #${kartNum} won the ${targetLaps}-lap race on Go-Karts ${track.rideId + 1}!`,
        positive: true,
      });
      if (items.length > RACE_NEWS_LIMIT) items.splice(0, items.length - RACE_NEWS_LIMIT);
    }
  }

  cols.state[slot] = VehicleState.Arriving;
  return true;
}

/** Steers a go-kart smoothly between left/right racing lanes to overtake slower karts side-by-side. */
function moveGoKartLane(world: World, track: VehicleTrack, slot: number, arriving: boolean): void {
  const cols = world.vehicles.cols;
  const preferred = (cols.spin[slot] & 1) === 1 ? GO_KART_LANE_SWING : -GO_KART_LANE_SWING;
  let target = preferred;
  if (!arriving) {
    const pos = cols.trackPos[slot];
    const total = track.totalLengthQ8;
    const mySwing = cols.swing[slot];
    let blockedInCurrent = false;
    let blockerSwing = 0;
    let nearestAhead = GO_KART_OVERTAKE_RANGE_Q8 + 1;
    let preferredOccupied = false;
    for (let other = 0; other < world.vehicles.count; other++) {
      if (other === slot || cols.rideId[other] !== track.rideId) continue;
      if (cols.state[other] !== VehicleState.Running) continue;
      const delta = (((cols.trackPos[other] - pos) % total) + total) % total;
      const behind = total - delta;
      if (delta > 0 && delta <= GO_KART_OVERTAKE_RANGE_Q8) {
        if (Math.abs(cols.swing[other] - mySwing) < 84 && delta < nearestAhead) {
          nearestAhead = delta;
          blockedInCurrent = true;
          blockerSwing = cols.swing[other];
        }
      }
      if (
        (delta <= CAR_LENGTH_Q8 * 2 || behind <= CAR_LENGTH_Q8 * 2) &&
        Math.abs(cols.swing[other] - preferred) < 84
      ) {
        preferredOccupied = true;
      }
    }
    if (blockedInCurrent) {
      target = blockerSwing >= 0 ? -GO_KART_LANE_SWING : GO_KART_LANE_SWING;
    } else if (preferredOccupied) {
      target = mySwing >= 0 ? GO_KART_LANE_SWING : -GO_KART_LANE_SWING;
    }
  }
  const diff = target - cols.swing[slot];
  if (Math.abs(diff) <= GO_KART_STEER_RATE) cols.swing[slot] = target;
  else cols.swing[slot] += Math.sign(diff) * GO_KART_STEER_RATE;
}

function driveSpeed(
  world: World,
  track: VehicleTrack,
  slot: number,
  segment: number,
  flags: number,
  speed: number,
  timeQ8: number,
  arriving: boolean,
  testing: boolean,
): number {
  if (track.vehicle === VehicleKind.GoKart && track.driveSpeedQ8 && !arriving) {
    if (testing) return track.driveSpeedQ8;
    const cols = world.vehicles.cols;
    const rideSlot = world.rides.idToSlot[track.rideId];
    const raceCycle = rideSlot >= 0 ? world.rides.cols.cyclesCompleted[rideSlot] : 0;
    const target = goKartTargetSpeedQ8(
      track.driveSpeedQ8,
      track.rideId,
      cols.spin[slot],
      raceCycle,
      segment,
      slopeAcceleration(track, segment),
      track.lateralCurvatureQ8[segment],
    );
    const step = Math.max(1, Math.trunc((GO_KART_ACCEL_Q8 * timeQ8) / Q8));
    if (speed < target) return Math.min(target, speed + step);
    if (speed > target) return Math.max(target, speed - step);
    return target;
  }
  if (track.driveSpeedQ8 && !arriving) {
    if (flags & VehicleSegmentFlag.Putting) return track.golfHoles.length > 0 ? 480 : 128;
    if (!(flags & (VehicleSegmentFlag.Brake | VehicleSegmentFlag.Block))) return track.driveSpeedQ8;
  }
  return controlSpeed(flags, speed, timeQ8, arriving);
}

/** Control flags acting on the train: any car on a lift, brake or station drive is affected. */
function trainFlags(
  track: VehicleTrack,
  cars: number,
  positionQ8: number,
  headSegment: number,
): number {
  let flags = track.segmentFlags[headSegment];
  for (let car = 1; car < cars; car++) {
    flags |= track.segmentFlags[carSegment(track, positionQ8, car * CAR_LENGTH_Q8)];
  }
  return flags;
}

/** Slope acceleration averaged over every car, so a long train feels the whole hill. */
function trainSlopeAcceleration(
  track: VehicleTrack,
  cars: number,
  positionQ8: number,
  headSegment: number,
): number {
  let total = slopeAcceleration(track, headSegment);
  for (let car = 1; car < cars; car++) {
    total += slopeAcceleration(track, carSegment(track, positionQ8, car * CAR_LENGTH_Q8));
  }
  return cars > 1 ? Math.trunc(total / cars) : total;
}

function zoneOf(track: VehicleTrack, positionQ8: number): number {
  const ends = track.boundariesQ8;
  for (let zone = 0; zone < ends.length; zone++) if (positionQ8 <= ends[zone]) return zone;
  return 0;
}

function trainOccupiesZone(
  track: VehicleTrack,
  cols: World['vehicles']['cols'],
  slot: number,
  zone: number,
) {
  const front = cols.trackPos[slot];
  let rear = front - Math.max(1, cols.carCount[slot]) * CAR_LENGTH_Q8;
  if (rear < 0) rear += track.totalLengthQ8;
  return (
    zoneOf(track, Math.min(front, track.totalLengthQ8)) === zone || zoneOf(track, rear) === zone
  );
}

function otherTrainInZone(world: World, track: VehicleTrack, slot: number, zone: number): boolean {
  const cols = world.vehicles.cols;
  for (let other = 0; other < world.vehicles.count; other++) {
    if (other === slot || cols.rideId[other] !== track.rideId) continue;
    if (track.serviceLoop === 'hire' && isHireBoatFreeRoaming(cols, other)) continue;
    const state = cols.state[other];
    if (
      state === VehicleState.Crashed ||
      state === VehicleState.Stalled ||
      state === VehicleState.FlyingOff
    )
      continue;
    if (trainOccupiesZone(track, cols, other, zone)) return true;
  }
  return false;
}

/**
 * Position where a Running train must stop: the end of the zone it is in when the next zone is
 * occupied. Returns -1 when the way is clear. May exceed the track length past the seam.
 */
function holdTarget(world: World, track: VehicleTrack, slot: number): number {
  const ends = track.boundariesQ8;
  if (ends.length < 2) return -1;
  const position = world.vehicles.cols.trackPos[slot];
  let best = -1;
  let bestDistance = 0;
  let bestZone = 0;
  for (let zone = 0; zone < ends.length; zone++) {
    let distance = ends[zone] - position;
    if (distance < 0) distance += track.totalLengthQ8;
    if (best < 0 || distance < bestDistance) {
      best = zone;
      bestDistance = distance;
      bestZone = zone;
    }
  }
  if (!otherTrainInZone(world, track, slot, (bestZone + 1) % ends.length)) return -1;
  return position + bestDistance;
}

/** Empty track an unsectioned circuit keeps between the rear of one train and the front of the next. */
const FOLLOW_GAP_Q8 = CAR_LENGTH_Q8;

function trainLengthQ8(cols: World['vehicles']['cols'], slot: number): number {
  return Math.max(1, cols.carCount[slot]) * CAR_LENGTH_Q8;
}

/**
 * Open track between the front of `position` and the rear of the nearest train of the ride ahead
 * of it, or -1 when no other train is out there. Zero when the trains overlap.
 */
function gapToTrainAhead(
  world: World,
  track: VehicleTrack,
  slot: number,
  position: number,
  lengthQ8: number,
): number {
  const cols = world.vehicles.cols;
  const total = track.totalLengthQ8;
  let nearest = -1;
  for (let other = 0; other < world.vehicles.count; other++) {
    if (other === slot || cols.rideId[other] !== track.rideId) continue;
    if (track.serviceLoop === 'hire' && isHireBoatFreeRoaming(cols, other)) continue;
    const state = cols.state[other];
    if (
      state === VehicleState.Crashed ||
      state === VehicleState.Stalled ||
      state === VehicleState.FlyingOff
    )
      continue;
    const otherLength = trainLengthQ8(cols, other);
    const rear = Math.min(cols.trackPos[other], total) - otherLength;
    let gap = (((rear - position) % total) + total) % total;
    if (gap >= total - otherLength - lengthQ8) gap = 0;
    if (nearest < 0 || gap < nearest) nearest = gap;
  }
  return nearest;
}

/**
 * Position where a train of an unsectioned circuit must stop to leave `FOLLOW_GAP_Q8` behind the
 * train ahead; -1 when the way is clear. May exceed the track length past the seam.
 */
function followTarget(world: World, track: VehicleTrack, slot: number): number {
  if (track.vehicle === VehicleKind.GoKart || track.blockSectioned || !track.loop) return -1;
  const cols = world.vehicles.cols;
  const position = cols.trackPos[slot];
  const gap = gapToTrainAhead(world, track, slot, position, trainLengthQ8(cols, slot));
  return gap < 0 ? -1 : position + Math.max(0, gap - FOLLOW_GAP_Q8);
}

/** True when the zone beyond the station is free, so a loaded train may leave. */
export function stationDepartureClear(world: World, track: VehicleTrack, slot: number): boolean {
  if (track.vehicle === VehicleKind.GoKart) return true;
  if (track.serviceLoop === 'hire') {
    const cols = world.vehicles.cols;
    const pos = cols.trackPos[slot];
    for (let other = 0; other < world.vehicles.count; other++) {
      if (other === slot || cols.rideId[other] !== track.rideId) continue;
      const st = cols.state[other];
      const phase = hireBoatFreeRoamPhase(cols, other);
      if (st === VehicleState.Unloading) return false;
      if (
        phase === HireBoatPhase.ReturningTrack &&
        cols.trackPos[other] <= track.stationEndQ8 + 2 * FOLLOW_GAP_Q8
      )
        return false;
      if (
        phase === HireBoatPhase.OnTrack &&
        (st === VehicleState.Running || st === VehicleState.Arriving) &&
        cols.trackPos[other] >= pos &&
        cols.trackPos[other] - pos < 2 * FOLLOW_GAP_Q8
      )
        return false;
    }
    return true;
  }
  if (!track.blockSectioned) {
    if (!track.loop) return true;
    const cols = world.vehicles.cols;
    const gap = gapToTrainAhead(world, track, slot, cols.trackPos[slot], trainLengthQ8(cols, slot));
    return gap < 0 || gap >= 2 * FOLLOW_GAP_Q8;
  }
  const ends = track.boundariesQ8;
  if (ends.length < 2 || track.stationEndQ8 < 0) return true;
  const zone = zoneOf(track, track.stationEndQ8);
  return !otherTrainInZone(world, track, slot, (zone + 1) % ends.length);
}

/**
 * True while a train waits for the track ahead to clear: at a block-section boundary until the
 * zone ahead is free, or behind another train on an unsectioned circuit.
 */
export function trainHeldAtBoundary(world: World, track: VehicleTrack, slot: number): boolean {
  const cols = world.vehicles.cols;
  if (cols.speed[slot] !== 0) return false;
  if (!track.blockSectioned) {
    const stop = followTarget(world, track, slot);
    return stop >= 0 && stop - cols.trackPos[slot] <= 0;
  }
  return track.boundariesQ8.includes(cols.trackPos[slot]);
}

/** True when no train of the ride has any car in the station, so a new train can be placed there. */
export function stationZoneClear(world: World, track: VehicleTrack): boolean {
  if (track.stationEndQ8 < 0) return true;
  if (track.serviceLoop === 'hire') {
    const cols = world.vehicles.cols;
    const clearLimit = track.stationEndQ8 + 2 * FOLLOW_GAP_Q8;
    for (let other = 0; other < world.vehicles.count; other++) {
      if (cols.rideId[other] !== track.rideId) continue;
      const st = cols.state[other];
      if (st === VehicleState.Waiting || st === VehicleState.Unloading) return false;
      const phase = hireBoatFreeRoamPhase(cols, other);
      if (
        (phase === HireBoatPhase.OnTrack || phase === HireBoatPhase.ReturningTrack) &&
        cols.trackPos[other] < clearLimit
      )
        return false;
    }
    return true;
  }
  if (!track.blockSectioned) {
    const platform = track.stationEndQ8 - track.cumulativeLengthsQ8[track.stationSegment];
    const window = platform + 2 * FOLLOW_GAP_Q8;
    return gapToTrainAhead(world, track, -1, track.stationEndQ8 + FOLLOW_GAP_Q8, window) !== 0;
  }
  return !otherTrainInZone(world, track, -1, zoneOf(track, track.stationEndQ8));
}

function brakingSpeed(decelQ8: number, roomQ8: number): number {
  return roomQ8 <= 0 ? 0 : integerSqrt(2 * decelQ8 * roomQ8);
}

/**
 * Pseudo-random fraction (0..1023 over 1024) that rounds friction without bias: speeds are whole
 * Q8 units, so friction below one unit per tick would otherwise vanish. Deterministic in
 * (tick, train, slice).
 */
function frictionDither(tick: number, slot: number, slice: number): number {
  const mixed = Math.imul(tick + 1, 0x9e3779b1) ^ Math.imul(slot * 31 + slice + 1, 0x85ebca6b);
  return (mixed >>> 22) & 1023;
}

/** Speed change over `timeQ8` of the whole-unit driving accelerations and fractional friction. */
function speedChange(
  drivingQ8: number,
  frictionQ10: number,
  timeQ8: number,
  dither: number,
): number {
  const driven = Math.trunc((drivingQ8 * timeQ8) / Q8);
  const lost = Math.floor((frictionQ10 * timeQ8 + dither) / (Q8 * FRICTION_SCALE));
  return driven - lost;
}

function trainContactWithinTick(
  track: VehicleTrack,
  posA: number,
  speedA: number,
  posB: number,
  speedB: number,
): boolean {
  if (posA === posB) return true;
  let gap: number;
  let closingSpeed: number;
  if (track.loop) {
    const aToB = (posB - posA + track.totalLengthQ8) % track.totalLengthQ8;
    const bToA = track.totalLengthQ8 - aToB;
    if (speedA > speedB) {
      gap = aToB;
      closingSpeed = speedA - speedB;
    } else {
      gap = bToA;
      closingSpeed = speedB - speedA;
    }
  } else if (posA > posB) {
    gap = posA - posB;
    closingSpeed = speedB - speedA;
  } else {
    gap = posB - posA;
    closingSpeed = speedA - speedB;
  }
  return closingSpeed > 0 && gap <= closingSpeed;
}

function steepDescent(track: VehicleTrack, segment: number): boolean {
  if (segment >= track.segmentFlags.length) return false;
  const point = segment * 3;
  const fall = track.points[point + 2] - track.points[point + 5];
  if (fall <= 0) return false;
  const dx = track.points[point + 3] - track.points[point];
  const dy = track.points[point + 4] - track.points[point + 1];
  // A grade of at least 60% catches steep transitions without cheering on gentle slopes.
  return 25 * fall * fall >= 9 * (dx * dx + dy * dy);
}

const BRAKE_HISS_SPEED = kmhToSpeedQ8(18);
const STATION_BRAKE_HISS_SPEED = kmhToSpeedQ8(16);
const BRAKE_AUDIO_FLAGS =
  VehicleSegmentFlag.Brake | VehicleSegmentFlag.Block | VehicleSegmentFlag.HoldingBrake;

function enterSegment(
  world: World,
  track: VehicleTrack,
  slot: number,
  segment: number,
  speed: number,
): boolean {
  const cols = world.vehicles.cols;
  const flags = track.segmentFlags[segment];
  const prevSegment = cols.lastSegment[slot];
  const prevFlags =
    prevSegment !== 0xffff && prevSegment < track.segmentFlags.length
      ? track.segmentFlags[prevSegment]
      : 0;
  if (
    track.crashable &&
    ((flags & VehicleSegmentFlag.Crest && speed > track.crestCrashSpeedQ8) ||
      (flags & VehicleSegmentFlag.DropStart && speed > track.dropCrashSpeedQ8))
  ) {
    const crashPoint = segment * 3;
    triggerTrainCrash(
      world,
      slot,
      track.points[crashPoint],
      track.points[crashPoint + 1],
      track.points[crashPoint + 2],
    );
    return false;
  }
  let enteredStationBraking = false;
  if (
    flags & VehicleSegmentFlag.Station &&
    track.loop &&
    prevSegment !== 0xffff &&
    (cols.state[slot] === VehicleState.Running || cols.state[slot] === VehicleState.Testing)
  ) {
    if (cols.state[slot] === VehicleState.Testing) {
      cols.completedCircuits[slot]++;
      completeTestAtStation(world, track, slot, segment);
      return false;
    }
    if (track.vehicle === VehicleKind.GoKart) {
      handleGoKartLapCrossing(world, track, slot, segment);
    } else {
      cols.completedCircuits[slot]++;
      cols.state[slot] = VehicleState.Arriving;
      enteredStationBraking = speed >= STATION_BRAKE_HISS_SPEED;
    }
  }
  if (cols.state[slot] === VehicleState.Testing) {
    if (flags & VehicleSegmentFlag.DropStart) {
      cols.dropCount[slot] = Math.min(0xff, cols.dropCount[slot] + 1);
      cols.highestDrop[slot] = Math.max(cols.highestDrop[slot], track.dropHeights[segment]);
    }
    if (flags & VehicleSegmentFlag.Inversion) {
      cols.inversionCount[slot] = Math.min(0xff, cols.inversionCount[slot] + 1);
    }
  }
  const activeRun =
    cols.state[slot] === VehicleState.Running || cols.state[slot] === VehicleState.Testing;
  const point = segment * 3;
  if (cols.state[slot] === VehicleState.Running && cols.passengers[slot] > 0) {
    const inversion = (flags & VehicleSegmentFlag.Inversion) !== 0;
    const drop =
      speed >= DROP_SCREAM_SPEED &&
      steepDescent(track, segment) &&
      !steepDescent(track, prevSegment);
    if (inversion || drop) {
      world.audioEvents.push({
        id: ++world.audioEventSequence,
        type: inversion ? 'cheer' : 'scream',
        x: track.points[point],
        y: track.points[point + 1],
        z: track.points[point + 2],
        intensity: Math.min(100, 50 + cols.passengers[slot] * 5),
      });
    }
  }
  if (
    activeRun &&
    (flags & VehicleSegmentFlag.Launch) !== 0 &&
    (prevFlags & VehicleSegmentFlag.Launch) === 0
  ) {
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'launch',
      x: track.points[point],
      y: track.points[point + 1],
      z: track.points[point + 2],
      intensity: 95,
    });
  }
  const enteredBrakeRun =
    (activeRun || cols.state[slot] === VehicleState.Arriving) &&
    (flags & BRAKE_AUDIO_FLAGS) !== 0 &&
    (prevFlags & BRAKE_AUDIO_FLAGS) === 0 &&
    speed >= BRAKE_HISS_SPEED;
  if (enteredBrakeRun || enteredStationBraking) {
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'brake',
      x: track.points[point],
      y: track.points[point + 1],
      z: track.points[point + 2],
      intensity: Math.min(100, Math.max(55, Math.round((speed * 100) / kmhToSpeedQ8(65)))),
    });
  }
  if (
    prevSegment !== 0xffff &&
    speed > 0 &&
    (cols.state[slot] === VehicleState.Running ||
      cols.state[slot] === VehicleState.Testing ||
      cols.state[slot] === VehicleState.Arriving) &&
    track.splashSegments.includes(segment)
  ) {
    world.visualEvents.emit(
      world.tick,
      'splash',
      track.points[point],
      track.points[point + 1],
      track.points[point + 2],
    );
    world.audioEvents.push({
      id: ++world.audioEventSequence,
      type: 'splash',
      x: track.points[point],
      y: track.points[point + 1],
      z: track.points[point + 2],
      intensity: Math.min(100, Math.max(60, Math.round((speed * 100) / kmhToSpeedQ8(50)))),
    });
  }
  cols.lastSegment[slot] = segment;
  return true;
}

/** Scenery near the station and whether the station sits below the terrain. */
function stationSurroundings(world: World, track: VehicleTrack) {
  if (track.stationSegment < 0) return { sceneryItems: 0, undergroundStation: false };
  const point = track.stationSegment * 3;
  const tileX = track.points[point] >> TILE_SHIFT;
  const tileY = track.points[point + 1] >> TILE_SHIFT;
  const map = world.map;
  const underground =
    map.inBounds(tileX, tileY) &&
    track.points[point + 2] < map.heights[map.index(tileX, tileY)] * Z_STEP;
  return { sceneryItems: countSceneryNear(world, tileX, tileY), undergroundStation: underground };
}

function updateRideTestStats(world: World, track: VehicleTrack, slot: number): void {
  const cols = world.vehicles.cols;
  cols.rideLength[slot] = cols.distanceTravelled[slot];
  cols.averageSpeed[slot] = cols.elapsedTicks[slot]
    ? Math.trunc(cols.speedTotal[slot] / cols.elapsedTicks[slot])
    : 0;
  const rideSlot = world.rides.idToSlot[cols.rideId[slot]];
  const profile =
    rideSlot >= 0
      ? RIDE_CATALOG[world.rides.cols.typeId[rideSlot] as RideType]?.ratingProfile
      : undefined;
  const rating = calculateTrackedRideRatings(
    {
      maxSpeed: cols.maxSpeed[slot],
      averageSpeed: cols.averageSpeed[slot],
      dropCount: cols.dropCount[slot],
      highestDrop: cols.highestDrop[slot],
      inversionCount: cols.inversionCount[slot],
      maxVerticalGQ8: cols.maxVerticalGQ8[slot],
      minVerticalGQ8: cols.minVerticalGQ8[slot],
      maxLateralGQ8: cols.maxLateralGQ8[slot],
      rideLength: cols.rideLength[slot],
      airtimeTicks: cols.airtimeTicks[slot],
      peakCarMotionQ8: cols.peakCarMotionQ8[slot],
      elements: track.elements,
      ...stationSurroundings(world, track),
    },
    profile,
  );
  cols.excitement[slot] = rating.excitement;
  cols.intensity[slot] = rating.intensity;
  cols.nausea[slot] = rating.nausea;
  setRideRatings(world, cols.rideId[slot], rating.excitement, rating.intensity, rating.nausea);
}

/** Ends a test lap at the start of a station segment and records the run's ratings. */
function completeTestAtStation(
  world: World,
  track: VehicleTrack,
  slot: number,
  segment: number,
): void {
  const cols = world.vehicles.cols;
  const point = segment * 3;
  cols.x[slot] = track.points[point];
  cols.y[slot] = track.points[point + 1];
  cols.z[slot] = track.points[point + 2];
  cols.trackPos[slot] = track.cumulativeLengthsQ8[segment];
  cols.speed[slot] = 0;
  cols.lastSegment[slot] = segment;
  cols.dispatchTicks[slot] = 0;
  cols.state[slot] = VehicleState.TestComplete;
  updateRideTestStats(world, track, slot);
}

function applyStationDispatch(world: World, track: VehicleTrack, slot: number): boolean {
  const cols = world.vehicles.cols;
  const segment = segmentAt(track, cols.trackPos[slot]);
  if (!(track.segmentFlags[segment] & VehicleSegmentFlag.Station)) return false;
  cols.dispatchTicks[slot] = Math.min(0xffff, cols.dispatchTicks[slot] + 1);
  const hasFullLoad = cols.capacity[slot] > 0 && cols.passengers[slot] >= cols.capacity[slot];
  const minWaitMet = cols.dispatchTicks[slot] >= cols.minWaitTicks[slot];
  const maxWaitMet =
    cols.maxWaitTicks[slot] > 0 && cols.dispatchTicks[slot] >= cols.maxWaitTicks[slot];
  if (minWaitMet && (hasFullLoad || maxWaitMet)) {
    cols.state[slot] = VehicleState.Running;
    cols.dispatchTicks[slot] = 0;
    return true;
  }
  return false;
}

function advanceTrain(world: World, track: VehicleTrack, slot: number): void {
  const cols = world.vehicles.cols;
  const state = cols.state[slot];
  if (state === VehicleState.FlyingOff) {
    advanceFlyingTrain(world, slot);
    return;
  }
  if (state === VehicleState.Waiting) {
    applyStationDispatch(world, track, slot);
    if (cols.state[slot] !== VehicleState.Running) return;
  } else if (
    state !== VehicleState.Running &&
    state !== VehicleState.Testing &&
    state !== VehicleState.Arriving
  ) {
    return;
  }

  if (track.serviceLoop === 'hire') {
    maybeRescueLegacyHireBoat(world, track, slot);
    if (isHireBoatFreeRoaming(cols, slot)) {
      stepHireLakeBoat(world, track, slot, () =>
        completeTestAtStation(world, track, slot, Math.max(0, track.stationSegment)),
      );
      return;
    }
  }

  const testing = cols.state[slot] === VehicleState.Testing;
  const position = Math.max(0, cols.trackPos[slot]);
  let segment = segmentAt(track, position);
  let speed = cols.speed[slot];
  cols.maxSpeed[slot] = Math.min(0xffff, Math.max(cols.maxSpeed[slot], speed));
  if (cols.lastSegment[slot] !== segment && !enterSegment(world, track, slot, segment, speed))
    return;

  const arriving = cols.state[slot] === VehicleState.Arriving;
  let stop = -1;
  if (arriving) {
    stop =
      track.vehicle === VehicleKind.GoKart
        ? goKartArrivingStopQ8(track, cols.spin[slot], position)
        : track.stationEndQ8;
  } else if (cols.state[slot] === VehicleState.Running) stop = holdTarget(world, track, slot);
  if (!arriving && track.holdEndsQ8.length > 0) {
    // The run behind the train: a brake that ends a loop is behind the train at its start.
    const behind = position > 0 ? position - 1 : track.loop ? track.totalLengthQ8 - 1 : -1;
    const onBrake =
      behind >= 0 &&
      (track.segmentFlags[segmentAt(track, behind)] & VehicleSegmentFlag.HoldingBrake) !== 0;
    if (!onBrake) cols.holdTicks[slot] = 0;
    else if (
      speed === 0 &&
      cols.holdTicks[slot] < HOLD_TICKS &&
      ++cols.holdTicks[slot] === HOLD_TICKS
    )
      speed = OPEN_BLOCK_SPEED_Q8;
    const released = cols.holdTicks[slot] >= HOLD_TICKS;
    for (let i = 0; i < track.holdEndsQ8.length; i++) {
      const end = track.holdEndsQ8[i];
      if (end < position || (end === position && released)) continue;
      if (stop < 0 || end < stop) stop = end;
      break;
    }
  }
  if (!arriving && track.golfHoles.length > 0 && (testing || cols.passengers[slot] > 0)) {
    let atHole = -1;
    for (let i = 0; i < track.golfHoles.length; i++) {
      if (track.golfHoles[i]!.teePosQ8 === position) {
        atHole = i;
        break;
      }
    }
    let released = false;
    if (atHole < 0) {
      cols.holdTicks[slot] = 0;
    } else {
      const hole = track.golfHoles[atHole]!;
      const putts = golfPuttsForHole(
        track.rideId,
        world.vehicles.slotToId[slot],
        cols.completedCircuits[slot],
        hole.holeIndex,
      );
      const dwell = golfDwellTicks(putts);
      if (speed === 0 && cols.holdTicks[slot] < dwell && ++cols.holdTicks[slot] === dwell) {
        speed = track.driveSpeedQ8 || OPEN_BLOCK_SPEED_Q8;
      }
      released = cols.holdTicks[slot] >= dwell;
    }
    for (let i = 0; i < track.golfHoles.length; i++) {
      const tee = track.golfHoles[i]!.teePosQ8;
      if (tee < position || (tee === position && released)) continue;
      if (stop < 0 || tee < stop) stop = tee;
      break;
    }
  }
  let followed = false;
  let sharesTrack = false;
  if (cols.state[slot] === VehicleState.Running || arriving) {
    const follow = followTarget(world, track, slot);
    sharesTrack = follow >= 0;
    if (follow >= 0 && (stop < 0 || follow < stop)) {
      stop = follow;
      followed = true;
    }
  }
  if (
    stop < 0 &&
    speed === 0 &&
    cols.state[slot] === VehicleState.Running &&
    position !== track.stationEndQ8 &&
    track.boundariesQ8.includes(position)
  ) {
    // A block brake lets a held train go at crawl speed once the zone ahead is clear.
    speed = OPEN_BLOCK_SPEED_Q8;
  } else if (speed === 0 && sharesTrack && (stop < 0 || stop > position)) {
    // On a circuit shared with other trains, one that stood behind another sets off again once the way is clear.
    speed = OPEN_BLOCK_SPEED_Q8;
  }
  if (stop >= 0) {
    const limit = brakingSpeed(
      arriving ? STATION_BRAKE_DECEL_Q8 : HOLD_BRAKE_DECEL_Q8,
      stop - position,
    );
    speed = Math.min(speed, limit);
    if (arriving) speed = Math.max(speed, Math.min(ARRIVAL_CREEP_Q8, limit));
  }

  const cars = Math.max(1, cols.carCount[slot]);
  const mass = Math.max(64, cols.mass[slot] + cols.passengers[slot] * PASSENGER_MASS);
  const rollingFriction = Math.max(1, Math.trunc((ROLLING_FRICTION_Q10_AT_1024 * 1024) / mass));
  let currentSpeed = speed;
  let nextPosition = position;
  let timeRemaining = Q8;
  let guard = 0;
  let airtime = false;
  let buffered = false;
  let bufferSpeed = 0;
  while (
    timeRemaining > 0 &&
    nextPosition < track.totalLengthQ8 &&
    guard++ < track.segmentLengths.length
  ) {
    const speedDrag = Math.trunc((currentSpeed * currentSpeed) / DRAG_DIVISOR);
    const flags = trainFlags(track, cars, nextPosition, segment);
    const driving = trainSlopeAcceleration(track, cars, nextPosition, segment) - speedDrag;
    const dither = frictionDither(world.tick, slot, guard);
    let segmentEndSpeed = Math.max(
      0,
      currentSpeed + speedChange(driving, rollingFriction, timeRemaining, dither),
    );
    segmentEndSpeed = driveSpeed(
      world,
      track,
      slot,
      segment,
      flags,
      segmentEndSpeed,
      timeRemaining,
      arriving,
      testing,
    );
    const averageSpeed = Math.trunc((currentSpeed + segmentEndSpeed) / 2);
    const availableDistance = Math.trunc((averageSpeed * timeRemaining) / Q8);
    const boundary = track.cumulativeLengthsQ8[segment + 1];
    const distanceToBoundary = boundary - nextPosition;
    if (availableDistance < distanceToBoundary) {
      if (leavesTrough(track, segment, Math.max(currentSpeed, segmentEndSpeed))) {
        derailSled(world, track, cols, slot, segment, nextPosition, currentSpeed);
        return;
      }
      nextPosition += availableDistance;
      currentSpeed = segmentEndSpeed;
      break;
    }
    const timeToBoundary = Math.min(
      timeRemaining,
      Math.max(1, Math.ceil((distanceToBoundary * Q8) / Math.max(averageSpeed, 1))),
    );
    const exitSpeed = Math.max(
      0,
      currentSpeed + speedChange(driving, rollingFriction, timeToBoundary, dither),
    );
    const boundarySpeed = driveSpeed(
      world,
      track,
      slot,
      segment,
      flags,
      exitSpeed,
      timeToBoundary,
      arriving,
      testing,
    );
    if (leavesTrough(track, segment, Math.max(currentSpeed, boundarySpeed))) {
      derailSled(world, track, cols, slot, segment, nextPosition, currentSpeed);
      return;
    }
    currentSpeed = boundarySpeed;
    cols.maxSpeed[slot] = Math.min(0xffff, Math.max(cols.maxSpeed[slot], currentSpeed));
    nextPosition = boundary;
    timeRemaining -= timeToBoundary;
    if (testing) airtime ||= sampleForces(world, track, slot, segment, currentSpeed);
    if (nextPosition >= track.totalLengthQ8) break;

    const enteredSegment = segment + 1;
    const enteredFlags = track.segmentFlags[enteredSegment];
    const section = track.blockSectionStart[enteredSegment];
    const occupant = track.blockOccupiedBy[section];
    if (
      enteredFlags & VehicleSegmentFlag.Block &&
      (track.blockOpen[enteredSegment] === 0 || (occupant !== -1 && occupant !== slot))
    ) {
      currentSpeed = 0;
      break;
    }
    const exitSegment = segment;
    segment = enteredSegment;
    if (enteredFlags & VehicleSegmentFlag.Block) track.blockOccupiedBy[section] = slot;
    if (!enterSegment(world, track, slot, segment, currentSpeed)) return;
    if (enteredFlags & VehicleSegmentFlag.Buffer) {
      if (track.crashable && currentSpeed > OPEN_END_SAFE_SPEED_Q8) {
        launchOffOpenEnd(world, track, slot, exitSegment, currentSpeed, testing);
        return;
      }
      bufferSpeed = currentSpeed;
      currentSpeed = 0;
      buffered = true;
      break;
    }
  }
  nextPosition = Math.min(nextPosition, track.totalLengthQ8);
  let nextSpeed = currentSpeed;
  cols.maxSpeed[slot] = Math.min(0xffff, Math.max(cols.maxSpeed[slot], nextSpeed));

  let stopped = false;
  if (stop >= 0 && stop <= track.totalLengthQ8 && position <= stop && nextPosition >= stop) {
    nextPosition = stop;
    nextSpeed = 0;
    stopped = true;
  }

  const finalSegment = segmentAt(track, Math.min(nextPosition, track.totalLengthQ8 - 1));
  if (
    track.segmentFlags[finalSegment] & VehicleSegmentFlag.Block &&
    track.blockOpen[finalSegment] === 0
  ) {
    nextPosition = Math.max(nextPosition, track.cumulativeLengthsQ8[finalSegment]);
    nextSpeed = 0;
  }

  if (!testing && cols.passengers[slot] > 0 && cols.photoCaptured[slot] === 0) {
    const cameras = track.photoSegments;
    for (let i = 0; i < cameras.length; i++) {
      const camera = track.cumulativeLengthsQ8[cameras[i]];
      if (position <= camera && nextPosition > camera) {
        cols.photoCaptured[slot] = 1;
        break;
      }
    }
  }

  placeTrain(track, cols, slot, finalSegment, nextPosition);
  cols.trackPos[slot] = nextPosition;
  cols.speed[slot] = nextSpeed;
  if (track.vehicle === VehicleKind.GoKart && !testing) {
    cols.distanceTravelled[slot] += Math.max(0, nextPosition - position);
    moveGoKartLane(world, track, slot, arriving);
  }

  if (hasIndependentMotion(track.vehicle)) {
    const carsWithMotion = Math.min(cars, MOTION_CARS);
    for (let car = 0; car < carsWithMotion; car++) {
      const centre = carSegment(track, nextPosition, (car + 0.5) * CAR_LENGTH_Q8);
      if (leavesTrough(track, centre, nextSpeed)) {
        triggerTrainCrash(world, slot, cols.x[slot], cols.y[slot], cols.z[slot]);
        return;
      }
      const motion = moveIndependentCar(
        cols,
        slot,
        car,
        track.vehicle,
        sidewaysForceQ8(track, centre, nextSpeed),
        (track.segmentFlags[centre] & VehicleSegmentFlag.StationDrive) !== 0,
      );
      if (testing) cols.peakCarMotionQ8[slot] = Math.max(cols.peakCarMotionQ8[slot], motion);
    }
  }

  if (stopped && arriving && !followed) {
    cols.trackPos[slot] = stop >= track.totalLengthQ8 ? 0 : stop;
    cols.state[slot] = VehicleState.Unloading;
    cols.dispatchTicks[slot] = 0;
    cols.lastSegment[slot] = track.stationEndSegment - 1;
    return;
  }

  moveAttachedCars(track, cols, slot, finalSegment, nextSpeed);

  const climbing = slopeAcceleration(track, finalSegment) < 0;
  if (track.shuttle && !stopped && (buffered || (nextSpeed === 0 && climbing))) {
    // A shuttle train that runs out of speed on a climb runs back the way it came; one that
    // reaches the buffer at the end of its track bounces back at the speed it arrived with.
    const back = shuttleMirrorQ8(track, nextPosition, trainLengthQ8(cols, slot));
    const backSegment = segmentAt(track, back);
    cols.trackPos[slot] = back;
    cols.speed[slot] = bufferSpeed;
    cols.lastSegment[slot] = backSegment;
    placeTrain(track, cols, slot, backSegment, back);
    if (testing) {
      cols.elapsedTicks[slot]++;
      cols.dispatchTicks[slot] = 0;
    }
    return;
  }

  if (testing) {
    airtime ||= sampleForces(world, track, slot, finalSegment, nextSpeed);
    if (airtime) cols.airtimeTicks[slot]++;
    cols.elapsedTicks[slot]++;
    cols.speedTotal[slot] += nextSpeed;
    cols.distanceTravelled[slot] += Math.max(0, nextPosition - position);
    const stuck =
      climbing ||
      (track.shuttle && cols.holdTicks[slot] === 0 && slopeAcceleration(track, finalSegment) === 0);
    if (nextSpeed === 0 && stuck) {
      if (cols.dispatchTicks[slot] < 0xffff) cols.dispatchTicks[slot]++;
      if (cols.dispatchTicks[slot] >= STALL_TICKS) cols.state[slot] = VehicleState.Stalled;
    } else {
      cols.dispatchTicks[slot] = 0;
    }
  }

  if (nextPosition >= track.totalLengthQ8) {
    if (track.serviceLoop === 'hire') {
      const nav = getHireLakeNav(world, track.rideId);
      if (nav) {
        enterHireLakeRoam(world, track, slot, nav);
        return;
      }
    }
    if (testing && !(track.loop && track.stationSegment > 0)) {
      cols.completedCircuits[slot]++;
      cols.state[slot] = VehicleState.TestComplete;
      updateRideTestStats(world, track, slot);
    } else if (track.loop) {
      cols.trackPos[slot] = 0;
      cols.lastSegment[slot] = 0xffff;
      if (!testing && track.vehicle === VehicleKind.GoKart) {
        if (track.stationSegment === 0 && !arriving) {
          handleGoKartLapCrossing(world, track, slot, 0);
        }
      } else {
        cols.completedCircuits[slot]++;
        if (!testing && track.stationSegment === 0 && !arriving) {
          cols.state[slot] = VehicleState.Arriving;
        }
      }
    } else {
      cols.completedCircuits[slot]++;
      cols.state[slot] = VehicleState.Waiting;
      cols.trackPos[slot] = 0;
    }
  }
}

function derailSled(
  world: World,
  track: VehicleTrack,
  cols: World['vehicles']['cols'],
  slot: number,
  segment: number,
  position: number,
  speed: number,
): void {
  placeTrain(track, cols, slot, segment, position);
  cols.trackPos[slot] = position;
  cols.speed[slot] = speed;
  triggerTrainCrash(world, slot, cols.x[slot], cols.y[slot], cols.z[slot]);
}

/** Interpolates the train's world position at arclength `positionQ8` on `segment`. */
function placeTrain(
  track: VehicleTrack,
  cols: World['vehicles']['cols'],
  slot: number,
  segment: number,
  positionQ8: number,
): void {
  const point = segment * 3;
  const segmentStart = track.cumulativeLengthsQ8[segment];
  const segmentLengthQ8 = track.segmentLengths[segment] << 8;
  const localQ8 = Math.max(0, Math.min(segmentLengthQ8, positionQ8 - segmentStart));
  cols.x[slot] =
    track.points[point] +
    Math.trunc(((track.points[point + 3] - track.points[point]) * localQ8) / segmentLengthQ8);
  cols.y[slot] =
    track.points[point + 1] +
    Math.trunc(((track.points[point + 4] - track.points[point + 1]) * localQ8) / segmentLengthQ8);
  cols.z[slot] =
    track.points[point + 2] +
    Math.trunc(((track.points[point + 5] - track.points[point + 2]) * localQ8) / segmentLengthQ8);
}

/**
 * Swing of hanging cars and spin of free-turning cars, driven by the sideways force at the head:
 * a damped spring pulls the swing toward the angle that balances that force; the force turns a
 * spinning car, whose bogie friction slows it again.
 */
function moveAttachedCars(
  track: VehicleTrack,
  cols: World['vehicles']['cols'],
  slot: number,
  segment: number,
  speed: number,
): void {
  if (track.vehicle !== VehicleKind.Swinging && track.vehicle !== VehicleKind.Spinning) return;
  const side = curveGQ8(speed, track.lateralCurvatureQ8[segment], track.curvatureShift);
  if (track.vehicle === VehicleKind.Swinging) {
    const target = Math.max(-MAX_SWING_Q8, Math.min(MAX_SWING_Q8, side));
    let rate = cols.swingRate[slot] + Math.trunc((target - cols.swing[slot]) / 4);
    rate -= Math.trunc(rate / 4);
    cols.swingRate[slot] = rate;
    cols.swing[slot] = Math.max(-MAX_SWING_Q8, Math.min(MAX_SWING_Q8, cols.swing[slot] + rate));
    return;
  }
  let rate = cols.spinRate[slot] + Math.trunc(side / 8);
  rate -= Math.trunc(rate / 16);
  rate = Math.max(-MAX_SPIN_RATE, Math.min(MAX_SPIN_RATE, rate));
  cols.spinRate[slot] = rate;
  cols.spin[slot] = (cols.spin[slot] + rate) & 0xffff;
}

/** Advances trains in slot order; track metadata is precomputed when layouts change. */
export function stepVehicles(world: World, tracks: VehicleTrackRegistry): void {
  const cols = world.vehicles.cols;
  for (const track of tracks.all()) track.blockOccupiedBy.fill(-1);
  for (let slot = 0; slot < world.vehicles.count; slot++) {
    const state = cols.state[slot];
    const moving =
      state === VehicleState.Running ||
      state === VehicleState.Testing ||
      state === VehicleState.Arriving;
    if (!moving && state !== VehicleState.Waiting) continue;
    const track = tracks.get(cols.rideId[slot]);
    if (!track) continue;
    const segment = segmentAt(track, Math.max(0, cols.trackPos[slot]));
    if (
      track.segmentFlags[segment] & VehicleSegmentFlag.Block &&
      cols.trackPos[slot] >= track.cumulativeLengthsQ8[segment] &&
      cols.trackPos[slot] < track.cumulativeLengthsQ8[segment + 1]
    ) {
      track.blockOccupiedBy[track.blockSectionStart[segment]] = slot;
    }
    if (!moving || !track.crashable) continue;
    for (let other = 0; other < slot; other++) {
      if (
        cols.state[other] !== VehicleState.Running &&
        cols.state[other] !== VehicleState.Testing &&
        cols.state[other] !== VehicleState.Arriving
      ) {
        continue;
      }
      if (
        cols.rideId[other] === cols.rideId[slot] &&
        cols.speed[other] + cols.speed[slot] >= COLLISION_SPEED_Q8 &&
        trainContactWithinTick(
          track,
          cols.trackPos[other],
          cols.speed[other],
          cols.trackPos[slot],
          cols.speed[slot],
        )
      ) {
        const segOther = segmentAt(track, Math.max(0, cols.trackPos[other]));
        placeTrain(track, cols, other, segOther, Math.max(0, cols.trackPos[other]));
        placeTrain(track, cols, slot, segment, Math.max(0, cols.trackPos[slot]));
        const cx = Math.trunc((cols.x[other] + cols.x[slot]) / 2);
        const cy = Math.trunc((cols.y[other] + cols.y[slot]) / 2);
        const cz = Math.trunc((cols.z[other] + cols.z[slot]) / 2);
        cols.state[other] = VehicleState.Crashed;
        cols.holdTicks[other] = CRASH_VFX_EMITTED_SENTINEL;
        triggerTrainCrash(world, slot, cx, cy, cz);
      }
    }
  }
  for (let slot = 0; slot < world.vehicles.count; slot++) {
    const track = tracks.get(cols.rideId[slot]);
    if (track) advanceTrain(world, track, slot);
  }
}

export const vehicleSystem: System = {
  name: 'vehicles',
  update(world) {
    if (world.vehicles.count === 0) return;
    const tracks = world.vehicleTracks ?? new VehicleTrackRegistry();
    world.vehicleTracks = tracks;
    syncVehicleTracks(world, tracks);
    stepVehicles(world, tracks);
  },
};
