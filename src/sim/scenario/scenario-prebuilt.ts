import { TRACK_STEPS_PER_LEVEL, Z_STEP } from '../core/constants';
import type { World } from '../core/world';
import { applyMapCommand } from '../map/map-commands';
import { occupancyConflict, worldOccupancies } from '../map/occupancy';
import type { OccupancyVolume } from '../map/occupancy';
import { PathAddition, placePath, setPathAddition } from '../map/paths';
import { placeScenery, SCENERY_BY_ID, sceneryFootprint } from '../map/scenery';
import type { SceneryItem } from '../map/scenery';
import { PATH_STYLES } from '../map/styles';
import type { PathStyle } from '../map/styles';
import { ElementType, MAX_ELEMENT_BASE, OWNED } from '../map/tile-map';
import { coasterSystem } from '../rides/coaster-system';
import { rideQueueSystem } from '../rides/queue-system';
import { applyRideCommand, refreshRideQueueConnections } from '../rides/ride-commands';
import { createRide, isShopCategory } from '../rides/ride-operations';
import { rideSystem } from '../rides/ride-system';
import { RIDE_CATALOG, RideType } from '../rides/ride-types';
import { pieceByName } from '../track/catalog';
import { circuitStatus, getConstructionCursor } from '../track/construction';
import { applyTrackCommand } from '../track/track-commands';
import { trackSystem } from '../track/track-system';
import { PieceMode } from '../track/track-types';
import { vehicleSystem } from '../vehicles/vehicle-system';
import { ParkGrid, rideFrontage } from './park-grid';
import type {
  EntranceSide,
  PathAdditionName,
  PrebuiltPath,
  PrebuiltRide,
  PrebuiltSceneryItem,
  PrebuiltTrackRide,
} from './scenario';

/** Ride names accepted in scenario files. */
export const PREBUILT_TYPES: Record<string, RideType> = {
  merryGoRound: RideType.MerryGoRound,
  swingingShip: RideType.SwingingShip,
  ferrisWheel: RideType.FerrisWheel,
  twist: RideType.Twist,
  spiralSlide: RideType.SpiralSlide,
  hauntedHouse: RideType.HauntedHouse,
  observationTower: RideType.ObservationTower,
  topSpin: RideType.TopSpin,
  enterprise: RideType.Enterprise,
  dodgems: RideType.Dodgems,
  flyingSaucers: RideType.FlyingSaucers,
  crookedHouse: RideType.CrookedHouse,
  foodStall: RideType.FoodStall,
  drinkStall: RideType.DrinkStall,
  informationKiosk: RideType.InformationKiosk,
  toilets: RideType.Toilets,
  burgerStall: RideType.BurgerStall,
  chipsStall: RideType.ChipsStall,
  iceCreamStall: RideType.IceCreamStall,
  candyflossStall: RideType.CandyflossStall,
  balloonStall: RideType.BalloonStall,
  pizzaStall: RideType.PizzaStall,
  popcornStall: RideType.PopcornStall,
  hatStall: RideType.HatStall,
  souvenirStall: RideType.SouvenirStall,
  hotDogStall: RideType.HotDogStall,
  coffeeStall: RideType.CoffeeStall,
  lemonadeStall: RideType.LemonadeStall,
  sunglassesStall: RideType.SunglassesStall,
  firstAid: RideType.FirstAid,
  cashMachine: RideType.CashMachine,
};

const PATH_ADDITIONS: Record<PathAdditionName, PathAddition> = {
  bin: PathAddition.Bin,
  bench: PathAddition.Bench,
  lamp: PathAddition.Lamp,
};

export const PATH_STYLE_BY_KEY: Record<string, PathStyle> = Object.fromEntries(
  PATH_STYLES.map((s, index) => [s.key, index as PathStyle]),
);

const PIECE_MODES: Record<string, PieceMode> = {
  normal: PieceMode.Normal,
  lift: PieceMode.ChainLift,
  waterLift: PieceMode.WaterLift,
  cable: PieceMode.CableLift,
  launch: PieceMode.Launch,
  brakes: PieceMode.Brake,
  block: PieceMode.BlockBrake,
};

