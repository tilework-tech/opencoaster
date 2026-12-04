import type { World } from '../core/world';
import { VehicleKind } from './vehicle-kind';

type VehicleColumns = World['vehicles']['cols'];
const trailingColumns = ['carMotion2', 'carMotion3', 'carMotion4', 'carMotion5'] as const;
export const MOTION_CARS = 1 + trailingColumns.length;

const TURN = 65536;
export const MAX_SLED_SWAY = 96;
const MAX_TUB_RATE = 3072;
/** Bank-adjusted load that overcomes the sled trough's containment, in Q8 G. */
export const TROUGH_LIMIT_Q8 = 960;

export function hasIndependentMotion(kind: VehicleKind): boolean {
  return (
    kind === VehicleKind.Bobsled ||
    kind === VehicleKind.Tub ||
    kind === VehicleKind.Dinghy ||
    kind === VehicleKind.Raft
  );
}

function signedAngle(angle: number): number {
  return (angle << 16) >> 16;
}

/** Normalized sled displacement, or a rotating car's angle in 1/65536 turns. */
export function carMotionPosition(
  cols: VehicleColumns,
  slot: number,
  car: number,
  kind: VehicleKind,
): number {
  if (car === 0) return kind === VehicleKind.Bobsled ? cols.swing[slot] : cols.spin[slot];
  const packed = cols[trailingColumns[car - 1]]?.[slot] ?? 0;
  return kind === VehicleKind.Bobsled ? signedAngle(packed) : packed & (TURN - 1);
}

function clamp(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

function damp(rate: number, divisor: number): number {
  return rate - Math.sign(rate) * Math.ceil(Math.abs(rate) / divisor);
}

/** Advances one car from the bank-adjusted lateral acceleration under its centre. */
export function moveIndependentCar(
  cols: VehicleColumns,
  slot: number,
  car: number,
  kind: VehicleKind,
  loadQ8: number,
  station: boolean,
): number {
  const sled = kind === VehicleKind.Bobsled;
  const trailing = car > 0 ? cols[trailingColumns[car - 1]] : undefined;
  let position = carMotionPosition(cols, slot, car, kind);
  let rate = trailing ? trailing[slot] >> 16 : sled ? cols.swingRate[slot] : cols.spinRate[slot];
  let peak = 0;

  if (station) {
    // A slow station channel or guide centres a car without adding to its measured motion.
    position = damp(signedAngle(position), 4);
    rate = 0;
  } else if (sled) {
    const target = clamp(Math.trunc(loadQ8 / 9), MAX_SLED_SWAY);
    rate = damp(rate + Math.trunc((target - position) / 3), 4);
    position = clamp(position + rate, MAX_SLED_SWAY);
    if (Math.abs(position) === MAX_SLED_SWAY && Math.sign(rate) === Math.sign(position)) rate = 0;
    peak = Math.trunc((Math.abs(position) * 256) / MAX_SLED_SWAY);
  } else if (kind === VehicleKind.Dinghy) {
    // The elongated hull yaws across the channel and the current pulls it back into line.
    position = signedAngle(position);
    rate = clamp(damp(rate + Math.trunc(loadQ8 * 20 - position / 8), 3), 1700);
    position = clamp(position + rate, TURN / 4);
    peak = Math.trunc((Math.abs(position) * 170) / (TURN / 4));
  } else {
    const tub = kind === VehicleKind.Tub;
    // Round tubs turn easily on their pivots. Water drag makes rafts respond more gently.
    const impulse = tub ? loadQ8 * 2 : Math.trunc(loadQ8 / 2);
    const limit = tub ? MAX_TUB_RATE : 1600;
    rate = clamp(damp(rate + impulse, tub ? 12 : 18), limit);
    position = (position + rate) & (TURN - 1);
    peak = Math.trunc((Math.abs(rate) * (tub ? 256 : 192)) / limit);
  }

  if (trailing) trailing[slot] = (rate << 16) | (position & (TURN - 1));
  else if (sled) {
    cols.swing[slot] = position;
    cols.swingRate[slot] = rate;
  } else {
    cols.spin[slot] = position & (TURN - 1);
    cols.spinRate[slot] = rate;
  }
  return peak;
}
