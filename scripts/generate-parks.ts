import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BUILTIN_DESIGNS } from '../../src/designs/builtin';
import { planDesign } from '../../src/designs/planner';
import { TICKS_PER_NIGHT_CYCLE } from '../../src/render/night-lighting';
import { SAVE_VERSION, serialize, summarizeSave } from '../../src/save/save';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL } from '../../src/sim/core/constants';
import { Simulation } from '../../src/sim/core/simulation';
import { World } from '../../src/sim/core/world';
import { GuestState, Souvenir, spawnGuest } from '../../src/sim/guests/guest-store';
import { setParkEntrance } from '../../src/sim/guests/park';
import { applyLand, LandAction } from '../../src/sim/map/land-tool';
import { worldOccupancies } from '../../src/sim/map/occupancy';
import { PathAddition, placePath, setPathAddition } from '../../src/sim/map/paths';
import { placeScenery, SCENERY_BY_ID, SceneryItem } from '../../src/sim/map/scenery';
import {
  LandMaterial,
  PathRailing,
  PathStyle,
  TerrainEdgeStyle,
  terrainAppearance,
} from '../../src/sim/map/styles';
import { ElementType, OWNED, Surface } from '../../src/sim/map/tile-map';
import { barrierResearchId, habitatResearchId, speciesResearchId } from '../../src/sim/research/zoo-research';
import { connectRideQueue, createRide } from '../../src/sim/rides/ride-operations';
import { maxCarsForRide, maxTrainsForRide } from '../../src/sim/vehicles/ride-trains';
import { RideMode } from '../../src/sim/rides/ride-modes';
import { RideState } from '../../src/sim/rides/ride-store';
import { RIDE_CATALOG, RideType } from '../../src/sim/rides/ride-types';
import { StaffKind } from '../../src/sim/staff/staff-store';
import { pieceByName } from '../../src/sim/track/catalog';
import { circuitStatus, getConstructionCursor } from '../../src/sim/track/construction';
import { PieceMode } from '../../src/sim/track/track-types';
import { WeatherKind } from '../../src/sim/weather/weather';
import { BARRIER_CATALOG, BarrierId } from '../../src/sim/zoo/barriers';
import { refreshExhibits } from '../../src/sim/zoo/exhibits';
import { SPECIES_CATALOG } from '../../src/sim/zoo/species';

type Tile = readonly [number, number];

const N = PieceMode.Normal;
const LIFT = PieceMode.ChainLift;
const WLIFT = PieceMode.WaterLift;

function rep(count: number, piece: string, mode = N): Array<[string, PieceMode]> {
  return Array.from({ length: count }, () => [piece, mode]);
}

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function unlockEverything(world: World): void {
  world.economy.cash = 500_000_000;
  world.economy.loan = 0;
  world.economy.maxLoan = 500_000_000;
  world.research.inventions = [];
  for (const key of Object.keys(RIDE_CATALOG)) {
    world.research.unlocked.add(Number(key));
  }
  for (const s of SPECIES_CATALOG) world.research.unlocked.add(speciesResearchId(s.id));
  for (const b of BARRIER_CATALOG) world.research.unlocked.add(barrierResearchId(b.id));
  for (const id of Object.keys(SCENERY_BY_ID)) {
    world.research.unlocked.add(habitatResearchId(Number(id)));
  }
}

function setSunnyMidday(world: World): void {
  world.weather.kind = WeatherKind.Sunny;
  world.weather.temperature = 25;
  world.weather.ticksUntilChange = 10_000_000;
}

function runCmd(sim: Simulation, cmd: Parameters<Simulation['enqueue']>[0]): void {
  sim.enqueue(cmd);
  sim.applyPendingCommands();
}

function setAllVerticesRect(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  height: number,
): void {
  const m = world.map;
  for (let vy = y0; vy <= y1 + 1; vy++) {
    for (let vx = x0; vx <= x1 + 1; vx++) {
      if (vx >= 0 && vx <= m.width && vy >= 0 && vy <= m.height) {
        m.vertexHeights[m.vertexIndex(vx, vy)] = height;
      }
    }
  }
}

function refreshAllTiles(world: World): void {
  const m = world.map;
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      m.refreshTile(m.index(x, y));
    }
  }
  m.revision++;
}

function paintTile(
  world: World,
  x: number,
  y: number,
  material: LandMaterial,
  edge?: TerrainEdgeStyle,
): void {
  const m = world.map;
  if (!m.inBounds(x, y)) return;
  const i = m.index(x, y);
  m.terrain[i] = terrainAppearance(material, m.terrain[i]!, edge);
  if (m.waterLevel[i]! <= m.heights[i]!) {
    if (material === LandMaterial.Sand || material === LandMaterial.RoseSand || material === LandMaterial.DesertSand) {
      m.surface[i] = Surface.Sand;
    } else if (material === LandMaterial.Rock || material === LandMaterial.Basalt) {
      m.surface[i] = Surface.Rock;
    } else if (material === LandMaterial.Dirt || material === LandMaterial.WetlandMud || material === LandMaterial.RainforestFloor) {
      m.surface[i] = Surface.Dirt;
    } else {
      m.surface[i] = Surface.Grass;
    }
  }
}

function paintRect(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  material: LandMaterial,
  edge?: TerrainEdgeStyle,
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      paintTile(world, x, y, material, edge);
    }
  }
}

function carveOrganicPond(
  world: World,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  bedHeight: number,
  waterLevel: number,
): void {
  const m = world.map;
  const x0 = Math.max(2, Math.floor(cx - rx - 1));
  const x1 = Math.min(m.width - 3, Math.ceil(cx + rx + 1));
  const y0 = Math.max(2, Math.floor(cy - ry - 1));
  const y1 = Math.min(m.height - 3, Math.ceil(cy + ry + 1));
  const wet: Array<[number, number]> = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d <= 1.0) wet.push([x, y]);
    }
  }
  const wetSet = new Set(wet.map(([x, y]) => `${x},${y}`));
  for (let vy = y0; vy <= y1 + 1; vy++) {
    for (let vx = x0; vx <= x1 + 1; vx++) {
      // Lower vertex if all 4 surrounding tiles (or center inside ellipse) are wet
      const inside =
        wetSet.has(`${vx},${vy}`) &&
        wetSet.has(`${vx - 1},${vy}`) &&
        wetSet.has(`${vx},${vy - 1}`) &&
        wetSet.has(`${vx - 1},${vy - 1}`);
      if (inside) m.vertexHeights[m.vertexIndex(vx, vy)] = bedHeight;
    }
  }
  for (const [x, y] of wet) {
    const i = m.index(x, y);
    m.waterLevel[i] = waterLevel;
    m.surface[i] = Surface.Water;
  }
  for (let y = Math.max(0, y0 - 1); y <= Math.min(m.height - 1, y1 + 1); y++) {
    for (let x = Math.max(0, x0 - 1); x <= Math.min(m.width - 1, x1 + 1); x++) {
      const idx = m.index(x, y);
      m.refreshTile(idx);
      if (m.waterLevel[idx]! > m.heights[idx]!) m.surface[idx] = Surface.Water;
    }
  }
  m.revision++;
}

function carveWaterRect(
  world: World,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bedHeight: number,
  waterLevel: number,
): void {
  const m = world.map;
  for (let vy = y0 + 1; vy <= y1; vy++) {
    for (let vx = x0 + 1; vx <= x1; vx++) {
      m.vertexHeights[m.vertexIndex(vx, vy)] = bedHeight;
    }
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = m.index(x, y);
      m.waterLevel[i] = waterLevel;
      m.surface[i] = Surface.Water;
    }
  }
  for (let y = Math.max(0, y0 - 1); y <= Math.min(m.height - 1, y1 + 1); y++) {
    for (let x = Math.max(0, x0 - 1); x <= Math.min(m.width - 1, x1 + 1); x++) {
      m.refreshTile(m.index(x, y));
      const idx = m.index(x, y);
      if (m.waterLevel[idx]! > m.heights[idx]!) {
        m.surface[idx] = Surface.Water;
      }
    }
  }
  m.revision++;
}

function clearSceneryAt(world: World, x: number, y: number): void {
  const m = world.map;
  if (!m.inBounds(x, y)) return;
  const i = m.index(x, y);
  for (let e = m.firstElement(i); e >= 0; ) {
    const next = m.nextElement(e);
    if (m.elType[e] === ElementType.SmallScenery || m.elType[e] === ElementType.LargeScenery) {
      m.removeElement(i, e);
    }
    e = next;
  }
}

function layPathTiles(
  world: World,
  tiles: readonly Tile[],
  opts: {
    z?: number;
    queue?: boolean;
    style?: PathStyle;
    railing?: PathRailing;
  } = {},
): void {
  for (const [x, y] of tiles) {
    clearSceneryAt(world, x, y);
    placePath(world.map, {
      x,
      y,
      ...(opts.z !== undefined ? { z: opts.z } : {}),
      queue: opts.queue ?? false,
      ...(opts.style !== undefined ? { style: opts.style } : {}),
      ...(opts.railing !== undefined ? { railing: opts.railing } : {}),
    });
  }
}

function line(from: Tile, to: Tile): Tile[] {
  const out: Tile[] = [];
  const dx = Math.sign(to[0] - from[0]);
  const dy = Math.sign(to[1] - from[1]);
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  for (let k = 0; k <= steps; k++) {
    out.push([from[0] + dx * k, from[1] + dy * k]);
  }
  return out;
}

function rectTiles(x0: number, y0: number, x1: number, y1: number): Tile[] {
  const out: Tile[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      out.push([x, y]);
    }
  }
  return out;
}

function furnishPath(
  world: World,
  tiles: readonly Tile[],
  every: number,
  kinds: readonly PathAddition[],
): void {
  tiles.forEach(([x, y], idx) => {
    if (idx % every !== 0) return;
    const kind = kinds[Math.floor(idx / every) % kinds.length]!;
    setPathAddition(world.map, x, y, kind);
  });
}

function placeBuiltinDesign(
  sim: Simulation,
  designName: string,
  anchor: { x: number; y: number; level: number; dir: number },
  opts: {
    trackColour?: number;
    vehicleColour?: number;
    stationStyle?: number;
    trains?: number;
    cars?: number;
    queueTo?: Tile[];
    exitTo?: Tile[];
    pathStyle?: PathStyle;
    queueStyle?: PathStyle;
  } = {},
): number {
  const design = BUILTIN_DESIGNS.find((d) => d.name === designName);
  if (!design) throw new Error(`Unknown design ${designName}`);
  const { world } = sim;
  const rideId = createRide(world, design.rideType, anchor.x, anchor.y, anchor.dir);
  if (rideId < 0) throw new Error(`Failed to create ${designName}`);

  const plan = planDesign(design, rideId, anchor);
  // Clear scenery along footprint, and if any elevated track swoops over water, temporarily dry
  // those tiles during placement and restore the turquoise water immediately after!
  const savedWater: Array<{ idx: number; waterLevel: number; surface: number; height: number }> = [];
  for (const [tx, ty] of plan.tiles) {
    clearSceneryAt(world, tx, ty);
    if (world.map.inBounds(tx, ty)) {
      const idx = world.map.index(tx, ty);
      if (world.map.waterLevel[idx]! > world.map.heights[idx]!) {
        savedWater.push({
          idx,
          waterLevel: world.map.waterLevel[idx]!,
          surface: world.map.surface[idx]!,
          height: world.map.heights[idx]!,
        });
        world.map.waterLevel[idx] = 0;
        world.map.surface[idx] = Surface.Sand;
      }
    }
  }

  // Extract entrance/exit coords before executing commands
  let entrance: Tile | null = null;
  let exit: Tile | null = null;
  for (const cmd of plan.commands) {
    if (cmd.type === 'placeRideEntrance') entrance = [cmd.x, cmd.y];
    if (cmd.type === 'placeRideExit') exit = [cmd.x, cmd.y];
  }

  for (const cmd of plan.commands) {
    if (cmd.type === 'setRideStatus') continue; // we test after configuring trains/paths
    if (cmd.type === 'placeRideEntrance' && entrance) {
      layPathTiles(world, [entrance], {
        z: anchor.level,
        queue: true,
        style: opts.queueStyle ?? PathStyle.QueueGold,
      });
    }
    if (cmd.type === 'placeRideExit' && exit) {
      layPathTiles(world, [exit], {
        z: anchor.level,
        style: opts.pathStyle ?? PathStyle.Boardwalk,
      });
    }
    runCmd(sim, cmd);
    if (cmd.type === 'placeTrack' && world.track.lastResult !== 0) {
      throw new Error(
        `Design ${designName} pieceType=${cmd.pieceType} at (${cmd.x},${cmd.y},z=${cmd.z},dir=${cmd.dir}) failed with trackResult=${world.track.lastResult}`,
      );
    }
  }

  if (!circuitStatus(world, rideId).complete) {
    throw new Error(`Design ${designName} at (${anchor.x},${anchor.y}) did not complete circuit`);
  }

  // Restore turquoise water under elevated coaster tracks that swoop over the lagoon!
  for (const sw of savedWater) {
    world.map.waterLevel[sw.idx] = sw.waterLevel;
    world.map.surface[sw.idx] = sw.surface;
  }
  if (savedWater.length > 0) world.map.revision++;

  if (opts.queueTo && entrance) {
    const qTiles = opts.queueTo.slice(0, -1);
    const join = opts.queueTo[opts.queueTo.length - 1]!;
    if (qTiles.length > 0) {
      layPathTiles(world, qTiles, {
        z: anchor.level,
        queue: true,
        style: opts.queueStyle ?? PathStyle.QueueGold,
      });
    }
    const chain = [entrance, ...qTiles, join].map(([x, y]) => ({ x, y }));
    connectRideQueue(world, rideId, chain);
  }
  if (opts.exitTo && exit) {
    layPathTiles(world, opts.exitTo, {
      z: anchor.level,
      style: opts.pathStyle ?? PathStyle.Boardwalk,
    });
  }

  if (opts.trackColour !== undefined || opts.vehicleColour !== undefined) {
    runCmd(sim, {
      type: 'setRideColours',
      rideId,
      ...(opts.trackColour !== undefined ? { track: opts.trackColour } : {}),
      ...(opts.vehicleColour !== undefined ? { vehicle: opts.vehicleColour } : {}),
    } as Parameters<Simulation['enqueue']>[0]);
  }
  if (opts.stationStyle !== undefined) {
    runCmd(sim, { type: 'setStationStyle', rideId, style: opts.stationStyle });
  }
  if (opts.trains !== undefined || opts.cars !== undefined) {
    // Enable block-sectioned mode when the circuit has block brakes so multiple trains dispatch smoothly!
    const hasBlock = design.pieces.some((p) => p.mode === PieceMode.BlockBrake);
    if (hasBlock && (opts.trains ?? 2) > 1) {
      runCmd(sim, { type: 'setRideMode', rideId, mode: RideMode.ContinuousCircuitBlockSectioned });
    }
    const maxT = maxTrainsForRide(world, rideId);
    const maxC = maxCarsForRide(world, rideId);
    const trains = Math.max(1, Math.min(opts.trains ?? maxT, maxT));
    const cars = Math.max(1, Math.min(opts.cars ?? maxC, maxC));
    runCmd(sim, { type: 'setRideTrains', rideId, trains, cars });
    console.log(`    ${designName}: configured ${trains}/${maxT} trains x ${cars}/${maxC} cars`);
  }

  runCmd(sim, { type: 'setRideStatus', rideId, status: 'test' });
  const slot = world.rides.idToSlot[rideId]!;
  for (
    let t = 0;
    t < 25_000 &&
    (world.rides.cols.tested[slot] === 0 || world.rides.cols.state[slot] === RideState.Testing);
    t++
  ) {
    sim.step();
  }
  if (world.rides.cols.tested[slot] === 0) {
    throw new Error(`Design ${designName} (ride ${rideId}) failed to finish physics test`);
  }
  runCmd(sim, { type: 'setRideStatus', rideId, status: 'open' });
  if (world.rides.cols.state[slot] !== RideState.Open) {
    console.warn(`  WARNING: ${designName} (id=${rideId}) did not open! state=${world.rides.cols.state[slot]}, ent=${world.rides.cols.entrancePlaced[slot]}, ext=${world.rides.cols.exitPlaced[slot]}, feedback=${world.feedback.detail}`);
  }
  runCmd(sim, { type: 'setRidePrice', rideId, priceCents: 100 });
  return rideId;
}

