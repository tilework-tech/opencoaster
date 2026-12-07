import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { SCENERY_BY_ID, sceneryFootprintCenter } from '../sim/map/scenery';
import { SCENERY_LANTERNS } from './park-effects';
import { TICKS_PER_MONTH } from '../sim/economy/calendar';
import { DIR_DX, DIR_DY, PATH_ADDITION_BROKEN, PathFlag } from '../sim/map/tile-map';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { RideState } from '../sim/rides/ride-store';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { PieceFlag } from '../sim/track/track-types';
import { WeatherKind } from '../sim/weather/weather';
import { RIDE_INFO_STRIDE, RideFlag, RideInfo, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { trackPieceType } from '../worker/track-metadata';
import { aquariumMapGeometry } from './aquarium-water';
import { pathAdditionPlacements } from './ground-anchor';
import { project } from './projection';
import type { Camera, MapData } from './renderer';
import {
  cutAwayLimit,
  isBaseAboveCutAway,
  isLevelAboveCutAway,
  SEE_THROUGH_ALPHA,
} from './view-visibility';

/** One lighting cycle spans 36 in-game calendar days, about eight minutes at 1× speed. */
export const TICKS_PER_NIGHT_CYCLE = (TICKS_PER_MONTH * 36) / 31;

export type Rgb = readonly [number, number, number];

export interface Atmosphere {
  sky: Rgb;
  tint: Rgb;
  /** Optional upper-viewport tint for subtle twilight sky-dome gradient; equals `tint` in Day. */
  tintTop?: Rgb;
  /** Optional soft screen-blended sunlight/moonlight glaze (`[0,0,0]` in Day). */
  lift?: Rgb;
  light: number;
}

const ZERO_RGB = [0, 0, 0] as const;
const CLASSIC_SKY = [16, 21, 27] as const;
const DAY_TINT = [255, 255, 255] as const;
const NIGHT_SKY = [12, 19, 44] as const;
const NIGHT_TINT = [78, 102, 168] as const;
const NIGHT_TINT_TOP = [60, 82, 148] as const;
const NIGHT_LIFT = [6, 12, 28] as const;
const DAY_SKY = [48, 68, 84] as const;
const DAY: Atmosphere = {
  sky: CLASSIC_SKY,
  tint: DAY_TINT,
  tintTop: DAY_TINT,
  lift: ZERO_RGB,
  light: 0,
};

interface PhaseStop {
  hour: number;
  sky: Rgb;
  tint: Rgb;
  tintTop: Rgb;
  lift: Rgb;
  light: number;
}

const PHASES: readonly PhaseStop[] = [
  {
    hour: 0,
    sky: NIGHT_SKY,
    tint: NIGHT_TINT,
    tintTop: NIGHT_TINT_TOP,
    lift: NIGHT_LIFT,
    light: 1,
  },
  {
    hour: 4,
    sky: NIGHT_SKY,
    tint: NIGHT_TINT,
    tintTop: NIGHT_TINT_TOP,
    lift: NIGHT_LIFT,
    light: 1,
  },
  {
    hour: 6.5,
    sky: [122, 84, 82],
    tint: [248, 214, 186],
    tintTop: [220, 188, 198],
    lift: [14, 7, 3],
    light: 0.16,
  },
  // Daytime hours (8..16) stay 100% identical to PR #340's calibrated OpenRCT2 daylight.
  {
    hour: 8,
    sky: [63, 83, 101],
    tint: [255, 249, 233],
    tintTop: [255, 249, 233],
    lift: ZERO_RGB,
    light: 0,
  },
  { hour: 12, sky: DAY_SKY, tint: DAY_TINT, tintTop: DAY_TINT, lift: ZERO_RGB, light: 0 },
  { hour: 16, sky: DAY_SKY, tint: DAY_TINT, tintTop: DAY_TINT, lift: ZERO_RGB, light: 0 },
  {
    hour: 17.5,
    sky: [112, 82, 76],
    tint: [255, 224, 178],
    tintTop: [232, 204, 190],
    lift: [14, 6, 1],
    light: 0.18,
  },
  {
    hour: 18.35,
    sky: [142, 68, 64],
    tint: [255, 184, 108],
    tintTop: [176, 132, 168],
    lift: [38, 15, 2],
    light: 0.62,
  },
  {
    hour: 19.5,
    sky: [62, 48, 82],
    tint: [152, 136, 180],
    tintTop: [108, 102, 160],
    lift: [11, 10, 24],
    light: 0.86,
  },
  {
    hour: 21,
    sky: NIGHT_SKY,
    tint: NIGHT_TINT,
    tintTop: NIGHT_TINT_TOP,
    lift: NIGHT_LIFT,
    light: 1,
  },
  {
    hour: 24,
    sky: NIGHT_SKY,
    tint: NIGHT_TINT,
    tintTop: NIGHT_TINT_TOP,
    lift: NIGHT_LIFT,
    light: 1,
  },
];

const WEATHER_TINT: readonly Rgb[] = [DAY_TINT, [232, 239, 248], [216, 229, 242], [194, 208, 228]];
const WEATHER_LIFT_SCALE: readonly number[] = [1, 0.72, 0.55, 0.4];

function interpolateRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function interpolatePhase(hour: number): Atmosphere {
  const end = PHASES.findIndex(({ hour: boundary }) => boundary > hour);
  const next = PHASES[end > 0 ? end : PHASES.length - 1]!;
  const prev = PHASES[end > 0 ? end - 1 : PHASES.length - 2]!;
  const t = (hour - prev.hour) / Math.max(0.001, next.hour - prev.hour);
  const eased = t * t * (3 - 2 * t);
  const tint = interpolateRgb(prev.tint, next.tint, eased);
  const tintTop = interpolateRgb(prev.tintTop, next.tintTop, eased);
  const lift = interpolateRgb(prev.lift, next.lift, eased);
  return {
    sky: interpolateRgb(prev.sky, next.sky, eased),
    tint,
    tintTop,
    lift,
    light: prev.light + (next.light - prev.light) * eased,
  };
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
    phase = interpolatePhase(hour);
  } else if (cycle && !reducedMotion) {
    const hour = (8 + ((tick % TICKS_PER_NIGHT_CYCLE) / TICKS_PER_NIGHT_CYCLE) * 24) % 24;
    phase = interpolatePhase(hour);
  }
  const weatherTint = WEATHER_TINT[weather] ?? WEATHER_TINT[WeatherKind.Sunny]!;
  if (weatherTint === DAY_TINT) return phase;
  const liftScale = WEATHER_LIFT_SCALE[weather] ?? 1;
  const top = phase.tintTop ?? phase.tint;
  const lift = phase.lift ?? ZERO_RGB;
  return {
    ...phase,
    tint: [
      (phase.tint[0] * weatherTint[0]) / 255,
      (phase.tint[1] * weatherTint[1]) / 255,
      (phase.tint[2] * weatherTint[2]) / 255,
    ],
    tintTop: [
      (top[0] * weatherTint[0]) / 255,
      (top[1] * weatherTint[1]) / 255,
      (top[2] * weatherTint[2]) / 255,
    ],
    lift: [lift[0] * liftScale, lift[1] * liftScale, lift[2] * liftScale],
  };
}

