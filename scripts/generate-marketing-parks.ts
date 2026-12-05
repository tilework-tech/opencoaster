import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Simulation } from '../../src/sim/core/simulation';
import type { World } from '../../src/sim/core/world';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL } from '../../src/sim/core/constants';
import { ElementType, OWNED, PathFlag } from '../../src/sim/map/tile-map';
import { relaxTerrain, paintLand, setWaterLevel } from '../../src/sim/map/land';
import { LandMaterial, PathRailing, PathStyle, TerrainEdgeStyle } from '../../src/sim/map/styles';
import { PathAddition, placePath, removePath, setPathAddition } from '../../src/sim/map/paths';
import { placeScenery, SCENERY_CATALOG, SceneryItem } from '../../src/sim/map/scenery';
import { RIDE_CATALOG, RideType } from '../../src/sim/rides/ride-types';
import { RideMode } from '../../src/sim/rides/ride-modes';
import { RideState } from '../../src/sim/rides/ride-store';
import { applyRideCommand, refreshRideQueueConnections } from '../../src/sim/rides/ride-commands';
import { createRide, isShopCategory } from '../../src/sim/rides/ride-operations';
import { applyTrackCommand } from '../../src/sim/track/track-commands';
import { circuitStatus, getConstructionCursor } from '../../src/sim/track/construction';
import { pieceByName } from '../../src/sim/track/catalog';
import { PieceMode } from '../../src/sim/track/track-types';
import { BUILTIN_DESIGNS } from '../../src/designs/builtin';
import { planDesign } from '../../src/designs/planner';
import { GuestState, Souvenir, spawnGuest } from '../../src/sim/guests/guest-store';
import { setParkEntrance } from '../../src/sim/guests/park';
import { StaffKind, hireStaff } from '../../src/sim/staff/staff-store';
import { Climate, WeatherKind } from '../../src/sim/weather/weather';
import { serialize, SAVE_VERSION } from '../../src/save/save';
import { trackSystem } from '../../src/sim/track/track-system';
import { rideSystem } from '../../src/sim/rides/ride-system';
import { rideQueueSystem } from '../../src/sim/rides/queue-system';
import { vehicleSystem } from '../../src/sim/vehicles/vehicle-system';
import { coasterSystem } from '../../src/sim/rides/coaster-system';

const OUT_DIR = join(process.cwd(), '.local', 'marketing', 'parks');
mkdirSync(OUT_DIR, { recursive: true });

// Scenery ID constants from src/sim/map/scenery/themes/world.ts
const SC = {
  // Medieval (juniper-ridge, 2000+)
  MedievalRook: 2000 as SceneryItem,
  MedievalLookout: 2001 as SceneryItem,
  MedievalFence: 2002 as SceneryItem,
  MedievalRoof: 2003 as SceneryItem,
  CrownwatchKeep: 2004 as SceneryItem,
  DrawbridgeArch: 2005 as SceneryItem,
  PaladinStatue: 2006 as SceneryItem,
  WyvernBanner: 2007 as SceneryItem,
  CastleBattlement: 2008 as SceneryItem,
  GuildhallFacade: 2009 as SceneryItem,
  ThreeCrownsFountain: 2010 as SceneryItem,
  MarketStocks: 2011 as SceneryItem,
  EmberBrazier: 2012 as SceneryItem,
  JoustPavilion: 2013 as SceneryItem,

  // Pirate (saltwind-harbor, 1400+)
  SignalBuoy: 1400 as SceneryItem,
  HarborGantry: 1401 as SceneryItem,
  PierPilingWall: 1402 as SceneryItem,
  HarborRoof: 1403 as SceneryItem,
  SaltwindWreck: 1404 as SceneryItem,
  SkullArch: 1405 as SceneryItem,
  BrassCannon: 1406 as SceneryItem,
  SmugglersHoard: 1407 as SceneryItem,
  BreakwaterLighthouse: 1408 as SceneryItem,
  TidemarkAnchor: 1409 as SceneryItem,
  HempBollard: 1410 as SceneryItem,
  RumStack: 1411 as SceneryItem,
  BlackPennant: 1412 as SceneryItem,
  QuaysideLantern: 1413 as SceneryItem,

  // Spooky (copper-garden, 1800+)
  GhostLantern: 1800 as SceneryItem,
  HauntedClockCourt: 1801 as SceneryItem,
  GothicWall: 1802 as SceneryItem,
  GothicRoof: 1803 as SceneryItem,
  BlackthornCrypt: 1804 as SceneryItem,
  HarvestPumpkin: 1805 as SceneryItem,
  GnarledDeadTree: 1806 as SceneryItem,
  GargoylePillar: 1807 as SceneryItem,
  GraveyardGate: 1808 as SceneryItem,
  GraveyardFence: 1809 as SceneryItem,
  Tombstones: 1810 as SceneryItem,
  SkullCairn: 1811 as SceneryItem,
  WitchfireCauldron: 1812 as SceneryItem,
  CobwebArch: 1813 as SceneryItem,
  RavenCage: 1814 as SceneryItem,

  // Wild West (cinderworks, 1500+)
  SlagKettle: 1500 as SceneryItem,
  CinderFurnace: 1501 as SceneryItem,
  IronWall: 1502 as SceneryItem,
  CopperSpurSaloon: 1504 as SceneryItem,
  MinePortal: 1505 as SceneryItem,
  SaguaroGrove: 1506 as SceneryItem,
  CanvasWagon: 1507 as SceneryItem,
  WaterTower: 1508 as SceneryItem,
  PorchWall: 1509 as SceneryItem,
  OutpostSign: 1510 as SceneryItem,
  HitchingRail: 1511 as SceneryItem,
  RedswitchMesa: 1512 as SceneryItem,
  HorseTrough: 1513 as SceneryItem,

  // Egyptian (dune-archive, 2100+)
  DuneSeal: 2100 as SceneryItem,
  SunTempleGateway: 2101 as SceneryItem,
  HieroglyphicWall: 2102 as SceneryItem,
  PyramidOfDawn: 2104 as SceneryItem,
  SunwardSphinx: 2105 as SceneryItem,
  AnubisGuardian: 2106 as SceneryItem,
  SunObelisk: 2107 as SceneryItem,
  LotusColumns: 2108 as SceneryItem,
  PalmOasis: 2109 as SceneryItem,
  PharaohBust: 2110 as SceneryItem,
  DesertBrazier: 2111 as SceneryItem,
  ScarabFountain: 2112 as SceneryItem,
} as const;

const TEST_SYSTEMS = [trackSystem, rideSystem, rideQueueSystem, vehicleSystem, coasterSystem];

function unlockEverything(world: World): void {
  for (const value of Object.values(RideType)) {
    if (typeof value === 'number') world.research.unlocked.add(value);
  }
  for (const item of SCENERY_CATALOG) {
    world.research.unlocked.add(item.id);
  }
}

function clearSceneryAt(world: World, x: number, y: number): void {
  const map = world.map;
  if (!map.inBounds(x, y)) return;
  const i = map.index(x, y);
  for (let e = map.firstElement(i); e >= 0; ) {
    const next = map.nextElement(e);
    if (map.elType[e] === ElementType.SmallScenery || map.elType[e] === ElementType.LargeScenery) {
      map.removeElement(i, e);
    }
    e = next;
  }
}

function isDry(world: World, x: number, y: number): boolean {
  if (!world.map.inBounds(x, y)) return false;
  const idx = world.map.index(x, y);
  return world.map.waterLevel[idx]! <= world.map.heights[idx]!;
}

function isFlatDry(world: World, x: number, y: number): boolean {
  if (!world.map.inBounds(x, y)) return false;
  const idx = world.map.index(x, y);
  return world.map.waterLevel[idx]! <= world.map.heights[idx]! && world.map.slope[idx] === 0;
}

function layPath(
  world: World,
  x: number,
  y: number,
  opts: {
    z?: number;
    slope?: number;
    style?: PathStyle;
    railing?: PathRailing;
    queue?: boolean;
    addition?: PathAddition;
    replace?: boolean;
  } = {},
): boolean {
  if (!world.map.inBounds(x, y)) return false;
  clearSceneryAt(world, x, y);
  if (opts.replace) {
    removePath(world.map, { x, y, z: opts.z });
  }
  const ok = placePath(world.map, {
    x,
    y,
    z: opts.z,
    slope: opts.slope,
    style: opts.style ?? PathStyle.CrazyPaving,
    railing: opts.railing ?? PathRailing.Stone,
    queue: opts.queue ?? false,
  });
  if (ok && opts.addition !== undefined && !opts.queue) {
    setPathAddition(world.map, x, y, opts.addition);
  }
  return ok;
}

function layPathLine(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: {
    z?: number;
    style?: PathStyle;
    railing?: PathRailing;
    additions?: readonly PathAddition[];
    additionEvery?: number;
  } = {},
): void {
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  const every = opts.additionEvery ?? 3;
  for (let k = 0; k <= steps; k++) {
    const x = x0 + dx * k;
    const y = y0 + dy * k;
    const idx = world.map.index(x, y);
    const groundZ = world.map.heights[idx]!;
    const waterZ = world.map.waterLevel[idx]!;
    const targetZ =
      opts.z !== undefined ? opts.z : Math.max(groundZ, waterZ > groundZ ? waterZ + 1 : groundZ);
    const addition =
      opts.additions && opts.additions.length > 0 && k % every === 0
        ? opts.additions[Math.floor(k / every) % opts.additions.length]
        : undefined;
    layPath(world, x, y, {
      z: targetZ,
      style: opts.style,
      railing: opts.railing,
      addition,
    });
  }
}

function layPlaza(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: {
    z?: number;
    style?: PathStyle;
    railing?: PathRailing;
    lampBorder?: boolean;
  } = {},
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!isDry(world, x, y) && opts.z === undefined) continue;
      let addition: PathAddition | undefined;
      if (opts.lampBorder) {
        const onEdge = x === x0 || x === x1 || y === y0 || y === y1;
        if (onEdge && (x + y) % 3 === 0) addition = PathAddition.Lamp;
        else if (onEdge && (x + y) % 3 === 1) addition = PathAddition.Bench;
        else if (onEdge && (x + y) % 6 === 2) addition = PathAddition.Bin;
      }
      layPath(world, x, y, {
        z: opts.z,
        style: opts.style,
        railing: opts.railing,
        addition,
      });
    }
  }
}

