import { RideInfo, SNAPSHOT_STRIDE, isRidingGuestRow } from '../worker/snapshot';
import type { Snapshot, SnapshotLayer } from '../worker/snapshot';
import { RIDE_INFO_STRIDE } from '../worker/snapshot';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';

const MIN_INTERVAL_MS = 25;
const MAX_INTERVAL_MS = 400;
const DEFAULT_INTERVAL_MS = 60;
const MAX_ALPHA = 1.15;

const PERSON_TELEPORT_SQ = (3 * TILE_UNITS) ** 2;
const PERSON_Z_TELEPORT = 3 * Z_STEP;
const CAR_TELEPORT_SQ = (6 * TILE_UNITS) ** 2;
const CAR_Z_TELEPORT = 6 * Z_STEP;
const BALLOON_TELEPORT_SQ = (4 * TILE_UNITS) ** 2;
const BALLOON_Z_TELEPORT = 6 * Z_STEP;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function ensureInt32(current: Int32Array<ArrayBuffer>, needed: number): Int32Array<ArrayBuffer> {
  if (current.length >= needed) return current;
  let size = Math.max(64, current.length || 64);
  while (size < needed) size *= 2;
  return new Int32Array(size);
}

/**
 * Shortest signed angular delta in eighth-turns (-4..+3) from heading `a` to `b` (0..7).
 */
export function wrapHeadingDelta(a: number, b: number): number {
  return ((((b - a + 12) % 8) + 8) % 8) - 4;
}

/**
 * Zero-allocation client-side snapshot interpolator for remote multiplayer guests.
 *
 * `push()` runs at the network update cadence (~15-20 Hz) and pre-resolves stable ID
 * matches and teleport guards into flat index tables. `sample(now)` runs every
 * `requestAnimationFrame` (~60 FPS) with zero heap allocations, writing smooth positions,
 * wrapped car headings, and ride animation phases directly into pre-allocated buffers.
 */
export class SnapshotInterpolator {
  private prev: Snapshot | null = null;
  private curr: Snapshot | null = null;
  private out: Snapshot | null = null;
  private receivedAt = 0;
  private intervalMs = DEFAULT_INTERVAL_MS;
  private hasInterval = false;

  private guestsData = new Int32Array(0);
  private guestPrevIdx = new Int32Array(0);
  private staffData = new Int32Array(0);
  private staffPrevIdx = new Int32Array(0);
  private animalsData = new Int32Array(0);
  private animalPrevIdx = new Int32Array(0);
  private carsData = new Int32Array(0);
  private carPrevIdx = new Int32Array(0);
  private vehiclesData = new Int32Array(0);
  private vehiclePrevIdx = new Int32Array(0);
  private balloonsData = new Int32Array(0);
  private balloonPrevIdx = new Int32Array(0);
  private rideInfoData = new Int32Array(0);
  private ridePrevIdx = new Int32Array(0);

  private readonly outGuests: SnapshotLayer = { count: 0, data: this.guestsData };
  private readonly outStaff: SnapshotLayer = { count: 0, data: this.staffData };
  private readonly outAnimals: SnapshotLayer = { count: 0, data: this.animalsData };
  private readonly outCars: SnapshotLayer = { count: 0, data: this.carsData };
  private readonly outVehicles: SnapshotLayer = { count: 0, data: this.vehiclesData };
  private readonly outBalloons: SnapshotLayer = { count: 0, data: this.balloonsData };

  private readonly idMap = new Map<number, number>();
  private readonly carOrdinals = new Map<number, number>();

  reset(): void {
    this.prev = null;
    this.curr = null;
    this.out = null;
    this.receivedAt = 0;
    this.intervalMs = DEFAULT_INTERVAL_MS;
    this.hasInterval = false;
    this.idMap.clear();
    this.carOrdinals.clear();
  }

  get currentIntervalMs(): number {
    return this.intervalMs;
  }

  get latest(): Snapshot | null {
    return this.out;
  }

  setFeedback(feedback: Snapshot['feedback']): void {
    if (this.out) this.out.feedback = feedback;
  }