function clearSceneryAt(world: World, x: number, y: number): void {
  const map = world.map;
  if (!map.inBounds(x, y)) return;
  const i = map.index(x, y);
  for (let e = map.firstElement(i); e >= 0;) {
    const next = map.nextElement(e);
    if (map.elType[e] === ElementType.SmallScenery || map.elType[e] === ElementType.LargeScenery) {
      map.removeElement(i, e);
    }
    e = next;
  }
}

function lineTiles(
  from: readonly [number, number],
  to: readonly [number, number],
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const dx = Math.sign(to[0] - from[0]);
  const dy = Math.sign(to[1] - from[1]);
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  for (let k = 0; k <= steps; k++) {
    out.push([from[0] + dx * k, from[1] + dy * k]);
  }
  return out;
}

/**
 * Lays styled prebuilt footpath runs and optional benches/lamps/bins. Runs before standing and
 * tracked rides so queues and exits connect cleanly to the midway network.
 */
export function placePrebuiltPaths(world: World, paths: readonly PrebuiltPath[]): void {
  for (const spec of paths) {
    const style = spec.style !== undefined ? PATH_STYLE_BY_KEY[spec.style] : undefined;
    const tiles = lineTiles(spec.from, spec.to);
    for (const [x, y] of tiles) {
      clearSceneryAt(world, x, y);
      placePath(world.map, style !== undefined ? { x, y, style } : { x, y });
    }
    if (spec.additions && spec.additions.length > 0) {
      const every = spec.additionEvery ?? 2;
      tiles.forEach(([x, y], idx) => {
        if (idx % every !== 0) return;
        const kind = spec.additions![Math.floor(idx / every) % spec.additions!.length]!;
        setPathAddition(world.map, x, y, PATH_ADDITIONS[kind]);
      });
    }
  }
}

/**
 * Builds the scenario's standing rides along the spine path inward from the gate, each with a
 * queue, entrance, exit and open status. Construction is free: the caller restores cash and the
 * monthly ledger afterwards.
 */
export function placePrebuilt(
  world: World,
  side: EntranceSide,
  rides: readonly PrebuiltRide[],
): void {
  const gx = world.park.entranceX;
  if (gx < 0 || rides.length === 0) return;
  const grid = new ParkGrid(gx, world.park.entranceY, side);
  const lastRow = Math.max(...rides.map((r) => r.row));
  for (let row = 1; row <= lastRow; row++) {
    const [x, y] = grid.tile(row, 0);
    clearSceneryAt(world, x, y);
    applyMapCommand(world, { type: 'placePath', x, y });
  }
  for (const spec of rides) {
    const rideType = PREBUILT_TYPES[spec.type];
    const frontage = rideFrontage(grid, spec.row, spec.lateral, RIDE_CATALOG[rideType].footprint);
    const serviceRide = isShopCategory(RIDE_CATALOG[rideType].category);
    for (const [x, y] of frontage.queue) {
      clearSceneryAt(world, x, y);
      applyMapCommand(world, { type: 'placePath', x, y, queue: !serviceRide });
    }
    if (!serviceRide) {
      for (const [x, y] of frontage.exitPath) {
        clearSceneryAt(world, x, y);
        applyMapCommand(world, { type: 'placePath', x, y });
      }
    }
    const rideId = createRide(world, rideType, frontage.ride[0], frontage.ride[1], frontage.dir);
    if (rideId < 0) continue;
    applyRideCommand(world, {
      type: 'placeRideEntrance',
      rideId,
      x: frontage.entrance[0],
      y: frontage.entrance[1],
    });
    if (!serviceRide)
      applyRideCommand(world, {
        type: 'placeRideExit',
        rideId,
        x: frontage.exit[0],
        y: frontage.exit[1],
      });
    applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' });
  }
}

const TEST_SYSTEMS = [trackSystem, rideSystem, rideQueueSystem, vehicleSystem, coasterSystem];
const MAX_PREBUILT_TEST_TICKS = 15_000;

