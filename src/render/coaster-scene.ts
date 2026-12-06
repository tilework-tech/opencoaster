import { hireBoatVariant } from '../sim/rides/boat-hire';
import { GOLF_ACTION_BALL } from '../sim/vehicles/golf-putting';
import { RideType } from '../sim/rides/ride-types';
import { rideColourRgb } from '../sim/rides/ride-colours';
import { PieceId } from '../sim/track/catalog';
import { LIFT_RISE_LEVELS } from '../sim/track/pieces/water-transport';
import { trackDirection, trackPieceType } from '../worker/track-metadata';
import { TILE_UNITS, TRACK_Z_STEP, Z_STEP } from '../sim/core/constants';
import { terraceLiftPartSpriteKey } from './world-art';
import { decodeCarPose } from '../worker/car-poses';
import type { CarPose } from '../worker/car-poses';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE, TRACK_LINK_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import {
  rideCarKey,
  rideTrackCells,
  SUSPENDED_CABINS,
  suspendedRiderKey,
  suspendedSeatOffset,
  supportOffset,
  supportStack,
} from './coaster-art';
import { trackArtByRide } from './ride-modules';
import type { TrackRideArt } from './ride-modules/types';
import { undergroundTiles } from '../sim/track/clearance';
import type { TrenchTile } from '../sim/track/trench';
import type { MapData } from './renderer';
import type { TrackHeatmap } from './track-heatmap';

const NO_TRENCHES: ReadonlyMap<number, TrenchTile> = new Map();
import type { Rotation } from './projection';
import { rotateDirection, viewDepth } from './projection';

/** What a coaster sprite shows: a piece's rails, a support under it, a car, or a seated rider. */
export type CoasterPart = 'track' | 'support' | 'car' | 'rider';

/** One sprite to draw: the atlas key with its anchor at world (x, y, z), sorted by `depth`. */
export interface CoasterDrawItem {
  key: string;
  rideId: number;
  part: CoasterPart;
  /** Stable id of the track piece a rail or support sprite belongs to; -1 for cars and riders. */
  pieceId: number;
  x: number;
  y: number;
  z: number;
  depth: number;
  /** Drawn translucent over the terrain, to show track hidden below ground. */
  xray: boolean;
}

/** Painter depth of a world point, in the renderer's convention: far tiles first. */
function tileDepth(x: number, y: number, map: MapData, rotation: Rotation): number {
  return 2 * viewDepth(x / TILE_UNITS, y / TILE_UNITS, rotation, map);
}

function submergedAt(map: MapData, x: number, y: number, z: number): boolean {
  const tile = y * map.width + x;
  const water = map.waterLevel?.[tile] ?? 0;
  return water > map.heights[tile] && z < water * Z_STEP;
}

const TRACK_OFFSET = 1;
const SUPPORT_OFFSET = 0.5;
const CAR_OFFSET = 1.5;
const RIDER_OFFSET = 0.1;
/** Riders shown per car; cars carry at most this many seated figures. */
export const MAX_SEATED_RIDERS = 4;
/** Distance between seated riders along the car, in world units. */
const SEAT_SPACING = TILE_UNITS * 0.1;
/** Seat cushion height above the car's anchor, in world z units. */
const SEAT_HEIGHT = Z_STEP * 0.12;

/** Builds the draw list of every coaster's track, supports and cars for one snapshot. */
export class CoasterScene {
  readonly items: CoasterDrawItem[] = [];
  private count = 0;
  private readonly rideArt = new Map<number, TrackRideArt>();
  private readonly variants = new Map<number, number>();
  private readonly liftHeights = new Map<number, number>();
  private readonly trackColours = new Map<number, number>();
  private readonly vehicleColours = new Map<number, number>();
  private trackHeatmap: TrackHeatmap | null = null;

  get length(): number {
    return this.count;
  }

  private push(
    key: string,
    rideId: number,
    part: CoasterPart,
    pieceId: number,
    x: number,
    y: number,
    z: number,
    depth: number,
    xray = false,
  ): void {
    let item = this.items[this.count];
    if (!item) {
      item = { key, rideId, part, pieceId, x, y, z, depth, xray };
      this.items.push(item);
    } else {
      item.key = key;
      item.rideId = rideId;
      item.part = part;
      item.pieceId = pieceId;
      item.x = x;
      item.y = y;
      item.z = z;
      item.depth = depth;
      item.xray = xray;
    }
    this.count++;
  }

  /** Whether this scene draws the trains of the ride, so procedural train markers are skipped. */
  drawsRide(rideId: number): boolean {
    return this.rideArt.has(rideId);
  }

  /** Palette RGB for the item's ride. Separately drawn riders keep their own colours. */
  colourOf({ rideId, part, pieceId }: CoasterDrawItem): number {
    if (part === 'rider') return 0;
    if (
      part === 'track' &&
      this.trackHeatmap &&
      this.trackHeatmap.rideId === rideId &&
      pieceId >= 0
    ) {
      const color = this.trackHeatmap.pieceColors.get(pieceId);
      if (color !== undefined) return color;
    }
    return (part === 'car' ? this.vehicleColours : this.trackColours).get(rideId) ?? 0;
  }

