import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../sim/core/constants';
import { RideState } from '../sim/rides/ride-store';
import { RideType } from '../sim/rides/ride-types';
import { WeatherKind } from '../sim/weather/weather';
import { createSnapshot, RIDE_INFO_STRIDE, RideInfo } from '../worker/snapshot';
import { packTrackMetadata } from '../worker/track-metadata';
import {
  ParkLightBuffer,
  TICKS_PER_NIGHT_CYCLE,
  atmosphereAt,
  collectParkLights,
  lightningAt,
} from './night-lighting';
import type { Camera, MapData } from './renderer';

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