/** Parses space-separated track piece tokens (`pieceName` or `pieceName:mode`). */
export function parsePrebuiltPieces(spec: string): Array<{ pieceId: number; mode: PieceMode }> {
  const tokens = spec.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) throw new Error('prebuiltTracks pieces must not be empty');
  return tokens.map((token) => {
    const [name, rawMode] = token.split(':');
    const piece = pieceByName(name!);
    if (!piece) throw new Error(`unknown track piece "${name}"`);
    const mode = rawMode === undefined ? PieceMode.Normal : PIECE_MODES[rawMode];
    if (mode === undefined) throw new Error(`unknown track piece mode "${rawMode}"`);
    return { pieceId: piece.id, mode };
  });
}

/**
 * Builds, physics-tests and opens prebuilt tracked rides (coasters, log flumes, boat hires) so
 * they start day one with authentic ratings and trains ready to board, without advancing game time.
 */
export function placePrebuiltTracks(world: World, tracks: readonly PrebuiltTrackRide[]): void {
  if (tracks.length === 0) return;
  const savedTick = world.tick;
  for (const spec of tracks) {
    const rideType = spec.rideType as RideType;
    world.research.unlocked.add(rideType);
    const [sx, sy, sLevel, sDir] = spec.start;
    const pieces = parsePrebuiltPieces(spec.pieces);
    const rideId = createRide(world, rideType, sx, sy, sDir);
    if (rideId < 0) throw new Error(`Failed to create prebuilt track ride type ${rideType}`);

    for (const { pieceId, mode } of pieces) {
      const cursor = getConstructionCursor(world, rideId);
      const x = cursor.hasTrack ? cursor.x : sx;
      const y = cursor.hasTrack ? cursor.y : sy;
      const z = cursor.hasTrack ? cursor.z : sLevel * TRACK_STEPS_PER_LEVEL;
      const dir = cursor.hasTrack ? cursor.dir : sDir;
      clearSceneryAt(world, x, y);
      // Clear adjacent footprint tiles for multi-tile track pieces (e.g. turns, loops)
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const tx = x + dx;
          const ty = y + dy;
          if (!world.map.inBounds(tx, ty)) continue;
          const idx = world.map.index(tx, ty);
          for (let e = world.map.firstElement(idx); e >= 0;) {
            const next = world.map.nextElement(e);
            if (world.map.elType[e] === ElementType.SmallScenery) world.map.removeElement(idx, e);
            e = next;
          }
        }
      }
      applyTrackCommand(world, {
        type: 'placeTrack',
        rideId,
        pieceType: pieceId,
        x,
        y,
        z,
        dir,
        mode,
      });
    }

    if (!circuitStatus(world, rideId).complete) {
      throw new Error(`Prebuilt track ride ${rideType} at (${sx},${sy}) is not a complete circuit`);
    }

    for (const [qx, qy] of spec.queue) {
      clearSceneryAt(world, qx, qy);
      placePath(world.map, { x: qx, y: qy, queue: true });
    }
    for (const [ex, ey] of spec.exitPath ?? []) {
      clearSceneryAt(world, ex, ey);
      placePath(world.map, { x: ex, y: ey });
    }
    clearSceneryAt(world, spec.entrance[0], spec.entrance[1]);
    clearSceneryAt(world, spec.exit[0], spec.exit[1]);
    applyRideCommand(world, {
      type: 'placeRideEntrance',
      rideId,
      x: spec.entrance[0],
      y: spec.entrance[1],
    });
    applyRideCommand(world, {
      type: 'placeRideExit',
      rideId,
      x: spec.exit[0],
      y: spec.exit[1],
    });

    if (spec.trackColour !== undefined && spec.vehicleColour !== undefined) {
      applyRideCommand(world, {
        type: 'setRideColours',
        rideId,
        track: spec.trackColour,
        vehicle: spec.vehicleColour,
      });
    } else if (spec.trackColour !== undefined) {
      applyRideCommand(world, { type: 'setRideColours', rideId, track: spec.trackColour });
    } else if (spec.vehicleColour !== undefined) {
      applyRideCommand(world, { type: 'setRideColours', rideId, vehicle: spec.vehicleColour });
    }

    const slot = world.rides.idToSlot[rideId]!;
    applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'test' });
    for (let t = 0; t < MAX_PREBUILT_TEST_TICKS && world.rides.cols.tested[slot] === 0; t++) {
      world.tick++;
      for (const sys of TEST_SYSTEMS) sys.update(world);
    }
    if (world.rides.cols.tested[slot] === 0) {
      throw new Error(
        `Prebuilt track ride ${rideType} at (${sx},${sy}) failed to finish physics test`,
      );
    }

    refreshRideQueueConnections(world);
    applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' });
    if (spec.priceCents !== undefined) {
      applyRideCommand(world, { type: 'setRidePrice', rideId, priceCents: spec.priceCents });
    }
  }
  world.tick = savedTick;
  world.audioEvents.length = 0;
}