  setVisualEpoch(epoch: number): void {
    if (this.out) this.out.visualEpoch = epoch;
  }

  /**
   * Applies an optimistic construction overlay (rides, tracks, grounds, buildable, audio)
   * directly onto the current interpolated frame without disturbing entity interpolation timing.
   */
  applyOverlay(snapshot: Snapshot): Snapshot | null {
    if (!this.curr || !this.out) return null;
    const nextCurr: Snapshot = {
      ...this.curr,
      rides: snapshot.rides,
      rideInfo: snapshot.rideInfo,
      tracks: snapshot.tracks,
      trackLinks: snapshot.trackLinks,
      grounds: snapshot.grounds,
      buildable: snapshot.buildable,
      mazeLayouts: snapshot.mazeLayouts,
      audioEvents: snapshot.audioEvents,
    };
    this.curr = nextCurr;

    const rideInfoLen = nextCurr.rides.count * RIDE_INFO_STRIDE;
    this.rideInfoData = ensureInt32(this.rideInfoData, rideInfoLen);
    this.ridePrevIdx = ensureInt32(this.ridePrevIdx, nextCurr.rides.count);
    if (rideInfoLen > 0) {
      this.rideInfoData.set(nextCurr.rideInfo.subarray(0, rideInfoLen), 0);
    }
    if (this.prev && this.prev !== nextCurr) {
      this.matchRides(
        this.prev.rides.count,
        this.prev.rideInfo,
        nextCurr.rides.count,
        nextCurr.rideInfo,
      );
    } else {
      this.ridePrevIdx.fill(-1, 0, nextCurr.rides.count);
    }

    this.out.rides = nextCurr.rides;
    this.out.rideInfo = this.rideInfoData;
    this.out.tracks = nextCurr.tracks;
    this.out.trackLinks = nextCurr.trackLinks;
    this.out.grounds = nextCurr.grounds;
    this.out.buildable = nextCurr.buildable;
    this.out.mazeLayouts = nextCurr.mazeLayouts;
    this.out.audioEvents = nextCurr.audioEvents;
    return this.out;
  }