function buildCustomTrackRide(
  sim: Simulation,
  opts: {
    name: string;
    rideType: RideType;
    start: readonly [x: number, y: number, level: number, dir: number];
    pieces: ReadonlyArray<readonly [string, PieceMode]>;
    entrance: Tile;
    exit: Tile;
    queue: Tile[];
    joins: Tile;
    exitPath: Tile[];
    trackColour?: number;
    vehicleColour?: number;
    stationStyle?: number;
    trains?: number;
    cars?: number;
    mode?: RideMode;
    pathStyle?: PathStyle;
    queueStyle?: PathStyle;
  },
): number {
  const { world } = sim;
  const [sx, sy, sLevel, sDir] = opts.start;
  const rideId = createRide(world, opts.rideType, sx, sy, sDir);
  if (rideId < 0) throw new Error(`Failed to create custom ride ${opts.name}`);
  if (opts.mode !== undefined) {
    runCmd(sim, { type: 'setRideMode', rideId, mode: opts.mode });
  }

  for (const [pieceName, mode] of opts.pieces) {
    const def = pieceByName(pieceName);
    if (!def) throw new Error(`Unknown piece ${pieceName}`);
    const cursor = getConstructionCursor(world, rideId);
    const x = cursor.hasTrack ? cursor.x : sx;
    const y = cursor.hasTrack ? cursor.y : sy;
    const z = cursor.hasTrack ? cursor.z : sLevel * TRACK_STEPS_PER_LEVEL;
    const dir = cursor.hasTrack ? cursor.dir : sDir;
    clearSceneryAt(world, x, y);
    runCmd(sim, {
      type: 'placeTrack',
      rideId,
      pieceType: def.id,
      x,
      y,
      z,
      dir,
      mode,
    });
    if (world.track.lastResult !== 0) {
      throw new Error(
        `Custom ride ${opts.name}: piece ${pieceName} at (${x},${y},z=${z},dir=${dir}) failed with code ${world.track.lastResult}`,
      );
    }
  }

  if (!circuitStatus(world, rideId).complete) {
    const cur = getConstructionCursor(world, rideId);
    throw new Error(
      `Custom ride ${opts.name} did not complete circuit! End cursor: (${cur.x},${cur.y},z=${cur.z},dir=${cur.dir}) vs start (${sx},${sy},z=${sLevel * TRACK_STEPS_PER_LEVEL},dir=${sDir})`,
    );
  }

  layPathTiles(world, [opts.entrance, ...opts.queue], {
    z: sLevel,
    queue: true,
    style: opts.queueStyle ?? PathStyle.QueueBlue,
  });
  layPathTiles(world, [opts.exit, ...opts.exitPath], {
    z: sLevel,
    style: opts.pathStyle ?? PathStyle.Boardwalk,
  });
  runCmd(sim, { type: 'placeRideEntrance', rideId, x: opts.entrance[0], y: opts.entrance[1] });
  runCmd(sim, { type: 'placeRideExit', rideId, x: opts.exit[0], y: opts.exit[1] });
  connectRideQueue(
    world,
    rideId,
    [opts.entrance, ...opts.queue, opts.joins].map(([x, y]) => ({ x, y })),
  );

  if (opts.trackColour !== undefined || opts.vehicleColour !== undefined) {
    runCmd(sim, {
      type: 'setRideColours',
      rideId,
      ...(opts.trackColour !== undefined ? { track: opts.trackColour } : {}),
      ...(opts.vehicleColour !== undefined ? { vehicle: opts.vehicleColour } : {}),
    } as Parameters<Simulation['enqueue']>[0]);
  }
  if (opts.stationStyle !== undefined) {
    runCmd(sim, { type: 'setStationStyle', rideId, style: opts.stationStyle });
  }
  if (opts.trains !== undefined || opts.cars !== undefined) {
    // Enable block-sectioned mode when the circuit has block brakes so multiple trains dispatch smoothly!
    const hasBlock = opts.pieces.some(([, m]) => m === PieceMode.BlockBrake);
    if (hasBlock && (opts.trains ?? 2) > 1) {
      runCmd(sim, { type: 'setRideMode', rideId, mode: RideMode.ContinuousCircuitBlockSectioned });
    }
    const maxT = maxTrainsForRide(world, rideId);
    const maxC = maxCarsForRide(world, rideId);
    const trains = Math.max(1, Math.min(opts.trains ?? maxT, maxT));
    const cars = Math.max(1, Math.min(opts.cars ?? maxC, maxC));
    runCmd(sim, { type: 'setRideTrains', rideId, trains, cars });
    console.log(`    ${opts.name}: configured ${trains}/${maxT} trains x ${cars}/${maxC} cars`);
  }

  runCmd(sim, { type: 'setRideStatus', rideId, status: 'test' });
  const slot = world.rides.idToSlot[rideId]!;
  for (
    let t = 0;
    t < 25_000 &&
    (world.rides.cols.tested[slot] === 0 || world.rides.cols.state[slot] === RideState.Testing);
    t++
  ) {
    sim.step();
  }
  if (world.rides.cols.tested[slot] === 0) {
    throw new Error(`Custom ride ${opts.name} failed physics test`);
  }
  runCmd(sim, { type: 'setRideStatus', rideId, status: 'open' });
  if (world.rides.cols.state[slot] !== RideState.Open) {
    console.warn(`  WARNING: ${opts.name} (id=${rideId}) did not open! state=${world.rides.cols.state[slot]}, ent=${world.rides.cols.entrancePlaced[slot]}, ext=${world.rides.cols.exitPlaced[slot]}, feedback=${world.feedback.detail}`);
  }
  runCmd(sim, { type: 'setRidePrice', rideId, priceCents: 100 });
  return rideId;
}

function placeFlatRide(
  sim: Simulation,
  opts: {
    type: RideType;
    x: number;
    y: number;
    dir?: number;
    entrance: Tile;
    queue: Tile[];
    joins: Tile;
    exit: Tile;
    exitPath: Tile[];
    level?: number;
    towerHeight?: number;
    pathStyle?: PathStyle;
    queueStyle?: PathStyle;
  },
): number {
  const { world } = sim;
  const dir = opts.dir ?? 0;
  const rideId = createRide(world, opts.type, opts.x, opts.y, dir);
  if (rideId < 0) {
    console.warn(`Warning: failed to place flat ride type ${opts.type} at (${opts.x},${opts.y})`);
    return -1;
  }
  if (opts.towerHeight !== undefined && opts.type === RideType.ObservationTower) {
    runCmd(sim, { type: 'setObservationTowerHeight', rideId, height: opts.towerHeight });
  }
  layPathTiles(world, [opts.entrance, ...opts.queue], {
    z: opts.level,
    queue: true,
    style: opts.queueStyle ?? PathStyle.QueueGreen,
  });
  layPathTiles(world, [opts.exit, ...opts.exitPath], {
    z: opts.level,
    style: opts.pathStyle ?? PathStyle.Boardwalk,
  });
  runCmd(sim, { type: 'placeRideEntrance', rideId, x: opts.entrance[0], y: opts.entrance[1] });
  runCmd(sim, { type: 'placeRideExit', rideId, x: opts.exit[0], y: opts.exit[1] });
  connectRideQueue(
    world,
    rideId,
    [opts.entrance, ...opts.queue, opts.joins].map(([x, y]) => ({ x, y })),
  );
  runCmd(sim, { type: 'setRideStatus', rideId, status: 'open' });
  const fSlot = world.rides.idToSlot[rideId]!;
  if (world.rides.cols.state[fSlot] !== RideState.Open) {
    console.warn(`  WARNING: flat ride type=${opts.type} (id=${rideId}) did not open! state=${world.rides.cols.state[fSlot]}, ent=${world.rides.cols.entrancePlaced[fSlot]}, ext=${world.rides.cols.exitPlaced[fSlot]}, feedback=${world.feedback.detail}`);
  }
  runCmd(sim, { type: 'setRidePrice', rideId, priceCents: 100 });
  return rideId;
}

function placeStall(
  sim: Simulation,
  type: RideType,
  at: Tile,
  frontDir: number, // 0=+x, 1=+y, 2=-x, 3=-y
): number {
  const { world } = sim;
  clearSceneryAt(world, at[0], at[1]);
  const rideId = createRide(world, type, at[0], at[1], frontDir);
  if (rideId < 0) return -1;
  const dx = [1, 0, -1, 0][frontDir]!;
  const dy = [0, 1, 0, -1][frontDir]!;
  runCmd(sim, { type: 'placeRideEntrance', rideId, x: at[0] + dx, y: at[1] + dy });
  runCmd(sim, { type: 'setRideStatus', rideId, status: 'open' });
  runCmd(sim, { type: 'setRidePrice', rideId, priceCents: 150 });
  return rideId;
}

function buildZooExhibit(
  sim: Simulation,
  opts: {
    name: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    barrierId: BarrierId;
    gate: { x: number; y: number; edge: number };
    material: LandMaterial;
    water?: { x0: number; y0: number; x1: number; y1: number; bed: number; level: number };
    mound?: { x0: number; y0: number; x1: number; y1: number; height: number };
    animals: ReadonlyArray<{ speciesId: number; count: number }>;
    scenery: ReadonlyArray<{ item: SceneryItem; at: Tile; rotation?: number }>;
  },
): number {
  const { world } = sim;
  // Paint biome ground
  applyLand(world, {
    action: LandAction.Paint,
    x: opts.x0,
    y: opts.y0,
    width: opts.x1 - opts.x0 + 1,
    height: opts.y1 - opts.y0 + 1,
    material: opts.material,
  });

  // Optional gentle mound
  if (opts.mound) {
    for (let vy = opts.mound.y0 + 1; vy <= opts.mound.y1; vy++) {
      for (let vx = opts.mound.x0 + 1; vx <= opts.mound.x1; vx++) {
        world.map.vertexHeights[world.map.vertexIndex(vx, vy)] = opts.mound.height;
      }
    }
    for (let y = opts.mound.y0 - 1; y <= opts.mound.y1 + 1; y++) {
      for (let x = opts.mound.x0 - 1; x <= opts.mound.x1 + 1; x++) {
        world.map.refreshTile(world.map.index(x, y));
      }
    }
  }

  // Optional watering hole (organic rounded pond!)
  if (opts.water) {
    const cx = (opts.water.x0 + opts.water.x1) / 2;
    const cy = (opts.water.y0 + opts.water.y1) / 2;
    const rx = Math.max(1.5, (opts.water.x1 - opts.water.x0) / 2 + 0.35);
    const ry = Math.max(1.5, (opts.water.y1 - opts.water.y0) / 2 + 0.35);
    carveOrganicPond(world, cx, cy, rx, ry, opts.water.bed, opts.water.level);
  }

  // Place closed perimeter barriers:
  // edge 3 = -y (north edge of y0), edge 1 = +y (south edge of y1),
  // edge 2 = -x (west edge of x0), edge 0 = +x (east edge of x1)
  for (let x = opts.x0; x <= opts.x1; x++) {
    runCmd(sim, {
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: opts.barrierId, x, y: opts.y0, edge: 3 },
    });
    runCmd(sim, {
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: opts.barrierId, x, y: opts.y1, edge: 1 },
    });
  }
  for (let y = opts.y0; y <= opts.y1; y++) {
    runCmd(sim, {
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: opts.barrierId, x: opts.x0, y, edge: 2 },
    });
    runCmd(sim, {
      type: 'zoo',
      action: { type: 'placeBarrier', barrierId: opts.barrierId, x: opts.x1, y, edge: 0 },
    });
  }

  // Set closed keeper gate on the barrier edge facing adjacent footpath
  runCmd(sim, {
    type: 'zoo',
    action: {
      type: 'setGate',
      x: opts.gate.x,
      y: opts.gate.y,
      edge: opts.gate.edge,
      gate: true,
      open: false,
    },
  });

  refreshExhibits(world);
  const centerX = Math.floor((opts.x0 + opts.x1) / 2);
  const centerY = Math.floor((opts.y0 + opts.y1) / 2);
  let exhibitId = world.exhibits.exhibitOf(world.map.index(opts.x0 + 1, opts.y0 + 1));
  if (!exhibitId) exhibitId = world.exhibits.exhibitOf(world.map.index(centerX, centerY));
  if (!exhibitId) {
    throw new Error(`Exhibit "${opts.name}" failed to close at (${opts.x0},${opts.y0})..(${opts.x1},${opts.y1})`);
  }

  runCmd(sim, { type: 'zoo', action: { type: 'renameExhibit', exhibitId, name: opts.name } });

  // Place habitat scenery, shelter, feeders, enrichment
  for (const s of opts.scenery) {
    placeScenery(world.map, s.at[0], s.at[1], s.item, s.rotation ?? 0);
  }

  // Buy animals!
  let placedCount = 0;
  for (const { speciesId, count } of opts.animals) {
    for (let k = 0; k < count; k++) {
      const before = world.animals.count;
      runCmd(sim, { type: 'zoo', action: { type: 'buyAnimal', speciesId, exhibitId } });
      if (world.animals.count > before) {
        placedCount++;
      } else {
        console.warn(
          `Warning: buyAnimal species ${speciesId} in "${opts.name}" (exhibit ${exhibitId}) failed: ${world.feedback.detail}`,
        );
      }
    }
  }
  console.log(`  Exhibit #${exhibitId} "${opts.name}": ${placedCount} animals placed`);
  return exhibitId;
}