/** A single low-contrast pulse with a long rest between flashes. */
export function lightningAt(stormMs: number, reducedMotion: boolean): number {
  const elapsed = (stormMs % 11_000) - 7700;
  if (reducedMotion || elapsed <= 0 || elapsed >= 380) return 0;
  const progress = elapsed / 380;
  return 0.14 * (progress < 0.18 ? progress / 0.18 : (1 - progress) / 0.82) ** 2;
}

export const POOL_RADIUS_X = 48;
export const POOL_RADIUS_Y = 24;
export const LAMP_HEAD_HEIGHT = 22;
export const LAMP_HEAD_HALO = 12;
export const LAMP_LIGHT_COLOUR = [255, 186, 88] as const;
export const LAMP_HEAD_COLOUR = [255, 240, 188] as const;

export const enum LightKind {
  Lamp = 0,
  Stall = 1,
  FairgroundGold = 2,
  FairgroundFestive = 3,
  FairgroundTeal = 4,
  TrainHeadlight = 5,
  Aquarium = 6,
}

export interface LightPalette {
  readonly core: Rgb;
  readonly mid: Rgb;
  readonly outer: Rgb;
}

export const LIGHT_PALETTES: readonly LightPalette[] = [
  // 0: Lamp — rich warm tungsten incandescent amber-gold (low blue keeps pools warm over cool night)
  { core: [255, 224, 118], mid: [255, 174, 52], outer: [244, 118, 22] },
  // 1: Stall — inviting warm honey-amber shop counter spill
  { core: [255, 232, 140], mid: [255, 188, 72], outer: [246, 132, 34] },
  // 2: FairgroundGold — festive golden carnival marquee bulbs
  { core: [255, 238, 128], mid: [255, 194, 48], outer: [248, 136, 20] },
  // 3: FairgroundFestive — warm carnival coral-ruby accent bulbs
  { core: [255, 212, 148], mid: [255, 114, 68], outer: [228, 56, 48] },
  // 4: FairgroundTeal — festive aqua-mint accent bulbs
  { core: [192, 255, 244], mid: [64, 218, 210], outer: [24, 142, 168] },
  // 5: TrainHeadlight — bright warm coaster train headlamp & lit car glow
  { core: [255, 240, 168], mid: [255, 198, 92], outer: [242, 138, 36] },
  // 6: Aquarium — serene underwater cool-turquoise aquatic illumination
  { core: [72, 232, 244], mid: [34, 194, 214], outer: [12, 118, 162] },
];