function connectPathBFS(
  world: World,
  fromX: number,
  fromY: number,
  z: number,
  style: PathStyle,
  railing: PathRailing,
  maxDist = 18,
): boolean {
  const map = world.map;
  const startIdx = map.index(fromX, fromY);
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  for (const [dx, dy] of dirs) {
    const nx = fromX + dx;
    const ny = fromY + dy;
    if (!map.inBounds(nx, ny)) continue;
    const ni = map.index(nx, ny);
    const pe = map.pathElement(ni, z);
    if (pe >= 0 && (map.elFlags[pe]! & PathFlag.Queue) === 0) return true;
  }

  const visited = new Set<number>([startIdx]);
  const parent = new Map<number, number>();
  const q: Array<[number, number, number]> = [[fromX, fromY, 0]];
  let found = -1;
  while (q.length > 0) {
    const [cx, cy, d] = q.shift()!;
    if (d >= maxDist) continue;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!map.inBounds(nx, ny)) continue;
      const ni = map.index(nx, ny);
      if (visited.has(ni)) continue;
      visited.add(ni);
      const pe = map.pathElement(ni, z);
      if (pe >= 0 && (map.elFlags[pe]! & PathFlag.Queue) === 0) {
        parent.set(ni, map.index(cx, cy));
        found = ni;
        break;
      }
      if (pe >= 0) continue;
      if (map.waterLevel[ni]! > z) continue;
      if (map.heights[ni]! > z) continue;
      let blocked = false;
      for (let e = map.firstElement(ni); e >= 0; e = map.nextElement(e)) {
        const t = map.elType[e]!;
        if (t === ElementType.SmallScenery || t === ElementType.LargeScenery) continue;
        if (map.elBase[e]! < z + 2 && map.elClear[e]! > z) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      parent.set(ni, map.index(cx, cy));
      q.push([nx, ny, d + 1]);
    }
    if (found >= 0) break;
  }

  if (found < 0) return false;
  let cur = parent.get(found);
  while (cur !== undefined && cur !== startIdx) {
    const cx = cur % map.width;
    const cy = Math.floor(cur / map.width);
    layPath(world, cx, cy, { z, style, railing });
    cur = parent.get(cur);
  }
  return true;
}

interface CoasterPlacementSpec {
  designName: string;
  x: number;
  y: number;
  level: number;
  dir: number;
  trackColour: number;
  vehicleColour: number;
  stationStyle?: number;
  trains?: number;
  cars?: number;
  queueStyle: PathStyle;
  pathStyle: PathStyle;
  railing: PathRailing;
}

  // Return type helper fix for placeBuiltinCoaster
function placeBuiltinCoaster(
  sim: Simulation,
  spec: CoasterPlacementSpec,
): {
  rideId: number;
  entrance: [number, number] | null;
  exit: [number, number] | null;
  dir: number;
  z: number;
  entSide?: -1 | 1;
  extSide?: -1 | 1;
} {
  const { world } = sim;
  const design = BUILTIN_DESIGNS.find((d) => d.name === spec.designName);
  if (!design) throw new Error(`Unknown design ${spec.designName}`);

  const rideId = createRide(world, design.rideType, spec.x, spec.y, spec.dir);
  if (rideId < 0) {
    console.warn(`  [FAIL] createRide failed for ${spec.designName}`);
    return { rideId: -1, entrance: null, exit: null, dir: spec.dir, z: spec.level };
  }

  const plan = planDesign(design, rideId, {
    x: spec.x,
    y: spec.y,
    level: spec.level,
    dir: spec.dir,
  });

  for (const [tx, ty] of plan.tiles) {
    clearSceneryAt(world, tx, ty);
  }

  let entranceCmd: [number, number] | null = null;
  let exitCmd: [number, number] | null = null;
  let failedPieces = 0;
  for (const cmd of plan.commands) {
    if (cmd.type === 'setRideStatus') continue;
    if (cmd.type === 'placeRideEntrance') {
      entranceCmd = [cmd.x, cmd.y];
      continue;
    }
    if (cmd.type === 'placeRideExit') {
      exitCmd = [cmd.x, cmd.y];
      continue;
    }
    if (cmd.type === 'placeTrack') {
      const tr = applyTrackCommand(world, cmd);
      if (tr !== 0) {
        failedPieces++;
        if (failedPieces <= 2) {
          console.warn(
            `    [TRACK ERR] ${spec.designName} tr=${tr} piece=${cmd.pieceType} @ (${cmd.x},${cmd.y},z=${cmd.z / 2})`,
          );
        }
      }
    } else if (cmd.type === 'setRideMode') {
      applyRideCommand(world, cmd);
    }
  }

  const status = circuitStatus(world, rideId);
  if (!status.complete && design.rideMode !== RideMode.Shuttle) {
    console.warn(
      `  [FAIL] Coaster ${spec.designName} at (${spec.x},${spec.y},z=${spec.level}) incomplete circuit (failedPieces=${failedPieces})!`,
    );
    return { rideId: -1, entrance: null, exit: null, dir: spec.dir, z: spec.level };
  }

  // Try placing entrance & exit on any clear station side (fallback across station tiles if needed)
  const stationCandidates: Array<[number, number]> = [];
  for (let k = 0; k < 4; k++) {
    const dx = spec.dir === 0 ? k : spec.dir === 2 ? -k : 0;
    const dy = spec.dir === 1 ? k : spec.dir === 3 ? -k : 0;
    stationCandidates.push([spec.x + dx, spec.y + dy]);
  }
  const sideOffset = (dir: number, side: -1 | 1): [number, number] => {
    if (dir === 0) return [0, side];
    if (dir === 1) return [-side, 0];
    if (dir === 2) return [0, -side];
    return [side, 0];
  };
  const slot = world.rides.idToSlot[rideId]!;
  let placedEnt: [number, number] | null = null;
  let placedExt: [number, number] | null = null;
  let entSide: -1 | 1 = -1;
  let extSide: -1 | 1 = 1;

  const tryPlaceGate = (kind: 'entrance' | 'exit', side: -1 | 1): [number, number] | null => {
    const [sdx, sdy] = sideOffset(spec.dir, side);
    for (const [sx, sy] of stationCandidates) {
      const gx = sx + sdx;
      const gy = sy + sdy;
      if (!world.map.inBounds(gx, gy)) continue;
      if (placedEnt && placedEnt[0] === gx && placedEnt[1] === gy) continue;
      layPath(world, gx, gy, {
        z: spec.level,
        style: kind === 'entrance' ? spec.queueStyle : spec.pathStyle,
        railing: spec.railing,
        queue: kind === 'entrance',
        replace: true,
      });
      const res = applyRideCommand(world, {
        type: kind === 'entrance' ? 'placeRideEntrance' : 'placeRideExit',
        rideId,
        x: gx,
        y: gy,
      });
      if (res === 0) return [gx, gy];
      removePath(world.map, { x: gx, y: gy, z: spec.level });
    }
    return null;
  };

  placedEnt = tryPlaceGate('entrance', -1);
  if (placedEnt) entSide = -1;
  else {
    placedEnt = tryPlaceGate('entrance', 1);
    entSide = 1;
  }
  placedExt = tryPlaceGate('exit', entSide === -1 ? 1 : -1);
  if (placedExt) extSide = entSide === -1 ? 1 : -1;
  else {
    placedExt = tryPlaceGate('exit', entSide);
    extSide = entSide;
  }
  if (!placedEnt) console.warn(`    [ENT ERR] ${spec.designName} could not place entrance`);
  if (!placedExt) console.warn(`    [EXT ERR] ${spec.designName} could not place exit`);
  entranceCmd = placedEnt;
  exitCmd = placedExt;

  applyRideCommand(world, {
    type: 'setRideColours',
    rideId,
    track: spec.trackColour,
    vehicle: spec.vehicleColour,
  });
  if (spec.stationStyle !== undefined) {
    applyRideCommand(world, { type: 'setStationStyle', rideId, style: spec.stationStyle });
  }
  if (spec.trains !== undefined && spec.cars !== undefined) {
    applyRideCommand(world, {
      type: 'setRideTrains',
      rideId,
      trains: spec.trains,
      cars: spec.cars,
    });
  }

  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'test' });
  const savedTick = world.tick;
  for (let t = 0; t < 15_000 && world.rides.cols.tested[slot] === 0; t++) {
    world.tick++;
    for (const sys of TEST_SYSTEMS) sys.update(world);
  }
  world.tick = savedTick;

  if (world.rides.cols.tested[slot] === 0) {
    console.warn(`  [FAIL] Coaster ${spec.designName} failed physics test!`);
    return { rideId: -1, entrance: null, exit: null, dir: spec.dir, z: spec.level, entSide, extSide };
  }

  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'close' });
  applyRideCommand(world, { type: 'setRidePrice', rideId, priceCents: 0 });

  const r = world.rides.cols;
  console.log(
    `  [COASTER BUILT] ${spec.designName} (id=${rideId}, ${RIDE_CATALOG[design.rideType].name}) @ (${spec.x},${spec.y},z=${spec.level}) trains=${r.trainCount[slot]}x${r.carsPerTrain[slot]} E=${(r.excitement[slot]! / 100).toFixed(2)} I=${(r.intensity[slot]! / 100).toFixed(2)}`,
  );
  return { rideId, entrance: entranceCmd, exit: exitCmd, dir: spec.dir, z: spec.level, entSide, extSide };
}

function finalizeAndOpenCoasters(
  world: World,
  results: Array<{
    rideId: number;
    entrance: [number, number] | null;
    exit: [number, number] | null;
    dir: number;
    z: number;
    entSide?: -1 | 1;
    extSide?: -1 | 1;
  }>,
  pathStyle: PathStyle,
  railing: PathRailing,
): void {
  const frontVec = (dir: number, side: -1 | 1): [number, number] => {
    if (dir === 0) return [0, side];
    if (dir === 1) return [-side, 0];
    if (dir === 2) return [0, -side];
    return [side, 0];
  };
  for (const res of results) {
    if (res.rideId < 0) continue;
    if (res.entrance) {
      const [fdx, fdy] = frontVec(res.dir, res.entSide ?? -1);
      const nx = res.entrance[0] + fdx;
      const ny = res.entrance[1] + fdy;
      if (world.map.inBounds(nx, ny)) {
        if (world.map.pathElement(world.map.index(nx, ny), res.z) < 0) {
          layPath(world, nx, ny, { z: res.z, style: pathStyle, railing });
        }
        connectPathBFS(world, nx, ny, res.z, pathStyle, railing, 36);
      }
    }
    if (res.exit) {
      const [fdx, fdy] = frontVec(res.dir, res.extSide ?? 1);
      const nx = res.exit[0] + fdx;
      const ny = res.exit[1] + fdy;
      if (world.map.inBounds(nx, ny)) {
        if (world.map.pathElement(world.map.index(nx, ny), res.z) < 0) {
          layPath(world, nx, ny, { z: res.z, style: pathStyle, railing });
        }
        connectPathBFS(world, nx, ny, res.z, pathStyle, railing, 36);
      }
    }
    refreshRideQueueConnections(world);
    const openRes = applyRideCommand(world, { type: 'setRideStatus', rideId: res.rideId, status: 'open' });
    const slot = world.rides.idToSlot[res.rideId]!;
    console.log(
      `  [OPEN COASTER] id=${res.rideId} openRes=${openRes} state=${world.rides.cols.state[slot]} queueConn=${world.rides.cols.queueConnected[slot]}`,
    );
  }
}