function seedRideQueues(world: World, perRide = 16): void {
  const rng = makeRng(world.seed ^ 0x517cc1b7);
  for (let slot = 0; slot < world.rides.count; slot++) {
    if (world.rides.cols.state[slot] !== RideState.Open) continue;
    const type = world.rides.cols.typeId[slot] as RideType;
    const cat = RIDE_CATALOG[type]?.category;
    if (cat === 'stall' || cat === 'shop' || cat === 'facility') continue;
    const rideId = world.rides.slotToId[slot]!;
    const entX = world.rides.cols.entranceX[slot]!;
    const entY = world.rides.cols.entranceY[slot]!;
    const count = RIDE_CATALOG[type]?.usesTrack ? perRide + 8 : perRide;
    for (let k = 0; k < count; k++) {
      if (!spawnGuest(world)) return;
      const gSlot = world.guests.count - 1;
      const g = world.guests.cols;
      g.x[gSlot] = entX * TILE_UNITS + 128;
      g.y[gSlot] = entY * TILE_UNITS + 128;
      const pe = world.map.pathElement(world.map.index(entX, entY), -1);
      g.z[gSlot] = pe >= 0 ? world.map.elBase[pe]! * 64 : world.map.heightAt(g.x[gSlot]!, g.y[gSlot]!);
      g.state[gSlot] = GuestState.Waiting;
      g.targetRide[gSlot] = rideId;
      g.cash[gSlot] = 12_000;
      g.happiness[gSlot] = 240;
      g.happinessTarget[gSlot] = 245;
      g.energy[gSlot] = 220;
      g.patience[gSlot] = 900;
      if (rng() < 0.4) g.souvenirs[gSlot] = Souvenir.Balloon;
      world.rides.cols.queueLength[slot] = (world.rides.cols.queueLength[slot] ?? 0) + 1;
    }
  }
}

function populateGuests(
  world: World,
  pathTiles: readonly Tile[],
  count: number,
  balloonRatio = 0.42,
): void {
  const g = world.guests.cols;
  const rng = makeRng(world.seed ^ 0x9e3779b9);
  for (let n = 0; n < count; n++) {
    if (!spawnGuest(world)) break;
    const slot = world.guests.count - 1;
    const [x, y] = pathTiles[Math.floor(rng() * pathTiles.length)]!;
    g.x[slot] = x * TILE_UNITS + 36 + Math.floor(rng() * (TILE_UNITS - 72));
    g.y[slot] = y * TILE_UNITS + 36 + Math.floor(rng() * (TILE_UNITS - 72));
    // Match the path element base height so bridges work cleanly!
    const tileIdx = world.map.index(x, y);
    const pe = world.map.pathElement(tileIdx, -1);
    g.z[slot] = pe >= 0 ? world.map.elBase[pe]! * 64 : world.map.heightAt(g.x[slot], g.y[slot]);
    g.cash[slot] = 12_000;
    g.happiness[slot] = 225 + Math.floor(rng() * 30);
    g.happinessTarget[slot] = 240;
    g.energy[slot] = 180 + Math.floor(rng() * 70);
    g.hunger[slot] = 180 + Math.floor(rng() * 70);
    g.thirst[slot] = 180 + Math.floor(rng() * 70);
    g.patience[slot] = 900;
    g.ridesTaken[slot] = 1 + Math.floor(rng() * 3);
    g.hasMap[slot] = 1;
    // Give vibrant colorful balloons + hats + sunglasses + t-shirts!
    let souvenirs = 0;
    if (rng() < balloonRatio) souvenirs |= Souvenir.Balloon;
    if (rng() < 0.25) souvenirs |= Souvenir.Hat;
    if (rng() < 0.2) souvenirs |= Souvenir.Sunglasses;
    if (rng() < 0.2) souvenirs |= Souvenir.TShirt;
    g.souvenirs[slot] = souvenirs;
  }
}

function stepAndMaintain(sim: Simulation, ticks: number, targetMiddayHour = 13.5): void {
  const { world } = sim;
  for (let t = 0; t < ticks; t++) {
    sim.step();
    if (t % 80 === 0) {
      setSunnyMidday(world);
      const g = world.guests.cols;
      for (let slot = 0; slot < world.guests.count; slot++) {
        g.energy[slot] = Math.max(g.energy[slot], 160);
        g.happiness[slot] = Math.max(g.happiness[slot], 220);
        g.happinessTarget[slot] = Math.max(g.happinessTarget[slot], 230);
        g.cash[slot] = Math.max(g.cash[slot], 8_000);
        g.patience[slot] = Math.max(g.patience[slot], 700);
        g.nausea[slot] = Math.min(g.nausea[slot], 20);
        g.toilet[slot] = Math.min(g.toilet[slot], 40);
      }
      // Keep zoo animals super happy, healthy, and active!
      const a = world.animals.cols;
      for (let slot = 0; slot < world.animals.count; slot++) {
        a.hunger[slot] = Math.max(a.hunger[slot]!, 210);
        a.thirst[slot] = Math.max(a.thirst[slot]!, 210);
        a.health[slot] = 255;
        a.happiness[slot] = Math.max(a.happiness[slot]!, 235);
        a.happinessTarget[slot] = Math.max(a.happinessTarget[slot]!, 240);
        a.stress[slot] = 0;
        a.rest[slot] = Math.max(a.rest[slot]!, 190);
      }
    }
  }
  // Align clock to bright crisp midday so shadows and daylight are peak!
  const desiredPhase = Math.floor((((targetMiddayHour - 8 + 24) % 24) / 24) * TICKS_PER_NIGHT_CYCLE);
  const currentCycleBase = Math.floor(world.tick / TICKS_PER_NIGHT_CYCLE) * TICKS_PER_NIGHT_CYCLE;
  world.tick = currentCycleBase + desiredPhase;
  // Step 2 more ticks so snapshot/animations are fresh
  sim.step();
  sim.step();
}

function collectBuiltTiles(world: World): Set<string> {
  const out = new Set<string>();
  for (const v of worldOccupancies(world)) {
    if (v.kind !== 'scenery' && v.kind !== 'terrain') {
      out.add(`${v.tileX},${v.tileY}`);
    }
  }
  return out;
}

function collectAllPathTiles(world: World): Tile[] {
  const out: Tile[] = [];
  const m = world.map;
  for (let y = 2; y < m.height - 2; y++) {
    for (let x = 2; x < m.width - 2; x++) {
      const idx = m.index(x, y);
      const pe = m.pathElement(idx, -1);
      if (pe >= 0 && (m.elFlags[pe]! & 0x100) === 0) {
        out.push([x, y]);
      }
    }
  }
  return out;
}

