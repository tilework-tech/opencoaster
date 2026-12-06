import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { DIR_DX, DIR_DY, PATH_QUEUE_TV, PathFlag } from '../sim/map/tile-map';
import { SCENERY_BY_ID, SceneryCategory, SceneryItem } from '../sim/map/scenery';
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
import { pathAdditionPlacements, PATH_SURFACE_Z } from './ground-anchor';
import { guestRenderOffset } from './people-art';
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
export const SHADOW_RGB = [18, 22, 36] as const;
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
  private readonly guestOffset = new Float64Array(2);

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
        // Tight contact AO pad + short directional cast for small ground props & walking figures.
        const shift = distance * cast * 0.52;
        stamp(rx, ry, radius * 0.92, radius * 0.68, opacity * contact * 0.88);
        if (cast > 0.04) {
          stamp(
            rx + SHADOW_X * shift,
            ry + SHADOW_Y * shift,
            (radius * 0.9 + shift) * softness,
            radius * 0.72 * softness,
            opacity * cast * 0.62,
          );
        }
        return;
      }
      if (hasContact) {
        // Grounded contact ambient occlusion pool anchored directly beneath the base at every zoom.
        stamp(rx, ry, radius * 0.84, radius * 0.64, opacity * contact * 0.94);
      }
      stamp(
        rx + SHADOW_X * distance,
        ry + SHADOW_Y * distance,
        (radius * (hasContact ? 0.9 : 1) + distance * 0.3) * softness,
        radius * (hasContact ? 0.84 : 1) * softness,
        opacity * cast * (hasContact ? 0.78 : 1),
      );
    };

    const scenery = map.sceneryElements;
    if (scenery)
      for (let i = 0, count = Math.min(map.sceneryCount ?? 0, scenery.length / 5); i < count; i++) {
        const o = i * 5;
        const item = SCENERY_BY_ID[scenery[o + 4]!];
        if (!item) continue;
        if (item.edgeWall) {
          if (zoom < 0.75 || item.height <= 0) continue;
          const edge = scenery[o + 3]! & 3;
          const wallAlphaScale = isScenerySeeThrough(item, visibility) ? SEE_THROUGH_ALPHA : 1;
          caster(
            scenery[o]! + 0.5 + DIR_DX[edge]! * 0.42,
            scenery[o + 1]! + 0.5 + DIR_DY[edge]! * 0.42,
            scenery[o + 2]!,
            Math.max(0.5, item.height * 0.65),
            0.3,
            0.24 * wallAlphaScale,
            true,
          );
          continue;
        }
        // Flush ground flower beds hug the soil directly; standing scenery & trees receive contact AO.
        if (
          item.sprite === 'flower-bed' ||
          item.id === SceneryItem.FlowerBed ||
          item.id === SceneryItem.SunflowerPatch ||
          item.id === SceneryItem.LavenderRows ||
          item.height <= 0
        )
          continue;
        const tree = item.tree || item.category === SceneryCategory.Trees;
        const isLarge = Boolean(item.footprint) || item.height >= 2;
        if (zoom < 0.68 && !tree && !isLarge) continue;
        const [w, h] = item.footprint ?? [1, 1];
        const [dx, dy] = rotateOffset(
          (w - 1) / 2,
          (h - 1) / 2,
          (scenery[o + 3]! & 3) as Camera['rotation'],
        );
        const isShrub = item.category === SceneryCategory.Shrubs;
        const radius = tree
          ? Math.max(0.45, Math.max(w, h) * 0.46)
          : isLarge
            ? Math.max(0.38, Math.max(w, h) * 0.48)
            : isShrub
              ? 0.34
              : 0.28;
        const isAviaryCanopy = item.id === SceneryItem.AviaryMeshCanopy;
        const opacity = isAviaryCanopy ? 0.1 : tree ? 0.35 : isLarge ? 0.33 : isShrub ? 0.3 : 0.28;
        const alphaScale = isScenerySeeThrough(item, visibility) ? SEE_THROUGH_ALPHA : 1;
        caster(
          scenery[o]! + 0.5 + dx,
          scenery[o + 1]! + 0.5 + dy,
          scenery[o + 2]!,
          Math.max(0.45, item.height),
          isAviaryCanopy ? 0.42 : radius,
          opacity * alphaScale,
          !isAviaryCanopy,
        );
      }

    const rideShadowScale = visibility?.seeThroughRides ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
      const ride = RIDE_CATALOG[type];
      if (!ride) continue;
      if (ride.usesTrack) {
        // Ground coaster & tracked ride entrance/exit huts onto terrain and queue platforms.
        const entX = snapshot.rideInfo[o + RideInfo.EntranceX]!;
        const entY = snapshot.rideInfo[o + RideInfo.EntranceY]!;
        if (entX >= 0 && entY >= 0 && entX < map.width && entY < map.height) {
          const ground = map.heights[entY * map.width + entX]!;
          caster(entX + 0.5, entY + 0.5, ground, 1.4, 0.44, 0.31 * rideShadowScale, true);
        }
        const exX = snapshot.rideInfo[o + RideInfo.ExitX]!;
        const exY = snapshot.rideInfo[o + RideInfo.ExitY]!;
        if (exX >= 0 && exY >= 0 && exX < map.width && exY < map.height) {
          const ground = map.heights[exY * map.width + exX]!;
          caster(exX + 0.5, exY + 0.5, ground, 1.4, 0.44, 0.31 * rideShadowScale, true);
        }
        continue;
      }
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
              0.21 * rideShadowScale,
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
      const isShop = ride.category === 'shop';
      const radius = isShop ? 0.5 : Math.max(0.54, Math.sqrt(cells.length) * 0.56);
      const rise =
        snapshot.rideInfo[o + RideInfo.TowerHeight] || (isShop ? 1.6 : Math.min(4, 1.3 + radius));
      caster(cx, cy, base, rise, radius, (isShop ? 0.36 : 0.34) * rideShadowScale, true);
    }

    const supportShadowScale =
      visibility?.seeThroughRides || visibility?.seeThroughPathsAndSupports ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < coaster.length; i++) {
      const item = coaster.items[i]!;
      if (item.xray) continue;
      const x = item.x / TILE_UNITS;
      const y = item.y / TILE_UNITS;
      if (item.part === 'track')
        caster(x, y, item.z / Z_STEP, 0.25, 0.29, 0.21 * rideShadowScale, false);
      else if (item.part === 'support' && item.key.includes('-base/'))
        caster(x, y, item.z / Z_STEP, 0.35, 0.31, 0.26 * supportShadowScale, true);
    }

    // Grounded contact & cast shadows beneath elevated footpath bridges, stairs, shelters, and path props.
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
      const data = paths![o + 4]!;
      const tile = py * map.width + px;
      const ground = map.heights[tile]!;
      const sloped = (flags & PathFlag.Sloped) !== 0;
      const propScale = base > ground ? elevatedPathShadowScale : 1;
      if (base > ground) {
        // Elevated bridge deck casts a soft shadow onto the terrain/paths below, and pier footings ground it.
        caster(px + 0.5, py + 0.5, base, 0.45, 0.46, 0.25 * elevatedPathShadowScale, false);
        caster(px + 0.5, py + 0.5, ground, 0.16, 0.42, 0.25 * elevatedPathShadowScale, true);
      } else if (sloped) {
        // Ground-level staircase / ramp gets subtle grounded contact shading along its flanking cheek walls.
        caster(px + 0.5, py + 0.5, base, 0.55, 0.44, 0.2, true);
      }
      if (flags & PathFlag.Shelter) {
        caster(px + 0.5, py + 0.5, base, 1.35, 0.44, 0.32 * propScale, true);
      }
      if (
        zoom >= 0.7 &&
        ((flags & (PathFlag.Bench | PathFlag.Bin | PathFlag.Lamp)) !== 0 ||
          (data & PATH_QUEUE_TV) !== 0)
      ) {
        const placements = pathAdditionPlacements(flags, base, data);
        for (let k = 0; k < placements.length; k++) {
          const p = placements[k]!;
          const ax = px + 0.5 + p.x / TILE_UNITS;
          const ay = py + 0.5 + p.y / TILE_UNITS;
          const az = p.groundZ / Z_STEP;
          if (flags & PathFlag.Bench) caster(ax, ay, az, 0.36, 0.17, 0.31 * propScale, true, true);
          else if (flags & PathFlag.Lamp)
            caster(ax, ay, az, 0.85, 0.13, 0.29 * propScale, true, true);
          else if (data & PATH_QUEUE_TV)
            caster(ax, ay, az, 0.65, 0.13, 0.27 * propScale, true, true);
          else if (flags & PathFlag.Bin)
            caster(ax, ay, az, 0.34, 0.12, 0.27 * propScale, true, true);
        }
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
        const metadata = layer.data[o + 3]!;
        if (
          guests &&
          (i === heldGuest || isRidingGuestRow(metadata) || isDrowningGuestRow(metadata))
        )
          continue;
        let wx = layer.data[o]!;
        let wy = layer.data[o + 1]!;
        if (guests) {
          guestRenderOffset(snapshot.guestIds[i] ?? 0, metadata, this.guestOffset);
          wx += this.guestOffset[0]!;
          wy += this.guestOffset[1]!;
        }
        const x = wx / TILE_UNITS;
        const y = wy / TILE_UNITS;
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

    // Species-scaled grounded contact AO + soft directional cast shadows by fixed species ID.
    // 0..19 terrestrial, 20..23 marine aquarium species, 28..33 aviary birds.
    const ANIMAL_SHADOW_METRICS: Readonly<
      Partial<Record<number, readonly [radius: number, rise: number, opacity: number]>>
    > = {
      0: [0.29, 0.44, 0.34], // lion
      1: [0.26, 0.5, 0.32], // zebra
      2: [0.39, 0.68, 0.38], // elephant
      3: [0.28, 0.86, 0.32], // giraffe
      4: [0.33, 0.54, 0.36], // bison
      5: [0.3, 0.66, 0.34], // moose
      6: [0.34, 0.48, 0.37], // brown-bear
      7: [0.25, 0.38, 0.31], // gray-wolf
      8: [0.19, 0.27, 0.28], // red-fox
      9: [0.27, 0.34, 0.31], // snow-leopard
      10: [0.23, 0.72, 0.31], // ostrich
      11: [0.17, 0.3, 0.32], // penguin
      12: [0.3, 0.44, 0.34], // bengal-tiger
      13: [0.36, 0.52, 0.38], // polar-bear
      14: [0.38, 0.46, 0.4], // hippopotamus
      15: [0.37, 0.56, 0.39], // black-rhinoceros
      16: [0.29, 0.42, 0.34], // giant-panda
      17: [0.18, 0.68, 0.28], // greater-flamingo
      18: [0.32, 0.54, 0.36], // western-gorilla
      19: [0.34, 0.22, 0.36], // nile-crocodile
      20: [0.26, 0.28, 0.24], // bottlenose-dolphin
      21: [0.36, 0.42, 0.28], // orca
      22: [0.33, 0.34, 0.26], // great-white-shark
      23: [0.4, 0.22, 0.24], // manta-ray
      24: [0.27, 0.2, 0.24], // green-sea-turtle
      25: [0.3, 0.24, 0.26], // giant-pacific-octopus
      26: [0.34, 0.36, 0.26], // beluga-whale
      27: [0.26, 0.22, 0.22], // coral-reef-fish
      28: [0.18, 0.32, 0.27], // scarlet-macaw
      29: [0.17, 0.3, 0.27], // toco-toucan
      30: [0.2, 0.34, 0.29], // snowy-owl
      31: [0.26, 0.42, 0.32], // bald-eagle
      32: [0.24, 0.44, 0.3], // indian-peafowl
      33: [0.2, 0.62, 0.29], // crowned-crane
    };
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
      // For airborne soaring/perched birds, smoothly fade contact AO and project an offset ground shadow!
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
            const airborne = gap > 0.35;
            const contactFactor = Math.max(0, 1 - gap * 1.35);
            const distance = Math.min(2.4, ((gap + rise * 0.5) * horizontalLength) / 0.75);
            // Tight dark contact AO right under the animal's feet/belly (fades out cleanly in flight)
            if (contactFactor > 0.04) {
              stamp(rx, ry, radius * 0.88, radius * 0.64, opacity * contact * 0.92 * contactFactor);
            }
            // Soft directional sun shadow offset away from upper-left sunlight (sharpens & widens nicely under soaring birds)
            const flightSpread = airborne ? 1 + Math.min(0.45, gap * 0.2) : 1;
            const flightAlpha = airborne
              ? Math.max(0.55, 1 - gap * 0.14) * opacity * (0.48 + 0.52 * cast)
              : opacity * cast * 0.68;
            stamp(
              rx + SHADOW_X * distance * (airborne ? 0.78 : 0.65),
              ry + SHADOW_Y * distance * (airborne ? 0.78 : 0.65),
              (radius * 0.82 * flightSpread + distance * 0.22) * softness,
              radius * 0.66 * flightSpread * softness,
              flightAlpha,
            );
          }
        }
      }
    }
  }
}