  push(snapshot: Snapshot, now: number): Snapshot {
    if (!this.curr || snapshot.revision < this.curr.revision || snapshot.tick < this.curr.tick) {
      this.prev = snapshot;
      this.curr = snapshot;
      this.receivedAt = now;
      this.intervalMs = DEFAULT_INTERVAL_MS;
      this.hasInterval = false;
    } else {
      const rawDt = now - this.receivedAt;
      if (rawDt > 0) {
        const clampedDt = clamp(rawDt, MIN_INTERVAL_MS, MAX_INTERVAL_MS);
        this.intervalMs = this.hasInterval
          ? clamp(this.intervalMs * 0.65 + clampedDt * 0.35, MIN_INTERVAL_MS, MAX_INTERVAL_MS)
          : clampedDt;
        this.hasInterval = true;
      }
      this.prev = this.curr;
      this.curr = snapshot;
      this.receivedAt = now;
    }

    const curr = this.curr;
    const prev = this.prev;

    // Grow reusable buffers only when entity counts exceed current capacity.
    this.guestsData = ensureInt32(this.guestsData, curr.guests.count * SNAPSHOT_STRIDE);
    this.guestPrevIdx = ensureInt32(this.guestPrevIdx, curr.guests.count);
    this.staffData = ensureInt32(this.staffData, curr.staff.count * SNAPSHOT_STRIDE);
    this.staffPrevIdx = ensureInt32(this.staffPrevIdx, curr.staff.count);
    this.animalsData = ensureInt32(this.animalsData, curr.animals.count * SNAPSHOT_STRIDE);
    this.animalPrevIdx = ensureInt32(this.animalPrevIdx, curr.animals.count);
    this.carsData = ensureInt32(this.carsData, curr.cars.count * SNAPSHOT_STRIDE);
    this.carPrevIdx = ensureInt32(this.carPrevIdx, curr.cars.count);
    this.vehiclesData = ensureInt32(this.vehiclesData, curr.vehicles.count * SNAPSHOT_STRIDE);
    this.vehiclePrevIdx = ensureInt32(this.vehiclePrevIdx, curr.vehicles.count);
    this.balloonsData = ensureInt32(
      this.balloonsData,
      curr.releasedBalloons.count * SNAPSHOT_STRIDE,
    );
    this.balloonPrevIdx = ensureInt32(this.balloonPrevIdx, curr.releasedBalloons.count);
    const rideInfoLen = curr.rides.count * RIDE_INFO_STRIDE;
    this.rideInfoData = ensureInt32(this.rideInfoData, rideInfoLen);
    this.ridePrevIdx = ensureInt32(this.ridePrevIdx, curr.rides.count);

    this.outGuests.count = curr.guests.count;
    this.outGuests.data = this.guestsData;
    this.outStaff.count = curr.staff.count;
    this.outStaff.data = this.staffData;
    this.outAnimals.count = curr.animals.count;
    this.outAnimals.data = this.animalsData;
    this.outCars.count = curr.cars.count;
    this.outCars.data = this.carsData;
    this.outVehicles.count = curr.vehicles.count;
    this.outVehicles.data = this.vehiclesData;
    this.outBalloons.count = curr.releasedBalloons.count;
    this.outBalloons.data = this.balloonsData;

    if (rideInfoLen > 0) {
      this.rideInfoData.set(curr.rideInfo.subarray(0, rideInfoLen), 0);
    }

    if (!this.out) {
      this.out = {
        ...curr,
        guests: this.outGuests,
        staff: this.outStaff,
        animals: this.outAnimals,
        cars: this.outCars,
        vehicles: this.outVehicles,
        releasedBalloons: this.outBalloons,
        rideInfo: this.rideInfoData,
      };
    } else {
      Object.assign(this.out, curr);
      this.out.guests = this.outGuests;
      this.out.staff = this.outStaff;
      this.out.animals = this.outAnimals;
      this.out.cars = this.outCars;
      this.out.vehicles = this.outVehicles;
      this.out.releasedBalloons = this.outBalloons;
      this.out.rideInfo = this.rideInfoData;
    }

    if (prev && prev !== curr) {
      this.matchById(
        prev.guestIds,
        prev.guests,
        curr.guestIds,
        curr.guests,
        this.guestPrevIdx,
        PERSON_TELEPORT_SQ,
        PERSON_Z_TELEPORT,
        true,
      );
      this.matchById(
        prev.staffIds,
        prev.staff,
        curr.staffIds,
        curr.staff,
        this.staffPrevIdx,
        PERSON_TELEPORT_SQ,
        PERSON_Z_TELEPORT,
        false,
      );
      this.matchById(
        prev.animalIds,
        prev.animals,
        curr.animalIds,
        curr.animals,
        this.animalPrevIdx,
        PERSON_TELEPORT_SQ,
        PERSON_Z_TELEPORT,
        false,
      );
      this.matchCars(prev.cars, curr.cars, this.carPrevIdx);
      this.matchVehicles(prev.vehicles, curr.vehicles, this.vehiclePrevIdx);
      this.matchBalloons(prev.releasedBalloons, curr.releasedBalloons, this.balloonPrevIdx);
      this.matchRides(prev.rides.count, prev.rideInfo, curr.rides.count, curr.rideInfo);
    } else {
      this.guestPrevIdx.fill(-1, 0, curr.guests.count);
      this.staffPrevIdx.fill(-1, 0, curr.staff.count);
      this.animalPrevIdx.fill(-1, 0, curr.animals.count);
      this.carPrevIdx.fill(-1, 0, curr.cars.count);
      this.vehiclePrevIdx.fill(-1, 0, curr.vehicles.count);
      this.balloonPrevIdx.fill(-1, 0, curr.releasedBalloons.count);
      this.ridePrevIdx.fill(-1, 0, curr.rides.count);
    }

    return this.sample(now)!;
  }

