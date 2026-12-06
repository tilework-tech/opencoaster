import { isHireBoatFreeRoaming } from '../sim/rides/boat-hire';
import { carMotionPosition, hasIndependentMotion, MAX_SLED_SWAY } from '../sim/vehicles/car-motion';
import type { World } from '../sim/core/world';
import {
  GOLF_ACTION_BALL,
  GOLF_ACTION_WALK,
  golfPuttsForHole,
  golfPuttingState,
  sampleGolfBallPath,
} from '../sim/vehicles/golf-putting';
import { GO_KART_LANE_SWING, GO_KART_LATERAL_WORLD, GO_KART_LIVERIES } from '../sim/rides/go-karts';
import { CAR_LENGTH_Q8 } from '../sim/vehicles/vehicle-system';
import type { VehicleTrack } from '../sim/vehicles/vehicle-system';
import { VehicleKind } from '../sim/vehicles/vehicle-kind';
import { VehicleState } from '../sim/vehicles/vehicle-store';
import type { SnapshotLayer } from './snapshot';

/** Roll class of a published car. */
export const enum CarBank {
  Level = 0,
  Left = 1,
  Right = 2,
  Inverted = 3,
}

export const CAR_HEADINGS = 8;
/** Pitch classes run from -3 (vertical drop) to +3 (vertical climb); 1 and 2 are 25 and 60 degrees. */
export const CAR_PITCH_MAX = 3;

export interface CarPose {
  rideId: number;
  /** Eighth-turn heading: 0 is +x, increasing toward +y. */
  heading: number;
  pitch: number;
  bank: CarBank;
  /** Number of riders assigned to this car, capped at seven for the packed pose. */
  passengers?: number;
  /** True for cars behind the lead car, even when the train runs backwards. */
  trailing?: boolean;
  /** Optional 3-bit action/pose code (0..7), used for Mini Golf golfer poses and golf ball. */
  action?: number;
  /** Per-vehicle visual variant index (0..7), sharing bits 13..15 for multi-livery racing karts. */
  variant?: number;
}

/** Word 3 of a car row: ride id in the high half, then action/variant, trailing, passengers, bank, pitch and heading. */
export function encodeCarPose(pose: CarPose): number {
  return (
    (pose.rideId << 16) |
    (((pose.action ?? pose.variant ?? 0) & 7) << 13) |
    (pose.bank << 7) |
    ((pose.pitch + CAR_PITCH_MAX) << 3) |
    ((Math.min(7, pose.passengers ?? 0) & 7) << 9) |
    (pose.trailing ? 1 << 12 : 0) |
    pose.heading
  );
}

export function decodeCarPose(word: number): CarPose {
  return {
    rideId: word >>> 16,
    variant: (word >> 13) & 7,
    bank: ((word >> 7) & 3) as CarBank,
    pitch: ((word >> 3) & 15) - CAR_PITCH_MAX,
    passengers: (word >> 9) & 7,
    trailing: (word & (1 << 12)) !== 0,
    action: (word >> 13) & 7,
    heading: word & 7,
  };
}

const BANK_SIN_THRESHOLD_Q8 = 64;
/** Swing (Q8 sine) past which a hanging car is drawn leaning, about 15 degrees. */
const SWING_LEAN_Q8 = 64;