/**
 * 8 floats per light:
 *  [0] x (CSS px), [1] y (CSS px), [2] headHeight (world px), [3] strength (twinkle * visibility),
 *  [4] radiusScale, [5] haloScale, [6] kind (LightKind), [7] poolScale.
 */
export const LIGHT_STRIDE = 8;

let reducedMotionQuery: MediaQueryList | null | undefined;
function systemReducedMotion(): boolean {
  if (reducedMotionQuery === undefined) {
    reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
  }
  return reducedMotionQuery?.matches ?? false;
}

/** Viewport position in CSS pixels and glow styling, reused across frames. */
export class ParkLightBuffer {
  data = new Float32Array(256 * LIGHT_STRIDE);
  readonly openTrackRides = new Set<number>();

  push(
    count: number,
    x: number,
    y: number,
    headHeight = LAMP_HEAD_HEIGHT,
    strength = 1,
    radiusScale = 1,
    haloScale = 1,
    kind: LightKind = LightKind.Lamp,
    poolScale = 1,
  ): void {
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
    this.data[at + 4] = radiusScale;
    this.data[at + 5] = haloScale;
    this.data[at + 6] = kind;
    this.data[at + 7] = poolScale;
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
  reducedMotion: boolean,
  count = 0,
) {
  const baseMarginX = POOL_RADIUS_X * 2.1 * camera.zoom;
  const baseMarginY = (POOL_RADIUS_Y * 2.1 + 96) * camera.zoom;
  return {
    add(
      x: number,
      y: number,
      z: number,
      headHeight: number,
      radiusScale = 1,
      haloScale = 1,
      kind: LightKind = LightKind.Lamp,
      poolScale = 1,
      attenuation = 1,
      flickerScale = 1,
    ) {
      if (attenuation <= 0.01) return;
      project(x, y, z, map.width, map.height, camera.rotation, projected);
      const px = (projected[0]! - camera.x) * camera.zoom + width / 2;
      const py = (projected[1]! - camera.y) * camera.zoom + height / 2;
      const marginX = Math.max(baseMarginX, POOL_RADIUS_X * radiusScale * camera.zoom);
      const marginY = Math.max(
        baseMarginY,
        (POOL_RADIUS_Y * radiusScale + headHeight + LAMP_HEAD_HALO * haloScale) * camera.zoom,
      );
      if (px < -marginX || px > width + marginX || py < -marginY || py > height + marginY) return;
      // Phase is tied to the light's world position, so panning and rotation don't restart it.
      let strength = attenuation;
      if (!reducedMotion && flickerScale > 0) {
        const phase = (x * 0.013 + y * 0.029 + z * 0.037) % (2 * Math.PI);
        const wave =
          0.93 +
          0.048 * flickerScale * Math.sin(tick * 0.19 + phase) +
          0.022 * flickerScale * Math.sin(tick * 0.31 - phase);
        strength *= wave;
      }
      lights.push(count++, px, py, headHeight, strength, radiusScale, haloScale, kind, poolScale);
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
  reducedMotion = systemReducedMotion(),
): number {
  const paths = map.pathElements;
  if (!paths) return 0;
  const count = Math.min(map.pathCount ?? 0, paths.length / 6);
  const vis = camera.viewVisibility;
  const cutHeight = cutAwayLimit(vis);
  const pathAttenuation = vis?.seeThroughPathsAndSupports ? SEE_THROUGH_ALPHA + 0.12 : 1;
  const draw = lightProjector(
    map,
    camera,
    viewportWidth,
    viewportHeight,
    lights,
    tick,
    reducedMotion,
  );
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    const flags = paths[o + 3]!;
    if (!(flags & PathFlag.Lamp) || paths[o + 4]! & PATH_ADDITION_BROKEN) continue;
    const baseHeight = paths[o + 2]!;
    if (isBaseAboveCutAway(baseHeight, cutHeight)) continue;
    const worldX = paths[o]! * TILE_UNITS + TILE_UNITS / 2;
    const worldY = paths[o + 1]! * TILE_UNITS + TILE_UNITS / 2;
    for (const placement of pathAdditionPlacements(flags, baseHeight)) {
      draw.add(
        worldX + placement.x,
        worldY + placement.y,
        placement.groundZ,
        LAMP_HEAD_HEIGHT,
        1.14,
        1.05,
        LightKind.Lamp,
        0.92,
        pathAttenuation,
      );
    }
  }
  return draw.count;
}

interface ThemedLight {
  x: number;
  y: number;
  z: number;
  baseLevel: number;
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
      const baseLevel = data[i + 2]!;
      lights.push({
        x: (data[i]! + 0.5 + cx) * TILE_UNITS,
        y: (data[i + 1]! + 0.5 + cy) * TILE_UNITS,
        z: baseLevel * Z_STEP,
        baseLevel,
        height,
      });
    }
  lightsByMap.set(map, lights);
  return lights;
}

interface AquariumTankLight {
  x: number;
  y: number;
  z: number;
  waterLevel: number;
  edge: boolean;
}

const aquariumLightsByMap = new WeakMap<MapData, readonly AquariumTankLight[]>();

function aquariumTankLights(map: MapData): readonly AquariumTankLight[] {
  const cached = aquariumLightsByMap.get(map);
  if (cached) return cached;
  const geom = aquariumMapGeometry(map);
  if (!geom.hasTanks) {
    aquariumLightsByMap.set(map, []);
    return [];
  }
  const water = map.waterLevel;
  const out: AquariumTankLight[] = [];
  const w = map.width;
  const h = map.height;
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const tile = ty * w + tx;
      if (!geom.tankTiles[tile]) continue;
      // Even 2x2 underwater floodlight lattice creates a smooth, seamless volumetric tank glow
      // with zero polka-dot hot spots.
      if (tx % 2 !== 0 || ty % 2 !== 0) continue;
      const wl = water?.[tile] ?? 0;
      const floor = map.heights[tile] ?? 0;
      if (wl <= floor) continue;
      const nearGlass =
        geom.glassEdges.has(tile * 4) ||
        geom.glassEdges.has(tile * 4 + 1) ||
        geom.glassEdges.has(tile * 4 + 2) ||
        geom.glassEdges.has(tile * 4 + 3);
      const midLevel = floor + (wl - floor) * 0.45;
      out.push({
        x: (tx + 0.5) * TILE_UNITS,
        y: (ty + 0.5) * TILE_UNITS,
        z: midLevel * Z_STEP,
        waterLevel: wl,
        edge: nearGlass,
      });
    }
  }
  aquariumLightsByMap.set(map, out);
  return out;
}