  sample(now: number): Snapshot | null {
    const out = this.out;
    const curr = this.curr;
    const prev = this.prev;
    if (!out || !curr) return null;

    const canInterp = prev !== null && prev !== curr && curr.tick > prev.tick;
    const alpha = canInterp ? clamp((now - this.receivedAt) / this.intervalMs, 0, MAX_ALPHA) : 1;
    const animAlpha = alpha > 1 ? 1 : alpha;

    interpolateLayer(
      prev?.guests.data ?? curr.guests.data,
      curr.guests.data,
      this.guestsData,
      this.guestPrevIdx,
      curr.guests.count,
      alpha,
      canInterp,
    );
    interpolateLayer(
      prev?.staff.data ?? curr.staff.data,
      curr.staff.data,
      this.staffData,
      this.staffPrevIdx,
      curr.staff.count,
      alpha,
      canInterp,
    );
    interpolateLayer(
      prev?.animals.data ?? curr.animals.data,
      curr.animals.data,
      this.animalsData,
      this.animalPrevIdx,
      curr.animals.count,
      alpha,
      canInterp,
    );
    interpolateCars(
      prev?.cars.data ?? curr.cars.data,
      curr.cars.data,
      this.carsData,
      this.carPrevIdx,
      curr.cars.count,
      alpha,
      animAlpha,
      canInterp,
    );
    interpolateLayer(
      prev?.vehicles.data ?? curr.vehicles.data,
      curr.vehicles.data,
      this.vehiclesData,
      this.vehiclePrevIdx,
      curr.vehicles.count,
      alpha,
      canInterp,
    );
    interpolateLayer(
      prev?.releasedBalloons.data ?? curr.releasedBalloons.data,
      curr.releasedBalloons.data,
      this.balloonsData,
      this.balloonPrevIdx,
      curr.releasedBalloons.count,
      alpha,
      canInterp,
    );

    if (canInterp && prev) {
      out.tick = Math.round(prev.tick + (curr.tick - prev.tick) * animAlpha);
      const rideCount = curr.rides.count;
      const prevInfo = prev.rideInfo;
      const currInfo = curr.rideInfo;
      const outInfo = this.rideInfoData;
      const prevIdx = this.ridePrevIdx;
      for (let i = 0; i < rideCount; i++) {
        const p = prevIdx[i]!;
        if (p < 0) continue;
        const po = p * RIDE_INFO_STRIDE;
        const co = i * RIDE_INFO_STRIDE;
        const prevPhase = prevInfo[po + RideInfo.PhaseProgress]!;
        const currPhase = currInfo[co + RideInfo.PhaseProgress]!;
        if (currPhase >= prevPhase) {
          outInfo[co + RideInfo.PhaseProgress] = Math.round(
            prevPhase + (currPhase - prevPhase) * animAlpha,
          );
        } else if (prevPhase > 700 && currPhase < 300) {
          const delta = currPhase + 1000 - prevPhase;
          outInfo[co + RideInfo.PhaseProgress] = Math.round(prevPhase + delta * animAlpha) % 1000;
        } else {
          outInfo[co + RideInfo.PhaseProgress] = currPhase;
        }
        const prevCabin = prevInfo[po + RideInfo.TowerCabinLevel]!;
        const currCabin = currInfo[co + RideInfo.TowerCabinLevel]!;
        outInfo[co + RideInfo.TowerCabinLevel] = Math.round(
          prevCabin + (currCabin - prevCabin) * animAlpha,
        );
      }
    } else {
      out.tick = curr.tick;
    }

    return out;
  }