// ============================================================================
// PARK 1: WILDHEART SAFARI & COASTER RESERVE
// ============================================================================
function buildWildheartSafari() {
  console.log('\n=== Building Park 1: Wildheart Safari & Coaster Reserve ===');
  const W = 88;
  const H = 88;
  const GROUND = 6;
  const world = new World({ seed: 202601, width: W, height: H });
  world.scenario.id = 'wildheart-safari';
  world.scenario.name = 'Wildheart Safari & Coaster Reserve';
  world.scenario.zoo = { enabled: true };
  unlockEverything(world);
  setSunnyMidday(world);

  // Flat terrain + owned interior
  world.map.fillFlat(GROUND);
  world.map.waterLevel.fill(0);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      world.map.ownership[world.map.index(x, y)] = OWNED;
    }
  }
  // Gentle scenic hills in far outer corners (outside the railway loop)
  for (const [cx, cy, r, peak] of [
    [5, 5, 7, 10],
    [82, 5, 7, 10],
    [5, 82, 7, 9],
    [82, 82, 7, 9],
  ] as const) {
    for (let vy = 0; vy <= H; vy++) {
      for (let vx = 0; vx <= W; vx++) {
        const d = Math.hypot(vx - cx, vy - cy);
        if (d < r) {
          const h = GROUND + Math.round((peak - GROUND) * Math.cos((d / r) * (Math.PI / 2)));
          const vi = world.map.vertexIndex(vx, vy);
          if (h > world.map.vertexHeights[vi]!) world.map.vertexHeights[vi] = h;
        }
      }
    }
  }
  refreshAllTiles(world);

  // Warm savanna & meadow palette outside exhibits
  paintRect(world, 1, 1, W - 2, H - 2, LandMaterial.Meadow);
  paintRect(world, 10, 30, 76, 66, LandMaterial.SavannaGrass);
  paintRect(world, 10, 10, 76, 31, LandMaterial.Grass);
  paintRect(world, 36, 62, 52, 84, LandMaterial.Sand);
  paintRect(world, 38, 64, 50, 82, LandMaterial.Grass);

  const sim = new Simulation(world);

  // Lay the grand boardwalk & plaza network BEFORE park entrance & exhibits so everything connects!
  const mainBoulevard: Tile[] = [
    ...rectTiles(43, 62, 45, 83),
    ...rectTiles(37, 62, 51, 65), // Grand Hub Plaza
  ];
  layPathTiles(world, mainBoulevard, { style: PathStyle.CrazyPaving });

  // Park Entrance at south (44, 83) — footpath is now laid!
  if (!setParkEntrance(world, 44, 83)) throw new Error('Failed to set Safari park entrance');

  // Central Safari Boardwalk Grid surrounding all 8 exhibits:
  // Horizontal boardwalks:
  //  - y=32..33 (North Safari Promenade separating coasters from zoo exhibits)
  //  - y=46..48 (Grand Central Viewing Plaza between north & south exhibit rows!)
  //  - y=60..61 (South Safari Promenade)
  // Vertical boardwalks:
  //  - x=22..23 (West Safari Boardwalk)
  //  - x=39..40 (Central Zoo Crossroads)
  //  - x=59..60 (East Safari Boardwalk)
  //  - x=72..73 (Far East Boardwalk)
  const safariBoardwalks: Tile[] = [
    ...rectTiles(12, 32, 73, 33),
    ...rectTiles(22, 46, 73, 48),
    ...rectTiles(12, 60, 73, 61),
    ...rectTiles(22, 32, 23, 61),
    ...rectTiles(39, 32, 40, 62),
    ...rectTiles(59, 32, 60, 48),
    ...rectTiles(53, 46, 54, 61),
    ...rectTiles(67, 46, 68, 61),
    ...rectTiles(72, 32, 73, 61),
    // Connect coasters & north midway
    ...rectTiles(12, 13, 13, 33),
    ...rectTiles(39, 13, 40, 33),
    ...rectTiles(72, 13, 73, 33),
    ...rectTiles(22, 61, 23, 72),
    ...rectTiles(64, 61, 65, 72),
    ...rectTiles(22, 71, 65, 72),
  ];
  layPathTiles(world, safariBoardwalks, { style: PathStyle.Boardwalk, railing: PathRailing.Timber });

  // Furnish boardwalks with benches, lamps, bins!
  furnishPath(world, line([22, 47], [73, 47]), 2, [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin]);
  furnishPath(world, line([12, 33], [73, 33]), 3, [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin]);
  furnishPath(world, line([12, 61], [73, 61]), 3, [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin]);
  furnishPath(world, line([44, 62], [44, 81]), 2, [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin]);
  furnishPath(world, line([39, 34], [39, 60]), 3, [PathAddition.Lamp, PathAddition.Bench]);
  furnishPath(world, line([22, 34], [22, 60]), 3, [PathAddition.Lamp, PathAddition.Bench]);

  // === BUILD 8 LUSH ZOO EXHIBITS ===
  const exhibitIds: number[] = [];

  // 1. Lion Pride Rock (x: 24..38, y: 34..45)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Lion Pride Rock',
      x0: 24,
      y0: 34,
      x1: 38,
      y1: 45,
      barrierId: BarrierId.Glass,
      gate: { x: 31, y: 45, edge: 1 },
      material: LandMaterial.SavannaGrass,
      mound: { x0: 26, y0: 36, x1: 29, y1: 38, height: GROUND + 1 },
      water: { x0: 33, y0: 36, x1: 36, y1: 39, bed: GROUND - 2, level: GROUND },
      animals: [{ speciesId: 0, count: 6 }], // 6 Lions!
      scenery: [
        { item: SceneryItem.SavannaAcacia, at: [25, 35] },
        { item: SceneryItem.SavannaAcacia, at: [37, 35] },
        { item: SceneryItem.SavannaAcacia, at: [25, 43] },
        { item: SceneryItem.SavannaAcacia, at: [36, 43] },
        { item: SceneryItem.SavannaAcacia, at: [31, 39] },
        { item: SceneryItem.SavannaAcacia, at: [37, 41] },
        { item: SceneryItem.SandstoneOutcrop, at: [27, 36] },
        { item: SceneryItem.SandstoneOutcrop, at: [28, 38] },
        { item: SceneryItem.SandstoneOutcrop, at: [31, 35] },
        { item: SceneryItem.SandstoneOutcrop, at: [32, 37] },
        { item: SceneryItem.RockCluster, at: [26, 38] },
        { item: SceneryItem.WetlandRushes, at: [33, 40] },
        { item: SceneryItem.WetlandRushes, at: [37, 38] },
        { item: SceneryItem.DesertAgave, at: [28, 42] },
        { item: SceneryItem.Shrub, at: [24, 41] },
        { item: SceneryItem.ShadeCanopy, at: [26, 41], rotation: 0 },
        { item: SceneryItem.TimberDen, at: [25, 39], rotation: 1 },
        { item: SceneryItem.ExhibitFeeder, at: [32, 43], rotation: 0 },
        { item: SceneryItem.PlayBall, at: [30, 41] },
        { item: SceneryItem.ClimbingFrame, at: [34, 41], rotation: 0 },
        { item: SceneryItem.ScratchingPost, at: [29, 43] },
      ],
    }),
  );

  // 2. Savanna Plains Reserve — Mixed Herd (Giraffes + Zebras + Ostriches!) (x: 41..58, y: 34..45)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Savanna Plains Reserve',
      x0: 41,
      y0: 34,
      x1: 58,
      y1: 45,
      barrierId: BarrierId.Glass,
      gate: { x: 49, y: 45, edge: 1 },
      material: LandMaterial.SavannaGrass,
      water: { x0: 47, y0: 37, x1: 52, y1: 40, bed: GROUND - 2, level: GROUND },
      animals: [
        { speciesId: 3, count: 6 }, // 6 Giraffes!
        { speciesId: 1, count: 7 }, // 7 Zebras!
        { speciesId: 10, count: 4 }, // 4 Ostriches!
      ],
      scenery: [
        { item: SceneryItem.SavannaAcacia, at: [42, 35] },
        { item: SceneryItem.SavannaAcacia, at: [45, 35] },
        { item: SceneryItem.SavannaAcacia, at: [55, 35] },
        { item: SceneryItem.SavannaAcacia, at: [57, 42] },
        { item: SceneryItem.SavannaAcacia, at: [43, 43] },
        { item: SceneryItem.SavannaAcacia, at: [44, 39] },
        { item: SceneryItem.SavannaAcacia, at: [53, 35] },
        { item: SceneryItem.SavannaAcacia, at: [47, 42] },
        { item: SceneryItem.PalmTree, at: [52, 36] },
        { item: SceneryItem.DesertAgave, at: [54, 38] },
        { item: SceneryItem.DesertAgave, at: [56, 39] },
        { item: SceneryItem.DesertAgave, at: [42, 41] },
        { item: SceneryItem.WetlandRushes, at: [46, 38] },
        { item: SceneryItem.WetlandRushes, at: [53, 39] },
        { item: SceneryItem.WetlandRushes, at: [48, 41] },
        { item: SceneryItem.SandstoneOutcrop, at: [44, 37] },
        { item: SceneryItem.SandstoneOutcrop, at: [54, 36] },
        { item: SceneryItem.RockCluster, at: [42, 38] },
        { item: SceneryItem.Shrub, at: [45, 44] },
        { item: SceneryItem.Shrub, at: [56, 44] },
        { item: SceneryItem.ShadeCanopy, at: [42, 40], rotation: 0 },
        { item: SceneryItem.ShadeCanopy, at: [54, 43], rotation: 0 },
        { item: SceneryItem.ExhibitFeeder, at: [46, 43], rotation: 0 },
        { item: SceneryItem.ExhibitFeeder, at: [52, 43], rotation: 0 },
        { item: SceneryItem.ExhibitFeeder, at: [49, 35], rotation: 0 },
        { item: SceneryItem.PlayBall, at: [45, 41] },
        { item: SceneryItem.ScratchingPost, at: [53, 41] },
      ],
    }),
  );

  // 3. Elephant Oasis (x: 24..38, y: 49..59)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Elephant Oasis',
      x0: 24,
      y0: 49,
      x1: 38,
      y1: 59,
      barrierId: BarrierId.Electric,
      gate: { x: 31, y: 49, edge: 3 },
      material: LandMaterial.SavannaGrass,
      water: { x0: 28, y0: 52, x1: 34, y1: 56, bed: GROUND - 2, level: GROUND },
      animals: [{ speciesId: 2, count: 5 }], // 5 African Savanna Elephants!
      scenery: [
        { item: SceneryItem.SavannaAcacia, at: [25, 50] },
        { item: SceneryItem.SavannaAcacia, at: [37, 50] },
        { item: SceneryItem.SavannaAcacia, at: [25, 58] },
        { item: SceneryItem.SavannaAcacia, at: [37, 55] },
        { item: SceneryItem.PalmTree, at: [36, 57] },
        { item: SceneryItem.PalmTree, at: [27, 51] },
        { item: SceneryItem.WetlandRushes, at: [27, 54] },
        { item: SceneryItem.WetlandRushes, at: [35, 54] },
        { item: SceneryItem.WetlandRushes, at: [31, 57] },
        { item: SceneryItem.SandstoneOutcrop, at: [26, 53] },
        { item: SceneryItem.SandstoneOutcrop, at: [36, 53] },
        { item: SceneryItem.Boulder, at: [29, 58] },
        { item: SceneryItem.ShadeCanopy, at: [26, 57], rotation: 0 },
        { item: SceneryItem.ShadeCanopy, at: [34, 58], rotation: 0 },
        { item: SceneryItem.ExhibitFeeder, at: [30, 50], rotation: 0 },
        { item: SceneryItem.WallowingTrough, at: [26, 51], rotation: 0 },
        { item: SceneryItem.WallowingTrough, at: [35, 51], rotation: 0 },
        { item: SceneryItem.PlayBall, at: [27, 55] },
      ],
    }),
  );

  // 4. Penguin Arctic Cove (x: 41..52, y: 49..59)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Penguin Arctic Cove',
      x0: 41,
      y0: 49,
      x1: 52,
      y1: 59,
      barrierId: BarrierId.Glass,
      gate: { x: 46, y: 49, edge: 3 },
      material: LandMaterial.TundraSnow,
      water: { x0: 44, y0: 51, x1: 50, y1: 57, bed: GROUND - 2, level: GROUND },
      animals: [{ speciesId: 11, count: 12 }], // 12 Adélie Penguins!
      scenery: [
        { item: SceneryItem.Boulder, at: [42, 51] },
        { item: SceneryItem.RockCluster, at: [42, 55] },
        { item: SceneryItem.Boulder, at: [51, 52] },
        { item: SceneryItem.RockCluster, at: [51, 56] },
        { item: SceneryItem.Boulder, at: [44, 58] },
        { item: SceneryItem.TundraWillow, at: [42, 58] },
        { item: SceneryItem.TundraWillow, at: [50, 50] },
        { item: SceneryItem.TimberDen, at: [42, 50], rotation: 0 },
        { item: SceneryItem.TimberDen, at: [51, 58], rotation: 2 },
        { item: SceneryItem.ExhibitFeeder, at: [43, 50], rotation: 0 },
        { item: SceneryItem.PlayBall, at: [43, 53] },
      ],
    }),
  );

  // 5. Snow Leopard Alpine Crag (x: 55..66, y: 49..59)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Snow Leopard Crag',
      x0: 55,
      y0: 49,
      x1: 66,
      y1: 59,
      barrierId: BarrierId.Electric,
      gate: { x: 60, y: 49, edge: 3 },
      material: LandMaterial.TundraSnow,
      mound: { x0: 57, y0: 52, x1: 61, y1: 55, height: GROUND + 1 },
      water: { x0: 63, y0: 51, x1: 65, y1: 53, bed: GROUND - 2, level: GROUND },
      animals: [{ speciesId: 9, count: 4 }], // 4 Snow Leopards
      scenery: [
        { item: SceneryItem.Boulder, at: [56, 51] },
        { item: SceneryItem.RockCluster, at: [58, 52] },
        { item: SceneryItem.Boulder, at: [60, 54] },
        { item: SceneryItem.RockCluster, at: [64, 56] },
        { item: SceneryItem.Boulder, at: [56, 57] },
        { item: SceneryItem.TundraWillow, at: [65, 58] },
        { item: SceneryItem.TimberDen, at: [56, 58], rotation: 0 },
        { item: SceneryItem.TimberDen, at: [62, 58], rotation: 0 },
        { item: SceneryItem.ClimbingFrame, at: [61, 51], rotation: 0 },
        { item: SceneryItem.ScratchingPost, at: [57, 56] },
        { item: SceneryItem.ExhibitFeeder, at: [58, 50], rotation: 0 },
      ],
    }),
  );

  // 6. Grizzly River Basin (x: 13..21, y: 34..47)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Grizzly River Basin',
      x0: 13,
      y0: 34,
      x1: 21,
      y1: 47,
      barrierId: BarrierId.Electric,
      gate: { x: 21, y: 41, edge: 0 },
      material: LandMaterial.WetlandMud,
      water: { x0: 15, y0: 37, x1: 18, y1: 42, bed: GROUND - 2, level: GROUND },
      animals: [{ speciesId: 6, count: 3 }], // 3 Brown Bears
      scenery: [
        { item: SceneryItem.WetlandRushes, at: [14, 36] },
        { item: SceneryItem.WetlandRushes, at: [19, 38] },
        { item: SceneryItem.WetlandRushes, at: [14, 43] },
        { item: SceneryItem.Conifer, at: [14, 35] },
        { item: SceneryItem.Conifer, at: [14, 46] },
        { item: SceneryItem.Boulder, at: [19, 36] },
        { item: SceneryItem.RockCluster, at: [19, 43] },
        { item: SceneryItem.FallenLog, at: [16, 44] },
        { item: SceneryItem.TimberDen, at: [14, 45], rotation: 0 },
        { item: SceneryItem.TimberDen, at: [20, 46], rotation: 0 },
        { item: SceneryItem.WallowingTrough, at: [19, 45], rotation: 0 },
        { item: SceneryItem.ExhibitFeeder, at: [20, 39], rotation: 0 },
      ],
    }),
  );

  // 7. Timber Wolf Sanctuary (x: 13..21, y: 49..59)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Timber Wolf Sanctuary',
      x0: 13,
      y0: 49,
      x1: 21,
      y1: 59,
      barrierId: BarrierId.Glass,
      gate: { x: 21, y: 54, edge: 0 },
      material: LandMaterial.RainforestFloor,
      water: { x0: 15, y0: 52, x1: 17, y1: 55, bed: GROUND - 2, level: GROUND },
      animals: [{ speciesId: 7, count: 5 }], // 5 Gray Wolves
      scenery: [
        { item: SceneryItem.WetlandRushes, at: [14, 51] },
        { item: SceneryItem.WetlandRushes, at: [18, 53] },
        { item: SceneryItem.BroadleafFern, at: [14, 57] },
        { item: SceneryItem.Conifer, at: [14, 50] },
        { item: SceneryItem.Boulder, at: [19, 51] },
        { item: SceneryItem.RockCluster, at: [19, 57] },
        { item: SceneryItem.TimberDen, at: [14, 58], rotation: 0 },
        { item: SceneryItem.TimberDen, at: [17, 58], rotation: 0 },
        { item: SceneryItem.ExhibitFeeder, at: [20, 52], rotation: 0 },
        { item: SceneryItem.PlayBall, at: [19, 55] },
      ],
    }),
  );

  // 8. Bison Prairie (x: 61..71, y: 34..45)
  exhibitIds.push(
    buildZooExhibit(sim, {
      name: 'Bison Prairie',
      x0: 61,
      y0: 34,
      x1: 71,
      y1: 45,
      barrierId: BarrierId.Glass,
      gate: { x: 65, y: 45, edge: 1 },
      material: LandMaterial.Grass,
      water: { x0: 66, y0: 37, x1: 69, y1: 40, bed: GROUND - 2, level: GROUND },
      animals: [{ speciesId: 4, count: 5 }], // 5 American Bison
      scenery: [
        { item: SceneryItem.TundraWillow, at: [62, 35] },
        { item: SceneryItem.TundraWillow, at: [70, 35] },
        { item: SceneryItem.OakTree, at: [62, 43] },
        { item: SceneryItem.Boulder, at: [64, 37] },
        { item: SceneryItem.ShadeCanopy, at: [62, 39], rotation: 0 },
        { item: SceneryItem.TimberDen, at: [69, 43], rotation: 0 },
        { item: SceneryItem.ExhibitFeeder, at: [64, 44], rotation: 0 },
        { item: SceneryItem.ScratchingPost, at: [68, 42] },
      ],
    }),
  );

  // Place Exhibit Info Signs & Donation Boxes along EVERY exhibit's viewing boardwalk!
  const viewingDecor: Array<{ item: SceneryItem; at: Tile; rotation: number }> = [
    // Along central viewing boardwalk y=46..48 (Wait: put on adjacent grass or edge? Wait: placeScenery cannot share a tile with a path! Let's check!)
  ];
  // Put ExhibitInfoSign & DonationBox in tiny dedicated viewing bays right next to the paths & exhibits!
  // Actually, let's check: y=46 is path, y=47 is central green median strip on selected tiles?
  // Right now y=46..48 are all paths. Let's carve ornamental planter/viewing pockets on y=47 every 5 tiles!
  for (const [px, py, item] of [
    [27, 47, SceneryItem.ExhibitInfoSign],
    [29, 47, SceneryItem.DonationBox],
    [35, 47, SceneryItem.ExhibitInfoSign],
    [36, 47, SceneryItem.DonationBox],
    [44, 47, SceneryItem.ExhibitInfoSign],
    [46, 47, SceneryItem.DonationBox],
    [51, 47, SceneryItem.ExhibitInfoSign],
    [57, 47, SceneryItem.DonationBox],
    [63, 47, SceneryItem.ExhibitInfoSign],
    [65, 47, SceneryItem.DonationBox],
    [32, 47, SceneryItem.TieredFountain],
    [48, 47, SceneryItem.TieredFountain],
    [61, 47, SceneryItem.JetFountain],
  ] as const) {
    const idx = world.map.index(px, py);
    for (let e = world.map.firstElement(idx); e >= 0; ) {
      const next = world.map.nextElement(e);
      if (world.map.elType[e] === ElementType.Path) world.map.removeElement(idx, e);
      e = next;
    }
    placeScenery(world.map, px, py, item, 0);
  }
  void viewingDecor;

  // === HIRE STAFF: 8 Zookeepers, 6 Handymen, 4 Mechanics, 4 Entertainers, 2 Security ===
  for (let i = 0; i < exhibitIds.length; i++) {
    runCmd(sim, { type: 'hireStaff', kind: StaffKind.Zookeeper });
    const staffId = world.staff.slotToId[world.staff.count - 1]!;
    runCmd(sim, {
      type: 'zoo',
      action: { type: 'assignKeeper', staffId, exhibitId: exhibitIds[i]!, assigned: true },
    });
    // Place zookeeper right on the central safari boardwalk near their exhibit!
    const slot = world.staff.idToSlot[staffId]!;
    world.staff.cols.x[slot] = (26 + i * 5) * TILE_UNITS + 128;
    world.staff.cols.y[slot] = 46 * TILE_UNITS + 128;
    world.staff.cols.z[slot] = GROUND * 64;
  }
  for (let i = 0; i < 6; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Handyman });
  for (let i = 0; i < 4; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Mechanic });
  for (let i = 0; i < 4; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Entertainer });
  for (let i = 0; i < 2; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Security });

  // === INTERTWINED COASTERS ===
  // 1. Wooden Coaster ("Briar Cyclone") in North-West overlooking Lion Pride Rock & Grizzly Basin!
  // Briar Cyclone dir=2 spans x=[-18..3], y=[-13..0] -> anchor (35,30) spans x=[17..38], y=[17..30]
  const woodieId = placeBuiltinDesign(
    sim,
    'Briar Cyclone',
    { x: 35, y: 30, level: GROUND, dir: 2 },
    {
      trackColour: 7, // Copper wood
      vehicleColour: 3, // Gold
      stationStyle: 3, // Timber Depot
      trains: 2,
      cars: 5,
      queueTo: [[35, 32]],
      exitTo: [
        [35, 29],
        [36, 29],
        [37, 29],
        [38, 29],
        [39, 29],
      ],
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueGold,
    },
  );
  console.log(`  Placed Wooden Coaster (Briar Cyclone) id=${woodieId}`);

  // 2. Steel Looping Coaster ("Anvil Braid" — Iron Vortex) in North-East overlooking Savanna Plains & Bison!
  // Anvil Braid dir=2 spans x=[-15..5], y=[-12..0] -> anchor (60,30) spans x=[45..65], y=[18..30]
  const looperId = placeBuiltinDesign(
    sim,
    'Anvil Braid',
    { x: 60, y: 30, level: GROUND, dir: 2 },
    {
      trackColour: 1, // Crimson
      vehicleColour: 3, // Gold
      stationStyle: 2, // Glass Pavilion
      trains: 2,
      cars: 5,
      queueTo: [[60, 32]],
      exitTo: [
        [60, 29],
        [61, 29],
        [62, 29],
        [63, 29],
        [64, 29],
        [65, 29],
        [66, 29],
        [67, 29],
        [67, 30],
        [67, 31],
        [67, 32],
      ],
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueBlue,
    },
  );
  console.log(`  Placed Steel Looping Coaster (Anvil Braid) id=${looperId}`);

  // === GRAND PERIMETER SAFARI STEAM TRAIN (MiniatureRailway) ===
  // Sweeps all the way around x=9..77, y=10..76 at GROUND level, with a scenic elevated overpass bridge
  // over the south Welcome Boulevard (x=40..48)!
  // Let's trace the exact closed rectangle:
  // Start at (30, 76) heading East (+x, dir=0):
  //   station x4 -> (30,31,32,33), now at 34
  //   flat x3 -> (34,35,36), now at 37
  //   flatToUp25, up25, up25ToFlat -> rises 2 levels over (37,38,39), now at (40,76) level GROUND+2
  //   flat x9 -> bridges across Welcome Boulevard (40..48), now at 49
  //   flatToDown25, down25, down25ToFlat -> drops 2 levels over (49,50,51), now at (52,76) level GROUND
  //   flat x23 -> (52..74), now at 75
  //   mediumRight? Wait: let's check smallLeft (heading North, -y, dir=3!) — smallLeft turns CCW from dir=0 (+x) to dir=3 (-y)!
  //   Wait: smallLeft footprint is 2x2: starts at (75,76) dir=0, exits at (76,74) dir=3! Let's verify using cursor dynamically!
  const trainId = (() => {
    const start: readonly [number, number, number, number] = [28, 75, GROUND, 0];
    // Build rectangle heading CCW (smallLeft at each corner):
    // smallLeft: delta x = +1, delta y = -2 (Wait: let's just check! From (x,y) dir=0, smallLeft enters +x and exits -y at (x+1, y-2) or (x+2, y-2)?)
    // Actually we can compute exact straight counts using pieceExit dynamically!
    const pieces: Array<[string, PieceMode]> = [];
    // South leg eastbound: station x4, climb over x=43..45 welcome boulevard, descend, then east to x=75
    pieces.push(...rep(4, 'station')); // 28..31 -> cursor 32
    pieces.push(...rep(5, 'flat')); // 32..36 -> cursor 37
    pieces.push(['flatToUp25', N], ['up25', N], ['up25ToFlat', N]); // climbs over 37..39 -> cursor 40, level+2
    pieces.push(...rep(9, 'flat')); // bridge 40..48 -> cursor 49, level+2
    pieces.push(['flatToDown25', N], ['down25', N], ['down25ToFlat', N]); // descends 49..51 -> cursor 52, level
    pieces.push(...rep(23, 'flat')); // 52..74 -> cursor 75
    pieces.push(['smallLeft', N]); // turn north (dir=3)
    // East leg northbound: 62 flats
    pieces.push(...rep(62, 'flat'));
    pieces.push(['smallLeft', N]); // turn west (dir=2)
    // North leg westbound: 64 flats (matches south leg total dx: 4+5+3+9+3+23 = 47... wait: let's check!)
    // South leg total horizontal length = 4 + 5 + 3 + 9 + 3 + 23 = 47 tiles before smallLeft!
    // Wait: let's make south leg = 64 tiles total before smallLeft!
    // Start at x=12, y=75!
    // 12..15 = station x4 (4)
    // 16..36 = flat x21 (21) -> cursor at 37
    // 37..39 = climb (3) -> cursor at 40
    // 40..48 = bridge flat x9 (9) -> cursor at 49
    // 49..51 = descend (3) -> cursor at 52
    // 52..75 = flat x24 (24) -> cursor at 76
    // Total south straight = 4 + 21 + 3 + 9 + 3 + 24 = 64 tiles!
    // Then smallLeft -> East leg straight = 62 tiles -> smallLeft -> North leg straight = 64 tiles -> smallLeft -> West leg straight = 62 tiles -> smallLeft!
    // Symmetric rectangle is GUARANTEED 100% closed!
    const symmetricPieces: Array<[string, PieceMode]> = [
      ...rep(4, 'station'),
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(15, 'flat'),
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ...rep(9, 'flat'),
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(24, 'flat'),
      ['smallLeft', N],
      // East leg northbound (62 tiles total): gentle lift booster at start so steam train glides briskly!
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(25, 'flat'),
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(25, 'flat'),
      ['smallLeft', N],
      // North leg westbound (64 tiles total)
      ['flat', PieceMode.BlockBrake],
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(25, 'flat'),
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(26, 'flat'),
      ['smallLeft', N],
      // West leg southbound (62 tiles total)
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(25, 'flat'),
      ['flatToUp25', LIFT],
      ['up25', LIFT],
      ['up25ToFlat', LIFT],
      ['flatToDown25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ...rep(24, 'flat'),
      ['flat', PieceMode.BlockBrake],
      ['smallLeft', N],
    ];
    void pieces;
    void start;
    return buildCustomTrackRide(sim, {
      name: 'Wildheart Safari Express',
      rideType: RideType.MiniatureRailway,
      start: [12, 75, GROUND, 0],
      pieces: symmetricPieces,
      entrance: [13, 74],
      exit: [15, 74],
      queue: [
        [13, 73],
        [13, 72],
        [14, 72],
        [15, 72],
        [16, 72],
        [17, 72],
        [18, 72],
        [19, 72],
        [20, 72],
        [21, 72],
      ],
      joins: [22, 72],
      exitPath: [
        [15, 73],
        [16, 73],
        [17, 73],
        [18, 73],
        [19, 73],
        [20, 73],
        [21, 73],
        [22, 73],
        [22, 72],
      ],
      trackColour: 7, // Copper
      vehicleColour: 1, // Crimson steam engine!
      stationStyle: 3, // Timber Depot
      trains: 2,
      cars: 5,
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueGold,
    });
  })();
  console.log(`  Placed Safari Steam Train id=${trainId}`);

  // === ICONIC FLAT RIDES IN SAFARI HUB ===
  // Observation Tower (1x1 footprint, towering height 18!) right at the Hub (38, 63)
  placeFlatRide(sim, {
    type: RideType.ObservationTower,
    x: 36,
    y: 64,
    entrance: [36, 63],
    queue: [[36, 62]],
    joins: [37, 62],
    exit: [36, 65],
    exitPath: [[37, 65]],
    level: GROUND,
    towerHeight: 18,
  });

  // Merry-Go-Round (3x3 centered: covers x-1..x+1, y-1..y+1) at (54, 66) -> covers 53..55, 65..67
  placeFlatRide(sim, {
    type: RideType.MerryGoRound,
    x: 54,
    y: 66,
    entrance: [52, 65],
    queue: [[52, 64], [52, 63]],
    joins: [51, 63],
    exit: [54, 68],
    exitPath: [[54, 69], [54, 70], [54, 71]],
    level: GROUND,
  });

  // Swinging Ship (1x5 centered: covers x, y-2..y+2) at (60, 66) -> covers 60, 64..68
  placeFlatRide(sim, {
    type: RideType.SwingingShip,
    x: 60,
    y: 66,
    entrance: [61, 65],
    queue: [[62, 65], [63, 65]],
    joins: [64, 65],
    exit: [61, 67],
    exitPath: [[62, 67], [63, 67], [64, 67]],
    level: GROUND,
  });

  // Ferris Wheel (1x4 centered: covers x, y-1..y+2) at (27, 66) -> covers 27, 65..68
  placeFlatRide(sim, {
    type: RideType.FerrisWheel,
    x: 27,
    y: 66,
    entrance: [26, 66],
    queue: [[25, 66], [24, 66]],
    joins: [23, 66],
    exit: [26, 68],
    exitPath: [[25, 68], [24, 68], [23, 68]],
    level: GROUND,
  });

  // Spiral Slide (2x2 centered: covers x..x+1, y..y+1) at (32, 67) -> covers 32..33, 67..68
  placeFlatRide(sim, {
    type: RideType.SpiralSlide,
    x: 32,
    y: 67,
    entrance: [32, 69],
    queue: [[32, 70]],
    joins: [32, 71],
    exit: [33, 69],
    exitPath: [[33, 70], [33, 71]],
    level: GROUND,
  });

  // === STALLS & KIOSKS LINING THE WELCOME PLAZA & SAFARI MIDWAYS ===
  const safariStalls: Array<[RideType, Tile, number]> = [
    // Welcome boulevard (x=43..45, y=62..82) -> stalls on x=42 facing +x (0) and x=46 facing -x (2)
    [RideType.InformationKiosk, [42, 79], 0],
    [RideType.BalloonStall, [46, 79], 2],
    [RideType.DrinkStall, [42, 77], 0],
    [RideType.IceCreamStall, [46, 77], 2],
    [RideType.BurgerStall, [42, 73], 0],
    [RideType.SouvenirStall, [46, 73], 2],
    [RideType.HatStall, [42, 69], 0],
    [RideType.BalloonStall, [46, 69], 2],
    [RideType.Toilets, [42, 67], 0],
    [RideType.CashMachine, [46, 67], 2],
    // Along South Safari Promenade (y=60..61) -> stalls on y=62 facing -y (3) or y=59
    [RideType.BalloonStall, [30, 62], 3],
    [RideType.LemonadeStall, [33, 62], 3],
    [RideType.PopcornStall, [56, 62], 3],
    [RideType.CoffeeStall, [58, 62], 3],
    [RideType.HotDogStall, [67, 62], 3],
    [RideType.IceCreamStall, [69, 62], 3],
    // Along North Safari Promenade (y=32..33) -> stalls on y=31 facing +y (1), avoiding coaster entrances at x=35 & x=60!
    [RideType.InformationKiosk, [32, 31], 1],
    [RideType.DrinkStall, [37, 31], 1],
    [RideType.BurgerStall, [42, 31], 1],
    [RideType.BalloonStall, [44, 31], 1],
    [RideType.SouvenirStall, [63, 31], 1],
    [RideType.Toilets, [65, 31], 1],
  ];
  for (const [st, at, dir] of safariStalls) {
    placeStall(sim, st, at, dir);
  }

  // === HERO THEMED LANDMARKS ===
  placeScenery(world.map, 38, 79, 1005 as SceneryItem, 0); // Canopy Step Temple near welcome plaza
  placeScenery(world.map, 48, 79, 1005 as SceneryItem, 1);
  placeScenery(world.map, 40, 66, SceneryItem.TieredFountain, 0);
  placeScenery(world.map, 48, 66, SceneryItem.TieredFountain, 0);
  placeScenery(world.map, 40, 74, 1008 as SceneryItem, 0); // Embervine Torches
  placeScenery(world.map, 48, 74, 1008 as SceneryItem, 0);
  placeScenery(world.map, 40, 81, 1006 as SceneryItem, 0); // Sunmask Totem
  placeScenery(world.map, 48, 81, 1006 as SceneryItem, 0);
  placeScenery(world.map, 55, 68, 1007 as SceneryItem, 0); // Mossbrow Stone Head

  // === ULTRA-DENSE SAVANNA & FOREST FOLIAGE (ZERO EMPTY GRASS VOIDS!) ===
  const built = collectBuiltTiles(world);
  const rng = makeRng(90125);
  const savannaTrees: SceneryItem[] = [
    SceneryItem.SavannaAcacia,
    SceneryItem.SavannaAcacia,
    SceneryItem.SavannaAcacia,
    SceneryItem.PalmTree,
    1011 as SceneryItem, // High Canopy Palms
    SceneryItem.OakTree,
    SceneryItem.BirchTree,
  ];
  const forestTrees: SceneryItem[] = [
    SceneryItem.Conifer,
    SceneryItem.Conifer,
    SceneryItem.OakTree,
    SceneryItem.BirchTree,
    SceneryItem.AutumnTree,
    SceneryItem.BlossomTree,
  ];
  const underbrush: SceneryItem[] = [
    SceneryItem.Shrub,
    SceneryItem.FlowerBed,
    SceneryItem.SunflowerPatch,
    SceneryItem.BroadleafFern,
    SceneryItem.Boulder,
    SceneryItem.RockCluster,
    SceneryItem.SandstoneOutcrop,
  ];

  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = world.map.index(x, y);
      if (world.exhibits.exhibitOf(idx) !== 0) continue; // preserve curated exhibits
      if (world.map.waterLevel[idx]! > world.map.heights[idx]!) continue;
      if (built.has(`${x},${y}`)) continue;
      if (world.map.firstElement(idx) >= 0) continue;

      const r = rng();
      if (r < 0.78) {
        let item: SceneryItem;
        if (y > 32 && y < 68) {
          item = r < 0.56 ? savannaTrees[Math.floor(rng() * savannaTrees.length)]! : underbrush[Math.floor(rng() * underbrush.length)]!;
        } else if (y <= 32) {
          item = r < 0.62 ? forestTrees[Math.floor(rng() * forestTrees.length)]! : underbrush[Math.floor(rng() * underbrush.length)]!;
        } else {
          item = r < 0.58 ? savannaTrees[Math.floor(rng() * savannaTrees.length)]! : underbrush[Math.floor(rng() * underbrush.length)]!;
        }
        placeScenery(world.map, x, y, item, Math.floor(rng() * 4));
      }
    }
  }

  // === POPULATE 1,100+ HAPPY GUESTS WITH COLORFUL BALLOONS & PACKED RIDE QUEUES ===
  seedRideQueues(world, 20);
  const allPaths = collectAllPathTiles(world);
  // Bias guests heavily onto the central Safari viewing boardwalks so close-ups are PACKED!
  const centralViewing = allPaths.filter(([x, y]) => x >= 22 && x <= 71 && y >= 45 && y <= 49);
  const northViewing = allPaths.filter(([x, y]) => x >= 22 && x <= 71 && y >= 31 && y <= 34);
  const zooViewingPaths = allPaths.filter(([x, y]) => x >= 20 && x <= 73 && y >= 31 && y <= 65);
  populateGuests(world, centralViewing, 280, 0.54);
  populateGuests(world, northViewing, 160, 0.54);
  populateGuests(world, zooViewingPaths, 320, 0.50);
  populateGuests(world, allPaths, 260, 0.48);

  // Run simulation 600 ticks so coasters have multiple moving trains mid-circuit, steam train cruises,
  // animals roam/swim/play, flat rides spin, and guests pack viewing plazas!
  console.log('  Running Wildheart Safari simulation 600 ticks...');
  stepAndMaintain(sim, 600, 13.0);

  // Diagnostics
  let openRides = 0;
  for (let s = 0; s < world.rides.count; s++) {
    if (world.rides.cols.state[s] === RideState.Open) openRides++;
  }
  const vehiclesByRide = new Map<number, number>();
  for (let v = 0; v < world.vehicles.count; v++) {
    const rid = world.vehicles.cols.rideId[v]!;
    vehiclesByRide.set(rid, (vehiclesByRide.get(rid) ?? 0) + 1);
  }
  let balloons = 0;
  for (let s = 0; s < world.guests.count; s++) {
    if (world.guests.cols.souvenirs[s]! & Souvenir.Balloon) balloons++;
  }
  console.log(
    `  Wildheart Safari ready! Guests=${world.guests.count} (balloons=${balloons}), Animals=${world.animals.count}, Exhibits=${exhibitIds.length}, OpenRides=${openRides}/${world.rides.count}, Vehicles=${world.vehicles.count}`,
  );
  console.log('  Safari vehicles by rideId:', Object.fromEntries(vehiclesByRide));

  return {
    id: 'wildheart-safari',
    name: world.scenario.name,
    bytes: serialize(world),
    meta: {
      woodieId,
      looperId,
      trainId,
      exhibitIds,
      guestCount: world.guests.count,
      animalCount: world.animals.count,
      openRides,
      vehicleCount: world.vehicles.count,
    },
  };
}