function segmentIndex(track: VehicleTrack, positionQ8: number): number {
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

function headingOf(track: VehicleTrack, segment: number): number {
  const segments = track.segmentLengths.length;
  for (let step = 0; step < segments; step++) {
    for (const candidate of [segment - step, segment + step]) {
      if (candidate < 0 || candidate >= segments) continue;
      const p = candidate * 3;
      const dx = track.points[p + 3] - track.points[p];
      const dy = track.points[p + 4] - track.points[p + 1];
      if (dx !== 0 || dy !== 0) {
        const turn = Math.atan2(dy, dx) / (Math.PI * 2);
        return ((Math.round(turn * CAR_HEADINGS) % CAR_HEADINGS) + CAR_HEADINGS) % CAR_HEADINGS;
      }
    }
  }
  return 0;
}

function pitchOf(track: VehicleTrack, segment: number): number {
  const p = segment * 3;
  const dx = track.points[p + 3] - track.points[p];
  const dy = track.points[p + 4] - track.points[p + 1];
  const dz = track.points[p + 5] - track.points[p + 2];
  const angle = Math.atan2(Math.abs(dz), Math.hypot(dx, dy));
  const degrees = (angle * 180) / Math.PI;
  const magnitude = degrees < 13 ? 0 : degrees < 45 ? 1 : degrees < 77 ? 2 : 3;
  return dz < 0 ? -magnitude : magnitude;
}

function bankOf(track: VehicleTrack, segment: number): CarBank {
  if (track.invertedSegments[segment] || track.bankCosQ8[segment] < 0) return CarBank.Inverted;
  const sin = track.bankSinQ8[segment];
  if (sin > BANK_SIN_THRESHOLD_Q8) return CarBank.Right;
  if (sin < -BANK_SIN_THRESHOLD_Q8) return CarBank.Left;
  return CarBank.Level;
}

/** Writes one row per car of every train: world x/y/z, then the packed pose word. */
export function writeCarPoses(world: World, out: SnapshotLayer): void {
  const tracks = world.vehicleTracks;
  const cols = world.vehicles.cols;
  const capacity = out.data.length / 4;
  let count = 0;
  for (let slot = 0; tracks && slot < world.vehicles.count; slot++) {
    const track = tracks.get(cols.rideId[slot]);
    if (!track) continue;
    if (track.serviceLoop === 'hire' && isHireBoatFreeRoaming(cols, slot)) {
      if (count === capacity) break;
      const o = count * 4;
      out.data[o] = cols.x[slot];
      out.data[o + 1] = cols.y[slot];
      out.data[o + 2] = cols.z[slot];
      const heading =
        ((Math.round((cols.spin[slot] * CAR_HEADINGS) / 65536) % CAR_HEADINGS) + CAR_HEADINGS) %
        CAR_HEADINGS;
      out.data[o + 3] = encodeCarPose({
        rideId: cols.rideId[slot],
        heading,
        pitch: 0,
        bank: CarBank.Level,
        passengers: Math.min(7, cols.passengers[slot]),
        trailing: false,
      });
      count++;
      continue;
    }
    const carCount = Math.max(1, cols.carCount[slot]);
    const passengersPerCar = Math.floor(cols.passengers[slot] / carCount);
    const extraPassengers = cols.passengers[slot] % carCount;
    if (cols.state[slot] === VehicleState.FlyingOff) {
      const vx = cols.carMotion2[slot] / 256;
      const vy = cols.carMotion3[slot] / 256;
      const vz = cols.carMotion4[slot] / 256;
      const horiz = Math.hypot(vx, vy);
      const speed = Math.hypot(horiz, vz) || 1;
      const ux = vx / speed;
      const uy = vy / speed;
      const uz = vz / speed;
      const reversed = (cols.carMotion5[slot] & 2) !== 0;
      const turn = Math.atan2(vy, vx) / (Math.PI * 2);
      const rawHeading =
        ((Math.round(turn * CAR_HEADINGS) % CAR_HEADINGS) + CAR_HEADINGS) % CAR_HEADINGS;
      const pitchDeg = (Math.atan2(Math.abs(vz), Math.max(0.01, horiz)) * 180) / Math.PI;
      const pitchMag = pitchDeg < 13 ? 0 : pitchDeg < 45 ? 1 : pitchDeg < 77 ? 2 : 3;
      const rawPitch = vz < 0 ? -pitchMag : pitchMag;
      const spacing = CAR_LENGTH_Q8 / 256;
      for (let car = 0; car < carCount; car++) {
        if (count === capacity) break;
        const o = count * 4;
        const backDist = car * spacing;
        const dt = backDist / Math.max(4, speed);
        out.data[o] = Math.round(cols.x[slot] - ux * backDist);
        out.data[o + 1] = Math.round(cols.y[slot] - uy * backDist);
        // Trailing cars sit slightly earlier along the parabolic arc under gravity (0.5 units/tick^2)
        out.data[o + 2] = Math.round(cols.z[slot] - uz * backDist - 0.25 * dt * dt);
        out.data[o + 3] = encodeCarPose({
          rideId: cols.rideId[slot],
          heading: (rawHeading + (reversed ? CAR_HEADINGS / 2 : 0)) % CAR_HEADINGS,
          pitch: reversed ? -rawPitch : rawPitch,
          bank: CarBank.Level,
          passengers: Math.min(7, passengersPerCar + Number(car < extraPassengers)),
          trailing: car > 0,
          action: GOLF_ACTION_WALK,
        });
        count++;
      }
      continue;
    }
    for (let car = 0; car < carCount; car++) {
      if (count === capacity) break;
      let at = cols.trackPos[slot] - Math.round((car + 0.5) * CAR_LENGTH_Q8);
      if (at < 0) at = track.loop ? at + track.totalLengthQ8 : 0;
      const segment = segmentIndex(track, Math.min(at, track.totalLengthQ8 - 1));
      const p = segment * 3;
      const lengthQ8 = track.segmentLengths[segment] << 8;
      const local = Math.max(0, Math.min(lengthQ8, at - track.cumulativeLengthsQ8[segment]));
      const t = lengthQ8 > 0 ? local / lengthQ8 : 0;
      const o = count * 4;
      for (let axis = 0; axis < 3; axis++)
        out.data[o + axis] = Math.round(
          track.points[p + axis] + (track.points[p + 3 + axis] - track.points[p + axis]) * t,
        );
      // Cars that face against the direction of travel (after a reverser, or a shuttle running
      // back) point the other way, with pitch and roll seen from their own front.
      const backwards = track.reversedSegments[segment] !== 0;
      let bank = bankOf(track, segment);
      const independent = hasIndependentMotion(track.vehicle);
      const motion = independent ? carMotionPosition(cols, slot, car, track.vehicle) : 0;
      const sled = track.vehicle === VehicleKind.Bobsled;
      const goKart = track.vehicle === VehicleKind.GoKart;
      const swing = sled ? motion : goKart ? 0 : cols.swing[slot];
      if (bank === CarBank.Level && Math.abs(swing) > (sled ? 22 : SWING_LEAN_Q8))
        bank = swing > 0 ? CarBank.Right : CarBank.Left;
      if (goKart && cols.swing[slot] !== 0) {
        const offset = (GO_KART_LATERAL_WORLD * cols.swing[slot]) / GO_KART_LANE_SWING;
        const dx = track.points[p + 3] - track.points[p];
        const dy = track.points[p + 4] - track.points[p + 1];
        const horizontalLength = Math.hypot(dx, dy) || 1;
        out.data[o] += Math.round((dy * offset) / horizontalLength);
        out.data[o + 1] -= Math.round((dx * offset) / horizontalLength);
      }
      if (sled && motion !== 0) {
        // Leave room for the half-width of the sled inside the trough's outer lip.
        const offset = (28 * motion) / MAX_SLED_SWAY;
        const dx = track.points[p + 3] - track.points[p];
        const dy = track.points[p + 4] - track.points[p + 1];
        const horizontalLength = Math.hypot(dx, dy) || 1;
        out.data[o] += Math.round(
          (dy * offset * track.bankCosQ8[segment]) / (horizontalLength * 256),
        );
        out.data[o + 1] -= Math.round(
          (dx * offset * track.bankCosQ8[segment]) / (horizontalLength * 256),
        );
        out.data[o + 2] += Math.round(
          (offset * offset) / 96 + (offset * track.bankSinQ8[segment]) / 256,
        );
      }
      const spin =
        independent && !sled
          ? motion
          : track.vehicle === VehicleKind.Spinning
            ? cols.spin[slot]
            : 0;
      const spun = Math.round((spin * CAR_HEADINGS) / 65536);
      const golfHole =
        car === 0 && track.golfHoles.length > 0 && cols.holdTicks[slot] > 0
          ? track.golfHoles.find((hole) => hole.teePosQ8 === cols.trackPos[slot])
          : undefined;
      const golfFrame = golfHole
        ? golfPuttingState(
            cols.holdTicks[slot],
            golfPuttsForHole(
              cols.rideId[slot],
              world.vehicles.slotToId[slot],
              cols.completedCircuits[slot],
              golfHole.holeIndex,
            ),
          )
        : undefined;
      out.data[o + 3] = encodeCarPose({
        rideId: cols.rideId[slot],
        heading:
          (headingOf(track, segment) + (backwards ? CAR_HEADINGS / 2 : 0) + spun) % CAR_HEADINGS,
        pitch: backwards ? -pitchOf(track, segment) : pitchOf(track, segment),
        bank: backwards && (bank === CarBank.Left || bank === CarBank.Right) ? 3 - bank : bank,
        passengers: Math.min(7, passengersPerCar + Number(car < extraPassengers)),
        trailing: car > 0,
        action: golfFrame
          ? golfFrame.golferAction
          : goKart
            ? cols.spin[slot] % GO_KART_LIVERIES
            : GOLF_ACTION_WALK,
      });
      count++;
      if (golfHole && golfFrame?.ballVisible && cols.passengers[slot] > 0 && count < capacity) {
        const [bx, by, bz] = sampleGolfBallPath(golfHole.ballPath, golfFrame.ballProgress);
        const bo = count * 4;
        out.data[bo] = bx;
        out.data[bo + 1] = by;
        out.data[bo + 2] = bz;
        out.data[bo + 3] = encodeCarPose({
          rideId: cols.rideId[slot],
          heading: 0,
          pitch: 0,
          bank: CarBank.Level,
          passengers: 1,
          trailing: true,
          action: GOLF_ACTION_BALL,
        });
        count++;
      }
    }
  }
  out.count = count;
}