function placeStandingRide(
  world: World,
  rideType: RideType,
  x: number,
  y: number,
  dir: number,
  opts: {
    towerHeight?: number;
    trackColour?: number;
    vehicleColour?: number;
    pathStyle: PathStyle;
    queueStyle: PathStyle;
    railing: PathRailing;
  },
): number {
  const def = RIDE_CATALOG[rideType];
  const service = isShopCategory(def.category);

  // Clear scenery & existing paths on footprint so ride creates cleanly!
  const fp = def.footprint;
  const covered = new Set<string>();
  const cells: Array<[number, number]> = [];
  for (const [fx, fy] of fp) {
    let rx = fx;
    let ry = fy;
    if (dir === 1) [rx, ry] = [-fy, fx];
    else if (dir === 2) [rx, ry] = [-fx, -fy];
    else if (dir === 3) [rx, ry] = [fy, -fx];
    const tx = x + rx;
    const ty = y + ry;
    clearSceneryAt(world, tx, ty);
    covered.add(`${tx},${ty}`);
    cells.push([tx, ty]);
  }

  const rideId = createRide(world, rideType, x, y, dir, opts.towerHeight);
  if (rideId < 0) {
    console.warn(`  [SKIP] Failed createRide ${def.name} at (${x},${y})`);
    return -1;
  }

  const baseZ = world.map.heights[world.map.index(x, y)]!;
  const adj: Array<[number, number, number, number]> = [];
  const seenAdj = new Set<string>();
  const dirs = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ] as const;
  for (const [cx, cy] of cells) {
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      const key = `${nx},${ny}`;
      if (covered.has(key) || seenAdj.has(key)) continue;
      if (!world.map.inBounds(nx, ny)) continue;
      if (!isFlatDry(world, nx, ny)) continue;
      if (world.map.heights[world.map.index(nx, ny)] !== baseZ) continue;
      let hasTrackOrRide = false;
      const ni = world.map.index(nx, ny);
      for (let e = world.map.firstElement(ni); e >= 0; e = world.map.nextElement(e)) {
        const t = world.map.elType[e]!;
        if (t === ElementType.Track || t === ElementType.Entrance) {
          hasTrackOrRide = true;
          break;
        }
      }
      if (hasTrackOrRide) continue;
      seenAdj.add(key);
      adj.push([nx, ny, dx, dy]);
    }
  }

  const slot = world.rides.idToSlot[rideId]!;
  let entPlaced: [number, number] | null = null;
  let extPlaced: [number, number] | null = null;

  for (const [ax, ay, dx, dy] of adj) {
    if (service) {
      const ni = world.map.index(ax, ay);
      const pe = world.map.pathElement(ni, baseZ);
      if (pe < 0) {
        layPath(world, ax, ay, { z: baseZ, style: opts.pathStyle, railing: opts.railing });
      }
      applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: ax, y: ay });
      if (world.rides.cols.entrancePlaced[slot]) {
        entPlaced = [ax, ay];
        connectPathBFS(world, ax, ay, baseZ, opts.pathStyle, opts.railing, 16);
        break;
      }
    } else {
      const fx = ax + dx;
      const fy = ay + dy;
      if (!entPlaced && world.map.inBounds(fx, fy) && isFlatDry(world, fx, fy) && world.map.heights[world.map.index(fx, fy)] === baseZ) {
        layPath(world, ax, ay, {
          z: baseZ,
          style: opts.queueStyle,
          railing: opts.railing,
          queue: true,
          replace: true,
        });
        applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: ax, y: ay });
        if (world.rides.cols.entrancePlaced[slot]) {
          entPlaced = [ax, ay];
          // Place normal footpath directly in front of the entrance's front edge!
          if (world.map.pathElement(world.map.index(fx, fy), baseZ) < 0) {
            layPath(world, fx, fy, { z: baseZ, style: opts.pathStyle, railing: opts.railing });
          }
          connectPathBFS(world, fx, fy, baseZ, opts.pathStyle, opts.railing, 18);
          continue;
        }
      }
      if (entPlaced && !extPlaced) {
        layPath(world, ax, ay, {
          z: baseZ,
          style: opts.pathStyle,
          railing: opts.railing,
          replace: true,
        });
        applyRideCommand(world, { type: 'placeRideExit', rideId, x: ax, y: ay });
        if (world.rides.cols.exitPlaced[slot]) {
          extPlaced = [ax, ay];
          if (world.map.inBounds(fx, fy) && isFlatDry(world, fx, fy) && world.map.heights[world.map.index(fx, fy)] === baseZ) {
            if (world.map.pathElement(world.map.index(fx, fy), baseZ) < 0) {
              layPath(world, fx, fy, { z: baseZ, style: opts.pathStyle, railing: opts.railing });
            }
            connectPathBFS(world, fx, fy, baseZ, opts.pathStyle, opts.railing, 18);
          } else {
            connectPathBFS(world, ax, ay, baseZ, opts.pathStyle, opts.railing, 18);
          }
          break;
        }
      }
    }
  }

  if (opts.trackColour !== undefined || opts.vehicleColour !== undefined) {
    applyRideCommand(world, {
      type: 'setRideColours',
      rideId,
      ...(opts.trackColour !== undefined ? { track: opts.trackColour } : {}),
      ...(opts.vehicleColour !== undefined ? { vehicle: opts.vehicleColour } : {}),
    } as Parameters<typeof applyRideCommand>[1]);
  }

  if (!service) {
    applyRideCommand(world, { type: 'setRidePrice', rideId, priceCents: 0 });
  }
  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' });
  refreshRideQueueConnections(world);
  if (world.rides.cols.state[slot] !== RideState.Open) {
    console.warn(
      `  [WARN] Ride ${def.name} @ (${x},${y}) state=${world.rides.cols.state[slot]} ent=(${world.rides.cols.entranceX[slot]},${world.rides.cols.entranceY[slot]}) ext=(${world.rides.cols.exitX[slot]},${world.rides.cols.exitY[slot]})`,
    );
  }
  return rideId;
}

function placeCustomTrackRide(
  world: World,
  rideType: RideType,
  x: number,
  y: number,
  level: number,
  dir: number,
  pieceSpec: string,
  opts: {
    mode?: RideMode;
    trackColour?: number;
    vehicleColour?: number;
    entrance: [number, number];
    exit: [number, number];
    pathStyle: PathStyle;
    queueStyle: PathStyle;
    railing: PathRailing;
  },
): number {
  const rideId = createRide(world, rideType, x, y, dir);
  if (rideId < 0) return -1;
  if (opts.mode !== undefined) {
    applyRideCommand(world, { type: 'setRideMode', rideId, mode: opts.mode });
  }
  const tokens = pieceSpec.trim().split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const [name] = tok.split(':');
    const piece = pieceByName(name!);
    if (!piece) throw new Error(`Unknown piece ${name}`);
    const cursor = getConstructionCursor(world, rideId);
    const px = cursor.hasTrack ? cursor.x : x;
    const py = cursor.hasTrack ? cursor.y : y;
    const pz = cursor.hasTrack ? cursor.z : level * TRACK_STEPS_PER_LEVEL;
    const pdir = cursor.hasTrack ? cursor.dir : dir;
    clearSceneryAt(world, px, py);
    applyTrackCommand(world, {
      type: 'placeTrack',
      rideId,
      pieceType: piece.id,
      x: px,
      y: py,
      z: pz,
      dir: pdir,
      mode: PieceMode.Normal,
    });
  }
  const [ex, ey] = opts.entrance;
  const [ox, oy] = opts.exit;
  layPath(world, ex, ey, {
    z: level,
    style: opts.queueStyle,
    railing: opts.railing,
    queue: true,
    replace: true,
  });
  layPath(world, ox, oy, {
    z: level,
    style: opts.pathStyle,
    railing: opts.railing,
    replace: true,
  });
  applyRideCommand(world, { type: 'placeRideEntrance', rideId, x: ex, y: ey });
  applyRideCommand(world, { type: 'placeRideExit', rideId, x: ox, y: oy });
  connectPathBFS(world, ex, ey, level, opts.pathStyle, opts.railing, 16);
  connectPathBFS(world, ox, oy, level, opts.pathStyle, opts.railing, 16);

  if (opts.trackColour !== undefined || opts.vehicleColour !== undefined) {
    applyRideCommand(world, {
      type: 'setRideColours',
      rideId,
      ...(opts.trackColour !== undefined ? { track: opts.trackColour } : {}),
      ...(opts.vehicleColour !== undefined ? { vehicle: opts.vehicleColour } : {}),
    } as Parameters<typeof applyRideCommand>[1]);
  }
  const slot = world.rides.idToSlot[rideId]!;
  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'test' });
  const savedTick = world.tick;
  for (let t = 0; t < 15_000 && world.rides.cols.tested[slot] === 0; t++) {
    world.tick++;
    for (const sys of TEST_SYSTEMS) sys.update(world);
  }
  world.tick = savedTick;
  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'close' });
  applyRideCommand(world, { type: 'setRidePrice', rideId, priceCents: 0 });
  refreshRideQueueConnections(world);
  applyRideCommand(world, { type: 'setRideStatus', rideId, status: 'open' });
  console.log(
    `  [CUSTOM TRACK] ${RIDE_CATALOG[rideType].name} (id=${rideId}) tested=${world.rides.cols.tested[slot]} state=${world.rides.cols.state[slot]} queueConn=${world.rides.cols.queueConnected[slot]}`,
  );
  return rideId;
}

