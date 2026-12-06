import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { PathFlag } from '../sim/map/tile-map';
import { SCENERY_BY_ID, SceneryCategory } from '../sim/map/scenery';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { WeatherKind } from '../sim/weather/weather';
import {
  isDrowningGuestRow,
  isRidingGuestRow,
  RideInfo,
  RIDE_INFO_STRIDE,
  SNAPSHOT_STRIDE,
} from '../worker/snapshot';
import type { Snapshot, SnapshotLayer } from '../worker/snapshot';
import type { CoasterScene } from './coaster-scene';
import { PATH_SURFACE_Z } from './ground-anchor';
import { rotateOffset, rotatePoint, TILE_H, TILE_W, unrotateTile, Z_PIXELS } from './projection';
import type { Camera, MapData } from './renderer';
import {
  cutAwayLimit,
  isBaseAboveCutAway,
  isLevelAboveCutAway,
  isScenerySeeThrough,
  SEE_THROUGH_ALPHA,
} from './view-visibility';
import { WATER_BANK } from './world-art';

// View-space ground direction opposite the sprite baker's light (-0.35, 0.55, 0.75).
const horizontalLength = Math.hypot(0.35, 0.55);
export const SHADOW_X = 0.35 / horizontalLength;
export const SHADOW_Y = -0.55 / horizontalLength;
export const SHADOW_RGB = [19, 24, 31] as const;
export const PATH_DEPTH_BIAS = (PATH_SURFACE_Z + 0.25) / Z_STEP;
const WEATHER_SUN = [1, 0.55, 0.22, 0.08] as const;

export function groundShadowAppearance(night: number, weather: number) {
  const sun = WEATHER_SUN[weather] ?? WEATHER_SUN[WeatherKind.Sunny];
  const cast = sun * (1 - night) ** 2;
  return { cast, contact: (0.5 + sun * 0.5) * (1 - night * 0.5), softness: 1 + (1 - cast) * 0.3 };
}

export function shadowReceiverVisible(receiver: number, visible: number, water: number): boolean {
  return receiver >= water && visible >= receiver - 0.001 && visible <= receiver + PATH_DEPTH_BIAS;
}

export interface GroundShadowTile {
  /** View-space tile and ellipse centre relative to its top corner. */
  x: number;
  y: number;
  u: number;
  v: number;
  spanU: number;
  spanV: number;
  major: number;
  minor: number;
  reachU: number;
  reachV: number;
  alpha: number;
  base: number;
  water: number;
  slope: number;
}

type DrawShadow = (tile: GroundShadowTile) => void;

/** Streams visible ellipse fragments to either ground pass with no per-tile instance allocation. */
export class GroundShadows {
  private readonly shade: GroundShadowTile = {
    x: 0,
    y: 0,
    u: 0,
    v: 0,
    spanU: 1,
    spanV: 1,
    base: 0,
    major: 0,
    minor: 0,
    reachU: 0,
    reachV: 0,
    alpha: 0,
    water: 0,
    slope: 0,
  };
  private readonly peopleCells = new Set<number>();