const TEAL_ACCENT_RIDES = new Set<RideType>([
  RideType.SpaceRings,
  RideType.FlyingSaucers,
  RideType.MotionSimulator,
  RideType.HauntedHouse,
  RideType.Enterprise,
]);

/**
 * Collects all emissive park lights for Dusk/Night:
 * intact path lamps, themed lanterns, open stalls, festive fairground rides (Carousel, Ferris Wheel,
 * Circus, flat rides), coaster stations/entrances/exits, moving lit coaster trains, and illuminated
 * Aquarium tanks — while respecting Cut-Away View, See-Through toggles, and reduced motion.
 */
export function collectParkLights(
  snapshot: Snapshot,
  map: MapData,
  camera: Camera,
  width: number,
  height: number,
  lights: ParkLightBuffer,
  reducedMotion = systemReducedMotion(),
): number {
  const vis = camera.viewVisibility;
  const cutHeight = cutAwayLimit(vis);
  const rideAttenuation = vis?.seeThroughRides ? SEE_THROUGH_ALPHA + 0.12 : 1;
  const sceneryAttenuation = vis?.seeThroughScenery ? SEE_THROUGH_ALPHA + 0.12 : 1;

  const draw = lightProjector(
    map,
    camera,
    width,
    height,
    lights,
    snapshot.tick,
    reducedMotion,
    collectLitLamps(map, camera, width, height, lights, snapshot.tick, reducedMotion),
  );

  // 1. Themed scenery lanterns & lighthouses
  for (const light of themedLights(map)) {
    if (isBaseAboveCutAway(light.baseLevel, cutHeight)) continue;
    const isBeacon = light.height >= 60;
    draw.add(
      light.x,
      light.y,
      light.z,
      light.height,
      isBeacon ? 1.65 : 1.15,
      isBeacon ? 1.5 : 1.1,
      isBeacon ? LightKind.FairgroundGold : LightKind.Lamp,
      0.92,
      sceneryAttenuation,
    );
  }

  // 2. Open stalls, flat rides, fairground classics, and track ride entrances/exits
  const trackRides = lights.openTrackRides;
  trackRides.clear();
  const info = snapshot.rideInfo;
  for (let i = 0; i < snapshot.rides.count; i++) {
    const o = i * RIDE_INFO_STRIDE;
    const state = info[o + RideInfo.State];
    if (state !== RideState.Open && state !== RideState.Testing) continue;
    const type = info[o + RideInfo.Type] as RideType;
    const definition = RIDE_CATALOG[type];
    if (!definition) continue;
    const flags = info[o + RideInfo.Flags]!;
    const hasServiceFront =
      definition.category === 'stall' ||
      definition.category === 'shop' ||
      definition.category === 'facility';

    if (definition.usesTrack) {
      trackRides.add(info[o + RideInfo.Id]!);
      // Warm station entrance & exit hut lights when placed
      if (flags & RideFlag.EntrancePlaced) {
        const ex = info[o + RideInfo.EntranceX]!;
        const ey = info[o + RideInfo.EntranceY]!;
        if (ex >= 0 && ey >= 0 && ex < map.width && ey < map.height) {
          const level = Math.max(
            info[o + RideInfo.EntranceBaseLevel]!,
            map.heights[ey * map.width + ex]!,
          );
          if (!isBaseAboveCutAway(level, cutHeight)) {
            draw.add(
              (ex + 0.5) * TILE_UNITS,
              (ey + 0.5) * TILE_UNITS,
              level * Z_STEP,
              16,
              1.02,
              0.96,
              LightKind.FairgroundGold,
              0.82,
              rideAttenuation,
            );
          }
        }
      }
      if (flags & RideFlag.ExitPlaced) {
        const xx = info[o + RideInfo.ExitX]!;
        const xy = info[o + RideInfo.ExitY]!;
        if (xx >= 0 && xy >= 0 && xx < map.width && xy < map.height) {
          const level = Math.max(
            info[o + RideInfo.ExitBaseLevel]!,
            map.heights[xy * map.width + xx]!,
          );
          if (!isBaseAboveCutAway(level, cutHeight)) {
            draw.add(
              (xx + 0.5) * TILE_UNITS,
              (xy + 0.5) * TILE_UNITS,
              level * Z_STEP,
              14,
              0.85,
              0.8,
              LightKind.Stall,
              0.68,
              rideAttenuation,
            );
          }
        }
      }
      continue;
    }

    if (hasServiceFront) {
      const dir = info[o + RideInfo.Dir]! & 3;
      const x = info[o + RideInfo.RideX]!;
      const y = info[o + RideInfo.RideY]!;
      const baseLevel = info[o + RideInfo.BaseLevel]!;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      if (isBaseAboveCutAway(baseLevel, cutHeight)) continue;
      // Warm inviting shop-counter light spill onto the footpath in front of the stall
      draw.add(
        (x + 0.5) * TILE_UNITS + DIR_DX[dir]! * 108,
        (y + 0.5) * TILE_UNITS + DIR_DY[dir]! * 108,
        baseLevel * Z_STEP,
        18,
        1.26,
        1.14,
        LightKind.Stall,
        0.98,
        rideAttenuation,
        0.55,
      );
      continue;
    }

    // Open Flat Rides (Carousel, Ferris Wheel, Circus, Thrill & Gentle Flat Rides)
    const rideX = info[o + RideInfo.RideX]!;
    const rideY = info[o + RideInfo.RideY]!;
    const baseLevel = info[o + RideInfo.BaseLevel]!;
    if (!isBaseAboveCutAway(baseLevel, cutHeight) && rideX >= 0 && rideY >= 0) {
      const cells = rideFootprintTiles(
        definition,
        rideX,
        rideY,
        info[o + RideInfo.Dir]!,
        info[o + RideInfo.MazeSize]!,
      );
      if (cells.length > 0) {
        const cx = (0.5 + cells.reduce((s, c) => s + c[0], 0) / cells.length) * TILE_UNITS;
        const cy = (0.5 + cells.reduce((s, c) => s + c[1], 0) / cells.length) * TILE_UNITS;
        const baseZ = baseLevel * Z_STEP;

        if (type === RideType.MerryGoRound) {
          // Warm golden carousel crown pool + 6 festive fairground marquee rim bulbs
          draw.add(
            cx,
            cy,
            baseZ,
            26,
            2.0,
            1.48,
            LightKind.FairgroundGold,
            1.0,
            rideAttenuation,
            0.7,
          );
          const rim = TILE_UNITS * 0.96;
          for (let k = 0; k < 6; k++) {
            const angle = (k * Math.PI) / 3;
            const kind = k % 2 === 0 ? LightKind.FairgroundGold : LightKind.FairgroundFestive;
            draw.add(
              cx + Math.cos(angle) * rim,
              cy + Math.sin(angle) * rim,
              baseZ,
              32,
              0.7,
              0.92,
              kind,
              0.38,
              rideAttenuation,
              1.15,
            );
          }
        } else if (type === RideType.FerrisWheel) {
          // Iconic illuminated Ferris Wheel hub + glowing rim ring bulbs
          draw.add(
            cx,
            cy,
            baseZ,
            44,
            1.85,
            1.38,
            LightKind.FairgroundGold,
            0.92,
            rideAttenuation,
            0.6,
          );
          draw.add(
            cx,
            cy,
            baseZ,
            82,
            1.0,
            1.15,
            LightKind.FairgroundFestive,
            0.3,
            rideAttenuation,
            1.2,
          );
          draw.add(
            cx,
            cy,
            baseZ,
            102,
            0.85,
            1.02,
            LightKind.FairgroundGold,
            0.2,
            rideAttenuation,
            1.1,
          );
          const wheelDir = info[o + RideInfo.Dir]! & 1;
          const span = TILE_UNITS * 1.05;
          const sx = wheelDir === 0 ? 0 : span;
          const sy = wheelDir === 0 ? span : 0;
          draw.add(
            cx + sx,
            cy + sy,
            baseZ,
            56,
            0.8,
            0.98,
            LightKind.FairgroundTeal,
            0.28,
            rideAttenuation,
            1.1,
          );
          draw.add(
            cx - sx,
            cy - sy,
            baseZ,
            56,
            0.8,
            0.98,
            LightKind.FairgroundFestive,
            0.28,
            rideAttenuation,
            1.1,
          );
          draw.add(
            cx + sx * 0.65,
            cy + sy * 0.65,
            baseZ,
            88,
            0.72,
            0.92,
            LightKind.FairgroundGold,
            0.2,
            rideAttenuation,
            1.15,
          );
          draw.add(
            cx - sx * 0.65,
            cy - sy * 0.65,
            baseZ,
            88,
            0.72,
            0.92,
            LightKind.FairgroundTeal,
            0.2,
            rideAttenuation,
            1.15,
          );
        } else if (type === RideType.Circus) {
          // Festive red-and-gold Circus Big Top glow + marquee crown
          draw.add(
            cx,
            cy,
            baseZ,
            38,
            2.05,
            1.45,
            LightKind.FairgroundGold,
            0.98,
            rideAttenuation,
            0.65,
          );
          const corner = TILE_UNITS * 0.92;
          draw.add(
            cx + corner,
            cy,
            baseZ,
            26,
            0.76,
            0.92,
            LightKind.FairgroundFestive,
            0.42,
            rideAttenuation,
            1.1,
          );
          draw.add(
            cx - corner,
            cy,
            baseZ,
            26,
            0.76,
            0.92,
            LightKind.FairgroundFestive,
            0.42,
            rideAttenuation,
            1.1,
          );
          draw.add(
            cx,
            cy + corner,
            baseZ,
            26,
            0.76,
            0.92,
            LightKind.FairgroundGold,
            0.42,
            rideAttenuation,
            1.1,
          );
          draw.add(
            cx,
            cy - corner,
            baseZ,
            26,
            0.76,
            0.92,
            LightKind.FairgroundGold,
            0.42,
            rideAttenuation,
            1.1,
          );
        } else {
          // All other open flat rides: warm fairground center glow (+ cool accent for sci-fi/spooky)
          const rScale = Math.min(1.8, 1.1 + Math.sqrt(cells.length) * 0.22);
          const primaryKind = TEAL_ACCENT_RIDES.has(type)
            ? LightKind.FairgroundTeal
            : LightKind.FairgroundGold;
          draw.add(cx, cy, baseZ, 24, rScale, 1.15, primaryKind, 0.86, rideAttenuation, 0.85);
        }
      }
    }

    // Flat ride entrance & exit huts
    const entX = info[o + RideInfo.EntranceX]!;
    const entY = info[o + RideInfo.EntranceY]!;
    if (entX >= 0 && entY >= 0 && entX < map.width && entY < map.height) {
      const entLevel = Math.max(
        info[o + RideInfo.EntranceBaseLevel]!,
        map.heights[entY * map.width + entX]!,
      );
      if (!isBaseAboveCutAway(entLevel, cutHeight)) {
        draw.add(
          (entX + 0.5) * TILE_UNITS,
          (entY + 0.5) * TILE_UNITS,
          entLevel * Z_STEP,
          15,
          0.98,
          0.95,
          LightKind.Stall,
          0.84,
          rideAttenuation,
        );
      }
    }
    if (flags & RideFlag.ExitPlaced) {
      const exX = info[o + RideInfo.ExitX]!;
      const exY = info[o + RideInfo.ExitY]!;
      if (exX >= 0 && exY >= 0 && exX < map.width && exY < map.height) {
        const exLevel = Math.max(
          info[o + RideInfo.ExitBaseLevel]!,
          map.heights[exY * map.width + exX]!,
        );
        if (!isBaseAboveCutAway(exLevel, cutHeight)) {
          draw.add(
            (exX + 0.5) * TILE_UNITS,
            (exY + 0.5) * TILE_UNITS,
            exLevel * Z_STEP,
            13,
            0.8,
            0.78,
            LightKind.Lamp,
            0.66,
            rideAttenuation,
          );
        }
      }
    }
  }

  // 3. Open coaster/track ride stations & moving lit trains
  if (trackRides.size > 0) {
    const tracks = snapshot.tracks.data;
    for (let i = 0; i < snapshot.tracks.count; i++) {
      const at = i * SNAPSHOT_STRIDE;
      const word = tracks[at + 3]!;
      if (
        !trackRides.has(word >>> 16) ||
        !((PIECES_BY_ID[trackPieceType(word)]?.flags ?? 0) & PieceFlag.Station)
      )
        continue;
      const x = tracks[at]!;
      const y = tracks[at + 1]!;
      const z = tracks[at + 2]!;
      if (isLevelAboveCutAway(z / Z_STEP, cutHeight)) continue;
      const tile = Math.floor(y / TILE_UNITS) * map.width + Math.floor(x / TILE_UNITS);
      if (z >= (map.heights[tile] ?? 0) * Z_STEP) {
        draw.add(x, y, z, 14, 1.12, 0.96, LightKind.FairgroundGold, 0.82, rideAttenuation, 0.5);
      }
    }

    // Moving lit coaster / tracked ride trains
    const cars = snapshot.cars;
    if (cars && cars.count > 0) {
      const data = cars.data;
      let trailingIndex = 0;
      for (let i = 0; i < cars.count; i++) {
        const at = i * SNAPSHOT_STRIDE;
        const word = data[at + 3]!;
        if (!trackRides.has(word >>> 16)) continue;
        const isTrailing = (word & (1 << 12)) !== 0;
        if (isTrailing) {
          trailingIndex++;
          if (trailingIndex % 2 !== 0) continue;
        } else {
          trailingIndex = 0;
        }
        const x = data[at]!;
        const y = data[at + 1]!;
        const z = data[at + 2]!;
        if (isLevelAboveCutAway(z / Z_STEP, cutHeight)) continue;
        draw.add(
          x,
          y,
          z,
          isTrailing ? 7 : 9,
          isTrailing ? 0.72 : 1.05,
          isTrailing ? 0.72 : 1.05,
          isTrailing ? LightKind.FairgroundGold : LightKind.TrainHeadlight,
          isTrailing ? 0.42 : 0.68,
          rideAttenuation,
          0.35,
        );
      }
    }
  }

  // 4. Illuminated Aquarium Glass Tanks (smooth volumetric cool-turquoise underwater illumination)
  for (const tankLight of aquariumTankLights(map)) {
    if (isBaseAboveCutAway(tankLight.waterLevel, cutHeight)) continue;
    draw.add(
      tankLight.x,
      tankLight.y,
      tankLight.z,
      0,
      2.15,
      0.0,
      LightKind.Aquarium,
      tankLight.edge ? 0.62 : 0.74,
      sceneryAttenuation,
      0.22,
    );
  }

  return draw.count;
}