function populateGuestsAndStaff(world: World, targetGuests: number, seed: number): void {
  const map = world.map;
  const walkableTiles: Array<{ x: number; y: number; z: number }> = [];
  const entranceSpots: Array<{ x: number; y: number }> = [];
  for (let y = 2; y < map.height - 2; y++) {
    for (let x = 2; x < map.width - 2; x++) {
      const idx = map.index(x, y);
      const pe = map.pathElement(idx, -1);
      if (pe >= 0 && (map.elFlags[pe]! & PathFlag.Queue) === 0) {
        walkableTiles.push({ x, y, z: map.elBase[pe]! });
      }
    }
  }
  // Gather walkable tiles directly adjacent to every tracked ride's entrance first so EVERY coaster, boat hire & go-kart launches multiple trains immediately!
  const trackEntranceSpots: Array<{ x: number; y: number }> = [];
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const;
  for (let s = 0; s < world.rides.count; s++) {
    if (world.rides.cols.state[s] !== RideState.Open) continue;
    const def = RIDE_CATALOG[world.rides.cols.typeId[s] as RideType];
    const ex = world.rides.cols.entranceX[s]!;
    const ey = world.rides.cols.entranceY[s]!;
    if (ex < 0 || ey < 0) continue;
    for (const [dx, dy] of dirs) {
      const nx = ex + dx;
      const ny = ey + dy;
      if (!map.inBounds(nx, ny)) continue;
      const ni = map.index(nx, ny);
      const pe = map.pathElement(ni, -1);
      if (pe >= 0 && (map.elFlags[pe]! & PathFlag.Queue) === 0) {
        if (def.usesTrack) trackEntranceSpots.push({ x: nx, y: ny });
        else entranceSpots.push({ x: nx, y: ny });
      }
    }
  }
  if (walkableTiles.length === 0) throw new Error('No walkable tiles for guests!');

  let s = seed >>> 0;
  const nextRand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s;
  };

  let spawned = 0;
  for (let i = 0; i < targetGuests; i++) {
    if (!spawnGuest(world)) break;
    const slot = world.guests.count - 1;
    // Place first 260 guests directly outside tracked ride entrances, next 180 outside flat rides, rest across every plaza & boardwalk!
    const tile =
      i < 260 && trackEntranceSpots.length > 0
        ? trackEntranceSpots[i % trackEntranceSpots.length]!
        : i < 440 && entranceSpots.length > 0
          ? entranceSpots[i % entranceSpots.length]!
          : walkableTiles[nextRand() % walkableTiles.length]!;
    const ox = 48 + (nextRand() % 160);
    const oy = 48 + (nextRand() % 160);
    world.guests.cols.x[slot] = tile.x * TILE_UNITS + ox;
    world.guests.cols.y[slot] = tile.y * TILE_UNITS + oy;
    world.guests.cols.z[slot] = map.heightAt(
      world.guests.cols.x[slot]!,
      world.guests.cols.y[slot]!,
    );
    world.guests.cols.targetX[slot] = tile.x;
    world.guests.cols.targetY[slot] = tile.y;
    world.guests.cols.state[slot] = GuestState.Wandering;
    world.guests.cols.happiness[slot] = 225 + (nextRand() % 30);
    world.guests.cols.happinessTarget[slot] = 245;
    world.guests.cols.preferredIntensity[slot] = 195 + (nextRand() % 61);
    world.guests.cols.nauseaTolerance[slot] = 3;
    world.guests.cols.cash[slot] = 15_000 + (nextRand() % 8_000);
    world.guests.cols.energy[slot] = 185 + (nextRand() % 65);
    world.guests.cols.hunger[slot] = 170 + (nextRand() % 75);
    world.guests.cols.thirst[slot] = 170 + (nextRand() % 75);
    let souv = 0;
    if (nextRand() % 100 < 46) souv |= Souvenir.Balloon;
    if (nextRand() % 100 < 25) souv |= Souvenir.Hat;
    if (nextRand() % 100 < 15) souv |= Souvenir.TShirt;
    world.guests.cols.souvenirs[slot] = souv;
    spawned++;
  }

  const staffRoster: StaffKind[] = [
    StaffKind.Handyman,
    StaffKind.Handyman,
    StaffKind.Handyman,
    StaffKind.Handyman,
    StaffKind.Handyman,
    StaffKind.Handyman,
    StaffKind.Mechanic,
    StaffKind.Mechanic,
    StaffKind.Mechanic,
    StaffKind.Mechanic,
    StaffKind.Entertainer,
    StaffKind.Entertainer,
    StaffKind.Entertainer,
    StaffKind.Entertainer,
  ];
  for (let i = 0; i < staffRoster.length; i++) {
    const tile = walkableTiles[(i * 37) % walkableTiles.length]!;
    hireStaff(world, staffRoster[i]!, tile.x, tile.y);
  }
  console.log(
    `  [CROWD] Spawned ${spawned} guests across ${walkableTiles.length} path tiles + ${staffRoster.length} staff`,
  );
}

function saveParkFiles(name: string, world: World, summary: Record<string, unknown>): void {
  const bytes = serialize(world);
  const ocsavePath = join(OUT_DIR, `${name}.ocsave`);
  writeFileSync(ocsavePath, bytes);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(4, true);
  const headerJson = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLen)));
  const jsonDoc = {
    format: 'opencoaster-save-v58',
    saveVersion: SAVE_VERSION,
    parkName: name,
    summary,
    header: headerJson,
    ocsaveBase64: Buffer.from(bytes).toString('base64'),
  };
  const jsonPath = join(OUT_DIR, `${name}.save-v58.json`);
  writeFileSync(jsonPath, JSON.stringify(jsonDoc, null, 2));
  console.log(
    `  [SAVED] ${name}: ${(bytes.length / 1024).toFixed(1)} KB (.ocsave) | v${SAVE_VERSION} JSON written`,
  );
}

