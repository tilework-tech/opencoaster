import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { SCENERY_BY_ID, sceneryFootprintCenter } from '../sim/map/scenery';
import { SCENERY_LANTERNS } from './park-effects';
import { TICKS_PER_MONTH } from '../sim/economy/calendar';
import { DIR_DX, DIR_DY, PATH_ADDITION_BROKEN, PathFlag } from '../sim/map/tile-map';
import { RideState } from '../sim/rides/ride-store';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType } from '../sim/rides/ride-types';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { PieceFlag } from '../sim/track/track-types';
import { WeatherKind } from '../sim/weather/weather';
import { RIDE_INFO_STRIDE, RideInfo, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { trackPieceType } from '../worker/track-metadata';
import { pathAdditionPlacements } from './ground-anchor';
import { project } from './projection';
import type { Camera, MapData } from './renderer';

/** One lighting cycle spans 36 in-game calendar days, about eight minutes at 1× speed. */
export const TICKS_PER_NIGHT_CYCLE = (TICKS_PER_MONTH * 36) / 31;

export type Rgb = readonly [number, number, number];

export interface Atmosphere {
  sky: Rgb;
  tint: Rgb;
  light: number;
}

const CLASSIC_SKY = [16, 21, 27] as const;
const DAY_TINT = [255, 255, 255] as const;
const NIGHT_SKY = [24, 32, 60] as const;
const NIGHT_TINT = [164, 178, 224] as const;
const DAY_SKY = [48, 68, 84] as const;
const DAY = { sky: CLASSIC_SKY, tint: DAY_TINT, light: 0 };
const PHASES: readonly (Atmosphere & { hour: number })[] = [
  { hour: 0, sky: NIGHT_SKY, tint: NIGHT_TINT, light: 1 },
  { hour: 4, sky: NIGHT_SKY, tint: NIGHT_TINT, light: 1 },
  { hour: 6.5, sky: [113, 87, 82], tint: [248, 219, 197], light: 0.14 },
  { hour: 8, sky: [63, 83, 101], tint: [255, 249, 233], light: 0 },
  { hour: 12, sky: DAY_SKY, tint: DAY_TINT, light: 0 },
  { hour: 16, sky: DAY_SKY, tint: DAY_TINT, light: 0 },
  { hour: 18.5, sky: [125, 71, 83], tint: [248, 202, 173], light: 0.56 },
  { hour: 21, sky: NIGHT_SKY, tint: NIGHT_TINT, light: 1 },
  { hour: 24, sky: NIGHT_SKY, tint: NIGHT_TINT, light: 1 },
];
const WEATHER_TINT: readonly Rgb[] = [DAY_TINT, [232, 239, 248], [216, 229, 242], [194, 208, 228]];

function interpolateRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Uses snapshot time (or optional frozen hour) for lighting and snapshot weather for the overcast wash. */
export function atmosphereAt(
  tick: number,
  weather: number,
  cycle: boolean,
  reducedMotion: boolean,
  frozenHour?: number,
): Atmosphere {
  let phase: Atmosphere = DAY;
  if (frozenHour !== undefined && Number.isFinite(frozenHour)) {
    const hour = ((frozenHour % 24) + 24) % 24;
    const end = PHASES.findIndex(({ hour: boundary }) => boundary > hour);
    const next = PHASES[end > 0 ? end : PHASES.length - 1]!;
    const prev = PHASES[end > 0 ? end - 1 : PHASES.length - 2]!;
    const t = (hour - prev.hour) / Math.max(0.001, next.hour - prev.hour);
    const eased = t * t * (3 - 2 * t);
    phase = {
      sky: interpolateRgb(prev.sky, next.sky, eased),
      tint: interpolateRgb(prev.tint, next.tint, eased),
      light: prev.light + (next.light - prev.light) * eased,
    };
  } else if (cycle && !reducedMotion) {
    const hour = (8 + ((tick % TICKS_PER_NIGHT_CYCLE) / TICKS_PER_NIGHT_CYCLE) * 24) % 24;
    const end = PHASES.findIndex(({ hour: boundary }) => boundary > hour);
    const next = PHASES[end]!;
    const prev = PHASES[end - 1]!;
    const t = (hour - prev.hour) / (next.hour - prev.hour);
    const eased = t * t * (3 - 2 * t);
    phase = {
      sky: interpolateRgb(prev.sky, next.sky, eased),
      tint: interpolateRgb(prev.tint, next.tint, eased),
      light: prev.light + (next.light - prev.light) * eased,
    };
  }
  const weatherTint = WEATHER_TINT[weather] ?? WEATHER_TINT[WeatherKind.Sunny]!;
  if (weatherTint === DAY_TINT) return phase;
  return {
    ...phase,
    tint: [
      (phase.tint[0] * weatherTint[0]) / 255,
      (phase.tint[1] * weatherTint[1]) / 255,
      (phase.tint[2] * weatherTint[2]) / 255,
    ],
  };
}

/** A single low-contrast pulse with a long rest between flashes. */
export function lightningAt(stormMs: number, reducedMotion: boolean): number {
  const elapsed = (stormMs % 11_000) - 7700;
  if (reducedMotion || elapsed <= 0 || elapsed >= 380) return 0;
  const progress = elapsed / 380;
  return 0.14 * (progress < 0.18 ? progress / 0.18 : (1 - progress) / 0.82) ** 2;
}

export const POOL_RADIUS_X = 44;
export const POOL_RADIUS_Y = 22;
export const LAMP_HEAD_HEIGHT = 22;
export const LAMP_HEAD_HALO = 11;
export const LAMP_LIGHT_COLOUR = [255, 176, 86] as const;
export const LAMP_HEAD_COLOUR = [255, 227, 153] as const;
export const LIGHT_STRIDE = 4;

/** Viewport position in CSS pixels and glow height in world pixels, reused across frames. */
export class ParkLightBuffer {
  data = new Float32Array(256 * LIGHT_STRIDE);
  readonly openTrackRides = new Set<number>();

  push(count: number, x: number, y: number, headHeight: number, strength: number): void {
    const at = count * LIGHT_STRIDE;
    if (at + LIGHT_STRIDE > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[at] = x;
    this.data[at + 1] = y;
    this.data[at + 2] = headHeight;
    this.data[at + 3] = strength;
  }
}

const projected = new Float64Array(2);

function lightProjector(
  map: MapData,
  camera: Camera,
  width: number,
  height: number,
  lights: ParkLightBuffer,
  tick: number,
  count = 0,
) {
  const marginX = POOL_RADIUS_X * camera.zoom;
  const marginY = (POOL_RADIUS_Y + LAMP_HEAD_HEIGHT) * camera.zoom;
  return {
    add(x: number, y: number, z: number, headHeight: number) {
      project(x, y, z, map.width, map.height, camera.rotation, projected);
      const px = (projected[0]! - camera.x) * camera.zoom + width / 2;
      const py = (projected[1]! - camera.y) * camera.zoom + height / 2;
      if (
        px < -marginX ||
        px > width + marginX ||
        py < -marginY ||
        py > height + marginY + headHeight * camera.zoom
      )
        return;
      // Phase is tied to the light's world position, so panning and rotation don't restart it.
      const phase = (x * 0.013 + y * 0.029 + z * 0.037) % (2 * Math.PI);
      const strength =
        0.92 + 0.055 * Math.sin(tick * 0.19 + phase) + 0.025 * Math.sin(tick * 0.31 - phase);
      lights.push(count++, px, py, headHeight, strength);
    },
    get count() {
      return count;
    },
  };
}

/** Projects intact path lamps at the same path-edge positions as their sprites. */
export function collectLitLamps(
  map: MapData,
  camera: Camera,
  viewportWidth: number,
  viewportHeight: number,
  lights: ParkLightBuffer,
  tick = 0,
): number {
  const paths = map.pathElements;
  if (!paths) return 0;
  const count = Math.min(map.pathCount ?? 0, paths.length / 6);
  const draw = lightProjector(map, camera, viewportWidth, viewportHeight, lights, tick);
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    const flags = paths[o + 3]!;
    if (!(flags & PathFlag.Lamp) || paths[o + 4]! & PATH_ADDITION_BROKEN) continue;
    const baseHeight = paths[o + 2]!;
    const worldX = paths[o]! * TILE_UNITS + TILE_UNITS / 2;
    const worldY = paths[o + 1]! * TILE_UNITS + TILE_UNITS / 2;
    for (const placement of pathAdditionPlacements(flags, baseHeight))
      draw.add(worldX + placement.x, worldY + placement.y, placement.groundZ, LAMP_HEAD_HEIGHT);
  }
  return draw.count;
}

interface ThemedLight {
  x: number;
  y: number;
  z: number;
  height: number;
}

const lightsByMap = new WeakMap<MapData, readonly ThemedLight[]>();

function themedLights(map: MapData): readonly ThemedLight[] {
  const cached = lightsByMap.get(map);
  if (cached) return cached;
  const lights: ThemedLight[] = [];
  const data = map.sceneryElements;
  if (data)
    for (let i = 0; i < (map.sceneryCount ?? 0) * 5; i += 5) {
      const definition = SCENERY_BY_ID[data[i + 4]!];
      const height = definition && SCENERY_LANTERNS.get(definition.sprite);
      if (!height) continue;
      const [cx, cy] = sceneryFootprintCenter(definition, data[i + 3]! & 3);
      lights.push({
        x: (data[i]! + 0.5 + cx) * TILE_UNITS,
        y: (data[i + 1]! + 0.5 + cy) * TILE_UNITS,
        z: data[i + 2]! * Z_STEP,
        height,
      });
    }
  lightsByMap.set(map, lights);
  return lights;
}

/** Adds open stalls, boarding huts and track station pieces to the intact path lamps. */
export function collectParkLights(
  snapshot: Snapshot,
  map: MapData,
  camera: Camera,
  width: number,
  height: number,
  lights: ParkLightBuffer,
): number {
  const draw = lightProjector(
    map,
    camera,
    width,
    height,
    lights,
    snapshot.tick,
    collectLitLamps(map, camera, width, height, lights, snapshot.tick),
  );
  for (const light of themedLights(map)) draw.add(light.x, light.y, light.z, light.height);
  const trackRides = lights.openTrackRides;
  trackRides.clear();
  const info = snapshot.rideInfo;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    if (info[o + RideInfo.State] !== RideState.Open) continue;
    const definition = RIDE_CATALOG[info[o + RideInfo.Type] as RideType];
    if (!definition) continue;
    const hasServiceFront =
      definition.category === 'stall' ||
      definition.category === 'shop' ||
      definition.category === 'facility';
    if (definition.usesTrack) trackRides.add(info[o + RideInfo.Id]!);
    if (hasServiceFront) {
      const dir = info[o + RideInfo.Dir]! & 3;
      const x = info[o + RideInfo.RideX]!;
      const y = info[o + RideInfo.RideY]!;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      draw.add(
        (x + 0.5) * TILE_UNITS + DIR_DX[dir]! * 96,
        (y + 0.5) * TILE_UNITS + DIR_DY[dir]! * 96,
        info[o + RideInfo.BaseLevel]! * Z_STEP,
        17,
      );
    } else if (!definition.usesTrack) {
      const x = info[o + RideInfo.EntranceX]!;
      const y = info[o + RideInfo.EntranceY]!;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      draw.add(
        (x + 0.5) * TILE_UNITS,
        (y + 0.5) * TILE_UNITS,
        Math.max(info[o + RideInfo.EntranceBaseLevel]!, map.heights[y * map.width + x]!) * Z_STEP,
        15,
      );
    }
  }
  if (trackRides.size > 0) {
    for (let i = 0; i < snapshot.tracks.count; i++) {
      const at = i * SNAPSHOT_STRIDE;
      const tracks = snapshot.tracks.data;
      const word = tracks[at + 3]!;
      if (
        !trackRides.has(word >>> 16) ||
        !((PIECES_BY_ID[trackPieceType(word)]?.flags ?? 0) & PieceFlag.Station)
      )
        continue;
      const x = tracks[at]!;
      const y = tracks[at + 1]!;
      const z = tracks[at + 2]!;
      const tile = Math.floor(y / TILE_UNITS) * map.width + Math.floor(x / TILE_UNITS);
      if (z >= (map.heights[tile] ?? 0) * Z_STEP) draw.add(x, y, z, 12);
    }
  }
  return draw.count;
}