/** Places hand-authored scenery, flower beds, hedges and themed landmarks without overwriting rides/paths. */
export function placePrebuiltScenery(world: World, items: readonly PrebuiltSceneryItem[]): void {
  const map = world.map;
  const occupiedByTile = new Map<number, OccupancyVolume[]>();
  for (const vol of worldOccupancies(world)) {
    if (vol.kind === 'scenery' || vol.kind === 'wall') continue;
    const key = vol.tileY * map.width + vol.tileX;
    const list = occupiedByTile.get(key);
    if (list) list.push(vol);
    else occupiedByTile.set(key, [vol]);
  }

  for (const spec of items) {
    const item = spec.item as SceneryItem;
    const def = SCENERY_BY_ID[item];
    if (!def) continue;
    const rotation = spec.rotation ?? 0;
    const coords: Array<[number, number]> = [];
    if (spec.at) {
      coords.push(spec.at);
    } else if (spec.line) {
      const [x0, y0, x1, y1] = spec.line;
      const all = lineTiles([x0, y0], [x1, y1]);
      const step = spec.step ?? 1;
      for (let i = 0; i < all.length; i += step) coords.push(all[i]!);
    }
    const offsets = sceneryFootprint(def, rotation);
    for (const [x, y] of coords) {
      if (!map.inBounds(x, y)) continue;
      if (spec.allowUnowned) {
        const idx = map.index(x, y);
        const prevOwner = map.ownership[idx]!;
        if ((prevOwner & OWNED) === 0) {
          if (map.waterLevel[idx]! > map.heights[idx]! || map.firstElement(idx) >= 0) continue;
          const base = map.heights[idx]! + (map.slope[idx] !== 0 ? 1 : 0);
          const clear = Math.min(MAX_ELEMENT_BASE, base + Math.max(1, def.height));
          map.addElement(idx, ElementType.SmallScenery, base, clear, rotation, item);
          continue;
        }
      }
      let blocked = false;
      for (const [dx, dy] of offsets) {
        const tx = x + dx;
        const ty = y + dy;
        if (!map.inBounds(tx, ty)) {
          blocked = true;
          break;
        }
        const existing = occupiedByTile.get(ty * map.width + tx);
        if (!existing) continue;
        const idx = map.index(tx, ty);
        const baseLevel = map.heights[idx]! + (map.slope[idx] !== 0 ? 1 : 0);
        const clearLevel = Math.min(MAX_ELEMENT_BASE, baseLevel + Math.max(1, def.height));
        const cand: OccupancyVolume = {
          tileX: tx,
          tileY: ty,
          base: baseLevel * Z_STEP,
          clearance: clearLevel * Z_STEP,
          kind: def.edgeWall ? 'wall' : 'scenery',
          name: def.name,
          edgeMask: def.edgeWall ? 1 << (rotation & 3) : undefined,
          ...(def.passThrough && !def.edgeWall ? { passThrough: true as const } : {}),
        };
        if (existing.some((v) => occupancyConflict(cand, v))) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      placeScenery(map, x, y, item, rotation);
    }
  }
}