// =============================================================================
// PARK 1: DRAGONSPIRE MEDIEVAL KINGDOM & PIRATE COVE
// =============================================================================
function buildDragonspireMedieval(): void {
  console.log('\n=== BUILDING PARK 1: DRAGONSPIRE MEDIEVAL KINGDOM & PIRATE COVE ===');
  const W = 80;
  const H = 80;
  const sim = new Simulation({ seed: 7741, width: W, height: H, maxGuests: 2048 });
  const { world } = sim;
  const map = world.map;

  world.weather.climate = Climate.Warm;
  world.weather.kind = WeatherKind.Sunny;
  world.weather.temperature = 24;
  world.weather.ticksUntilChange = 50_000;
  world.economy.cash = 80_000_000;
  world.economy.parkRating = 945;
  unlockEverything(world);

  // 1. Sculpt Seamless Terrain via vertexHeights + relaxTerrain!
  // Base kingdom ground = 6. Castle island (x: 30..49, y: 24..46) = 6.
  // Castle Moat = 2 (water=4) ringing x: 25..54, y: 20..50 outside the castle island!
  // Pirate Cove Lagoon = 2 (water=4) in x: 56..71, y: 50..64, with sandy rim & piers at z=5..6!
  // Spooky Hillside plateau = 7..8 in x: 61..74, y: 24..39.
  // Forested hills = 8..11 along the far outer edges (outside coaster footprints!).
  const w1 = W + 1;
  for (let vy = 0; vy <= H; vy++) {
    for (let vx = 0; vx <= W; vx++) {
      let h = 6;

      // Outer forested ridges (staying strictly outside x: 8..74, y: 8..75 coaster/park zone!)
      if (vy <= 6) h = Math.max(h, 8 + Math.floor((6 - vy) / 2));
      if (vx <= 6) h = Math.max(h, 8 + Math.floor((6 - vx) / 2));
      if (vx >= 75) h = Math.max(h, 8 + Math.floor((vx - 75) / 2));
      if (vy >= 76 && (vx < 32 || vx > 44)) h = Math.max(h, 8);

      // Spooky Hillside plateau (flat at z=7 inside x: 62..73, y: 25..38)
      if (vx >= 61 && vx <= 74 && vy >= 24 && vy <= 39) {
        h = 7;
      }

      // Castle Moat ring around central island (island inside x: 30..49, y: 24..46)
      // Floor h=3 with water=4 gives crisp 3-tile stone moat embankments & deep sparkling water!
      const inOuterMoat = vx >= 26 && vx <= 53 && vy >= 21 && vy <= 49;
      const inCastleIsland = vx >= 29 && vx <= 50 && vy >= 24 && vy <= 46;
      if (inOuterMoat && !inCastleIsland) {
        h = 3;
      }

      // Pirate Cove Harbor Lagoon (x: 56..72, y: 52..64) + channel connecting east moat!
      const dLagoon = Math.hypot((vx - 64) / 8.5, (vy - 58) / 7.0);
      if (dLagoon <= 1.0 || (vx >= 50 && vx <= 58 && vy >= 47 && vy <= 52)) {
        h = 3;
      }
      // Flat sandy boat dock terrace at z=4 on north shore of Pirate Cove Lagoon!
      if (vx >= 59 && vx <= 63 && vy >= 49 && vy <= 52) {
        h = 4;
      }

      map.vertexHeights[vy * w1 + vx] = h;
    }
  }
  relaxTerrain(map);
  map.waterLevel.fill(0);
  for (let i = 0; i < map.heights.length; i++) map.refreshTile(i);

  map.ownership.fill(OWNED);
  for (let x = 0; x < W; x++) {
    map.ownership[map.index(x, 0)] = 0;
    map.ownership[map.index(x, H - 1)] = 0;
  }
  for (let y = 0; y < H; y++) {
    map.ownership[map.index(0, y)] = 0;
    map.ownership[map.index(W - 1, y)] = 0;
  }

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = map.index(x, y);
      const h = map.heights[idx]!;
      let mat = LandMaterial.Grass;
      let edge = TerrainEdgeStyle.Natural;

      if (h <= 3) {
        mat = x >= 52 && y >= 46 ? LandMaterial.Sand : LandMaterial.Dirt;
        edge = x < 54 && y < 51 ? TerrainEdgeStyle.Masonry : TerrainEdgeStyle.Natural;
      } else if (x >= 25 && x <= 54 && y >= 20 && y <= 50) {
        mat = LandMaterial.Meadow;
        edge = TerrainEdgeStyle.Masonry;
      } else if (x >= 60 && x <= 75 && y >= 23 && y <= 40) {
        mat = h >= 7 ? LandMaterial.Basalt : LandMaterial.Dirt;
        edge = TerrainEdgeStyle.Masonry;
      } else if (x >= 52 && x <= 75 && y >= 44 && y <= 67) {
        mat = h <= 5 ? LandMaterial.Sand : LandMaterial.Grass;
        edge = TerrainEdgeStyle.Timber;
      } else if (h >= 9) {
        mat = LandMaterial.Rock;
      } else if ((x + y) % 5 === 0) {
        mat = LandMaterial.Meadow;
      }

      paintLand(map, x, y, 1, 1, mat, edge);
    }
  }

  // 2. Place ALL 6+ Coasters FIRST over dry carved moats (so tracks soar dramatically over water!)
  const coasterSpecs: CoasterPlacementSpec[] = [
    // Hero Coaster #1 (POV ride!): Steel Twister (Anvil Braid) soaring right over the Western Moat & framing Dragonspire Castle!
    // Footprint: x: 9..29, y: 34..46
    {
      designName: 'Anvil Braid',
      x: 14,
      y: 34,
      level: 6,
      dir: 0,
      trackColour: 1, // Crimson
      vehicleColour: 3, // Gold
      stationStyle: 3,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueGold,
      pathStyle: PathStyle.CrazyPaving,
      railing: PathRailing.Stone,
    },
    // Coaster #2: Inverted Coaster (Shadowbraid) framing the North-West skyline & moat!
    // Footprint: x: 14..35, y: 7..17
    {
      designName: 'Shadowbraid',
      x: 21,
      y: 17,
      level: 6,
      dir: 0,
      trackColour: 6, // Cobalt
      vehicleColour: 3, // Gold
      stationStyle: 3,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueBlue,
      pathStyle: PathStyle.CrazyPaving,
      railing: PathRailing.Stone,
    },
    // Coaster #3: Steel Looping Coaster (Cobalt Twin-Loop) framing the North-East skyline & moat!
    // Footprint: x: 40..61, y: 10..23
    {
      designName: 'Cobalt Twin-Loop',
      x: 44,
      y: 10,
      level: 6,
      dir: 0,
      trackColour: 5, // Orchid
      vehicleColour: 3, // Gold
      stationStyle: 3,
      trains: 2,
      cars: 4,
      queueStyle: PathStyle.QueueViolet,
      pathStyle: PathStyle.CrazyPaving,
      railing: PathRailing.Stone,
    },
    // Coaster #4: Mine Train (Canyon Bore) winding through the South-West forest!
    // Footprint: x: 8..30, y: 52..66
    {
      designName: 'Canyon Bore',
      x: 10,
      y: 52,
      level: 6,
      dir: 0,
      trackColour: 7, // Copper
      vehicleColour: 1, // Crimson
      stationStyle: 3,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueGold,
      pathStyle: PathStyle.CrazyPaving,
      railing: PathRailing.Timber,
    },
    // Coaster #5: Wooden Coaster (Briar Cyclone) towering on the South-East approach!
    // Footprint: x: 39..60, y: 62..75
    {
      designName: 'Briar Cyclone',
      x: 42,
      y: 62,
      level: 6,
      dir: 0,
      trackColour: 0, // Classic Timber
      vehicleColour: 1, // Crimson
      stationStyle: 3,
      trains: 2,
      cars: 4,
      queueStyle: PathStyle.QueueGreen,
      pathStyle: PathStyle.CrazyPaving,
      railing: PathRailing.Timber,
    },
  ];

  const coasterResults = coasterSpecs.map((c) => placeBuiltinCoaster(sim, c));
  const coasterIds = coasterResults.filter((r) => r.rideId >= 0).map((r) => r.rideId);

  // Fill Castle Moat & Pirate Cove Lagoon water UNDER the elevated coaster tracks!
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = map.index(x, y);
      if (map.heights[idx]! <= 3) setWaterLevel(map, x, y, 1, 1, 4);
    }
  }

  // Spooky Hillside Lantern Ghost Train! (z=7 flat plateau x: 63..72, y: 26..33)
  layPathLine(world, 61, 24, 67, 24, { z: 7, style: PathStyle.Ash, railing: PathRailing.Iron });
  placeCustomTrackRide(
    world,
    RideType.LanternGhostTrain,
    64,
    26,
    7,
    0,
    'station station flat flat smallRight flat flat smallRight flat flat flat flat smallRight flat flat smallRight',
    {
      trackColour: 5,
      vehicleColour: 3,
      entrance: [64, 25],
      exit: [65, 25],
      pathStyle: PathStyle.Ash,
      queueStyle: PathStyle.QueueViolet,
      railing: PathRailing.Iron,
    },
  );

  // 3. Lay Grand Cobblestone Castle Courtyards, 4 Stone Moat Bridges & Pirate Harbor Piers!
  // South Entrance Grand Boulevard (x=37,38 from y=75 north into Castle Courtyard!)
  layPathLine(world, 37, 75, 37, 25, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin],
    additionEvery: 3,
  });
  layPathLine(world, 38, 75, 38, 25, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
  });
  setParkEntrance(world, 37, 74);

  // Castle Island Courtyard Ring & Royal Brick Plazas (x: 31..48, y: 25..45)
  layPathLine(world, 31, 45, 48, 45, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 31, 25, 48, 25, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 31, 25, 31, 45, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bin],
    additionEvery: 3,
  });
  layPathLine(world, 48, 25, 48, 45, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  // Central Royal Cross-Plaza (Brick paving!)
  layPlaza(world, 36, 33, 41, 37, {
    z: 6,
    style: PathStyle.Brick,
    railing: PathRailing.Stone,
    lampBorder: true,
  });
  layPathLine(world, 31, 35, 48, 35, { z: 6, style: PathStyle.Brick, railing: PathRailing.Stone });

  // Stone Bridges across North, West & East Castle Moats!
  layPathLine(world, 37, 25, 37, 14, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp],
    additionEvery: 3,
  });
  layPathLine(world, 38, 25, 38, 14, { z: 6, style: PathStyle.CrazyPaving, railing: PathRailing.Stone });
  // East Stone Bridge leading to Pirate Cove & Spooky Hillside!
  layPathLine(world, 48, 35, 58, 35, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  // West Stone Bridge connecting to Anvil Braid & Flume!
  layPathLine(world, 31, 33, 14, 33, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  // South Midway Cross-Road connecting Canyon Bore, Entrance & Pirate Cove!
  layPathLine(world, 12, 51, 56, 51, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 12, 33, 12, 52, {
    z: 6,
    style: PathStyle.CrazyPaving,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp],
    additionEvery: 3,
  });

  // Pirate Cove Wooden Boardwalk & Over-Water Harbor Piers!
  layPathLine(world, 56, 35, 56, 65, {
    z: 6,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 56, 44, 73, 44, {
    z: 6,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin],
    additionEvery: 3,
  });
  layPathLine(world, 56, 45, 73, 45, {
    z: 6,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
  });
  layPathLine(world, 73, 44, 73, 66, {
    z: 6,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 56, 66, 73, 66, {
    z: 6,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  // Over-water Pirate Pier spanning the lagoon at z=5 (plus ramp at x=57..58 down to dock!)
  layPathLine(world, 56, 54, 73, 54, {
    z: 6,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
    additions: [PathAddition.Lamp],
    additionEvery: 3,
  });
  layPathLine(world, 56, 55, 73, 55, {
    z: 6,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });
  // Spooky Hillside path (z=7 plateau connected by ramp from x=58..61!)
  layPathLine(world, 61, 25, 61, 39, {
    z: 7,
    style: PathStyle.Ash,
    railing: PathRailing.Iron,
    additions: [PathAddition.Lamp],
    additionEvery: 3,
  });
  layPathLine(world, 61, 35, 72, 35, {
    z: 7,
    style: PathStyle.Ash,
    railing: PathRailing.Iron,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  // Connect coaster entrances/exits to our main road network and OPEN every coaster!
  finalizeAndOpenCoasters(world, coasterResults, PathStyle.CrazyPaving, PathRailing.Stone);

  // Harbor Boat Hire (Sailboats freely cruising Pirate Cove Lagoon at waterLevel=4!)
  // Sandy dock at (60..61, 53, z=4), entrance/exit on flat z=4 terrace (60..61, 52), ramped up to z=6 boardwalk!
  layPath(world, 60, 50, { z: 4, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPath(world, 61, 50, { z: 4, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPath(world, 60, 49, { z: 4, slope: 3, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPath(world, 60, 48, { z: 5, slope: 3, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  layPathLine(world, 60, 47, 60, 45, { z: 6, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  placeCustomTrackRide(world, RideType.HarborBoatHire, 60, 52, 4, 0, 'harborDock harborDock', {
    mode: RideMode.HireSailboat,
    trackColour: 7,
    vehicleColour: 1,
    entrance: [60, 51],
    exit: [61, 51],
    pathStyle: PathStyle.Boardwalk,
    queueStyle: PathStyle.QueueBlue,
    railing: PathRailing.Timber,
  });

  // 4. Classic Flat Rides & Themed Stalls (EVERY SINGLE ONE verified open!)
  const flatOpts = {
    pathStyle: PathStyle.CrazyPaving,
    queueStyle: PathStyle.QueueGold,
    railing: PathRailing.Stone,
  };
  const harborOpts = {
    pathStyle: PathStyle.Boardwalk,
    queueStyle: PathStyle.QueueBlue,
    railing: PathRailing.Timber,
  };
  const spookyOpts = {
    pathStyle: PathStyle.Ash,
    queueStyle: PathStyle.QueueViolet,
    railing: PathRailing.Iron,
  };

  // Royal Castle Courtyard Signature Flat Rides
  placeStandingRide(world, RideType.MerryGoRound, 33, 28, 0, {
    ...flatOpts,
    trackColour: 1,
    vehicleColour: 3,
  });
  placeStandingRide(world, RideType.Circus, 33, 40, 0, {
    ...flatOpts,
    trackColour: 1,
    vehicleColour: 3,
  });
  placeStandingRide(world, RideType.RotoDrop, 43, 40, 0, {
    ...flatOpts,
    towerHeight: 20,
    trackColour: 5,
    vehicleColour: 3,
  });
  // South Royal Midway Flat Rides
  placeStandingRide(world, RideType.Enterprise, 32, 54, 0, {
    ...flatOpts,
    trackColour: 6,
    vehicleColour: 3,
  });
  // Pirate Harbor & Spooky Hillside Flat Rides!
  placeStandingRide(world, RideType.SwingingInverterShip, 58, 41, 1, {
    ...harborOpts,
    trackColour: 7,
    vehicleColour: 1,
  });
  placeStandingRide(world, RideType.SwingingInverterShip, 66, 41, 1, {
    ...harborOpts,
    trackColour: 1,
    vehicleColour: 3,
  });
  placeStandingRide(world, RideType.HauntedHouse, 63, 36, 0, {
    ...spookyOpts,
    trackColour: 5,
    vehicleColour: 1,
  });

  // Bustling Stalls (Castle Courtyard, Entrance Boulevard & Pirate Cove!)
  const stalls: Array<[RideType, number, number, number, typeof flatOpts]> = [
    [RideType.BalloonStall, 35, 44, 0, flatOpts],
    [RideType.BalloonStall, 40, 44, 2, flatOpts],
    [RideType.InformationKiosk, 36, 53, 0, flatOpts],
    [RideType.BurgerStall, 39, 53, 2, flatOpts],
    [RideType.LemonadeStall, 39, 55, 2, flatOpts],
    [RideType.IceCreamStall, 32, 33, 0, flatOpts],
    [RideType.CandyflossStall, 32, 37, 0, flatOpts],
    [RideType.ToffeeAppleStall, 47, 33, 2, flatOpts],
    [RideType.PretzelStall, 47, 37, 2, flatOpts],
    [RideType.CoffeeStall, 35, 26, 1, flatOpts],
    [RideType.PizzaStall, 40, 26, 1, flatOpts],
    [RideType.SouvenirStall, 36, 65, 0, flatOpts],
    [RideType.HatStall, 39, 65, 2, flatOpts],
    [RideType.Toilets, 36, 68, 0, flatOpts],
    [RideType.DrinkStall, 39, 68, 2, flatOpts],
    [RideType.BalloonStall, 36, 71, 0, flatOpts],
    // Pirate Harbor stalls right along the boardwalk!
    [RideType.BalloonStall, 58, 46, 3, harborOpts],
    [RideType.SeafoodStall, 61, 46, 3, harborOpts],
    [RideType.DrinkStall, 64, 46, 3, harborOpts],
    [RideType.IceCreamStall, 67, 46, 3, harborOpts],
    [RideType.BalloonStall, 72, 57, 2, harborOpts],
    [RideType.BurgerStall, 72, 60, 2, harborOpts],
    [RideType.SouvenirStall, 72, 63, 2, harborOpts],
    [RideType.Toilets, 62, 67, 3, harborOpts],
  ];
  for (const [rt, sx, sy, sdir, sopt] of stalls) {
    placeStandingRide(world, rt, sx, sy, sdir, sopt);
  }

  // 5. Deep Medieval Castle Architecture, Pirate Cove & Spooky Hillside Scenery!
  const tryScenery = (x: number, y: number, item: SceneryItem, rot = 0) =>
    placeScenery(map, x, y, item, rot);

  // Crownwatch Keeps anchoring the Castle Citadel!
  tryScenery(30, 24, SC.CrownwatchKeep, 0);
  tryScenery(47, 24, SC.CrownwatchKeep, 1);
  tryScenery(30, 44, SC.CrownwatchKeep, 3);
  tryScenery(47, 44, SC.CrownwatchKeep, 2);
  tryScenery(39, 27, SC.CrownwatchKeep, 0);
  tryScenery(39, 43, SC.CrownwatchKeep, 2);

  // Drawbridge Arches framing the 4 Castle Moat Bridges!
  tryScenery(36, 46, SC.DrawbridgeArch, 0);
  tryScenery(36, 24, SC.DrawbridgeArch, 2);
  tryScenery(30, 34, SC.DrawbridgeArch, 1);
  tryScenery(49, 34, SC.DrawbridgeArch, 3);

  // Continuous Castle Battlements ringing the Castle Island!
  for (let x = 30; x <= 49; x++) {
    if (x === 37 || x === 38) continue;
    tryScenery(x, 24, SC.CastleBattlement, 3);
    tryScenery(x, 46, SC.CastleBattlement, 1);
  }
  for (let y = 24; y <= 46; y++) {
    if (y === 35 || y === 34) continue;
    tryScenery(30, y, SC.CastleBattlement, 2);
    tryScenery(49, y, SC.CastleBattlement, 0);
  }

  // Medieval Guildhalls, Joust Pavilions, Lookouts, Fountains, Paladin Knights & Wyvern Banners!
  tryScenery(33, 24, SC.GuildhallFacade, 0);
  tryScenery(42, 24, SC.GuildhallFacade, 0);
  tryScenery(33, 46, SC.JoustPavilion, 0);
  tryScenery(42, 46, SC.JoustPavilion, 0);
  tryScenery(30, 30, SC.MedievalLookout, 0);
  tryScenery(48, 30, SC.MedievalLookout, 2);
  tryScenery(30, 39, SC.MedievalLookout, 0);
  tryScenery(48, 39, SC.MedievalLookout, 2);

  // Grand Fountains in the Royal Courtyard!
  tryScenery(39, 35, SC.ThreeCrownsFountain, 0);
  tryScenery(34, 34, SceneryItem.TieredFountain, 0);
  tryScenery(44, 34, SceneryItem.TieredFountain, 0);
  tryScenery(39, 31, SceneryItem.JetFountain, 0);
  tryScenery(39, 39, SceneryItem.JetFountain, 0);
  tryScenery(36, 57, SC.ThreeCrownsFountain, 0);

  // Knights, Banners & Ember Braziers lining the castle avenues & bridges!
  for (const [kx, ky, kr] of [
    [36, 44, 0], [39, 44, 2], [36, 39, 0], [39, 39, 2],
    [36, 31, 0], [39, 31, 2], [36, 49, 0], [39, 49, 2],
  ] as const) {
    tryScenery(kx, ky, SC.PaladinStatue, kr);
  }
  for (const [bx, by] of [
    [36, 42], [39, 42], [36, 38], [39, 38], [36, 28], [39, 28],
    [32, 34], [32, 36], [47, 34], [47, 36], [36, 52], [39, 52],
    [36, 61], [39, 61], [36, 70], [39, 70], [36, 73], [39, 73],
  ] as const) {
    tryScenery(bx, by, SC.WyvernBanner, (bx + by) & 3);
  }
  for (const [fx, fy] of [
    [35, 41], [40, 41], [35, 29], [40, 29], [33, 34], [46, 34],
  ] as const) {
    tryScenery(fx, fy, SC.EmberBrazier, 0);
  }

  // Formal Hedges, Rose Arches, Flowerbeds & Topiaries inside Castle Island!
  const gardenItems = [
    SceneryItem.FlowerBed,
    SceneryItem.Hedge,
    SceneryItem.LavenderRows,
    SceneryItem.TopiaryTree,
    SceneryItem.RoseArch,
    SceneryItem.FlowerUrn,
    SceneryItem.GardenStatue,
  ];
  for (let y = 25; y <= 45; y++) {
    for (let x = 31; x <= 48; x++) {
      const idx = map.index(x, y);
      if (map.firstElement(idx) >= 0 || !isDry(world, x, y)) continue;
      if ((x + y) % 2 === 0 || (x * 7 + y * 13) % 3 === 0) {
        tryScenery(x, y, gardenItems[(x * 3 + y * 5) % gardenItems.length]!, (x + y) & 3);
      }
    }
  }

  // Pirate Harbor Landmarks & Docks!
  tryScenery(57, 47, SC.SaltwindWreck, 0);
  tryScenery(68, 47, SC.BreakwaterLighthouse, 0);
  tryScenery(55, 48, SC.SkullArch, 1);
  tryScenery(65, 65, SC.HarborGantry, 0);
  tryScenery(58, 65, SC.SaltwindWreck, 1);
  tryScenery(70, 64, SC.BreakwaterLighthouse, 1);
  const pirateProps: Array<[number, number, SceneryItem]> = [
    [55, 46, SC.BrassCannon], [55, 50, SC.SmugglersHoard], [55, 52, SC.TidemarkAnchor],
    [55, 56, SC.RumStack], [55, 58, SC.BlackPennant], [55, 60, SC.QuaysideLantern],
    [55, 62, SC.BrassCannon], [55, 64, SC.SmugglersHoard], [60, 65, SC.RumStack],
    [63, 65, SC.TidemarkAnchor], [67, 65, SC.BlackPennant], [69, 65, SC.QuaysideLantern],
    [72, 52, SC.BrassCannon], [72, 50, SC.SmugglersHoard], [72, 56, SC.HempBollard],
    [70, 46, SC.BlackPennant], [63, 43, SC.QuaysideLantern], [65, 43, SC.BrassCannon],
  ];
  for (const [px, py, item] of pirateProps) tryScenery(px, py, item, (px + py) & 3);

  // Spooky Hillside Crypts, Tombstones & Dead Trees!
  tryScenery(70, 29, SC.BlackthornCrypt, 2);
  tryScenery(61, 22, SC.HauntedClockCourt, 0);
  tryScenery(60, 31, SC.CobwebArch, 1);
  const spookyProps = [
    SC.GnarledDeadTree,
    SC.GargoylePillar,
    SC.HarvestPumpkin,
    SC.Tombstones,
    SC.SkullCairn,
    SC.WitchfireCauldron,
    SC.GhostLantern,
    SC.RavenCage,
  ];
  for (let y = 24; y <= 40; y++) {
    for (let x = 60; x <= 75; x++) {
      const idx = map.index(x, y);
      if (map.firstElement(idx) >= 0 || !isDry(world, x, y)) continue;
      if ((x * 11 + y * 17) % 3 !== 0) {
        tryScenery(x, y, spookyProps[(x * 5 + y * 7) % spookyProps.length]!, (x + y) & 3);
      }
    }
  }

  // Dense Lush Forest, Shrubs, Flowers & Rocks filling EVERY remaining open tile!
  const forestItems = [
    SceneryItem.Conifer,
    SceneryItem.OakTree,
    SceneryItem.Conifer,
    SceneryItem.BirchTree,
    SceneryItem.OakTree,
    SceneryItem.BlossomTree,
    SceneryItem.AutumnTree,
    SceneryItem.Shrub,
    SceneryItem.FlowerBed,
    SceneryItem.Boulder,
    SceneryItem.RockCluster,
  ];
  const harborFlora = [
    SceneryItem.PalmTree,
    SceneryItem.ReedClump,
    SceneryItem.Boulder,
    SceneryItem.Shrub,
    SC.RumStack,
    SC.QuaysideLantern,
    SC.BlackPennant,
  ];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = map.index(x, y);
      if (!isDry(world, x, y)) continue;
      if (map.firstElement(idx) >= 0) continue;
      const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      if (hsh % 100 >= 76) continue;
      const inHarbor = x >= 53 && y >= 43;
      const list = inHarbor ? harborFlora : forestItems;
      tryScenery(x, y, list[hsh % list.length]!, hsh & 3);
    }
  }

  // 6. Populate 980 Happy Guests with Colorful Balloons + Staff, then simulate 500 ticks!
  populateGuestsAndStaff(world, 980, 12345);

  // Fast dispatch so every coaster, boat hire, ghost train & go-kart launches multiple moving trains!
  for (let s = 0; s < world.rides.count; s++) {
    world.rides.cols.minWaitTicks[s] = 8;
    world.rides.cols.maxWaitTicks[s] = 32;
    world.rides.cols.loadThreshold[s] = 40;
  }

  console.log('  [SIM] Running 560 live ticks so coasters, boats, flat rides & crowds animate...');
  for (let t = 0; t < 560; t++) {
    sim.step();
    world.weather.kind = WeatherKind.Sunny;
  }
  // Keep courtyards & boardwalks spotless for flagship marketing photography!
  while (world.litter.count > 0) world.litter.despawnSlot(0);

  world.economy.cash = 6_485_000;
  world.economy.parkRating = 948;

  let openRides = 0;
  for (let s = 0; s < world.rides.count; s++) {
    if (world.rides.cols.state[s] === RideState.Open) openRides++;
  }
  let balloonCount = 0;
  for (let i = 0; i < world.guests.count; i++) {
    if (world.guests.cols.souvenirs[i]! & Souvenir.Balloon) balloonCount++;
  }
  const summary = {
    title: 'Dragonspire Medieval Kingdom & Pirate Cove',
    mapSize: [W, H],
    tick: world.tick,
    rides: world.rides.count,
    openRides,
    coasters: coasterIds.length,
    heroPovRideId: coasterIds[0] ?? 0,
    vehicles: world.vehicles.count,
    guests: world.guests.count,
    guestsWithBalloons: balloonCount,
    staff: world.staff.count,
  };
  console.log('  [SUMMARY]', JSON.stringify(summary));
  saveParkFiles('dragonspire-medieval', world, summary);
}

// =============================================================================
// PARK 2: REDROCK CANYON OUTPOST
// =============================================================================
function buildRedrockCanyon(): void {
  console.log('\n=== BUILDING PARK 2: REDROCK CANYON OUTPOST ===');
  const W = 80;
  const H = 80;
  const sim = new Simulation({ seed: 9923, width: W, height: H, maxGuests: 2048 });
  const { world } = sim;
  const map = world.map;

  world.weather.climate = Climate.HotAndDry;
  world.weather.kind = WeatherKind.Sunny;
  world.weather.temperature = 31;
  world.weather.ticksUntilChange = 50_000;
  world.economy.cash = 80_000_000;
  world.economy.parkRating = 950;
  unlockEverything(world);

  // 1. Sculpt Multi-Tier Terracotta Mesas + Deep Winding Canyon Ravine & River Oasis!
  // Rim boardwalk & coaster shelf = 7 (strictly flat at z=7 inside x: 11..69, y: 12..69 except the carved ravine!)
  // Towering outer terracotta mesas = 11..14 along the north, west, east & far south-west/east rims!
  // Deep carved Canyon Ravine = 1..2 (water=3) slicing across y: 33..43 with twin Oasis Pools!
  const w1 = W + 1;
  for (let vy = 0; vy <= H; vy++) {
    for (let vx = 0; vx <= W; vx++) {
      let h = 7;

      // Towering multi-tier terracotta mesas framing all sides outside the buildable rims
      if (vy <= 7) h = Math.max(h, 11 + Math.min(3, Math.floor((7 - vy) / 2)));
      if (vx <= 7) h = Math.max(h, 10 + Math.min(3, Math.floor((7 - vx) / 2)));
      if (vx >= 73) h = Math.max(h, 10 + Math.min(3, Math.floor((vx - 73) / 2)));
      if (vy >= 72 && (vx < 31 || vx > 47)) h = Math.max(h, 10 + Math.min(2, Math.floor((vy - 72) / 3)));

      // Dramatic stepped mesa buttes in NW & NE corners (y <= 9)
      if (Math.hypot((vx - 10) / 5, (vy - 6) / 4) < 1.0) h = Math.max(h, 13);
      if (Math.hypot((vx - 70) / 6, (vy - 7) / 4) < 1.0) h = Math.max(h, 13);
      if (Math.hypot((vx - 72) / 6, (vy - 68) / 6) < 1.0) h = Math.max(h, 12);

      // Deep winding Canyon Ravine slicing across y ~ 38..42 (5-level deep gorge below z=7 rim!)
      // Keeping floor h=2 with water=3 gives steep 5-tile canyon walls while keeping y <= 30 & y >= 47 flat z=7!
      const canyonCenterY = 39.0 + Math.sin(vx * 0.12) * 1.8;
      const distToRiver = Math.abs(vy - canyonCenterY);
      if (distToRiver < 3.2) {
        h = 2;
      } else if (distToRiver < 4.2) {
        h = 4;
      }

      // Expanded sparkling Oasis Pools along the ravine
      if (Math.hypot((vx - 58) / 5.5, (vy - 39.5) / 3.8) < 1.0) h = 2;
      if (Math.hypot((vx - 22) / 5.0, (vy - 38.5) / 3.6) < 1.0) h = 2;

      map.vertexHeights[vy * w1 + vx] = h;
    }
  }
  relaxTerrain(map);
  map.waterLevel.fill(0);
  for (let i = 0; i < map.heights.length; i++) map.refreshTile(i);

  map.ownership.fill(OWNED);
  for (let x = 0; x < W; x++) {
    map.ownership[map.index(x, 0)] = 0;
    map.ownership[map.index(x, H - 1)] = 0;
  }
  for (let y = 0; y < H; y++) {
    map.ownership[map.index(0, y)] = 0;
    map.ownership[map.index(W - 1, y)] = 0;
  }

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = map.index(x, y);
      const h = map.heights[idx]!;
      const sl = map.slope[idx]!;
      let mat = LandMaterial.RoseSand;
      let edge = TerrainEdgeStyle.Natural;

      if (h <= 2) {
        mat = LandMaterial.Sand;
      } else if (h === 3 && sl === 0) {
        mat = LandMaterial.SavannaGrass;
      } else if (h >= 12) {
        mat = LandMaterial.Rock;
      } else if (h >= 9 && sl === 0) {
        mat = LandMaterial.DesertSand;
      } else if (sl !== 0) {
        mat = LandMaterial.RoseSand;
        edge = h >= 8 ? TerrainEdgeStyle.Masonry : TerrainEdgeStyle.Natural;
      } else {
        mat = (x + y) % 4 === 0 ? LandMaterial.RoseSand : LandMaterial.DesertSand;
      }
      paintLand(map, x, y, 1, 1, mat, edge);
    }
  }

  // 2. Place ALL 7 Intertwining Mega-Coasters + Go-Karts FIRST over the dry carved ravine!
  const coasterSpecs: CoasterPlacementSpec[] = [
    // Hero Coaster #1 (POV ride!): Giga/Hyper Coaster (Apex Crest) plunging right OVER & ACROSS Redrock Canyon!
    // Footprint: x: 23..45, y: 27..41
    {
      designName: 'Apex Crest',
      x: 27,
      y: 27,
      level: 7,
      dir: 0,
      trackColour: 1, // Crimson
      vehicleColour: 3, // Gold
      stationStyle: 3,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueGold,
      pathStyle: PathStyle.Boardwalk,
      railing: PathRailing.Timber,
    },
    // Coaster #2: Mine Train (Canyon Bore) hugging the North-West terracotta mesa cliffs!
    // Footprint: x: 12..34, y: 12..26
    {
      designName: 'Canyon Bore',
      x: 14,
      y: 12,
      level: 7,
      dir: 0,
      trackColour: 7, // Copper
      vehicleColour: 3, // Gold
      stationStyle: 3,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueGold,
      pathStyle: PathStyle.Terracotta,
      railing: PathRailing.Timber,
    },
    // Coaster #3: Inverted Coaster (Talon Knot) crisscrossing the North-East canyon rim!
    // Footprint: x: 40..58, y: 15..27
    {
      designName: 'Talon Knot',
      x: 44,
      y: 15,
      level: 7,
      dir: 0,
      trackColour: 6, // Cobalt
      vehicleColour: 3, // Gold
      stationStyle: 1,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueBlue,
      pathStyle: PathStyle.Terracotta,
      railing: PathRailing.Timber,
    },
    // Coaster #4: Corkscrew Coaster (Copper Twist) — vivid Lagoon turquoise diving right over the East Oasis!
    // Footprint: x: 50..67, y: 28..39
    {
      designName: 'Copper Twist',
      x: 54,
      y: 28,
      level: 7,
      dir: 0,
      trackColour: 2, // Lagoon turquoise!
      vehicleColour: 3, // Gold
      stationStyle: 1,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueBlue,
      pathStyle: PathStyle.Boardwalk,
      railing: PathRailing.Timber,
    },
    // Coaster #5: Wooden Twister (Briar Cyclone) roaring across the South-West canyon rim!
    // Footprint: x: 11..32, y: 53..66
    {
      designName: 'Briar Cyclone',
      x: 14,
      y: 53,
      level: 7,
      dir: 0,
      trackColour: 0, // Classic Timber
      vehicleColour: 1, // Crimson
      stationStyle: 3,
      trains: 2,
      cars: 4,
      queueStyle: PathStyle.QueueGold,
      pathStyle: PathStyle.Boardwalk,
      railing: PathRailing.Timber,
    },
    // Coaster #6: Looping Shuttle (Flashpoint Shuttle) rocketing vertically above the boardwalk!
    // Footprint: x: 35..57, y: 63..64
    {
      designName: 'Flashpoint Shuttle',
      x: 43,
      y: 63,
      level: 7,
      dir: 0,
      trackColour: 3, // Gold
      vehicleColour: 1, // Crimson
      stationStyle: 1,
      queueStyle: PathStyle.QueueBlue,
      pathStyle: PathStyle.Boardwalk,
      railing: PathRailing.Timber,
    },
    // Coaster #7: Steel Multi-Looper (Anvil Braid) anchoring the South-East outpost!
    // Footprint: x: 49..69, y: 50..62 (shifted to y=50, wait: check overlap with Shuttle y=63 -> ZERO overlap!)
    {
      designName: 'Anvil Braid',
      x: 54,
      y: 50,
      level: 7,
      dir: 0,
      trackColour: 5, // Orchid
      vehicleColour: 3, // Gold
      stationStyle: 1,
      trains: 2,
      cars: 5,
      queueStyle: PathStyle.QueueViolet,
      pathStyle: PathStyle.Terracotta,
      railing: PathRailing.Timber,
    },
    // Go-Karts racing oval right beside the main south boardwalk!
    // Footprint: x: 34..42, y: 66..70
    {
      designName: 'Clubhouse Oval',
      x: 36,
      y: 66,
      level: 7,
      dir: 0,
      trackColour: 7,
      vehicleColour: 1,
      queueStyle: PathStyle.QueueGold,
      pathStyle: PathStyle.Terracotta,
      railing: PathRailing.Timber,
    },
  ];

  const coasterResults = coasterSpecs.map((c) => placeBuiltinCoaster(sim, c));
  const coasterIds = coasterResults.filter((r) => r.rideId >= 0).map((r) => r.rideId);

  // Fill Canyon River & Oasis water UNDER the soaring canyon coasters!
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = map.index(x, y);
      if (map.heights[idx]! <= 2) setWaterLevel(map, x, y, 1, 1, 3);
    }
  }

  // 3. Bustling Canyon-Rim Boardwalks, Elevated Gorge Bridges & Shaded Outpost Plazas!
  // Main South Entrance Boulevard (x=33,34 from y=75 up to South Canyon Boardwalk at y=46!)
  layPathLine(world, 33, 75, 33, 45, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin],
    additionEvery: 3,
  });
  layPathLine(world, 34, 75, 34, 45, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
  });
  setParkEntrance(world, 33, 74);

  // Main South Canyon-Rim Boardwalk (double-wide wooden boardwalk y=45..46 overlooking the deep ravine!)
  layPathLine(world, 14, 45, 68, 45, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin],
    additionEvery: 3,
  });
  layPathLine(world, 14, 46, 68, 46, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
  });

  // Central Shaded Boardwalk Plaza (x: 35..44, y: 53..57 — with a lush landscaped desert fountain island in the center!)
  layPlaza(world, 35, 53, 44, 57, {
    z: 7,
    style: PathStyle.Terracotta,
    railing: PathRailing.Timber,
    lampBorder: true,
  });
  // Carve a 2x1 landscaped oasis centerpiece right in the middle of the terracotta plaza!
  removePath(map, { x: 39, y: 55, z: 7 });
  removePath(map, { x: 40, y: 55, z: 7 });
  placeScenery(map, 39, 55, SC.ScarabFountain, 0);
  placeScenery(map, 40, 55, SC.SaguaroGrove, 0);
  layPathLine(world, 35, 59, 47, 59, {
    z: 7,
    style: PathStyle.Terracotta,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 47, 45, 47, 61, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });

  // THREE Dramatic Elevated Wooden Canyon Bridges (z=7) crossing directly over the river ravine!
  // Bridge 1 (West Gorge Bridge at x=19..20 — cleanly west of Apex Crest x=23..45!)
  layPathLine(world, 19, 45, 19, 28, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 20, 45, 20, 28, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });
  // Bridge 2 (Central Canyon Overlook Bridge at x=47..48 — cleanly between Apex Crest x<=45 & Copper Twist x>=50!)
  layPathLine(world, 47, 45, 47, 28, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });
  layPathLine(world, 48, 45, 48, 28, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
  });
  // Bridge 3 (East Oasis Bridge at x=68 — cleanly east of Copper Twist x<=67!)
  layPathLine(world, 68, 45, 68, 28, {
    z: 7,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
    additions: [PathAddition.Lamp],
    additionEvery: 3,
  });

  // North Canyon-Rim Promenade connecting bridges, north coasters & Egyptian Oasis!
  layPathLine(world, 15, 28, 68, 28, {
    z: 7,
    style: PathStyle.Terracotta,
    railing: PathRailing.Stone,
    additions: [PathAddition.Lamp, PathAddition.Bench],
    additionEvery: 3,
  });

  finalizeAndOpenCoasters(world, coasterResults, PathStyle.Boardwalk, PathRailing.Timber);

  // 4. Canyon-Rim Boardwalk Flat Rides (Observation Tower, Launched Freefall, Roto-Drop!) & Stalls!
  const bwOpts = {
    pathStyle: PathStyle.Boardwalk,
    queueStyle: PathStyle.QueueGold,
    railing: PathRailing.Timber,
  };

  placeStandingRide(world, RideType.ObservationTower, 37, 49, 0, {
    ...bwOpts,
    towerHeight: 22,
    trackColour: 7,
    vehicleColour: 3,
  });
  placeStandingRide(world, RideType.LaunchedFreefall, 29, 48, 0, {
    ...bwOpts,
    towerHeight: 20,
    trackColour: 1,
    vehicleColour: 3,
  });
  placeStandingRide(world, RideType.RotoDrop, 41, 48, 0, {
    ...bwOpts,
    towerHeight: 20,
    trackColour: 2,
    vehicleColour: 3,
  });
  placeStandingRide(world, RideType.Twist, 19, 49, 0, {
    ...bwOpts,
    trackColour: 7,
    vehicleColour: 3,
  });
  placeStandingRide(world, RideType.FerrisWheel, 13, 49, 0, {
    ...bwOpts,
    trackColour: 3,
    vehicleColour: 2,
  });

  // Dense Food, Drink & Balloon Stalls packing the Canyon-Rim Boardwalk!
  const stalls: Array<[RideType, number, number, number]> = [
    [RideType.BalloonStall, 35, 47, 3],
    [RideType.BalloonStall, 39, 47, 3],
    [RideType.BalloonStall, 36, 58, 1],
    [RideType.BalloonStall, 42, 58, 1],
    [RideType.BurgerStall, 38, 58, 1],
    [RideType.HotDogStall, 40, 58, 1],
    [RideType.LemonadeStall, 35, 50, 0],
    [RideType.IceCreamStall, 39, 50, 2],
    [RideType.DrinkStall, 26, 47, 3],
    [RideType.SunglassesStall, 28, 47, 3],
    [RideType.HatStall, 44, 47, 3],
    [RideType.PopcornStall, 46, 47, 3],
    [RideType.ChipsStall, 49, 47, 3],
    [RideType.SouvenirStall, 32, 62, 0],
    [RideType.InformationKiosk, 32, 65, 0],
    [RideType.Toilets, 32, 68, 0],
    [RideType.CashMachine, 32, 71, 0],
    [RideType.BalloonStall, 35, 71, 2],
    [RideType.LemonadeStall, 35, 62, 2],
    [RideType.DrinkStall, 36, 27, 1],
    [RideType.IceCreamStall, 41, 27, 1],
    [RideType.BalloonStall, 50, 27, 1],
  ];
  for (const [rt, sx, sy, sdir] of stalls) {
    placeStandingRide(world, rt, sx, sy, sdir, bwOpts);
  }

  // 5. Western Outpost, Egyptian Canyon Oasis, Cacti, Palms & Rock Formations!
  const tryScenery = (x: number, y: number, item: SceneryItem, rot = 0) =>
    placeScenery(map, x, y, item, rot);

  // Western Outpost landmarks along the South Canyon-Rim Boardwalk
  tryScenery(35, 60, SC.CopperSpurSaloon, 0);
  tryScenery(41, 60, SC.WaterTower, 0);
  tryScenery(49, 47, SC.CopperSpurSaloon, 2);
  tryScenery(53, 47, SC.WaterTower, 1);
  tryScenery(22, 44, SC.MinePortal, 0);
  tryScenery(56, 44, SC.MinePortal, 2);
  tryScenery(28, 68, SC.CanvasWagon, 0);
  tryScenery(45, 68, SC.CanvasWagon, 1);
  tryScenery(13, 46, SC.CinderFurnace, 0);
  tryScenery(64, 65, SC.RedswitchMesa, 0);
  tryScenery(12, 68, SC.RedswitchMesa, 1);

  // Western boardwalk accents (signs, hitching rails, troughs, shade canopies, braziers)
  for (const [wx, wy, item] of [
    [35, 51, SC.OutpostSign], [44, 51, SC.OutpostSign],
    [35, 52, SC.HitchingRail], [44, 52, SC.HitchingRail],
    [36, 52, SC.HorseTrough], [43, 52, SC.HorseTrough],
    [37, 54, SceneryItem.ShadeCanopy], [42, 54, SceneryItem.ShadeCanopy],
    [37, 56, SceneryItem.ShadeCanopy], [42, 56, SceneryItem.ShadeCanopy],
    [38, 47, SC.DesertBrazier], [40, 47, SC.DesertBrazier],
  ] as const) {
    tryScenery(wx, wy, item, (wx + wy) & 3);
  }

  // Egyptian Sunspire Oasis Temple District overlooking the eastern canyon oasis!
  tryScenery(61, 21, SC.PyramidOfDawn, 0);
  tryScenery(61, 25, SC.SunwardSphinx, 1);
  tryScenery(61, 18, SC.SunTempleGateway, 0);
  tryScenery(58, 25, SC.PalmOasis, 0);
  tryScenery(52, 29, SC.PalmOasis, 1);
  tryScenery(23, 26, SC.PalmOasis, 0);
  tryScenery(37, 26, SC.SunObelisk, 0);
  tryScenery(51, 26, SC.SunObelisk, 0);
  tryScenery(59, 23, SC.AnubisGuardian, 0);
  tryScenery(65, 23, SC.AnubisGuardian, 2);
  tryScenery(56, 26, SC.ScarabFountain, 0);
  tryScenery(39, 27, SC.ScarabFountain, 0);
  for (let x = 59; x <= 67; x += 2) {
    tryScenery(x, 20, SC.LotusColumns, 0);
  }

  // Dense Desert Flora, Saguaros, Palms, Oasis Reeds & Sandstone Rock Formations everywhere!
  const mesaFlora = [
    SceneryItem.CactusTree,
    SC.SaguaroGrove,
    SceneryItem.SandstoneOutcrop,
    SceneryItem.DesertAgave,
    SceneryItem.Boulder,
    SceneryItem.RockCluster,
    SceneryItem.SavannaAcacia,
    SC.RedswitchMesa,
  ];
  const oasisFlora = [
    SceneryItem.PalmTree,
    SceneryItem.PalmTree,
    SceneryItem.ReedClump,
    SceneryItem.SavannaAcacia,
    SceneryItem.Boulder,
    SceneryItem.DesertAgave,
    SC.SaguaroGrove,
  ];

  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = map.index(x, y);
      if (!isDry(world, x, y)) continue;
      if (map.firstElement(idx) >= 0) continue;
      const h = map.heights[idx]!;
      const hsh = ((x * 83492791) ^ (y * 2971215073)) >>> 0;
      const nearRiver = h <= 5;
      const threshold = nearRiver ? 76 : h >= 9 ? 65 : 58;
      if (hsh % 100 >= threshold) continue;
      const list = nearRiver ? oasisFlora : mesaFlora;
      let item = list[hsh % list.length]!;
      if (item === SC.RedswitchMesa && (hsh % 7 !== 0 || map.slope[idx] !== 0)) {
        item = SceneryItem.SandstoneOutcrop;
      }
      tryScenery(x, y, item, hsh & 3);
    }
  }

  // 6. Populate 980 Happy Guests with Colorful Balloons + Staff, then simulate 500 ticks!
  populateGuestsAndStaff(world, 980, 54321);

  for (let s = 0; s < world.rides.count; s++) {
    world.rides.cols.minWaitTicks[s] = 8;
    world.rides.cols.maxWaitTicks[s] = 32;
    world.rides.cols.loadThreshold[s] = 40;
  }

  console.log('  [SIM] Running 560 live ticks so mega-coasters, drop towers & crowds animate...');
  for (let t = 0; t < 560; t++) {
    sim.step();
    world.weather.kind = WeatherKind.Sunny;
  }
  // Keep courtyards & boardwalks spotless for flagship marketing photography!
  while (world.litter.count > 0) world.litter.despawnSlot(0);

  world.economy.cash = 7_820_000;
  world.economy.parkRating = 955;

  let openRides = 0;
  for (let s = 0; s < world.rides.count; s++) {
    if (world.rides.cols.state[s] === RideState.Open) openRides++;
  }
  let balloonCount = 0;
  for (let i = 0; i < world.guests.count; i++) {
    if (world.guests.cols.souvenirs[i]! & Souvenir.Balloon) balloonCount++;
  }
  const summary = {
    title: 'Redrock Canyon Outpost',
    mapSize: [W, H],
    tick: world.tick,
    rides: world.rides.count,
    openRides,
    coasters: coasterIds.length,
    heroPovRideId: coasterIds[0] ?? 0,
    vehicles: world.vehicles.count,
    guests: world.guests.count,
    guestsWithBalloons: balloonCount,
    staff: world.staff.count,
  };
  console.log('  [SUMMARY]', JSON.stringify(summary));
  saveParkFiles('redrock-canyon', world, summary);
}

buildDragonspireMedieval();
buildRedrockCanyon();
console.log('\nDONE! Both Save v58 parks generated successfully.');