// ============================================================================
// PARK 2: CORAL COVE TROPICAL LAGOON RESORT
// ============================================================================
function buildCoralCove() {
  console.log('\n=== Building Park 2: Coral Cove Tropical Lagoon Resort ===');
  const W = 88;
  const H = 88;
  const WATER = 5;
  const LAND = 6;
  const BED = 3;

  const world = new World({ seed: 202602, width: W, height: H });
  world.scenario.id = 'coral-cove';
  world.scenario.name = 'Coral Cove Tropical Lagoon Resort';
  world.scenario.zoo = { enabled: true };
  unlockEverything(world);
  setSunnyMidday(world);

  // Start with a deep turquoise ocean across the whole map!
  world.map.fillFlat(BED);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = world.map.index(x, y);
      world.map.waterLevel[idx] = WATER;
      world.map.surface[idx] = Surface.Water;
      if (x >= 1 && x < W - 1 && y >= 1 && y < H - 1) {
        world.map.ownership[idx] = OWNED;
      }
    }
  }

  // Sculpt 5 organic lush tropical islands!
  const isIslandTile = (x: number, y: number): { land: boolean; height: number; zone: string } => {
    // 1. Main Resort Island (south-central): broad oval x: 20..68, y: 46..72
    const dMain = ((x - 44) / 24) ** 2 + ((y - 59) / 13.5) ** 2;
    if (dMain <= 1.0) return { land: true, height: LAND, zone: 'main' };

    // 2. Entrance Pier Causeway Island (south): x: 41..47, y: 77..84
    if (x >= 41 && x <= 47 && y >= 77 && y <= 84) return { land: true, height: LAND, zone: 'gate' };

    // 3. Volcano Cliff Island (north-west): x: 9..37, y: 9..37
    const dVolc = ((x - 22) / 14.5) ** 2 + ((y - 22) / 14.5) ** 2;
    if (dVolc <= 1.0) {
      // Volcanic peak in NW corner (16, 16)
      const dPeak = Math.hypot(x - 15, y - 15);
      let h = LAND;
      if (dPeak < 6.5) h = LAND + Math.min(4, Math.round((6.5 - dPeak) * 0.75));
      return { land: true, height: h, zone: 'volcano' };
    }

    // 4. Jungle Tiki Island (north-east): x: 49..79, y: 9..37
    const dTiki = ((x - 64) / 15.5) ** 2 + ((y - 22) / 14.5) ** 2;
    if (dTiki <= 1.0) {
      const dHill = Math.hypot(x - 71, y - 15);
      const h = dHill < 5.5 ? LAND + 2 : LAND;
      return { land: true, height: h, zone: 'tiki' };
    }

    // 5. West Lighthouse Reef Islet: centered (11, 56), radius 6
    if (Math.hypot(x - 11, y - 56) <= 5.8) return { land: true, height: LAND, zone: 'lighthouse' };

    // 6. East Shipwreck Palm Atoll: centered (77, 55), radius 6.2
    if (Math.hypot(x - 77, y - 55) <= 6.2) return { land: true, height: LAND, zone: 'shipwreck' };

    // 7. Central Palm Sandbar Islet in the lagoon (43..46, 36..39) — scenic bridge hub!
    if (x >= 41 && x <= 47 && y >= 35 && y <= 40) return { land: true, height: LAND, zone: 'hub' };

    return { land: false, height: BED, zone: 'water' };
  };

  // Raise island vertices
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const info = isIslandTile(x, y);
      if (info.land) {
        setAllVerticesRect(world, x, y, x, y, info.height);
      }
    }
  }
  // Flatten flat buildable zones cleanly to LAND (6) so rides/paths sit cleanly with zero slopes!
  setAllVerticesRect(world, 22, 48, 66, 70, LAND); // Main resort island buildable core
  setAllVerticesRect(world, 41, 77, 47, 84, LAND); // Entrance island
  setAllVerticesRect(world, 13, 16, 34, 34, LAND); // Volcano island ride shelf
  setAllVerticesRect(world, 51, 16, 76, 34, LAND); // Tiki island ride shelf
  setAllVerticesRect(world, 41, 35, 47, 40, LAND); // Central lagoon hub islet
  setAllVerticesRect(world, 8, 53, 14, 59, LAND); // Lighthouse islet
  setAllVerticesRect(world, 74, 52, 80, 58, LAND); // Shipwreck atoll
  // Dry sandy dock/station pads for Splash Boats, Dinghies, Reef Looper & Boat Quays!
  setAllVerticesRect(world, 24, 37, 28, 41, LAND); // West Splash Boats sandy dock islet
  setAllVerticesRect(world, 59, 37, 63, 41, LAND); // East Dinghies sandy dock islet
  setAllVerticesRect(world, 47, 24, 51, 28, LAND); // North Reef Looper station islet
  // Level-5 dry sandy marina quays for Harbor Boat Hire docks (at y=47, directly facing open water y=41..46!)
  setAllVerticesRect(world, 36, 47, 40, 47, WATER);
  setAllVerticesRect(world, 48, 47, 52, 47, WATER);
  setAllVerticesRect(world, 54, 47, 58, 47, WATER);

  // Clear waterLevel on dry tiles, set waterLevel=WATER on ocean tiles
  refreshAllTiles(world);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = world.map.index(x, y);
      const isMarinaQuay =
        y === 47 && ((x >= 36 && x <= 40) || (x >= 48 && x <= 52) || (x >= 54 && x <= 58));
      if (world.map.heights[idx]! >= LAND || isMarinaQuay) {
        world.map.waterLevel[idx] = 0;
        world.map.surface[idx] = isMarinaQuay ? Surface.Sand : Surface.Grass;
        world.map.terrain[idx] = terrainAppearance(
          isMarinaQuay ? LandMaterial.Sand : LandMaterial.Meadow,
          0,
          TerrainEdgeStyle.Natural,
        );
      } else {
        world.map.waterLevel[idx] = WATER;
        world.map.surface[idx] = Surface.Water;
        world.map.terrain[idx] = terrainAppearance(LandMaterial.Sand, 0, TerrainEdgeStyle.Natural);
      }
    }
  }

  // Paint golden sandy beaches along every shoreline + volcanic basalt cliffs on Volcano Island!
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = world.map.index(x, y);
      if (world.map.waterLevel[idx]! > world.map.heights[idx]!) continue;
      // Check if within 2 tiles of water -> golden beach sand!
      let nearWater = false;
      for (let dy = -2; dy <= 2 && !nearWater; dy++) {
        for (let dx = -2; dx <= 2 && !nearWater; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (!world.map.inBounds(nx, ny)) continue;
          const ni = world.map.index(nx, ny);
          if (world.map.waterLevel[ni]! > world.map.heights[ni]!) nearWater = true;
        }
      }
      if (world.map.heights[idx]! >= LAND + 2) {
        paintTile(world, x, y, LandMaterial.Basalt, TerrainEdgeStyle.Natural);
      } else if (world.map.heights[idx]! === LAND + 1) {
        paintTile(world, x, y, LandMaterial.Rock, TerrainEdgeStyle.Natural);
      } else if (nearWater) {
        paintTile(world, x, y, (x + y) % 5 === 0 ? LandMaterial.RoseSand : LandMaterial.Sand);
      }
    }
  }

  // Sculpt stepped cascading waterfall pools on the Volcano Cliff slope!
  // Waterfall terraces at (17..19, 15..16) -> (18..20, 17..18) pouring visually toward the lagoon
  for (const [wx0, wy0, wx1, wy1, bed, wl] of [
    [14, 15, 16, 16, LAND + 2, LAND + 3],
    [16, 16, 18, 17, LAND + 1, LAND + 2],
    [18, 17, 20, 18, LAND, LAND + 1],
  ] as const) {
    for (let y = wy0; y <= wy1; y++) {
      for (let x = wx0; x <= wx1; x++) {
        const i = world.map.index(x, y);
        world.map.heights[i] = bed;
        world.map.waterLevel[i] = wl;
        world.map.surface[i] = Surface.Water;
      }
    }
  }
  world.map.revision++;

  const sim = new Simulation(world);

  // === SCENIC BOARDWALK BRIDGES & BEACHFRONT MIDWAYS ===
  // 1. South Ocean Pier Bridge from entrance (44, 83) across lagoon to Main Island (44, 68)
  layPathTiles(world, rectTiles(43, 68, 45, 83), {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });

  // Park Entrance on the south pier causeway (44, 83)
  if (!setParkEntrance(world, 44, 83)) throw new Error('Failed to set Coral Cove park entrance');

  // 2. Main Resort Island Beachfront Boulevard & Cross Plazas
  const mainPaths: Tile[] = [
    ...rectTiles(24, 57, 64, 59), // Grand Beachfront Midway (3 tiles wide!)
    ...rectTiles(26, 49, 62, 50), // North Lagoon Boardwalk overlooking boats!
    ...rectTiles(26, 66, 62, 67), // South Palm Promenade
    ...rectTiles(43, 48, 45, 68), // Central Spine
    ...rectTiles(28, 49, 29, 67), // West Promenade
    ...rectTiles(59, 49, 60, 67), // East Promenade
  ];
  layPathTiles(world, mainPaths, {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Timber,
  });

  // 3. Scenic Bridges over the Turquoise Lagoon!
  //  - Main Island -> Central Lagoon Hub Islet (43..45, 39..48)
  layPathTiles(world, rectTiles(43, 38, 45, 48), {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });
  //  - Central Lagoon Hub Islet -> Volcano Island (NW) via west bridge (29..42, 36..37) & north (29..30, 32..37)
  layPathTiles(world, [...rectTiles(29, 36, 42, 37), ...rectTiles(29, 27, 30, 37)], {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });
  //  - Central Lagoon Hub Islet -> Tiki Jungle Island (NE) via east bridge (46..58, 36..37) & north (57..58, 27..37)
  layPathTiles(world, [...rectTiles(46, 36, 58, 37), ...rectTiles(57, 27, 58, 37)], {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });
  //  - Direct Lagoon Bridge connecting Volcano Island to Tiki Jungle Island across north lagoon! (30..58, 28..29)
  layPathTiles(world, rectTiles(30, 28, 58, 29), {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });
  //  - Main Island -> West Lighthouse Islet (13..26, 57..58)
  layPathTiles(world, rectTiles(13, 57, 24, 58), {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });
  //  - Main Island -> East Shipwreck Atoll (64..75, 57..58)
  layPathTiles(world, rectTiles(64, 57, 75, 58), {
    z: LAND,
    style: PathStyle.Boardwalk,
    railing: PathRailing.Rope,
  });

  // Furnish boardwalks & bridges with lamps, benches, bins!
  furnishPath(world, line([24, 58], [64, 58]), 2, [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin]);
  furnishPath(world, line([26, 49], [62, 49]), 3, [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin]);
  furnishPath(world, line([44, 38], [44, 81]), 2, [PathAddition.Lamp, PathAddition.Bench, PathAddition.Bin]);
  furnishPath(world, line([30, 28], [58, 28]), 3, [PathAddition.Lamp, PathAddition.Bench]);
  furnishPath(world, line([29, 36], [58, 36]), 3, [PathAddition.Lamp, PathAddition.Bench]);

  // === WATER RIDES GALORE ===
  // 1. Log Flume ("Timber Chute Flume") on Volcano Island! dir=2 -> anchor (26,26), ent=(26,27) facing SOUTH (+y -> 26,28)
  layPathTiles(world, rectTiles(25, 28, 30, 28), { z: LAND, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  const logFlumeId = placeBuiltinDesign(
    sim,
    'Timber Chute Flume',
    { x: 26, y: 26, level: LAND, dir: 2 },
    {
      trackColour: 2, // Lagoon
      vehicleColour: 7, // Copper wood logs
      stationStyle: 3,
      trains: 6,
      cars: 1,
      queueTo: [[26, 28]],
      exitTo: [
        [26, 25],
        [27, 25],
        [28, 25],
        [29, 25],
      ],
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueBlue,
    },
  );
  console.log(`  Placed Log Flume id=${logFlumeId}`);

  // 2. River Rapids ("Whitewater Basin") on Jungle Tiki Island! dir=2: x=[-9..3], y=[-10..0] -> anchor (68,26) spans x=[59..71], y=[16..26], ent=(68,27)
  // Extend east bridge along y=28 to x=70 so Rapids entrance connects directly!
  layPathTiles(world, rectTiles(58, 28, 70, 28), { z: LAND, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  const rapidsId = placeBuiltinDesign(
    sim,
    'Whitewater Basin',
    { x: 68, y: 26, level: LAND, dir: 2 },
    {
      trackColour: 2, // Lagoon
      vehicleColour: 3, // Bright yellow/gold rafts!
      stationStyle: 3,
      trains: 6,
      cars: 1,
      queueTo: [[68, 28]],
      exitTo: [
        [68, 25],
        [69, 25],
        [70, 25],
        [71, 25],
        [72, 25],
        [72, 26],
        [72, 27],
        [72, 28],
        [71, 28],
        [70, 28],
      ],
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueGreen,
    },
  );
  console.log(`  Placed River Rapids id=${rapidsId}`);

  // 3. Breakwater Splash Boats — dramatic twin-drop water coaster plunging across the West Lagoon!
  const splashId = buildCustomTrackRide(sim, {
    name: 'Coral Breakwater Splash',
    rideType: RideType.BreakwaterSplashBoats,
    start: [26, 39, LAND, 2], // Starts near west bridge heading West (-x) out over the turquoise lagoon!
    pieces: [
      ['station', N],
      ['station', N],
      ['station', N],
      ['flatToUp25', WLIFT],
      ['up25', WLIFT],
      ['up25', WLIFT],
      ['up25ToFlat', WLIFT],
      ['smallLeft', N],
      ['flat', N],
      ['smallLeft', N],
      ['waterSplashDrop', N],
      ['down25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ['flat', N],
      ['flat', N],
      ['flat', N],
      ['smallLeft', N],
      ['flat', N],
      ['smallLeft', N],
    ],
    entrance: [26, 38],
    exit: [26, 40],
    queue: [
      [26, 37],
      [27, 37],
      [28, 37],
    ],
    joins: [29, 37],
    exitPath: [
      [26, 41],
      [27, 41],
      [28, 41],
      [29, 41],
      [29, 40],
      [29, 39],
      [29, 38],
      [29, 37],
    ],
    trackColour: 2, // Lagoon
    vehicleColour: 1, // Crimson boats!
    stationStyle: 1,
    trains: 4,
    cars: 1,
    pathStyle: PathStyle.Boardwalk,
    queueStyle: PathStyle.QueueBlue,
  });
  console.log(`  Placed Breakwater Splash Boats id=${splashId}`);

  // 4. Spiral Creek Dinghies — bright winding water slide plunging over East Lagoon!
  const dinghyId = buildCustomTrackRide(sim, {
    name: 'Tiki Dinghy Plunge',
    rideType: RideType.SpiralCreekDinghies,
    start: [60, 39, LAND, 0], // Heading East (+x) out over east lagoon!
    pieces: [
      ['station', N],
      ['station', N],
      ['flatToUp25', WLIFT],
      ['up25', WLIFT],
      ['up25', WLIFT],
      ['up25ToFlat', WLIFT],
      ['smallRight', N],
      ['flat', N],
      ['smallRight', N],
      ['waterSplashDrop', N],
      ['down25', N],
      ['down25', N],
      ['down25ToFlat', N],
      ['flat', N],
      ['flat', N],
      ['smallRight', N],
      ['flat', N],
      ['smallRight', N],
    ],
    entrance: [60, 38],
    exit: [60, 40],
    queue: [
      [60, 37],
      [59, 37],
    ],
    joins: [58, 37],
    exitPath: [
      [60, 41],
      [59, 41],
      [58, 41],
      [58, 40],
      [58, 39],
      [58, 38],
      [58, 37],
    ],
    trackColour: 3, // Gold chute!
    vehicleColour: 5, // Orchid dinghies!
    stationStyle: 1,
    trains: 5,
    cars: 1,
    pathStyle: PathStyle.Boardwalk,
    queueStyle: PathStyle.QueueGold,
  });
  console.log(`  Placed Spiral Creek Dinghies id=${dinghyId}`);

  // 5, 6 & 7. THREE Harbor Boat Hire Docks on the wide open Turquoise Central Lagoon!
  // Open water lies strictly at y=41..46 directly north of our dry level-5 marina quays at y=47!
  carveWaterRect(world, 34, 41, 41, 46, BED, WATER);
  carveWaterRect(world, 47, 41, 58, 46, BED, WATER);

  const buildBoatDock = (
    name: string,
    dockX: number,
    dockY: number,
    dir: number,
    mode: RideMode,
    entX: number,
    extX: number,
    vehicleColour: number,
  ): number => {
    const rideId = createRide(world, RideType.HarborBoatHire, dockX, dockY, dir);
    if (rideId < 0) throw new Error(`Failed to create ${name}`);
    runCmd(sim, { type: 'setRideMode', rideId, mode });
    const piece = pieceByName('harborDock')!;
    runCmd(sim, {
      type: 'placeTrack',
      rideId,
      pieceType: piece.id,
      x: dockX,
      y: dockY,
      z: WATER * TRACK_STEPS_PER_LEVEL,
      dir,
      mode: N,
    });
    if (world.track.lastResult !== 0) {
      throw new Error(`Harbor dock ${name} failed with code ${world.track.lastResult}`);
    }
    // Lay level-5 piers on our dry marina quay at y=47!
    // Entrance at (entX, 47) faces WEST (-x -> entX-1, 47), then ramps south (entX-1, 48) up to boardwalk (entX-1, 49)!
    placePath(world.map, { x: entX, y: dockY, z: WATER, queue: true, style: PathStyle.QueueBlue });
    placePath(world.map, { x: entX - 1, y: dockY, z: WATER, queue: true, style: PathStyle.QueueBlue });
    placePath(world.map, { x: entX - 1, y: dockY + 1, z: WATER, slope: 1, queue: true, style: PathStyle.QueueBlue });
    placePath(world.map, { x: extX, y: dockY, z: WATER, style: PathStyle.Boardwalk, railing: PathRailing.Rope });
    placePath(world.map, { x: extX + 1, y: dockY, z: WATER, style: PathStyle.Boardwalk, railing: PathRailing.Rope });
    placePath(world.map, { x: extX + 1, y: dockY + 1, z: WATER, slope: 1, style: PathStyle.Boardwalk, railing: PathRailing.Rope });

    runCmd(sim, { type: 'placeRideEntrance', rideId, x: entX, y: dockY });
    runCmd(sim, { type: 'placeRideExit', rideId, x: extX, y: dockY });
    connectRideQueue(world, rideId, [
      { x: entX, y: dockY },
      { x: entX - 1, y: dockY },
      { x: entX - 1, y: dockY + 1 },
      { x: entX - 1, y: dockY + 2 },
    ]);
    runCmd(sim, { type: 'setRideColours', rideId, track: 7, vehicle: vehicleColour });
    const maxB = maxTrainsForRide(world, rideId);
    runCmd(sim, { type: 'setRideTrains', rideId, trains: Math.min(8, maxB), cars: 1 });
    runCmd(sim, { type: 'setRideStatus', rideId, status: 'test' });
    const slot = world.rides.idToSlot[rideId]!;
    for (
      let t = 0;
      t < 10_000 &&
      (world.rides.cols.tested[slot] === 0 || world.rides.cols.state[slot] === RideState.Testing);
      t++
    ) {
      sim.step();
    }
    runCmd(sim, { type: 'setRideStatus', rideId, status: 'open' });
    if (world.rides.cols.state[slot] !== RideState.Open) {
      console.warn(`    WARNING: ${name} did not open! ent=${world.rides.cols.entrancePlaced[slot]}, ext=${world.rides.cols.exitPlaced[slot]}, fb=${world.feedback.detail}`);
    }
    runCmd(sim, { type: 'setRidePrice', rideId, priceCents: 100 });
    console.log(`    ${name}: maxBoats=${maxB}, status=${world.rides.cols.state[slot]}`);
    return rideId;
  };

  const sailboatsId = buildBoatDock('Coral Sailboats', 38, 47, 3, RideMode.HireSailboat, 37, 39, 1);
  const pedalBoatsId = buildBoatDock('Lagoon Pedal Boats', 50, 47, 3, RideMode.HirePedalBoat, 49, 51, 3);
  const canoesId = buildBoatDock('Tiki Lagoon Canoes', 56, 47, 3, RideMode.HireCanoe, 55, 57, 5);
  console.log(`  Placed Harbor Boat Hires: sailboats=${sailboatsId}, pedalBoats=${pedalBoatsId}, canoes=${canoesId}`);

  // === 3 VIBRANT COASTERS SWOOPING OVER TURQUOISE WATER & PALM ISLANDS ===
  // 1. Coral Corkscrew (CopperCoil / "Copper Twist") swooping over the South-West turquoise bay!
  // dir=0 spans x=[-4..13], y=[0..11], ent=(0,-1), ext=(0,+1) -> anchor (24,69) spans x=[20..37], y=[69..80]
  layPathTiles(world, rectTiles(22, 67, 64, 67), { z: LAND, style: PathStyle.Boardwalk, railing: PathRailing.Timber });
  const corkscrewId = placeBuiltinDesign(
    sim,
    'Copper Twist',
    { x: 24, y: 69, level: LAND, dir: 0 },
    {
      trackColour: 2, // Vibrant Lagoon!
      vehicleColour: 3, // Bright Gold trains!
      stationStyle: 1, // Copper Canopy
      trains: 2,
      cars: 5,
      queueTo: [[24, 67]],
      exitTo: [
        [24, 70],
        [23, 70],
        [22, 70],
        [21, 70],
        [20, 70],
        [19, 70],
        [19, 69],
        [19, 68],
        [19, 67],
        [20, 67],
        [21, 67],
        [22, 67],
      ],
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueGold,
    },
  );
  console.log(`  Placed Corkscrew Coaster (Copper Twist) id=${corkscrewId}`);

  // 2. Tropic Talon (NightTalon / "Talon Knot" inverted coaster!) soaring over the South-East Lagoon & Shipwreck Atoll!
  // dir=0 spans x=[-4..14], y=[0..12], ent=(0,-1), ext=(0,+1) -> anchor (60,69) spans x=[56..74], y=[69..81]
  const invertedId = placeBuiltinDesign(
    sim,
    'Talon Knot',
    { x: 60, y: 69, level: LAND, dir: 0 },
    {
      trackColour: 5, // Vibrant Orchid!
      vehicleColour: 2, // Turquoise Lagoon trains!
      stationStyle: 2, // Glass Pavilion
      trains: 2,
      cars: 5,
      queueTo: [[60, 67]],
      exitTo: [
        [60, 70],
        [59, 70],
        [58, 70],
        [57, 70],
        [56, 70],
        [55, 70],
        [55, 69],
        [55, 68],
        [55, 67],
      ],
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueViolet,
    },
  );
  console.log(`  Placed Inverted Coaster (Talon Knot) id=${invertedId}`);

  // 3. Reef Looper (SteelLoopingCoaster / "Cobalt Twin-Loop") swooping right over the central-north turquoise lagoon!
  // dir=2 spans x=[-17..4], y=[-13..0], ent=(0,+1), ext=(0,-1) -> anchor (49,26) spans x=[32..53], y=[13..26]
  const reefLooperId = placeBuiltinDesign(
    sim,
    'Cobalt Twin-Loop',
    { x: 49, y: 26, level: LAND, dir: 2 },
    {
      trackColour: 1, // Vibrant Crimson!
      vehicleColour: 3, // Bright Gold!
      stationStyle: 1, // Copper Canopy
      trains: 2,
      cars: 5,
      queueTo: [[49, 28]],
      exitTo: [
        [49, 25],
        [50, 25],
        [51, 25],
        [52, 25],
        [53, 25],
        [54, 25],
        [54, 26],
        [54, 27],
        [54, 28],
      ],
      pathStyle: PathStyle.Boardwalk,
      queueStyle: PathStyle.QueueBlue,
    },
  );
  console.log(`  Placed Reef Looper (Cobalt Twin-Loop) id=${reefLooperId}`);

  // === BEACHFRONT FLAT RIDES ON MAIN RESORT ISLAND ===
  // Ferris Wheel (1x4 centered: covers x, y-1..y+2) at (33, 52) -> covers 33, 51..54
  placeFlatRide(sim, {
    type: RideType.FerrisWheel,
    x: 33,
    y: 52,
    entrance: [32, 52],
    queue: [[31, 52], [30, 52]],
    joins: [29, 52],
    exit: [32, 54],
    exitPath: [[31, 54], [30, 54], [29, 54]],
    level: LAND,
  });

  // Swinging Pirate Ship (1x5 centered: covers x, y-2..y+2) at (55, 53) -> covers 55, 51..55
  placeFlatRide(sim, {
    type: RideType.SwingingShip,
    x: 55,
    y: 53,
    entrance: [56, 52],
    queue: [[57, 52], [58, 52]],
    joins: [59, 52],
    exit: [56, 54],
    exitPath: [[57, 54], [58, 54], [59, 54]],
    level: LAND,
  });

  // Twist (3x3 centered: covers x-1..x+1, y-1..y+1) at (35, 62) -> covers 34..36, 61..63
  placeFlatRide(sim, {
    type: RideType.Twist,
    x: 35,
    y: 62,
    entrance: [35, 60],
    queue: [[35, 59]],
    joins: [35, 58],
    exit: [35, 64],
    exitPath: [[35, 65], [35, 66]],
    level: LAND,
  });

  // Merry-Go-Round (3x3 centered: covers x-1..x+1, y-1..y+1) at (49, 62) -> covers 48..50, 61..63
  placeFlatRide(sim, {
    type: RideType.MerryGoRound,
    x: 49,
    y: 62,
    entrance: [49, 60],
    queue: [[49, 59]],
    joins: [49, 58],
    exit: [49, 64],
    exitPath: [[49, 65], [49, 66]],
    level: LAND,
  });

  // Observation Tower (1x1) at (47, 53)
  placeFlatRide(sim, {
    type: RideType.ObservationTower,
    x: 47,
    y: 53,
    entrance: [46, 53],
    queue: [[45, 53]],
    joins: [44, 53],
    exit: [47, 54],
    exitPath: [[46, 54], [45, 54]],
    level: LAND,
    towerHeight: 18,
  });

  // Spiral Slide (2x2 centered: covers x..x+1, y..y+1) at (55, 61) -> covers 55..56, 61..62
  placeFlatRide(sim, {
    type: RideType.SpiralSlide,
    x: 55,
    y: 61,
    entrance: [55, 60],
    queue: [[55, 59]],
    joins: [55, 58],
    exit: [56, 63],
    exitPath: [[56, 64], [56, 65], [56, 66]],
    level: LAND,
  });

  // === VIBRANT BEACHFRONT STALLS ===
  const beachStalls: Array<[RideType, Tile, number]> = [
    // Along South Entrance Pier & Main Midway (y=57..59)
    [RideType.InformationKiosk, [42, 79], 0],
    [RideType.BalloonStall, [46, 79], 2],
    [RideType.DrinkStall, [42, 68], 0],
    [RideType.BalloonStall, [46, 68], 2],
    // North side of Beachfront Midway (y=56 facing +y = 1)
    [RideType.IceCreamStall, [31, 56], 1],
    [RideType.BalloonStall, [33, 56], 1],
    [RideType.FruitJuiceStall, [36, 56], 1],
    [RideType.BurgerStall, [38, 56], 1],
    [RideType.SunglassesStall, [40, 56], 1],
    [RideType.SeafoodStall, [47, 56], 1],
    [RideType.LemonadeStall, [49, 56], 1],
    [RideType.IceCreamStall, [51, 56], 1],
    [RideType.BalloonStall, [53, 56], 1],
    [RideType.SouvenirStall, [56, 56], 1],
    // South side of Beachfront Midway (y=60 facing -y = 3)
    [RideType.HatStall, [31, 60], 3],
    [RideType.TShirtStall, [33, 60], 3],
    [RideType.DrinkStall, [40, 60], 3],
    [RideType.Toilets, [42, 60], 3],
    [RideType.SouvenirStall, [46, 60], 3],
    [RideType.Toilets, [53, 60], 3],
    // Along North Lagoon Boardwalk (y=51 facing -y = 3)
    [RideType.IceCreamStall, [39, 51], 3],
    [RideType.BalloonStall, [41, 51], 3],
    [RideType.InformationKiosk, [51, 51], 3],
  ];
  for (const [st, at, dir] of beachStalls) {
    placeStall(sim, st, at, dir);
  }

  // === ICONIC TROPICAL, OCEAN, PIRATE & VOLCANIC LANDMARKS ===
  placeScenery(world.map, 13, 13, 1206 as SceneryItem, 0); // Ember Crater Volcano on NW volcanic peak!
  placeScenery(world.map, 10, 54, 2304 as SceneryItem, 0); // Needlepoint Lighthouse on West Reef Islet!
  placeScenery(world.map, 75, 53, 1404 as SceneryItem, 0); // Wreck of the Saltwind on East Shipwreck Atoll!
  placeScenery(world.map, 70, 14, 1005 as SceneryItem, 1); // Canopy Step Temple on Tiki Jungle Island!
  placeScenery(world.map, 67, 17, 1007 as SceneryItem, 0); // Mossbrow Stone Head
  placeScenery(world.map, 42, 36, 2308 as SceneryItem, 0); // Moonpearl Clam Fountain on Central Lagoon Hub!
  placeScenery(world.map, 46, 36, 2308 as SceneryItem, 0);
  placeScenery(world.map, 42, 39, 2306 as SceneryItem, 0); // Bluewater Whale Tail
  placeScenery(world.map, 46, 39, 2305 as SceneryItem, 0); // Fan Coral Gateway
  placeScenery(world.map, 12, 58, 2301 as SceneryItem, 0); // Tideglass Reef Mound
  placeScenery(world.map, 75, 58, 1407 as SceneryItem, 0); // Smugglers' Hoard
  placeScenery(world.map, 40, 52, SceneryItem.TieredFountain, 0);
  placeScenery(world.map, 41, 63, SceneryItem.JetFountain, 0);
  placeScenery(world.map, 47, 63, SceneryItem.JetFountain, 0);
  // Tiki torches & Sunmask totems lining bridges and plazas!
  for (const [tx, ty] of [
    [42, 50],
    [46, 50],
    [42, 56],
    [46, 56],
    [42, 70],
    [46, 70],
    [31, 35],
    [56, 35],
    [13, 55],
    [74, 55],
  ] as const) {
    placeScenery(world.map, tx, ty, (tx + ty) % 2 === 0 ? (1008 as SceneryItem) : (1006 as SceneryItem), 0);
  }

  // === HIRE STAFF ===
  for (let i = 0; i < 6; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Handyman });
  for (let i = 0; i < 4; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Mechanic });
  for (let i = 0; i < 4; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Entertainer });
  for (let i = 0; i < 2; i++) runCmd(sim, { type: 'hireStaff', kind: StaffKind.Security });

  // === LUSH PALM GROVES & TROPICAL JUNGLE FOLIAGE (ZERO EMPTY VOIDS!) ===
  const built = collectBuiltTiles(world);
  const rng = makeRng(77411);
  const tropicalTrees: SceneryItem[] = [
    SceneryItem.PalmTree,
    SceneryItem.PalmTree,
    SceneryItem.PalmTree,
    1011 as SceneryItem, // High Canopy Palms!
    1011 as SceneryItem,
    1209 as SceneryItem, // Giant Cycad Cluster
    SceneryItem.BlossomTree,
  ];
  const tropicalAccent: SceneryItem[] = [
    SceneryItem.BroadleafFern,
    SceneryItem.FlowerBed,
    SceneryItem.SunflowerPatch,
    SceneryItem.Shrub,
    2300 as SceneryItem, // Tideglass anemone
    2310 as SceneryItem, // Ribbons of the Reef
    SceneryItem.Boulder,
    SceneryItem.RockCluster,
  ];

  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = world.map.index(x, y);
      if (world.map.waterLevel[idx]! > world.map.heights[idx]!) continue;
      if (built.has(`${x},${y}`)) continue;
      if (world.map.firstElement(idx) >= 0) continue;

      const r = rng();
      if (r < 0.74) {
        const isVolcano = x < 24 && y < 24 && world.map.heights[idx]! > LAND;
        let item: SceneryItem;
        if (isVolcano) {
          item = r < 0.45 ? (1210 as SceneryItem) : r < 0.7 ? SceneryItem.Boulder : (1209 as SceneryItem);
        } else {
          item =
            r < 0.54
              ? tropicalTrees[Math.floor(rng() * tropicalTrees.length)]!
              : tropicalAccent[Math.floor(rng() * tropicalAccent.length)]!;
        }
        placeScenery(world.map, x, y, item, Math.floor(rng() * 4));
      }
    }
  }

  // === POPULATE 1,100+ HAPPY GUESTS WITH COLORFUL BALLOONS & PACKED RIDE/BOAT QUEUES ===
  seedRideQueues(world, 22);
  const allPaths = collectAllPathTiles(world);
  const boardwalkPaths = allPaths.filter(([x, y]) => x >= 22 && x <= 66 && y >= 27 && y <= 70);
  populateGuests(world, boardwalkPaths, 600, 0.54);
  populateGuests(world, allPaths, 280, 0.50);

  console.log('  Running Coral Cove simulation 600 ticks...');
  stepAndMaintain(sim, 600, 13.0);

  let openRides = 0;
  for (let s = 0; s < world.rides.count; s++) {
    if (world.rides.cols.state[s] === RideState.Open) openRides++;
  }
  const vehiclesByRide = new Map<number, number>();
  for (let v = 0; v < world.vehicles.count; v++) {
    const rid = world.vehicles.cols.rideId[v]!;
    vehiclesByRide.set(rid, (vehiclesByRide.get(rid) ?? 0) + 1);
  }
  let balloons = 0;
  for (let s = 0; s < world.guests.count; s++) {
    if (world.guests.cols.souvenirs[s]! & Souvenir.Balloon) balloons++;
  }
  console.log(
    `  Coral Cove ready! Guests=${world.guests.count} (balloons=${balloons}), OpenRides=${openRides}/${world.rides.count}, Vehicles=${world.vehicles.count}`,
  );
  console.log('  Coral Cove vehicles by rideId:', Object.fromEntries(vehiclesByRide));

  return {
    id: 'coral-cove',
    name: world.scenario.name,
    bytes: serialize(world),
    meta: {
      corkscrewId,
      invertedId,
      reefLooperId,
      logFlumeId,
      rapidsId,
      splashId,
      dinghyId,
      sailboatsId,
      pedalBoatsId,
      guestCount: world.guests.count,
      openRides,
      vehicleCount: world.vehicles.count,
    },
  };
}