  draw(
    snapshot: Snapshot,
    map: MapData,
    camera: Camera,
    width: number,
    height: number,
    night: number,
    coaster: CoasterScene,
    emit: DrawShadow,
    heldGuest: number | undefined,
    trenches: { has(index: number): boolean },
  ): void {
    const { rotation, zoom } = camera;
    const visibility = camera.viewVisibility;
    const cutHeight = cutAwayLimit(visibility);
    const { cast, contact, softness } = groundShadowAppearance(night, snapshot.weather.kind);
    const halfWidth = width / zoom / 2;
    const halfHeight = height / zoom / 2;
    const viewWidth = rotation & 1 ? map.height : map.width;
    const viewHeight = rotation & 1 ? map.width : map.height;
    const shade = this.shade;

    const inView = (x: number, y: number, base: number, spanU: number, spanV: number) => {
      const screenX = (x - y) * (TILE_W / 2) - camera.x;
      const screenY = (x + y) * (TILE_H / 2) - base * Z_PIXELS - camera.y;
      return (
        screenX + spanU * (TILE_W / 2) >= -halfWidth &&
        screenX - spanV * (TILE_W / 2) <= halfWidth &&
        screenY + (spanU + spanV) * (TILE_H / 2) >= -halfHeight &&
        screenY - Z_PIXELS <= halfHeight
      );
    };
    const indexAt = (tx: number, ty: number) => {
      const [wx, wy] = unrotateTile(tx, ty, map.width, map.height, rotation);
      return wy * map.width + wx;
    };
    const stamp = (x: number, y: number, major: number, minor: number, alpha: number) => {
      if (alpha < 0.012) return;
      const reachU = Math.hypot(major * SHADOW_X, minor * SHADOW_Y);
      const reachV = Math.hypot(major * SHADOW_Y, minor * SHADOW_X);
      const x0 = Math.max(0, Math.floor(x - reachU));
      const x1 = Math.min(viewWidth - 1, Math.floor(x + reachU));
      const y0 = Math.max(0, Math.floor(y - reachV));
      const y1 = Math.min(viewHeight - 1, Math.floor(y + reachV));
      if (x0 > x1 || y0 > y1) return;
      shade.major = major;
      shade.minor = minor;
      shade.alpha = alpha;
      shade.reachU = reachU;
      shade.reachV = reachV;
      const receive = (
        tx: number,
        ty: number,
        base: number,
        slope: number,
        water: number,
        spanU: number,
        spanV: number,
      ) => {
        if (isBaseAboveCutAway(base, cutHeight)) return;
        if (!inView(tx, ty, base, spanU, spanV)) return;
        shade.x = tx;
        shade.y = ty;
        shade.u = x - tx;
        shade.v = y - ty;
        shade.spanU = spanU;
        shade.spanV = spanV;
        shade.base = base;
        shade.slope = ((slope << rotation) | (slope >> (4 - rotation))) & 15;
        shade.water = water;
        emit(shade);
      };

      // A flat, dry rectangle can receive this stamp in one quad, even across tile boundaries.
      // Any terrain crease, submerged tile or trench needs its own receiver geometry.
      if (x0 !== x1 || y0 !== y1) {
        const base = map.heights[indexAt(x0, y0)]!;
        let level = true;
        scan: for (let ty = y0; ty <= y1; ty++)
          for (let tx = x0; tx <= x1; tx++) {
            const index = indexAt(tx, ty);
            if (
              map.heights[index] !== base ||
              map.slope[index] !== 0 ||
              (map.waterLevel?.[index] ?? 0) > base ||
              trenches.has(index)
            ) {
              level = false;
              break scan;
            }
          }
        if (level) {
          receive(x0, y0, base, 0, 0, x1 - x0 + 1, y1 - y0 + 1);
          return;
        }
      }

      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++) {
          const index = indexAt(tx, ty);
          const base = map.heights[index]!;
          const slope = map.slope[index]!;
          const level = map.waterLevel?.[index] ?? 0;
          const water = level > 0 ? level - WATER_BANK.surfaceInset / Z_STEP : 0;
          if (water > base + Number(slope !== 0)) continue;
          receive(tx, ty, base, slope, water, 1, 1);
        }
    };