  private matchById(
    prevIds: Int32Array,
    prevLayer: SnapshotLayer,
    currIds: Int32Array,
    currLayer: SnapshotLayer,
    outIdx: Int32Array,
    maxDistSq: number,
    maxDz: number,
    checkRiding: boolean,
  ): void {
    const map = this.idMap;
    map.clear();
    const prevCount = Math.min(prevLayer.count, prevIds.length);
    for (let i = 0; i < prevCount; i++) {
      map.set(prevIds[i]!, i);
    }
    const currCount = currLayer.count;
    const pData = prevLayer.data;
    const cData = currLayer.data;
    for (let i = 0; i < currCount; i++) {
      const id = i < currIds.length ? currIds[i]! : -1;
      const p = map.get(id);
      if (p === undefined) {
        outIdx[i] = -1;
        continue;
      }
      const po = p * SNAPSHOT_STRIDE;
      const co = i * SNAPSHOT_STRIDE;
      if (checkRiding && isRidingGuestRow(pData[po + 3]!) !== isRidingGuestRow(cData[co + 3]!)) {
        outIdx[i] = -1;
        continue;
      }
      const dx = cData[co]! - pData[po]!;
      const dy = cData[co + 1]! - pData[po + 1]!;
      const dz = cData[co + 2]! - pData[po + 2]!;
      outIdx[i] = dx * dx + dy * dy <= maxDistSq && Math.abs(dz) <= maxDz ? p : -1;
    }
  }

  private matchCars(prevCars: SnapshotLayer, currCars: SnapshotLayer, outIdx: Int32Array): void {
    const map = this.idMap;
    const ordinals = this.carOrdinals;
    map.clear();
    ordinals.clear();
    const pData = prevCars.data;
    for (let i = 0; i < prevCars.count; i++) {
      const rideId = pData[i * SNAPSHOT_STRIDE + 3]! >>> 16;
      const ord = ordinals.get(rideId) ?? 0;
      ordinals.set(rideId, ord + 1);
      map.set((rideId << 12) | ord, i);
    }
    ordinals.clear();
    const cData = currCars.data;
    for (let i = 0; i < currCars.count; i++) {
      const co = i * SNAPSHOT_STRIDE;
      const rideId = cData[co + 3]! >>> 16;
      const ord = ordinals.get(rideId) ?? 0;
      ordinals.set(rideId, ord + 1);
      const p = map.get((rideId << 12) | ord);
      if (p === undefined) {
        outIdx[i] = -1;
        continue;
      }
      const po = p * SNAPSHOT_STRIDE;
      const dx = cData[co]! - pData[po]!;
      const dy = cData[co + 1]! - pData[po + 1]!;
      const dz = cData[co + 2]! - pData[po + 2]!;
      outIdx[i] = dx * dx + dy * dy <= CAR_TELEPORT_SQ && Math.abs(dz) <= CAR_Z_TELEPORT ? p : -1;
    }
  }

  private matchVehicles(
    prevVehicles: SnapshotLayer,
    currVehicles: SnapshotLayer,
    outIdx: Int32Array,
  ): void {
    const count = currVehicles.count;
    if (prevVehicles.count !== count) {
      outIdx.fill(-1, 0, count);
      return;
    }
    const pData = prevVehicles.data;
    const cData = currVehicles.data;
    for (let i = 0; i < count; i++) {
      const o = i * SNAPSHOT_STRIDE;
      const dx = cData[o]! - pData[o]!;
      const dy = cData[o + 1]! - pData[o + 1]!;
      const dz = cData[o + 2]! - pData[o + 2]!;
      outIdx[i] = dx * dx + dy * dy <= CAR_TELEPORT_SQ && Math.abs(dz) <= CAR_Z_TELEPORT ? i : -1;
    }
  }

  private matchBalloons(
    prevBalloons: SnapshotLayer,
    currBalloons: SnapshotLayer,
    outIdx: Int32Array,
  ): void {
    const map = this.idMap;
    map.clear();
    const pData = prevBalloons.data;
    for (let i = 0; i < prevBalloons.count; i++) {
      map.set(pData[i * SNAPSHOT_STRIDE + 3]!, i);
    }
    const cData = currBalloons.data;
    for (let i = 0; i < currBalloons.count; i++) {
      const co = i * SNAPSHOT_STRIDE;
      const p = map.get(cData[co + 3]!);
      if (p === undefined) {
        outIdx[i] = -1;
        continue;
      }
      const po = p * SNAPSHOT_STRIDE;
      const dx = cData[co]! - pData[po]!;
      const dy = cData[co + 1]! - pData[po + 1]!;
      const dz = cData[co + 2]! - pData[po + 2]!;
      outIdx[i] =
        dx * dx + dy * dy <= BALLOON_TELEPORT_SQ && Math.abs(dz) <= BALLOON_Z_TELEPORT ? p : -1;
    }
  }