function writeSaveBundle(
  outDir: string,
  park: { id: string; name: string; bytes: Uint8Array; meta: Record<string, unknown> },
) {
  const ocsavePath = resolve(outDir, `${park.id}.ocsave`);
  writeFileSync(ocsavePath, park.bytes);

  const headerLen = new DataView(park.bytes.buffer, park.bytes.byteOffset, park.bytes.byteLength).getUint32(4, true);
  const headerJson = JSON.parse(new TextDecoder().decode(park.bytes.subarray(8, 8 + headerLen)));
  const summary = summarizeSave(park.bytes);

  const jsonBundle = {
    format: 'opencoaster-save-v58',
    version: SAVE_VERSION,
    id: park.id,
    name: park.name,
    summary,
    meta: park.meta,
    header: headerJson,
    ocsaveBase64: Buffer.from(park.bytes).toString('base64'),
  };
  const jsonPath = resolve(outDir, `${park.id}.save-v58.json`);
  writeFileSync(jsonPath, JSON.stringify(jsonBundle, null, 2));
  console.log(`  Wrote ${ocsavePath} (${park.bytes.length} bytes) & ${jsonPath}`);
}

const outDir = resolve(process.cwd(), '.local/marketing/out');
mkdirSync(outDir, { recursive: true });

const safari = buildWildheartSafari();
const tropical = buildCoralCove();

writeSaveBundle(outDir, safari);
writeSaveBundle(outDir, tropical);
writeFileSync(
  resolve(outDir, 'parks-meta.json'),
  JSON.stringify({ safari: safari.meta, tropical: tropical.meta }, null, 2),
);
console.log('\nDone generating both flagship Save v58 parks!');