    const caster = (
      x: number,
      y: number,
      base: number,
      rise: number,
      radius: number,
      opacity: number,
      hasContact: boolean,
      small = false,
    ) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      if (ix < 0 || iy < 0 || ix >= map.width || iy >= map.height) return;
      if (isLevelAboveCutAway(base, cutHeight)) return;
      const ground = map.heights[iy * map.width + ix]!;
      if (base < ground - 0.25) return;
      const [rx, ry] = rotatePoint(x, y, map.width, map.height, rotation);
      // Reject distant casters before walking the receiving tiles. The cast length is capped.
      if (
        Math.abs(((rx - ry) * TILE_W) / 2 - camera.x) > halfWidth + 160 ||
        Math.abs(((rx + ry) * TILE_H) / 2 - ground * Z_PIXELS - camera.y) > halfHeight + 160
      )
        return;
      const gap = Math.max(0, base - ground);
      const distance = Math.min(2.4, ((gap + rise * 0.58) * horizontalLength) / 0.75);
      if (small) {
        // Contact and cast occupy the same few pixels for a walking figure.
        const shift = distance * cast * 0.52;
        stamp(
          rx + SHADOW_X * shift,
          ry + SHADOW_Y * shift,
          radius + shift,
          radius * 0.76,
          opacity * (0.56 * contact + 0.44 * cast),
        );
        return;
      }
      if (hasContact && zoom <= 1) {
        // At normal and distant zoom, a single lobe can cover the base and the cast footprint.
        const shift = distance * cast * 0.34;
        stamp(
          rx + SHADOW_X * shift,
          ry + SHADOW_Y * shift,
          radius * (0.72 + 0.2 * cast) + shift,
          radius * (0.58 + 0.35 * cast) * softness,
          opacity * (0.6 * contact + 0.4 * cast),
        );
        return;
      }
      if (hasContact) stamp(rx, ry, radius * 0.72, radius * 0.58, opacity * contact * 0.67);
      stamp(
        rx + SHADOW_X * distance,
        ry + SHADOW_Y * distance,
        (radius + distance * 0.32) * softness,
        radius * softness,
        opacity * cast,
      );
    };

    const scenery = map.sceneryElements;
    if (scenery)
      for (let i = 0, count = Math.min(map.sceneryCount ?? 0, scenery.length / 5); i < count; i++) {
        const o = i * 5;
        const item = SCENERY_BY_ID[scenery[o + 4]!];
        if (!item || item.edgeWall || item.height < 1) continue;
        const tree = item.tree || item.category === SceneryCategory.Trees;
        if (zoom <= 1 && !tree && item.height < 2 && !item.footprint) continue;
        const [w, h] = item.footprint ?? [1, 1];
        const [dx, dy] = rotateOffset(
          (w - 1) / 2,
          (h - 1) / 2,
          (scenery[o + 3]! & 3) as Camera['rotation'],
        );
        const radius = Math.max(tree ? 0.41 : 0.29, Math.max(w, h) * 0.44);
        const alphaScale = isScenerySeeThrough(item, visibility) ? SEE_THROUGH_ALPHA : 1;
        caster(
          scenery[o]! + 0.5 + dx,
          scenery[o + 1]! + 0.5 + dy,
          scenery[o + 2]!,
          item.height,
          radius,
          (tree ? 0.29 : 0.23) * alphaScale,
          true,
        );
      }

    const rideShadowScale = visibility?.seeThroughRides ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
      const ride = RIDE_CATALOG[type];
      if (!ride || ride.usesTrack) continue;
      const x = snapshot.rideInfo[o + RideInfo.RideX]!;
      const y = snapshot.rideInfo[o + RideInfo.RideY]!;
      if (type === RideType.Maze) {
        const maze = snapshot.mazeLayouts?.find(
          (m) => m.rideId === snapshot.rideInfo[o + RideInfo.Id],
        );
        if (maze && maze.tiles.length >= 3) {
          const base = snapshot.rideInfo[o + RideInfo.BaseLevel]!;
          for (let k = 0; k + 2 < maze.tiles.length; k += 3) {
            caster(
              maze.tiles[k]! + 0.5,
              maze.tiles[k + 1]! + 0.5,
              base,
              0.9,
              0.55,
              0.16 * rideShadowScale,
              true,
            );
          }
          continue;
        }
      }
      const cells = rideFootprintTiles(
        ride,
        x,
        y,
        snapshot.rideInfo[o + RideInfo.Dir]!,
        snapshot.rideInfo[o + RideInfo.MazeSize]!,
      );
      if (cells.length === 0) continue;
      const cx = 0.5 + cells.reduce((sum, cell) => sum + cell[0], 0) / cells.length;
      const cy = 0.5 + cells.reduce((sum, cell) => sum + cell[1], 0) / cells.length;
      const base = snapshot.rideInfo[o + RideInfo.BaseLevel]!;
      const radius = Math.max(0.5, Math.sqrt(cells.length) * 0.55);
      const rise = snapshot.rideInfo[o + RideInfo.TowerHeight] || Math.min(4, 1.3 + radius);
      caster(cx, cy, base, rise, radius, 0.27 * rideShadowScale, true);
    }

    const supportShadowScale =
      visibility?.seeThroughRides || visibility?.seeThroughPathsAndSupports ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < coaster.length; i++) {
      const item = coaster.items[i]!;
      if (item.xray) continue;
      const x = item.x / TILE_UNITS;
      const y = item.y / TILE_UNITS;
      if (item.part === 'track')
        caster(x, y, item.z / Z_STEP, 0.25, 0.29, 0.19 * rideShadowScale, false);
      else if (item.part === 'support' && item.key.includes('-base/'))
        caster(x, y, item.z / Z_STEP, 0.35, 0.29, 0.21 * supportShadowScale, true);
    }

    // Grounded contact & cast shadows beneath elevated footpath bridges, stairs, and support footings.
    const paths = map.pathElements;
    const pathCount = paths ? Math.min(map.pathCount ?? 0, Math.floor(paths.length / 6)) : 0;
    const elevatedPathShadowScale = visibility?.seeThroughPathsAndSupports ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < pathCount; i++) {
      const o = i * 6;
      const px = paths![o]!;
      const py = paths![o + 1]!;
      if (px < 0 || py < 0 || px >= map.width || py >= map.height) continue;
      const base = paths![o + 2]!;
      if (isBaseAboveCutAway(base, cutHeight)) continue;
      const flags = paths![o + 3]!;
      const tile = py * map.width + px;
      const ground = map.heights[tile]!;
      const sloped = (flags & PathFlag.Sloped) !== 0;
      if (base > ground) {
        // Elevated bridge deck casts a soft shadow onto the terrain/paths below, and pier footings ground it.
        caster(px + 0.5, py + 0.5, base, 0.45, 0.46, 0.24 * elevatedPathShadowScale, false);
        caster(px + 0.5, py + 0.5, ground, 0.16, 0.4, 0.22 * elevatedPathShadowScale, true);
      } else if (sloped) {
        // Ground-level staircase / ramp gets subtle grounded contact shading along its flanking cheek walls.
        caster(px + 0.5, py + 0.5, base, 0.55, 0.44, 0.18, true);
      }
    }

    const peopleOpacity = Math.min(1, Math.max(0, (zoom - 0.55) / 0.35));
    if (peopleOpacity <= 0) return;
    const crowded = snapshot.guests.count >= 500 && zoom <= 1;
    const cellsPerTile = crowded ? 2 : Math.min(8, Math.max(2, Math.round(4 * zoom)));
    const seen = this.peopleCells;
    seen.clear();
    const people = (layer: SnapshotLayer, radius: number, rise: number, guests: boolean) => {
      for (let i = 0, o = 0; i < layer.count; i++, o += SNAPSHOT_STRIDE) {
        if (
          guests &&
          (i === heldGuest ||
            isRidingGuestRow(layer.data[o + 3]!) ||
            isDrowningGuestRow(layer.data[o + 3]!))
        )
          continue;
        const x = layer.data[o]! / TILE_UNITS;
        const y = layer.data[o + 1]! / TILE_UNITS;
        const z = layer.data[o + 2]! / Z_STEP;
        // Close-packed crowds share a contact shadow where their footprints already overlap.
        const cell =
          Math.floor(x * cellsPerTile) +
          Math.floor(y * cellsPerTile) * 4096 +
          Math.floor(z) * 0x1000000;
        if (seen.has(cell)) continue;
        seen.add(cell);
        caster(x, y, z, rise, radius, 0.25 * peopleOpacity, true, true);
      }
    };
    if (!visibility?.hideGuestsAndStaff) people(snapshot.guests, 0.12, 0.22, true);

    // Species-scaled grounded contact AO + soft directional cast shadows for all 20 Zoo species.
    // Indices match ANIMAL_PRESENTATIONS (0..19).
    const ANIMAL_SHADOW_METRICS: readonly (readonly [
      radius: number,
      rise: number,
      opacity: number,
    ])[] = [
      [0.29, 0.44, 0.34], // 0: lion
      [0.26, 0.5, 0.32], // 1: zebra
      [0.39, 0.68, 0.38], // 2: elephant
      [0.28, 0.86, 0.32], // 3: giraffe
      [0.33, 0.54, 0.36], // 4: bison
      [0.3, 0.66, 0.34], // 5: moose
      [0.34, 0.48, 0.37], // 6: brown-bear
      [0.25, 0.38, 0.31], // 7: gray-wolf
      [0.19, 0.27, 0.28], // 8: red-fox
      [0.27, 0.34, 0.31], // 9: snow-leopard
      [0.23, 0.72, 0.31], // 10: ostrich
      [0.17, 0.3, 0.32], // 11: penguin
      [0.3, 0.44, 0.34], // 12: bengal-tiger
      [0.36, 0.52, 0.38], // 13: polar-bear
      [0.38, 0.46, 0.4], // 14: hippopotamus
      [0.37, 0.56, 0.39], // 15: black-rhinoceros
      [0.29, 0.42, 0.34], // 16: giant-panda
      [0.18, 0.68, 0.28], // 17: greater-flamingo
      [0.32, 0.54, 0.36], // 18: western-gorilla
      [0.34, 0.22, 0.36], // 19: nile-crocodile
    ];
    const animalLayer = snapshot.animals;
    for (let i = 0, o = 0; i < animalLayer.count; i++, o += SNAPSHOT_STRIDE) {
      const x = animalLayer.data[o]! / TILE_UNITS;
      const y = animalLayer.data[o + 1]! / TILE_UNITS;
      const z = animalLayer.data[o + 2]! / Z_STEP;
      if (isLevelAboveCutAway(z, cutHeight)) continue;
      const packed = animalLayer.data[o + 3]!;
      const speciesId = packed >>> 16;
      const poseState = (packed >>> 8) & 0xff;
      const juvenile = (packed & 3) === 1;
      const metric = ANIMAL_SHADOW_METRICS[speciesId];
      if (!metric) {
        caster(x, y, z, 0.42, 0.22, 0.25 * peopleOpacity, true, true);
        continue;
      }
      const scale = juvenile ? 0.68 : 1;
      const sleeping = poseState === 3;
      const radius = metric[0] * scale * (sleeping ? 1.12 : 1);
      const rise = metric[1] * scale * (sleeping ? 0.42 : 1);
      const opacity = metric[2] * peopleOpacity;
      // Rich grounded contact AO pad directly under hooves/paws/belly + angled sun cast
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      if (ix >= 0 && iy >= 0 && ix < map.width && iy < map.height) {
        const ground = map.heights[iy * map.width + ix]!;
        if (z >= ground - 0.25) {
          const [rx, ry] = rotatePoint(x, y, map.width, map.height, rotation);
          if (
            Math.abs(((rx - ry) * TILE_W) / 2 - camera.x) <= halfWidth + 160 &&
            Math.abs(((rx + ry) * TILE_H) / 2 - ground * Z_PIXELS - camera.y) <= halfHeight + 160
          ) {
            const gap = Math.max(0, z - ground);
            const distance = Math.min(2.2, ((gap + rise * 0.5) * horizontalLength) / 0.75);
            // Tight dark contact AO right under the animal's feet/belly
            stamp(rx, ry, radius * 0.88, radius * 0.64, opacity * contact * 0.92);
            // Soft directional sun shadow offset away from upper-left sunlight
            stamp(
              rx + SHADOW_X * distance * 0.65,
              ry + SHADOW_Y * distance * 0.65,
              (radius * 0.82 + distance * 0.24) * softness,
              radius * 0.66 * softness,
              opacity * cast * 0.68,
            );
          }
        }
      }
    }
  }
}
