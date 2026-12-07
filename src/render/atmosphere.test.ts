import { describe, expect, it } from 'vitest';
import { TICK_RATE, TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { RideState } from '../sim/rides/ride-store';
import { RideType } from '../sim/rides/ride-types';
import { WeatherKind } from '../sim/weather/weather';
import { BarrierId, newBarrierData } from '../sim/zoo/barriers';
import { encodeCarPose } from '../worker/car-poses';
import { createSnapshot, RIDE_INFO_STRIDE, RideFlag, RideInfo } from '../worker/snapshot';
import { packTrackMetadata } from '../worker/track-metadata';
import {
  LIGHT_STRIDE,
  LightKind,
  ParkLightBuffer,
  TICKS_PER_NIGHT_CYCLE,
  atmosphereAt,
  collectParkLights,
  lightningAt,
} from './night-lighting';
import type { Camera, MapData } from './renderer';
import { defaultViewVisibility } from './view-visibility';

const tickAt = (hour: number) => (((hour + 16) % 24) / 24) * TICKS_PER_NIGHT_CYCLE;
const sunny = (hour: number) => atmosphereAt(tickAt(hour), WeatherKind.Sunny, true, false);

describe('park atmosphere', () => {
  it('moves smoothly between warm morning, neutral noon, warm sunset and cool night', () => {
    const [morning, noon, sunset, night] = [7, 12, 18.75, 0].map(sunny);
    expect(morning.tint[0]).toBeGreaterThan(morning.tint[2]);
    expect(noon.tint).toEqual([255, 255, 255]);
    expect(sunset.sky[0]).toBeGreaterThan(sunset.sky[2]);
    expect(sunset.tint[0]).toBeGreaterThan(sunset.tint[2]);
    expect(night.tint[2]).toBeGreaterThan(night.tint[0]);
    expect(new Set([morning, noon, sunset, night].map(({ sky }) => sky.join())).size).toBe(4);
    expect(noon.light).toBe(0);
    expect(sunset.light).toBeGreaterThan(0);
    expect(night.light).toBeGreaterThan(sunset.light);
    for (const hour of [4, 6.5, 8, 16, 18.5, 21, 24]) {
      const before = sunny(hour - 0.001);
      const after = sunny(hour + 0.001);
      for (let channel = 0; channel < 3; channel++) {
        expect(Math.abs(before.sky[channel] - after.sky[channel])).toBeLessThan(1);
        expect(Math.abs(before.tint[channel] - after.tint[channel])).toBeLessThan(1);
      }
    }
  });

  it('repeats on the existing gentle cycle', () => {
    const minutes = TICKS_PER_NIGHT_CYCLE / (TICK_RATE * 60);
    expect(minutes).toBeGreaterThanOrEqual(6);
    expect(minutes).toBeLessThanOrEqual(10);
    expect(atmosphereAt(tickAt(0) + TICKS_PER_NIGHT_CYCLE, WeatherKind.Sunny, true, false)).toEqual(
      sunny(0),
    );
  });

  it('keeps daylight stable when disabled or reduced while overcast and storms still dim it', () => {
    const clear = atmosphereAt(tickAt(0), WeatherKind.Sunny, false, false);
    expect(atmosphereAt(tickAt(12), WeatherKind.Sunny, false, false)).toEqual(clear);
    expect(atmosphereAt(tickAt(0), WeatherKind.Sunny, true, true)).toEqual(clear);
    const overcast = atmosphereAt(tickAt(0), WeatherKind.Cloudy, true, true);
    const rain = atmosphereAt(tickAt(0), WeatherKind.Rain, true, true);
    const storm = atmosphereAt(tickAt(0), WeatherKind.Storm, true, true);
    expect(overcast.tint[0]).toBeLessThan(clear.tint[0]);
    expect(rain.tint[0]).toBeLessThan(overcast.tint[0]);
    expect(storm.tint[0]).toBeLessThan(rain.tint[0]);
    expect(storm.light).toBe(0);
  });

  it('allows only isolated, dim storm pulses and suppresses them with reduced motion', () => {
    let pulses = 0;
    let wasLit = false;
    let lastPulse = -Infinity;
    for (let elapsed = 0; elapsed < 45_000; elapsed += 20) {
      const flash = lightningAt(elapsed, false);
      expect(flash).toBeLessThanOrEqual(0.16);
      expect(lightningAt(elapsed, true)).toBe(0);
      if (flash > 0 && !wasLit) {
        expect(elapsed - lastPulse).toBeGreaterThan(5000);
        lastPulse = elapsed;
        pulses++;
      }
      wasLit = flash > 0;
    }
    expect(pulses).toBeGreaterThan(2);
  });
});

it('projects stations and serving stalls for open rides and culls distant lights', () => {
  const map: MapData = {
    width: 16,
    height: 16,
    heights: new Uint8Array(256).fill(4),
    surface: new Uint8Array(256),
    slope: new Uint8Array(256),
  };
  const camera: Camera = { x: 0, y: 220, zoom: 1, rotation: 0 };
  const snapshot = createSnapshot({
    guests: 0,
    staff: 0,
    vehicles: 0,
    litter: 0,
    rides: 2,
    tracks: 2,
  });
  snapshot.rides.count = 2;
  const setRide = (row: number, type: RideType) => {
    const offset = row * RIDE_INFO_STRIDE;
    snapshot.rideInfo[offset + RideInfo.Id] = row + 1;
    snapshot.rideInfo[offset + RideInfo.Type] = type;
    snapshot.rideInfo[offset + RideInfo.State] = RideState.Open;
    snapshot.rideInfo[offset + RideInfo.RideX] = 7 + row;
    snapshot.rideInfo[offset + RideInfo.RideY] = 7;
    snapshot.rideInfo[offset + RideInfo.BaseLevel] = 4;
  };
  setRide(0, RideType.BurgerStall);
  setRide(1, RideType.LogFlume);
  snapshot.tracks.count = 2;
  snapshot.tracks.data.set([
    8 * 256 + 128,
    7 * 256 + 128,
    256,
    packTrackMetadata(0, 0, 0, 2),
    9 * 256 + 128,
    7 * 256 + 128,
    256,
    packTrackMetadata(1, 0, 0, 2),
  ]);
  const lights = new ParkLightBuffer();
  expect(collectParkLights(snapshot, map, camera, 640, 400, lights)).toBe(2);
  expect(collectParkLights(snapshot, map, { ...camera, x: 5000 }, 640, 400, lights)).toBe(0);
  snapshot.rideInfo[RideInfo.State] = RideState.Closed;
  expect(collectParkLights(snapshot, map, camera, 640, 400, lights)).toBe(1);
  snapshot.rideInfo[RIDE_INFO_STRIDE + RideInfo.State] = RideState.Closed;
  expect(collectParkLights(snapshot, map, camera, 640, 400, lights)).toBe(0);
});

describe('expanded theme-park night & golden hour lighting', () => {
  it('keeps default Day mode 100% neutral with zero atmospheric lift and enriches Golden Hour & Night', () => {
    const day = atmosphereAt(0, WeatherKind.Sunny, false, false);
    const noon = atmosphereAt(0, WeatherKind.Sunny, true, false, 12);
    const morning = atmosphereAt(0, WeatherKind.Sunny, true, false, 8);
    expect(day.tint).toEqual([255, 255, 255]);
    expect(day.tintTop).toEqual([255, 255, 255]);
    expect(day.lift).toEqual([0, 0, 0]);
    expect(day.light).toBe(0);
    expect(noon.tint).toEqual([255, 255, 255]);
    expect(noon.lift).toEqual([0, 0, 0]);
    expect(morning.tint).toEqual([255, 249, 233]);
    expect(morning.lift).toEqual([0, 0, 0]);

    const golden = atmosphereAt(0, WeatherKind.Sunny, true, false, 18.25);
    expect(golden.tint[0]).toBeGreaterThan(golden.tint[2] + 90);
    expect(golden.lift![0]).toBeGreaterThan(golden.lift![2]);
    expect(golden.light).toBeGreaterThan(0.5);

    const night = atmosphereAt(0, WeatherKind.Sunny, true, false, 23);
    expect(night.tint[2]).toBeGreaterThan(night.tint[0] + 60);
    expect(night.tint[0]).toBeLessThan(100);
    expect(night.lift![2]).toBeGreaterThan(night.lift![0]);
    expect(night.light).toBe(1);
  });

  it('lights fairground rides, moving coaster trains, and aquarium tanks while respecting Cut-Away & See-Through', () => {
    const w = 16;
    const heights = new Uint8Array(w * w).fill(2);
    const waterLevel = new Uint8Array(w * w);
    for (let y = 10; y <= 13; y++) {
      for (let x = 10; x <= 13; x++) {
        waterLevel[y * w + x] = 6;
      }
    }
    const glassData = newBarrierData(BarrierId.AquariumGlass, false, false);
    const sceneryElements = new Int32Array([10, 10, 2, 3, -glassData - 1]);
    const map: MapData = {
      width: w,
      height: w,
      heights,
      surface: new Uint8Array(w * w),
      slope: new Uint8Array(w * w),
      waterLevel,
      sceneryElements,
      sceneryCount: 1,
    };
    const camera: Camera = { x: 0, y: 260, zoom: 1, rotation: 0 };
    const snapshot = createSnapshot({
      guests: 0,
      staff: 0,
      vehicles: 0,
      cars: 2,
      litter: 0,
      rides: 3,
      tracks: 1,
    });
    snapshot.rides.count = 3;

    // 0: Open Carousel (Merry-Go-Round)
    const o0 = 0;
    snapshot.rideInfo[o0 + RideInfo.Id] = 1;
    snapshot.rideInfo[o0 + RideInfo.Type] = RideType.MerryGoRound;
    snapshot.rideInfo[o0 + RideInfo.State] = RideState.Open;
    snapshot.rideInfo[o0 + RideInfo.RideX] = 5;
    snapshot.rideInfo[o0 + RideInfo.RideY] = 5;
    snapshot.rideInfo[o0 + RideInfo.BaseLevel] = 2;
    snapshot.rideInfo[o0 + RideInfo.EntranceX] = 5;
    snapshot.rideInfo[o0 + RideInfo.EntranceY] = 8;
    snapshot.rideInfo[o0 + RideInfo.EntranceBaseLevel] = 2;
    snapshot.rideInfo[o0 + RideInfo.Flags] = RideFlag.EntrancePlaced;

    // 1: Open Ferris Wheel
    const o1 = RIDE_INFO_STRIDE;
    snapshot.rideInfo[o1 + RideInfo.Id] = 2;
    snapshot.rideInfo[o1 + RideInfo.Type] = RideType.FerrisWheel;
    snapshot.rideInfo[o1 + RideInfo.State] = RideState.Open;
    snapshot.rideInfo[o1 + RideInfo.RideX] = 8;
    snapshot.rideInfo[o1 + RideInfo.RideY] = 5;
    snapshot.rideInfo[o1 + RideInfo.BaseLevel] = 2;
    snapshot.rideInfo[o1 + RideInfo.EntranceX] = 9;
    snapshot.rideInfo[o1 + RideInfo.EntranceY] = 6;
    snapshot.rideInfo[o1 + RideInfo.EntranceBaseLevel] = 2;
    snapshot.rideInfo[o1 + RideInfo.Flags] = RideFlag.EntrancePlaced;

    // 2: Open Wooden Coaster with a moving lit train
    const o2 = RIDE_INFO_STRIDE * 2;
    snapshot.rideInfo[o2 + RideInfo.Id] = 3;
    snapshot.rideInfo[o2 + RideInfo.Type] = RideType.WoodenCoaster;
    snapshot.rideInfo[o2 + RideInfo.State] = RideState.Open;
    snapshot.rideInfo[o2 + RideInfo.BaseLevel] = 4;
    snapshot.cars.count = 1;
    snapshot.cars.data.set([
      6 * TILE_UNITS,
      6 * TILE_UNITS,
      5 * Z_STEP,
      encodeCarPose({ rideId: 3, heading: 0, pitch: 0, bank: 0 }),
    ]);

    const lights = new ParkLightBuffer();
    const count = collectParkLights(snapshot, map, camera, 1280, 800, lights, true);
    const kinds = new Set<number>();
    for (let i = 0; i < count; i++) kinds.add(lights.data[i * LIGHT_STRIDE + 6]!);
    expect(kinds.has(LightKind.FairgroundGold)).toBe(true);
    expect(kinds.has(LightKind.FairgroundFestive)).toBe(true);
    expect(kinds.has(LightKind.FairgroundTeal)).toBe(true);
    expect(kinds.has(LightKind.TrainHeadlight)).toBe(true);
    expect(kinds.has(LightKind.Aquarium)).toBe(true);

    // Cut-Away at H = 3 slices the coaster train (z = 5) and aquarium (waterLevel = 6)
    const cutCamera: Camera = {
      ...camera,
      viewVisibility: { ...defaultViewVisibility(), cutAwayEnabled: true, cutAwayHeight: 3 },
    };
    const cutCount = collectParkLights(snapshot, map, cutCamera, 1280, 800, lights, true);
    const cutKinds = new Set<number>();
    for (let i = 0; i < cutCount; i++) cutKinds.add(lights.data[i * LIGHT_STRIDE + 6]!);
    expect(cutKinds.has(LightKind.TrainHeadlight)).toBe(false);
    expect(cutKinds.has(LightKind.Aquarium)).toBe(false);
    expect(cutCount).toBeLessThan(count);

    // See-Through Rides dims ride light strength cleanly
    const seeThroughCam: Camera = {
      ...camera,
      viewVisibility: { ...defaultViewVisibility(), seeThroughRides: true },
    };
    collectParkLights(snapshot, map, seeThroughCam, 1280, 800, lights, true);
    let maxRideStrength = 0;
    for (let i = 0; i < count; i++) {
      const k = lights.data[i * LIGHT_STRIDE + 6]!;
      if (k === LightKind.FairgroundGold || k === LightKind.TrainHeadlight) {
        maxRideStrength = Math.max(maxRideStrength, lights.data[i * LIGHT_STRIDE + 3]!);
      }
    }
    expect(maxRideStrength).toBeLessThan(0.5);
  });
});