  private matchRides(
    prevCount: number,
    prevInfo: Int32Array,
    currCount: number,
    currInfo: Int32Array,
  ): void {
    const map = this.idMap;
    map.clear();
    for (let i = 0; i < prevCount; i++) {
      map.set(prevInfo[i * RIDE_INFO_STRIDE + RideInfo.Id]!, i);
    }
    for (let i = 0; i < currCount; i++) {
      const co = i * RIDE_INFO_STRIDE;
      const p = map.get(currInfo[co + RideInfo.Id]!);
      if (p === undefined) {
        this.ridePrevIdx[i] = -1;
        continue;
      }
      const po = p * RIDE_INFO_STRIDE;
      this.ridePrevIdx[i] =
        prevInfo[po + RideInfo.Phase] === currInfo[co + RideInfo.Phase] ? p : -1;
    }
  }
}

function interpolateLayer(
  prevData: Int32Array,
  currData: Int32Array,
  outData: Int32Array,
  prevIdx: Int32Array,
  count: number,
  alpha: number,
  canInterp: boolean,
): void {
  if (!canInterp) {
    for (let i = 0, end = count * SNAPSHOT_STRIDE; i < end; i++) {
      outData[i] = currData[i]!;
    }
    return;
  }
  for (let i = 0; i < count; i++) {
    const co = i * SNAPSHOT_STRIDE;
    const p = prevIdx[i]!;
    if (p >= 0) {
      const po = p * SNAPSHOT_STRIDE;
      outData[co] = Math.round(prevData[po]! + (currData[co]! - prevData[po]!) * alpha);
      outData[co + 1] = Math.round(
        prevData[po + 1]! + (currData[co + 1]! - prevData[po + 1]!) * alpha,
      );
      outData[co + 2] = Math.round(
        prevData[po + 2]! + (currData[co + 2]! - prevData[po + 2]!) * alpha,
      );
    } else {
      outData[co] = currData[co]!;
      outData[co + 1] = currData[co + 1]!;
      outData[co + 2] = currData[co + 2]!;
    }
    outData[co + 3] = currData[co + 3]!;
  }
}

function interpolateCars(
  prevData: Int32Array,
  currData: Int32Array,
  outData: Int32Array,
  prevIdx: Int32Array,
  count: number,
  alpha: number,
  animAlpha: number,
  canInterp: boolean,
): void {
  if (!canInterp) {
    for (let i = 0, end = count * SNAPSHOT_STRIDE; i < end; i++) {
      outData[i] = currData[i]!;
    }
    return;
  }
  for (let i = 0; i < count; i++) {
    const co = i * SNAPSHOT_STRIDE;
    const p = prevIdx[i]!;
    const currMeta = currData[co + 3]!;
    if (p >= 0) {
      const po = p * SNAPSHOT_STRIDE;
      outData[co] = Math.round(prevData[po]! + (currData[co]! - prevData[po]!) * alpha);
      outData[co + 1] = Math.round(
        prevData[po + 1]! + (currData[co + 1]! - prevData[po + 1]!) * alpha,
      );
      outData[co + 2] = Math.round(
        prevData[po + 2]! + (currData[co + 2]! - prevData[po + 2]!) * alpha,
      );
      const h0 = prevData[po + 3]! & 7;
      const h1 = currMeta & 7;
      const delta = wrapHeadingDelta(h0, h1);
      if (delta !== 0 && Math.abs(delta) <= 2) {
        const heading = (((Math.round(h0 + delta * animAlpha) % 8) + 8) % 8) & 7;
        outData[co + 3] = (currMeta & ~7) | heading;
      } else {
        outData[co + 3] = currMeta;
      }
    } else {
      outData[co] = currData[co]!;
      outData[co + 1] = currData[co + 1]!;
      outData[co + 2] = currData[co + 2]!;
      outData[co + 3] = currMeta;
    }
  }
}
