import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import {
  DIR_DX,
  DIR_DY,
  PATH_DONATION_BOX,
  PATH_INFO_SIGN,
  PATH_PAYLOAD_ADDITIONS,
  PATH_QUEUE_TV,
  PathFlag,
} from '../sim/map/tile-map';
import { SCENERY_BY_ID, SceneryCategory, SceneryItem } from '../sim/map/scenery';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { isWoodTrackCoaster, RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { PIECES_BY_ID, SAMPLES } from '../sim/track/catalog';
import { PieceFlag } from '../sim/track/track-types';
import { WeatherKind } from '../sim/weather/weather';
import {
  isDrowningGuestRow,
  isRidingGuestRow,
  RideInfo,
  RIDE_INFO_STRIDE,
  SNAPSHOT_STRIDE,
} from '../worker/snapshot';
import type { Snapshot, SnapshotLayer } from '../worker/snapshot';
import { trackDirection, trackPieceType } from '../worker/track-metadata';
import { aquariumMapGeometry } from './aquarium-water';
import type { CoasterScene } from './coaster-scene';
import { pathAdditionPlacements, PATH_SURFACE_Z } from './ground-anchor';
import { guestRenderOffset } from './people-art';
import { rotateOffset, rotatePoint, TILE_H, TILE_W, unrotateTile, Z_PIXELS } from './projection';
import type { Camera, MapData } from './renderer';
import { trackArtByRide } from './ride-modules';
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

/** Horizontal throw in tiles per level of vertical clearance for elevated tracks & bridges. */
const ELEVATED_THROW_PER_LEVEL = 0.44;
/** Upper bound on directional cast reach (tiles) so tall lift hills & drop towers project naturally. */
const MAX_ELEVATED_THROW = 5.2;
/** Water receiver marker: flat water surface (lake or aquarium top) drawn after translucent water. */
export const WATER_SURFACE_RECEIVER = -1;
/** Water receiver marker: aquarium seabed drawn after translucent water, depth-tested to floor. */
export const AQUARIUM_SEABED_RECEIVER = -2;

export function groundShadowAppearance(night: number, weather: number) {
  const sun = WEATHER_SUN[weather] ?? WEATHER_SUN[WeatherKind.Sunny];
  const cast = sun * (1 - night) ** 2;
  return { cast, contact: (0.5 + sun * 0.5) * (1 - night * 0.5), softness: 1 + (1 - cast) * 0.3 };
}

export function shadowReceiverVisible(receiver: number, visible: number, water: number): boolean {
  if (water === WATER_SURFACE_RECEIVER) {
    return visible > -Infinity && visible <= receiver + 0.002;
  }
  if (water === AQUARIUM_SEABED_RECEIVER) {
    return visible >= receiver - 0.001 && visible <= receiver + PATH_DEPTH_BIAS;
  }
  return receiver >= water && visible >= receiver - 0.001 && visible <= receiver + PATH_DEPTH_BIAS;
}

export interface GroundShadowTile {
  /** View-space tile and shape centre relative to its top corner. */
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
  /** `>= 0`: dry terrain cutoff height; `-1`: water surface receiver; `-2`: aquarium seabed receiver. */
  water: number;
  slope: number;
  /** Unit axis direction in view-space tile coords (defaults to SHADOW_X, SHADOW_Y). */
  axisX: number;
  axisY: number;
  /** Half-length along axis for ribbon/capsule shapes; 0 for standard soft ellipse. */
  ribbonHalf: number;
  /** End linear cross-fade half-width for continuous ribbons; 0 for rounded capsule. */
  feather: number;
}

type DrawShadow = (tile: GroundShadowTile) => void;

const TALL_FLAT_RIDE_HEIGHTS: Readonly<Partial<Record<RideType, number>>> = {
  [RideType.MerryGoRound]: 3.2,
  [RideType.FerrisWheel]: 7.6,
  [RideType.LaunchedFreefall]: 11.5,
  [RideType.RotoDrop]: 11.5,
  [RideType.ObservationTower]: 11.0,
  [RideType.SwingingShip]: 5.4,
  [RideType.SwingingInverterShip]: 5.8,
  [RideType.MagicCarpet]: 4.8,
  [RideType.TopSpin]: 4.2,
  [RideType.Enterprise]: 4.6,
  [RideType.SpiralSlide]: 3.8,
  [RideType.Circus]: 3.6,
  [RideType.HauntedHouse]: 3.4,
  [RideType.Cinema3D]: 3.2,
  [RideType.CrookedHouse]: 3.0,
};

function rotateLocalSample(lx: number, ly: number, dir: number): [number, number] {
  switch (dir & 3) {
    case 0:
      return [lx, ly];
    case 1:
      return [-ly, lx];
    case 2:
      return [-lx, -ly];
    default:
      return [ly, -lx];
  }
}

/** Streams visible shadow fragments to either ground pass with no per-tile instance allocation. */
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
    axisX: SHADOW_X,
    axisY: SHADOW_Y,
    ribbonHalf: 0,
    feather: 0,
  };
  private readonly peopleCells = new Set<number>();
  private readonly guestOffset = new Float64Array(2);
  private readonly rideTypeById = new Map<number, RideType>();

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
    const aquariumGeo = aquariumMapGeometry(map);
    const waterInsetLevels = WATER_BANK.surfaceInset / Z_STEP;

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

    const receiverHeightAtWorld = (wx: number, wy: number): number => {
      const ix = Math.max(0, Math.min(map.width - 1, Math.floor(wx)));
      const iy = Math.max(0, Math.min(map.height - 1, Math.floor(wy)));
      const idx = iy * map.width + ix;
      const ground = map.heights[idx]!;
      const level = map.waterLevel?.[idx] ?? 0;
      if (level > ground) {
        return level - waterInsetLevels;
      }
      return ground;
    };

    const receiverHeightAtView = (rx: number, ry: number): number => {
      const tx = Math.max(0, Math.min(viewWidth - 1, Math.floor(rx)));
      const ty = Math.max(0, Math.min(viewHeight - 1, Math.floor(ry)));
      const idx = indexAt(tx, ty);
      const ground = map.heights[idx]!;
      const level = map.waterLevel?.[idx] ?? 0;
      if (level > ground) {
        return level - waterInsetLevels;
      }
      return ground;
    };

    /**
     * Stamps an oriented ellipse, rounded capsule, or continuous cross-fade ribbon onto visible
     * terrain and (optionally) lake/aquarium water receivers.
     *
     * `maxCasterZ`: when finite, prevents casting onto tiles whose elevation is at or above the
     * caster (prevents low tracks/bridges from darkening adjacent higher cliff terraces or roofs).
     */
    const stampShape = (
      x: number,
      y: number,
      major: number,
      minor: number,
      alpha: number,
      axisX = SHADOW_X,
      axisY = SHADOW_Y,
      ribbonHalf = 0,
      feather = 0,
      allowWater = false,
      maxCasterZ = Infinity,
      waterAlphaScale = 0.72,
      onlyWaterMode: 0 | 1 | 2 = 0, // 0 = dry + optional water, 1 = water surface only, 2 = aquarium seabed only
    ) => {
      if (alpha < 0.012 || major <= 0.001 || minor <= 0.001) return;
      const extent = ribbonHalf > 0 ? ribbonHalf + (feather > 0 ? feather : major) : major;
      const reachU =
        ribbonHalf > 0
          ? Math.abs(extent * axisX) + Math.abs(minor * axisY)
          : Math.hypot(major * axisX, minor * axisY);
      const reachV =
        ribbonHalf > 0
          ? Math.abs(extent * axisY) + Math.abs(minor * axisX)
          : Math.hypot(major * axisY, minor * axisX);
      const x0 = Math.max(0, Math.floor(x - reachU));
      const x1 = Math.min(viewWidth - 1, Math.floor(x + reachU));
      const y0 = Math.max(0, Math.floor(y - reachV));
      const y1 = Math.min(viewHeight - 1, Math.floor(y + reachV));
      if (x0 > x1 || y0 > y1) return;
      shade.major = major;
      shade.minor = minor;
      shade.reachU = reachU;
      shade.reachV = reachV;
      shade.axisX = axisX;
      shade.axisY = axisY;
      shade.ribbonHalf = ribbonHalf;
      shade.feather = feather;

      const receive = (
        tx: number,
        ty: number,
        base: number,
        slope: number,
        water: number,
        spanU: number,
        spanV: number,
        tileAlpha: number,
      ) => {
        if (tileAlpha < 0.012) return;
        if (isBaseAboveCutAway(base, cutHeight)) return;
        if (!inView(tx, ty, base, spanU, spanV)) return;
        shade.x = tx;
        shade.y = ty;
        shade.u = x - tx;
        shade.v = y - ty;
        shade.spanU = spanU;
        shade.spanV = spanV;
        shade.base = base;
        shade.slope = slope === 0 ? 0 : ((slope << rotation) | (slope >> (4 - rotation))) & 15;
        shade.water = water;
        shade.alpha = tileAlpha;
        emit(shade);
      };

      // Fast path: flat, dry rectangle can receive this stamp in a single quad.
      if (onlyWaterMode === 0 && (x0 !== x1 || y0 !== y1)) {
        const base = map.heights[indexAt(x0, y0)]!;
        if (base < maxCasterZ - 0.05) {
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
            receive(x0, y0, base, 0, 0, x1 - x0 + 1, y1 - y0 + 1, alpha);
            return;
          }
        }
      }

      for (let ty = y0; ty <= y1; ty++)
        for (let tx = x0; tx <= x1; tx++) {
          const index = indexAt(tx, ty);
          const base = map.heights[index]!;
          const slope = map.slope[index]!;
          const level = map.waterLevel?.[index] ?? 0;
          const waterSurface = level > 0 ? level - waterInsetLevels : 0;
          const isTank = aquariumGeo.hasTanks && aquariumGeo.tankTiles[index] === 1;
          const hasWater = level > 0 && waterSurface > base;

          if (onlyWaterMode === 2) {
            if (isTank && hasWater && base < maxCasterZ - 0.1) {
              receive(tx, ty, base, 0, AQUARIUM_SEABED_RECEIVER, 1, 1, alpha);
            }
            continue;
          }

          if (onlyWaterMode === 1) {
            if (hasWater && waterSurface < maxCasterZ - 0.05) {
              const wScale = isTank ? waterAlphaScale * 0.86 : waterAlphaScale;
              receive(tx, ty, waterSurface, 0, WATER_SURFACE_RECEIVER, 1, 1, alpha * wScale);
            }
            continue;
          }

          // Dry ground portion of this tile (including exposed upper bank of sloped shore tiles)
          if (waterSurface <= base + Number(slope !== 0) && base < maxCasterZ - 0.05) {
            receive(tx, ty, base, slope, waterSurface, 1, 1, alpha);
          }

          // Optional water surface reception for elevated tracks & bridges crossing lakes/tanks
          if (allowWater && hasWater && waterSurface < maxCasterZ - 0.05) {
            const wScale = isTank ? waterAlphaScale * 0.86 : waterAlphaScale;
            receive(tx, ty, waterSurface, 0, WATER_SURFACE_RECEIVER, 1, 1, alpha * wScale);
          }
        }
    };

    const stamp = (x: number, y: number, major: number, minor: number, alpha: number) => {
      stampShape(x, y, major, minor, alpha);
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

    /**
     * Projects an elevated 3D segment (coaster track chord or elevated bridge span) into a
     * continuous soft-edged directional shadow ribbon on terrain, paths, and water below.
     */
    const emitElevatedRibbon = (
      wx0: number,
      wy0: number,
      wz0: number,
      wx1: number,
      wy1: number,
      wz1: number,
      baseHalfWidth: number,
      baseOpacity: number,
      shadowScale: number,
      allowWater = true,
      stationRise = 0,
    ) => {
      if (shadowScale <= 0 || cast <= 0.02) return;
      const midZ = (wz0 + wz1) * 0.5;
      if (isLevelAboveCutAway(midZ, cutHeight)) return;
      const midWx = (wx0 + wx1) * 0.5;
      const midWy = (wy0 + wy1) * 0.5;
      const ix = Math.floor(midWx);
      const iy = Math.floor(midWy);
      if (ix < 0 || iy < 0 || ix >= map.width || iy >= map.height) return;

      const groundUnder = map.heights[iy * map.width + ix]!;
      if (midZ < groundUnder - 0.15) return;

      const [rx0, ry0] = rotatePoint(wx0, wy0, map.width, map.height, rotation);
      const [rx1, ry1] = rotatePoint(wx1, wy1, map.width, map.height, rotation);
      const midRx = (rx0 + rx1) * 0.5;
      const midRy = (ry0 + ry1) * 0.5;

      // Coarse viewport cull with generous margin for tall elevated throw reach.
      if (
        Math.abs(((midRx - midRy) * TILE_W) / 2 - camera.x) > halfWidth + 280 ||
        Math.abs(((midRx + midRy) * TILE_H) / 2 - groundUnder * Z_PIXELS - camera.y) >
          halfHeight + 280
      )
        return;

      const rec0 = receiverHeightAtWorld(wx0, wy0);
      const rec1 = receiverHeightAtWorld(wx1, wy1);
      // Refine landing height along the cast ray only when elevation changes smoothly (never smear
      // across sheer cliffs or Aquarium glass walls where water jumps several levels!).
      const g0Init = Math.max(0, wz0 - rec0) + stationRise;
      const g1Init = Math.max(0, wz1 - rec1) + stationRise;
      const d0Init = Math.min(MAX_ELEVATED_THROW, g0Init * ELEVATED_THROW_PER_LEVEL);
      const d1Init = Math.min(MAX_ELEVATED_THROW, g1Init * ELEVATED_THROW_PER_LEVEL);
      const landRec0 = receiverHeightAtView(rx0 + SHADOW_X * d0Init, ry0 + SHADOW_Y * d0Init);
      const landRec1 = receiverHeightAtView(rx1 + SHADOW_X * d1Init, ry1 + SHADOW_Y * d1Init);
      const effRec0 =
        Math.abs(landRec0 - rec0) <= 1.15 ? Math.min(wz0, (rec0 + landRec0) * 0.5) : rec0;
      const effRec1 =
        Math.abs(landRec1 - rec1) <= 1.15 ? Math.min(wz1, (rec1 + landRec1) * 0.5) : rec1;

      const gap0 = Math.max(0, wz0 - effRec0);
      const gap1 = Math.max(0, wz1 - effRec1);
      const avgGap = (gap0 + gap1) * 0.5;
      const d0 = Math.min(MAX_ELEVATED_THROW, (gap0 + stationRise) * ELEVATED_THROW_PER_LEVEL);
      const d1 = Math.min(MAX_ELEVATED_THROW, (gap1 + stationRise) * ELEVATED_THROW_PER_LEVEL);

      const px0 = rx0 + SHADOW_X * d0;
      const py0 = ry0 + SHADOW_Y * d0;
      const px1 = rx1 + SHADOW_X * d1;
      const py1 = ry1 + SHADOW_Y * d1;

      const cx = (px0 + px1) * 0.5;
      const cy = (py0 + py1) * 0.5;
      const segDx = px1 - px0;
      const segDy = py1 - py0;
      const segLen = Math.hypot(segDx, segDy);

      // Gently widen and soften shadow penumbra as elevation above receiver increases.
      const heightSpread = 1 + Math.min(0.65, avgGap * 0.072);
      const heightFade = 1 / (1 + avgGap * 0.045);
      const minor = baseHalfWidth * heightSpread * softness;
      const alpha = baseOpacity * heightFade * cast * shadowScale;
      const maxZ = Math.max(wz0, wz1) + stationRise;

      const idxMid = iy * map.width + ix;
      const isOverTank = aquariumGeo.hasTanks && aquariumGeo.tankTiles[idxMid] === 1;

      if (segLen < 0.04) {
        stampShape(
          cx,
          cy,
          minor,
          minor,
          alpha,
          SHADOW_X,
          SHADOW_Y,
          0,
          0,
          allowWater,
          maxZ,
          0.86,
          isOverTank ? 1 : 0,
        );
        return;
      }

      const ax = segDx / segLen;
      const ay = segDy / segLen;
      const ribbonHalf = segLen * 0.5;
      const feather = Math.min(minor * 0.55, Math.max(0.08, segLen * 0.36));

      // Over an Aquarium tank, emit the crisp water-surface ribbon strictly onto water tiles so
      // it never bleeds past the glass wall onto outside land, and emit a soft refracted seabed
      // ribbon onto the sandy tank floor below (swimming animals remain un-darkened above it).
      stampShape(
        cx,
        cy,
        minor,
        minor,
        alpha,
        ax,
        ay,
        ribbonHalf,
        feather,
        allowWater,
        maxZ,
        0.86,
        isOverTank ? 1 : 0,
      );

      if (allowWater && isOverTank) {
        const bedZ = map.heights[idxMid]!;
        const bedGap0 = Math.max(0, wz0 - bedZ);
        const bedGap1 = Math.max(0, wz1 - bedZ);
        const bedAvgGap = (bedGap0 + bedGap1) * 0.5;
        if (bedAvgGap > 0.75) {
          const bd0 = Math.min(MAX_ELEVATED_THROW, bedGap0 * ELEVATED_THROW_PER_LEVEL * 0.85);
          const bd1 = Math.min(MAX_ELEVATED_THROW, bedGap1 * ELEVATED_THROW_PER_LEVEL * 0.85);
          const bpx0 = rx0 + SHADOW_X * bd0;
          const bpy0 = ry0 + SHADOW_Y * bd0;
          const bpx1 = rx1 + SHADOW_X * bd1;
          const bpy1 = ry1 + SHADOW_Y * bd1;
          const bcx = (bpx0 + bpx1) * 0.5;
          const bcy = (bpy0 + bpy1) * 0.5;
          const bDx = bpx1 - bpx0;
          const bDy = bpy1 - bpy0;
          const bLen = Math.hypot(bDx, bDy);
          const bSpread = 1 + Math.min(0.75, bedAvgGap * 0.085);
          const bMinor = baseHalfWidth * bSpread * softness;
          const bAlpha = baseOpacity * 0.42 * (1 / (1 + bedAvgGap * 0.055)) * cast * shadowScale;
          if (bLen >= 0.04) {
            stampShape(
              bcx,
              bcy,
              bMinor,
              bMinor,
              bAlpha,
              bDx / bLen,
              bDy / bLen,
              bLen * 0.5,
              Math.min(bMinor * 0.55, Math.max(0.08, bLen * 0.36)),
              false,
              maxZ,
              1,
              2,
            );
          }
        }
      }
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
          ? Math.max(0.58, Math.max(w, h) * 0.58)
          : isLarge
            ? Math.max(0.4, Math.max(w, h) * 0.5)
            : isShrub
              ? 0.38
              : 0.28;
        const isAviaryCanopy = item.id === SceneryItem.AviaryMeshCanopy;
        const opacity = isAviaryCanopy ? 0.1 : tree ? 0.52 : isLarge ? 0.42 : isShrub ? 0.38 : 0.3;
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
    this.rideTypeById.clear();
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const rideId = snapshot.rideInfo[o + RideInfo.Id]!;
      const type = snapshot.rideInfo[o + RideInfo.Type] as RideType;
      this.rideTypeById.set(rideId, type);
      const ride = RIDE_CATALOG[type];
      if (!ride) continue;
      if (ride.usesTrack) {
        // Ground coaster & tracked ride entrance/exit huts onto terrain and queue platforms.
        const entX = snapshot.rideInfo[o + RideInfo.EntranceX]!;
        const entY = snapshot.rideInfo[o + RideInfo.EntranceY]!;
        if (entX >= 0 && entY >= 0 && entX < map.width && entY < map.height) {
          const ground = map.heights[entY * map.width + entX]!;
          caster(entX + 0.5, entY + 0.5, ground, 1.55, 0.46, 0.37 * rideShadowScale, true);
        }
        const exX = snapshot.rideInfo[o + RideInfo.ExitX]!;
        const exY = snapshot.rideInfo[o + RideInfo.ExitY]!;
        if (exX >= 0 && exY >= 0 && exX < map.width && exY < map.height) {
          const ground = map.heights[exY * map.width + exX]!;
          caster(exX + 0.5, exY + 0.5, ground, 1.55, 0.46, 0.37 * rideShadowScale, true);
        }
        continue;
      }
      const x = snapshot.rideInfo[o + RideInfo.RideX]!;
      const y = snapshot.rideInfo[o + RideInfo.RideY]!;
      if (type === RideType.Maze) {
        const maze = snapshot.mazeLayouts?.find((m) => m.rideId === rideId);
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
      const dir = (snapshot.rideInfo[o + RideInfo.Dir]! & 3) as Camera['rotation'];
      const cells = rideFootprintTiles(ride, x, y, dir, snapshot.rideInfo[o + RideInfo.MazeSize]!);
      if (cells.length === 0) continue;
      let minCx = Infinity;
      let maxCx = -Infinity;
      let minCy = Infinity;
      let maxCy = -Infinity;
      let sumX = 0;
      let sumY = 0;
      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c]!;
        sumX += cell[0];
        sumY += cell[1];
        if (cell[0] < minCx) minCx = cell[0];
        if (cell[0] > maxCx) maxCx = cell[0];
        if (cell[1] < minCy) minCy = cell[1];
        if (cell[1] > maxCy) maxCy = cell[1];
      }
      const cx = 0.5 + sumX / cells.length;
      const cy = 0.5 + sumY / cells.length;
      const base = snapshot.rideInfo[o + RideInfo.BaseLevel]!;
      if (isLevelAboveCutAway(base, cutHeight)) continue;
      const isShop =
        ride.category === 'shop' || ride.category === 'stall' || ride.category === 'facility';
      if (isShop) {
        caster(cx, cy, base, 1.6, 0.5, 0.36 * rideShadowScale, true);
        continue;
      }

      // Tall & large flat rides: footprint-matched contact AO + realistic directional cast shadow
      // proportional to actual structure height (Carousel, Ferris Wheel, Drop Towers, Swinging Ships).
      const spanX = maxCx - minCx + 1;
      const spanY = maxCy - minCy + 1;
      const [rx, ry] = rotatePoint(cx, cy, map.width, map.height, rotation);
      if (
        Math.abs(((rx - ry) * TILE_W) / 2 - camera.x) > halfWidth + 280 ||
        Math.abs(((rx + ry) * TILE_H) / 2 - base * Z_PIXELS - camera.y) > halfHeight + 280
      )
        continue;

      const towerHeight = snapshot.rideInfo[o + RideInfo.TowerHeight] ?? 0;
      const rideRise =
        towerHeight > 0
          ? Math.max(6, towerHeight)
          : (TALL_FLAT_RIDE_HEIGHTS[type] ?? Math.min(4.2, 1.6 + Math.sqrt(cells.length) * 0.65));
      const isTower =
        type === RideType.LaunchedFreefall ||
        type === RideType.RotoDrop ||
        type === RideType.ObservationTower;
      const isElongated = Math.max(spanX, spanY) >= Math.min(spanX, spanY) * 2;
      const radius = Math.max(0.62, Math.sqrt(cells.length) * 0.54);

      if (isElongated) {
        // Ferris Wheel (1x4), Swinging Ship (1x5), Magic Carpet (1x4): tight capsule contact AO along base
        const longX = spanX > spanY;
        const halfSpan = (Math.max(spanX, spanY) - 1) * 0.5;
        const [fax, fay] = rotateOffset(longX ? 1 : 0, longX ? 0 : 1, rotation);
        stampShape(rx, ry, 0.54, 0.46, 0.44 * contact * rideShadowScale, fax, fay, halfSpan, 0);
        if (cast > 0.03) {
          // Tall directional cast shadow leaning smoothly away from the upper-left sun
          const castReach = Math.min(3.9, rideRise * ELEVATED_THROW_PER_LEVEL * 0.64);
          const halfCast = castReach * 0.5;
          const widthSpread = (0.72 + Math.min(0.55, rideRise * 0.06)) * softness;
          stampShape(
            rx + SHADOW_X * halfCast,
            ry + SHADOW_Y * halfCast,
            widthSpread,
            Math.max(0.68, halfSpan * 0.72 + 0.38) * softness,
            0.4 * cast * rideShadowScale,
            SHADOW_X,
            SHADOW_Y,
            Math.max(0.28, halfCast * 0.8),
            0,
            false,
            base + rideRise,
          );
        }
      } else if (isTower) {
        // Drop Towers & Observation Tower: solid plaza base pad + long soft shaft shadow ribbon
        stampShape(rx, ry, radius * 0.88, radius * 0.7, 0.44 * contact * rideShadowScale);
        if (cast > 0.03) {
          const shaftReach = Math.min(
            MAX_ELEVATED_THROW,
            rideRise * ELEVATED_THROW_PER_LEVEL * 0.82,
          );
          const shaftMid = shaftReach * 0.5;
          stampShape(
            rx + SHADOW_X * shaftMid,
            ry + SHADOW_Y * shaftMid,
            0.54 * softness,
            0.56 * softness,
            0.35 * cast * rideShadowScale,
            SHADOW_X,
            SHADOW_Y,
            Math.max(0.42, shaftReach * 0.45),
            0,
            false,
            base + rideRise,
          );
        }
      } else {
        // Carousel, Twist, Circus, Haunted House, Enterprise, etc.: crisp contact AO + warm-sun cast
        stampShape(rx, ry, radius * 0.9, radius * 0.72, 0.46 * contact * rideShadowScale);
        if (cast > 0.03) {
          const castDist = Math.min(3.1, rideRise * ELEVATED_THROW_PER_LEVEL * 0.78);
          const castMajor = (radius * 0.94 + castDist * 0.36) * softness;
          const castMinor = (radius * 0.84 + castDist * 0.15) * softness;
          stampShape(
            rx + SHADOW_X * castDist * 0.82,
            ry + SHADOW_Y * castDist * 0.82,
            castMajor,
            castMinor,
            0.41 * cast * rideShadowScale,
            SHADOW_X,
            SHADOW_Y,
            0,
            0,
            false,
            base + rideRise,
          );
        }
      }
    }

    // Continuous directional cast shadows beneath coaster & tracked ride spline tracks & stations
    const tracks = snapshot.tracks;
    const halfTile = TILE_UNITS / 2;
    if (rideShadowScale > 0 && tracks.count > 0) {
      for (let i = 0, o = 0; i < tracks.count; i++, o += SNAPSHOT_STRIDE) {
        const word = tracks.data[o + 3]!;
        const rideId = word >>> 16;
        const rideType = this.rideTypeById.get(rideId);
        if (rideType === undefined) continue;
        const pieceType = trackPieceType(word);
        const piece = PIECES_BY_ID[pieceType];
        if (!piece || piece.sampleCount < 2) continue;
        const dir = trackDirection(word);
        const ox = Math.floor(tracks.data[o]! / TILE_UNITS);
        const oy = Math.floor(tracks.data[o + 1]! / TILE_UNITS);
        const oz = tracks.data[o + 2]!;
        const art = trackArtByRide.get(rideType);
        const railRise = art?.railRise ?? 0;
        const isStation = (piece.flags & PieceFlag.Station) !== 0;
        const isWood = isWoodTrackCoaster(rideType);
        const start = piece.sampleStart;
        const count = piece.sampleCount;

        if (isStation) {
          // Coaster station platform + canopy: grounded contact AO + rich directional canopy cast shadow
          const midK = start + (count >> 1);
          const [mpx, mpy] = rotateLocalSample(
            SAMPLES.x[midK]! - halfTile,
            SAMPLES.y[midK]! - halfTile,
            dir,
          );
          const wx = ox + (halfTile + mpx) / TILE_UNITS;
          const wy = oy + (halfTile + mpy) / TILE_UNITS;
          const wz = (oz + SAMPLES.z[midK]!) / Z_STEP;
          if (!isLevelAboveCutAway(wz, cutHeight)) {
            const ix = Math.floor(wx);
            const iy = Math.floor(wy);
            if (ix >= 0 && iy >= 0 && ix < map.width && iy < map.height) {
              const ground = map.heights[iy * map.width + ix]!;
              if (wz >= ground - 0.15) {
                const [srx, sry] = rotatePoint(wx, wy, map.width, map.height, rotation);
                const [ax, ay] = rotateOffset(
                  (dir & 1) === 0 ? 1 : 0,
                  (dir & 1) === 0 ? 0 : 1,
                  rotation,
                );
                const gap = Math.max(0, wz - ground);
                if (gap < 0.75) {
                  stampShape(
                    srx,
                    sry,
                    0.56,
                    0.52,
                    0.38 * contact * rideShadowScale,
                    ax,
                    ay,
                    0.46,
                    0.12,
                  );
                }
                // Station roof & canopy cast shadow
                const [p0x, p0y] = rotateLocalSample(
                  SAMPLES.x[start]! - halfTile,
                  SAMPLES.y[start]! - halfTile,
                  dir,
                );
                const [p1x, p1y] = rotateLocalSample(
                  SAMPLES.x[start + count - 1]! - halfTile,
                  SAMPLES.y[start + count - 1]! - halfTile,
                  dir,
                );
                emitElevatedRibbon(
                  ox + (halfTile + p0x) / TILE_UNITS,
                  oy + (halfTile + p0y) / TILE_UNITS,
                  (oz + SAMPLES.z[start]!) / Z_STEP,
                  ox + (halfTile + p1x) / TILE_UNITS,
                  oy + (halfTile + p1y) / TILE_UNITS,
                  (oz + SAMPLES.z[start + count - 1]!) / Z_STEP,
                  0.54,
                  0.41,
                  rideShadowScale,
                  true,
                  1.75,
                );
              }
            }
          }
          continue;
        }

        // Regular coaster / tracked ride spline: walk piece centerline in smooth continuous chords
        const isCurved =
          piece.headingDelta !== 0 ||
          piece.eighthTurn !== 0 ||
          (piece.flags & PieceFlag.Looping) !== 0;
        const stride = isCurved
          ? count > 8
            ? 3
            : 2
          : count > 10
            ? 4
            : Math.max(2, Math.floor((count - 1) / 2));
        const trackHalfW = isWood ? 0.35 : 0.28;
        const trackOpacity = isWood ? 0.4 : 0.35;
        for (let k = 0; k < count - 1;) {
          const kNext = Math.min(count - 1, k + stride);
          const a = start + k;
          const b = start + kNext;
          const [px0, py0] = rotateLocalSample(
            SAMPLES.x[a]! - halfTile,
            SAMPLES.y[a]! - halfTile,
            dir,
          );
          const [px1, py1] = rotateLocalSample(
            SAMPLES.x[b]! - halfTile,
            SAMPLES.y[b]! - halfTile,
            dir,
          );
          emitElevatedRibbon(
            ox + (halfTile + px0) / TILE_UNITS,
            oy + (halfTile + py0) / TILE_UNITS,
            (oz + SAMPLES.z[a]! + railRise) / Z_STEP,
            ox + (halfTile + px1) / TILE_UNITS,
            oy + (halfTile + py1) / TILE_UNITS,
            (oz + SAMPLES.z[b]! + railRise) / Z_STEP,
            trackHalfW,
            trackOpacity,
            rideShadowScale,
            true,
            0.26,
          );
          k = kNext;
        }
      }
    }

    // Grounded contact AO pads at coaster support column footings
    const supportShadowScale =
      visibility?.seeThroughRides || visibility?.seeThroughPathsAndSupports ? SEE_THROUGH_ALPHA : 1;
    for (let i = 0; i < coaster.length; i++) {
      const item = coaster.items[i]!;
      if (item.xray) continue;
      if (item.part === 'support' && item.key.includes('-base/')) {
        const x = item.x / TILE_UNITS;
        const y = item.y / TILE_UNITS;
        caster(x, y, item.z / Z_STEP, 0.35, 0.31, 0.27 * supportShadowScale, true);
      }
    }

    // Grounded contact & cohesive cast shadows beneath elevated footpath bridges, stairs, shelters & props.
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
      const waterLevel = map.waterLevel?.[tile] ?? 0;
      const isOverWater = waterLevel > ground;
      const sloped = (flags & PathFlag.Sloped) !== 0;
      const propScale = base > ground ? elevatedPathShadowScale : 1;
      if (base > ground) {
        // Cohesive elevated bridge deck shadow ribbon aligned to the bridge's connected run
        const connX = (flags & 0b0101) !== 0;
        const connY = (flags & 0b1010) !== 0;
        const slopeDir = (flags >> 4) & 3;
        const zA = sloped && (slopeDir === 0 || slopeDir === 1) ? base : sloped ? base + 1 : base;
        const zB = sloped && (slopeDir === 0 || slopeDir === 1) ? base + 1 : base;
        if (connX && !connY) {
          emitElevatedRibbon(
            px,
            py + 0.5,
            sloped ? (slopeDir === 0 ? base : base + 1) : base,
            px + 1,
            py + 0.5,
            sloped ? (slopeDir === 0 ? base + 1 : base) : base,
            0.47,
            0.37,
            elevatedPathShadowScale,
            true,
            0.34,
          );
        } else if (connY && !connX) {
          emitElevatedRibbon(
            px + 0.5,
            py,
            sloped ? (slopeDir === 1 ? base : base + 1) : base,
            px + 0.5,
            py + 1,
            sloped ? (slopeDir === 1 ? base + 1 : base) : base,
            0.47,
            0.37,
            elevatedPathShadowScale,
            true,
            0.34,
          );
        } else {
          // Bridge intersection or single elevated platform tile: emit continuous deck shadow pad
          emitElevatedRibbon(
            px + 0.1,
            py + 0.5,
            zA,
            px + 0.9,
            py + 0.5,
            zB,
            0.48,
            0.37,
            elevatedPathShadowScale,
            true,
            0.34,
          );
        }
        // Grounded pier footing contact AO on dry terrain beneath elevated bridge piers
        if (!isOverWater) {
          caster(px + 0.5, py + 0.5, ground, 0.16, 0.36, 0.27 * elevatedPathShadowScale, true);
        }
      } else if (sloped) {
        // Ground-level staircase / ramp gets subtle grounded contact shading along its flanking cheek walls.
        caster(px + 0.5, py + 0.5, base, 0.55, 0.44, 0.22, true);
      }
      if (flags & PathFlag.Shelter) {
        caster(px + 0.5, py + 0.5, base, 1.35, 0.44, 0.32 * propScale, true);
      }
      if (
        zoom >= 0.7 &&
        ((flags & (PathFlag.Bench | PathFlag.Bin | PathFlag.Lamp)) !== 0 ||
          (data & PATH_PAYLOAD_ADDITIONS) !== 0)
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
          else if (data & PATH_DONATION_BOX)
            caster(ax, ay, az, 0.4, 0.12, 0.27 * propScale, true, true);
          else if (data & PATH_INFO_SIGN)
            caster(ax, ay, az, 0.45, 0.16, 0.27 * propScale, true, true);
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
    // 0..19 terrestrial, 20..27 marine aquarium species, 28..33 aviary birds.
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