  /**
   * Builds the draw list. In the underground view, track buried below the ground gets x-ray
   * copies, except in trench tiles, where the cut leaves it in plain view.
   */
  build(
    snapshot: Snapshot,
    map: MapData,
    rotation: Rotation,
    undergroundView = false,
    trenches: ReadonlyMap<number, TrenchTile> = NO_TRENCHES,
    trackHeatmap: TrackHeatmap | null = null,
  ): void {
    this.count = 0;
    this.trackHeatmap = trackHeatmap;
    this.rideArt.clear();
    this.variants.clear();
    this.liftHeights.clear();
    this.trackColours.clear();
    this.vehicleColours.clear();
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const type = snapshot.rideInfo[o + RideInfo.Type];
      const id = snapshot.rideInfo[o + RideInfo.Id];
      const art = trackArtByRide.get(type);
      if (art) {
        this.rideArt.set(id, art);
        if (type === RideType.TerraceLift) {
          this.liftHeights.set(id, snapshot.rideInfo[o + RideInfo.TowerHeight] || LIFT_RISE_LEVELS);
        }
        const trackColour = rideColourRgb(snapshot.rideInfo[o + RideInfo.TrackColour]);
        const vehicleColour = rideColourRgb(snapshot.rideInfo[o + RideInfo.VehicleColour]);
        if (trackColour) this.trackColours.set(id, trackColour);
        if (vehicleColour && !art.riderOnFoot) this.vehicleColours.set(id, vehicleColour);
        if (art.variants && type === RideType.HarborBoatHire)
          this.variants.set(id, hireBoatVariant(snapshot.rideInfo[o + RideInfo.Mode]));
      }
    }
    if (this.rideArt.size === 0) return;
    this.addTrack(snapshot, map, rotation, undergroundView, trenches);
    this.addCars(snapshot, map, rotation);
  }

  private addTrack(
    snapshot: Snapshot,
    map: MapData,
    rotation: Rotation,
    undergroundView: boolean,
    trenches: ReadonlyMap<number, TrenchTile>,
  ): void {
    const tracks = snapshot.tracks;
    for (let i = 0, o = 0; i < tracks.count; i++, o += SNAPSHOT_STRIDE) {
      const word = tracks.data[o + 3];
      const rideId = word >>> 16;
      const art = this.rideArt.get(rideId);
      if (!art) continue;
      const pieceId = snapshot.trackLinks[i * TRACK_LINK_STRIDE];
      const pieceType = trackPieceType(word);
      const dir = trackDirection(word);
      const mode = (word >> 10) & 7;
      const originX = Math.floor(tracks.data[o] / TILE_UNITS);
      const originY = Math.floor(tracks.data[o + 1] / TILE_UNITS);
      const z = tracks.data[o + 2];
      const cells = rideTrackCells(art, pieceType, dir, rotation, mode, snapshot.tick);
      const hidden = undergroundView
        ? undergroundTiles(map, pieceType, originX, originY, z / TRACK_Z_STEP, dir)
        : null;
      for (let c = 0; c < cells.length; c++) {
        const tileX = originX + cells[c].dx;
        const tileY = originY + cells[c].dy;
        if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) continue;
        const x = tileX * TILE_UNITS + TILE_UNITS / 2;
        const y = tileY * TILE_UNITS + TILE_UNITS / 2;
        const depth = tileDepth(x, y, map, rotation);
        const underwater = art.submerged && submergedAt(map, tileX, tileY, z);
        this.push(
          cells[c].key,
          rideId,
          'track',
          pieceId,
          x,
          y,
          z,
          depth + TRACK_OFFSET,
          underwater,
        );
        if (art.ride === RideType.TerraceLift && pieceType === PieceId.liftPlatform && c === 0) {
          const rise = this.liftHeights.get(rideId) ?? LIFT_RISE_LEVELS;
          const shaftKey = terraceLiftPartSpriteKey('shaft', dir, rotation);
          for (let level = 0; level < rise; level++) {
            this.push(
              shaftKey,
              rideId,
              'track',
              pieceId,
              x,
              y,
              z + level * Z_STEP,
              depth + TRACK_OFFSET,
              false,
            );
          }
          this.push(
            terraceLiftPartSpriteKey('top', dir, rotation),
            rideId,
            'track',
            pieceId,
            x,
            y,
            z + rise * Z_STEP,
            depth + TRACK_OFFSET,
            false,
          );
        }
        if (
          hidden &&
          hidden.includes(tileY * map.width + tileX) &&
          !trenches.has(tileY * map.width + tileX)
        )
          this.push(cells[c].key, rideId, 'track', pieceId, x, y, z, depth + TRACK_OFFSET, true);
        if (art.support)
          this.addSupports(
            pieceType,
            c,
            art.support,
            rideId,
            pieceId,
            dir,
            rotation,
            map,
            tileX,
            tileY,
            z,
            depth,
            art.railRise,
          );
      }
    }
  }

  private addSupports(
    pieceType: number,
    cell: number,
    prefix: string,
    rideId: number,
    pieceId: number,
    dir: number,
    rotation: Rotation,
    map: MapData,
    tileX: number,
    tileY: number,
    z: number,
    depth: number,
    railRise?: number,
  ): void {
    const ground = map.heights[tileY * map.width + tileX];
    const stack = supportStack(pieceType, cell, ground, z / Z_STEP, railRise);
    const view = rotateDirection(dir, rotation);
    const [offsetX, offsetY] = supportOffset(pieceType, cell, dir, railRise);
    const x = tileX * TILE_UNITS + TILE_UNITS / 2 + offsetX;
    const y = tileY * TILE_UNITS + TILE_UNITS / 2 + offsetY;
    for (let level = 0; level < stack.full; level++)
      this.push(
        `${prefix}-column/view-${view}`,
        rideId,
        'support',
        pieceId,
        x,
        y,
        (ground + level) * Z_STEP,
        depth + SUPPORT_OFFSET,
      );
    if (stack.quarters > 0)
      this.push(
        `${prefix}-cap${stack.quarters}/view-${view}`,
        rideId,
        'support',
        pieceId,
        x,
        y,
        (ground + stack.full) * Z_STEP,
        depth + SUPPORT_OFFSET,
      );
    if (stack.full + stack.quarters > 0)
      this.push(
        `${prefix}-base/view-${view}`,
        rideId,
        'support',
        pieceId,
        x,
        y,
        ground * Z_STEP,
        depth + SUPPORT_OFFSET,
      );
  }

  private addCars(snapshot: Snapshot, map: MapData, rotation: Rotation): void {
    const cars = snapshot.cars;
    for (let i = 0, o = 0; i < cars.count; i++, o += SNAPSHOT_STRIDE) {
      const pose = decodeCarPose(cars.data[o + 3]);
      const art = this.rideArt.get(pose.rideId);
      if (!art || (art.riderOnFoot && !pose.passengers)) continue;
      const x = cars.data[o];
      const y = cars.data[o + 1];
      if (art.riderOnFoot && pose.action === GOLF_ACTION_BALL) {
        this.push(
          `vehicles/${art.family}/ball`,
          pose.rideId,
          'car',
          -1,
          x,
          y,
          cars.data[o + 2],
          tileDepth(x, y, map, rotation) + CAR_OFFSET + 0.08,
        );
        continue;
      }
      const variant = art.riderOnFoot
        ? (pose.action ?? 0)
        : (this.variants.get(pose.rideId) ?? pose.variant ?? 0);
      this.push(
        rideCarKey(
          art,
          pose.heading,
          pose.pitch,
          pose.bank,
          rotation,
          pose.passengers,
          variant,
          pose.trailing,
        ),

        pose.rideId,
        'car',
        -1,
        x,
        y,
        cars.data[o + 2],
        tileDepth(x, y, map, rotation) + CAR_OFFSET,
        art.submerged && submergedAt(map, x >> 8, y >> 8, cars.data[o + 2]),
      );
      if (art.seatedRiders) this.addRiders(art, pose, x, y, cars.data[o + 2], i, map, rotation);
    }
  }

  /** Seats the car's passengers as small figures along its heading; boats and chairs bake theirs in. */
  private addRiders(
    art: TrackRideArt,
    pose: CarPose,
    x: number,
    y: number,
    z: number,
    car: number,
    map: MapData,
    rotation: Rotation,
  ): void {
    const cabin = SUSPENDED_CABINS.get(art.family);
    const riders = Math.min(pose.passengers ?? 0, cabin ? cabin.rows * 2 : MAX_SEATED_RIDERS);
    if (!riders) return;
    const depth = tileDepth(x, y, map, rotation) + CAR_OFFSET + RIDER_OFFSET;
    if (cabin) {
      const view = rotateDirection(pose.heading >>> 1, rotation) * 2 + (pose.heading & 1);
      const sprite = suspendedRiderKey(view, pose.pitch, pose.bank, Boolean(cabin.swinging));
      for (let seat = 0; seat < riders; seat++) {
        const [dx, dy, dz] = suspendedSeatOffset(cabin, pose, seat);
        this.push(sprite, pose.rideId, 'rider', -1, x + dx, y + dy, z + dz, depth);
      }
      return;
    }
    const angle = (pose.heading * Math.PI) / 4;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const facing = rotateDirection((pose.heading + 1) >> 1, rotation);
    const seatHeight = art.family === 'spiral-creek-dinghies' ? TILE_UNITS * 0.04 : SEAT_HEIGHT;
    for (let k = 0; k < riders; k++) {
      const along = (k - (riders - 1) / 2) * SEAT_SPACING;
      const riderX = x + dx * along;
      const riderY = y + dy * along;
      this.push(
        `people/rider-seated#${((car + k) & 7) * 4 + facing}`,
        pose.rideId,
        'rider',
        -1,
        riderX,
        riderY,
        z + seatHeight,
        depth,
      );
    }
  }
}
