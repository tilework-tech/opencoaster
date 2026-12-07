import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, importWorld, startStarterPark, toolbarAction } from './support/park';
import { centerCameraOn, tileScreenPoint } from './footpath-helpers';
import { BUILTIN_DESIGNS } from '../src/designs/builtin';
import { planDesign } from '../src/designs/planner';
import { SAVE_VERSION, serialize } from '../src/save/save';
import { TILE_UNITS, Z_STEP } from '../src/sim/core/constants';
import { Simulation } from '../src/sim/core/simulation';
import { GuestState } from '../src/sim/guests/guest-store';
import { setParkEntrance } from '../src/sim/guests/park';
import { flatWorld, layPath, row } from '../src/sim/integration/fixtures';
import { placeScenery, SceneryItem } from '../src/sim/map/scenery';
import {
  LandMaterial,
  PathStyle,
  TerrainEdgeStyle,
  terrainAppearance,
} from '../src/sim/map/styles';
import { ElementType, PathFlag } from '../src/sim/map/tile-map';
import { RideType } from '../src/sim/rides/ride-types';
import { hireStaff, StaffKind } from '../src/sim/staff/staff-store';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { BarrierId } from '../src/sim/zoo/barriers';
import type { ZooAction } from '../src/sim/zoo/commands';
import { refreshExhibits } from '../src/sim/zoo/exhibits';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';

const PROOF_DIR = process.env.PIXEL_AUDIT_PROOF_DIR || '';
const PROOF_PREFIX = process.env.PIXEL_AUDIT_PREFIX || 'after';

function buildPixelRatioPark() {
  const world = flatWorld(46, 8821);
  const sim = new Simulation(world);
  const baseH = 2;
  world.map.heights.fill(baseH);
  world.map.vertexHeights.fill(baseH);
  world.map.slope.fill(0);
  world.map.waterLevel.fill(0);
  for (let i = 0; i < world.map.heights.length; i++) {
    world.map.terrain[i] = terrainAppearance(LandMaterial.Grass, 0, TerrainEdgeStyle.Natural);
    world.map.refreshTile(i);
  }
  world.economy.cash = 10_000_000;
  for (const id of [
    RideType.WoodenCoaster,
    RideType.SteelLoopingCoaster,
    RideType.MerryGoRound,
    RideType.FerrisWheel,
    RideType.BurgerStall,
    RideType.DrinkStall,
    RideType.IceCreamStall,
    RideType.SouvenirStall,
    RideType.Toilets,
    RideType.InformationKiosk,
  ]) {
    world.research.unlocked.add(id);
  }

  const run = (cmd: Parameters<Simulation['enqueue']>[0]) => {
    sim.enqueue(cmd);
    sim.applyPendingCommands();
  };
  const act = (action: ZooAction) => run({ type: 'zoo', action });

  // 1. Sculpted rolling hills with sunlit & shaded slopes visible right inside the 1x overview frame
  // North-west wooded ridge above the lake (x=1..5, y=6..21)
  run({ type: 'raiseLand', x: 1, y: 7, width: 4, height: 13 });
  run({ type: 'raiseLand', x: 2, y: 8, width: 3, height: 11 });
  run({ type: 'raiseLand', x: 2, y: 9, width: 2, height: 9 });
  // North-central hillside rising behind the lake & cliff terrace (x=6..15, y=3..10)
  run({ type: 'raiseLand', x: 6, y: 4, width: 9, height: 6 });
  run({ type: 'raiseLand', x: 7, y: 5, width: 7, height: 4 });
  run({ type: 'raiseLand', x: 8, y: 5, width: 5, height: 3 });
  // North-east wooded hill behind cliffs & carousel (x=21..25, y=6..11, clear of coasters)
  run({ type: 'raiseLand', x: 21, y: 6, width: 4, height: 6 });
  run({ type: 'raiseLand', x: 22, y: 7, width: 3, height: 4 });
  run({ type: 'raiseLand', x: 22, y: 8, width: 2, height: 2 });
  // South-west wooded knoll right in bottom-left viewport beside entrance (x=5..13, y=31..38)
  run({ type: 'raiseLand', x: 5, y: 31, width: 8, height: 7 });
  run({ type: 'raiseLand', x: 6, y: 32, width: 6, height: 5 });
  run({ type: 'raiseLand', x: 7, y: 33, width: 4, height: 3 });
  run({ type: 'raiseLand', x: 8, y: 34, width: 2, height: 2 });
  // South-center wooded hill behind south promenade (x=17..28, y=32..38, clear of y=30 path)
  run({ type: 'raiseLand', x: 17, y: 32, width: 11, height: 6 });
  run({ type: 'raiseLand', x: 18, y: 33, width: 9, height: 4 });
  run({ type: 'raiseLand', x: 19, y: 34, width: 7, height: 3 });
  // South-east wooded hillside framing aquarium (x=31..38, y=25..34, clear of x=29 path & coaster)
  run({ type: 'raiseLand', x: 31, y: 25, width: 7, height: 8 });
  run({ type: 'raiseLand', x: 32, y: 26, width: 5, height: 6 });
  run({ type: 'raiseLand', x: 33, y: 27, width: 3, height: 4 });

  // 2. Sheer natural + masonry cliff terrace (north-center)
  for (let y = 7; y <= 11; y++) {
    for (let x = 16; x <= 21; x++) {
      const idx = world.map.index(x, y);
      world.map.setTileElevation(idx, baseH + 4, 0);
      const edge = x >= 20 ? TerrainEdgeStyle.Masonry : TerrainEdgeStyle.Natural;
      world.map.terrain[idx] = terrainAppearance(LandMaterial.Grass, 0, edge);
      world.map.refreshTileSurface(idx);
    }
  }
  // Natural cliff bluff overlooking the lake & tree grove for close-up inspection
  for (let y = 13; y <= 15; y++) {
    for (let x = 16; x <= 18; x++) {
      const idx = world.map.index(x, y);
      world.map.setTileElevation(idx, baseH + 3, 0);
      world.map.terrain[idx] = terrainAppearance(
        LandMaterial.Grass,
        0,
        x === 18 ? TerrainEdgeStyle.Masonry : TerrainEdgeStyle.Natural,
      );
      world.map.refreshTileSurface(idx);
    }
  }

  const paintRect = (x0: number, y0: number, x1: number, y1: number, mat: LandMaterial) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = world.map.index(x, y);
        world.map.terrain[idx] = terrainAppearance(
          mat,
          world.map.terrain[idx]!,
          TerrainEdgeStyle.Natural,
        );
        world.map.refreshTileSurface(idx);
      }
    }
  };
  paintRect(13, 19, 15, 22, LandMaterial.Meadow);
  paintRect(6, 13, 7, 19, LandMaterial.Sand);
  paintRect(15, 23, 17, 25, LandMaterial.Dirt);

  // 3. Large scenic lake (west-center) with gently sloped sandy banks
  run({ type: 'lowerLand', x: 5, y: 10, width: 10, height: 11 });
  run({ type: 'lowerLand', x: 6, y: 11, width: 8, height: 9 });
  for (let y = 10; y <= 20; y++) {
    for (let x = 5; x <= 14; x++) {
      const idx = world.map.index(x, y);
      if (world.map.heights[idx]! < baseH) {
        world.map.waterLevel[idx] = baseH;
        world.map.terrain[idx] = terrainAppearance(LandMaterial.Sand, 0, TerrainEdgeStyle.Natural);
        world.map.refreshTileSurface(idx);
      }
    }
  }

  // 4. Multi-style footpath promenade (CrazyPaving, Brick, Tarmac, Boardwalk) + park entrance
  const promenade: Array<[number, number]> = [
    ...row(21, 15, 30),
    ...row(22, 16, 27),
    [16, 16],
    [16, 17],
    [16, 18],
    [16, 19],
    [16, 20],
    ...row(30, 19, 29),
    [29, 22],
    [29, 23],
    [29, 24],
    [29, 25],
    [29, 26],
    [29, 27],
    [29, 28],
    [29, 29],
    [19, 23],
    [19, 24],
    [19, 25],
    [19, 26],
    [19, 27],
    [19, 28],
    [19, 29],
    [18, 30],
    [17, 30],
    [16, 30],
    [15, 30],
    [15, 31],
    [15, 32],
    [15, 33],
  ];
  layPath(world, promenade);
  setParkEntrance(world, 15, 33);

  for (const [px, py] of promenade) {
    const tile = world.map.index(px, py);
    for (let el = world.map.firstElement(tile); el >= 0; el = world.map.nextElement(el)) {
      if (world.map.elType[el] !== ElementType.Path) continue;
      if (px === 16 && py <= 20) {
        world.map.pathStyle[el] = PathStyle.Boardwalk;
      } else if (py === 21 && px >= 16 && px <= 22) {
        world.map.pathStyle[el] = PathStyle.CrazyPaving;
      } else if (py === 22 && px >= 16 && px <= 21) {
        world.map.pathStyle[el] = PathStyle.Brick;
      } else if (py === 21 || py === 22) {
        world.map.pathStyle[el] = PathStyle.Tarmac;
      } else {
        world.map.pathStyle[el] = PathStyle.CrazyPaving;
      }
      if (py === 21 && px >= 17 && px <= 25 && px !== 20 && px !== 22) {
        world.map.elFlags[el] |= px % 2 === 0 ? PathFlag.Bench : PathFlag.Lamp;
      }
      if (py === 22 && (px === 17 || px === 20 || px === 24)) {
        world.map.elFlags[el] |= PathFlag.Bin;
      }
    }
  }

  // 5. Elevated bridges across all 3 support families (Masonry, Timber, Steel)
  const connectY = 0b00001010;
  const addBridgeTile = (x: number, y: number, z: number, style: PathStyle) => {
    const el = world.map.addElement(world.map.index(x, y), ElementType.Path, z, z + 2, connectY, 0);
    if (el >= 0) world.map.pathStyle[el] = style;
  };
  for (let y = 15; y <= 20; y++) addBridgeTile(20, y, baseH + 2, PathStyle.Brick);
  for (let y = 23; y <= 29; y++) addBridgeTile(11, y, baseH + 3, PathStyle.Boardwalk);
  for (let y = 23; y <= 29; y++) addBridgeTile(22, y, baseH + 4, PathStyle.Tarmac);

  // 6. Wooden Coaster + Steel Looping Coaster + Classic Stalls & Rides
  const briar = BUILTIN_DESIGNS.find((d) => d.name === 'Briar Cyclone')!;
  run({ type: 'createRide', rideType: briar.rideType, x: 26, y: 12, dir: 0 });
  const coasterId = world.rides.slotToId[0]!;
  const plan = planDesign(briar, coasterId, { x: 26, y: 12, level: baseH, dir: 0 });
  for (const cmd of plan.commands) run(cmd);
  run({ type: 'setRideState', rideId: coasterId, state: 2 });

  const shuttle = BUILTIN_DESIGNS.find((d) => d.name === 'Flashpoint Shuttle')!;
  run({ type: 'createRide', rideType: shuttle.rideType, x: 18, y: 3, dir: 0 });
  const steelId = world.rides.slotToId[1]!;
  const steelPlan = planDesign(shuttle, steelId, { x: 18, y: 3, level: baseH, dir: 0 });
  for (const cmd of steelPlan.commands) run(cmd);
  run({ type: 'setRideState', rideId: steelId, state: 2 });

  // Stalls row along the main promenade (Burger, Drink, Ice Cream, Restroom, Info Kiosk, Souvenir)
  run({ type: 'createRide', rideType: RideType.BurgerStall, x: 18, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.DrinkStall, x: 22, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.IceCreamStall, x: 24, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.Toilets, x: 26, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.InformationKiosk, x: 28, y: 20, dir: 1 });
  run({ type: 'createRide', rideType: RideType.SouvenirStall, x: 24, y: 23, dir: 3 });
  run({ type: 'createRide', rideType: RideType.MerryGoRound, x: 23, y: 16, dir: 0 });

  // Lush mixed botanical woodland groves around hills, lake, cliffs & promenade
  const scenerySpots: Array<[number, number, SceneryItem]> = [
    // Hill & lake woodland grove (all 5 tree species visible together!)
    [4, 11, SceneryItem.Conifer],
    [5, 13, SceneryItem.OakTree],
    [4, 15, SceneryItem.Conifer],
    [6, 17, SceneryItem.OakTree],
    [5, 19, SceneryItem.Conifer],
    [7, 7, SceneryItem.Conifer],
    [9, 7, SceneryItem.OakTree],
    [11, 8, SceneryItem.Conifer],
    [13, 8, SceneryItem.OakTree],
    [12, 10, SceneryItem.OakTree],
    [14, 10, SceneryItem.Conifer],
    [13, 12, SceneryItem.OakTree],
    [15, 12, SceneryItem.BirchTree],
    [15, 14, SceneryItem.BlossomTree],
    [15, 16, SceneryItem.AutumnTree],
    [15, 18, SceneryItem.OakTree],
    [14, 20, SceneryItem.Conifer],
    [10, 11, SceneryItem.Conifer],
    [8, 11, SceneryItem.OakTree],
    [6, 10, SceneryItem.Conifer],
    [6, 12, SceneryItem.OakTree],
    [7, 20, SceneryItem.OakTree],
    [9, 21, SceneryItem.BlossomTree],
    [11, 21, SceneryItem.BirchTree],
    [13, 21, SceneryItem.AutumnTree],
    [17, 11, SceneryItem.OakTree],
    [19, 10, SceneryItem.Conifer],
    [20, 8, SceneryItem.OakTree],
    [17, 14, SceneryItem.BirchTree],
    [21, 14, SceneryItem.BlossomTree],
    [23, 10, SceneryItem.Conifer],
    [24, 12, SceneryItem.OakTree],
    [25, 9, SceneryItem.Conifer],
    // Promenade flowers & accent trees
    [17, 19, SceneryItem.FlowerBed],
    [19, 19, SceneryItem.Shrub],
    [21, 19, SceneryItem.SunflowerPatch],
    [23, 19, SceneryItem.Shrub],
    [25, 19, SceneryItem.LavenderRows],
    [27, 19, SceneryItem.FlowerBed],
    [27, 22, SceneryItem.TieredFountain],
    [17, 23, SceneryItem.FlowerBed],
    [18, 23, SceneryItem.OakTree],
    [18, 26, SceneryItem.BlossomTree],
    [16, 28, SceneryItem.Conifer],
    [12, 31, SceneryItem.OakTree],
    [10, 34, SceneryItem.Conifer],
    [13, 35, SceneryItem.OakTree],
    [18, 33, SceneryItem.Conifer],
    [21, 33, SceneryItem.OakTree],
    [24, 33, SceneryItem.Conifer],
    // Eastern wooded hillside for rich dark/lit foliage contrast
    [30, 27, SceneryItem.OakTree],
    [32, 28, SceneryItem.Conifer],
    [31, 30, SceneryItem.AutumnTree],
    [33, 26, SceneryItem.OakTree],
    [34, 29, SceneryItem.Conifer],
    [30, 24, SceneryItem.BirchTree],
    [32, 23, SceneryItem.OakTree],
    [34, 24, SceneryItem.Conifer],
    [29, 32, SceneryItem.OakTree],
    [27, 32, SceneryItem.Conifer],
    // Dense upper & perimeter woodland groves (matching OpenRCT2 scenic forest density)
    [3, 12, SceneryItem.Conifer],
    [4, 17, SceneryItem.OakTree],
    [5, 14, SceneryItem.Conifer],
    [6, 19, SceneryItem.Conifer],
    [8, 6, SceneryItem.Conifer],
    [10, 6, SceneryItem.OakTree],
    [12, 6, SceneryItem.Conifer],
    [14, 7, SceneryItem.OakTree],
    [16, 6, SceneryItem.Conifer],
    [18, 6, SceneryItem.OakTree],
    [20, 6, SceneryItem.Conifer],
    [22, 7, SceneryItem.OakTree],
    [23, 8, SceneryItem.Conifer],
    [24, 10, SceneryItem.OakTree],
    [26, 11, SceneryItem.Conifer],
    [27, 13, SceneryItem.OakTree],
    [28, 15, SceneryItem.Conifer],
    [25, 15, SceneryItem.OakTree],
    [29, 17, SceneryItem.Conifer],
    [31, 18, SceneryItem.OakTree],
    [33, 19, SceneryItem.Conifer],
    [35, 22, SceneryItem.OakTree],
    [36, 25, SceneryItem.Conifer],
    [35, 27, SceneryItem.OakTree],
    [33, 30, SceneryItem.Conifer],
    [25, 34, SceneryItem.OakTree],
    [22, 35, SceneryItem.Conifer],
    [19, 35, SceneryItem.OakTree],
    [17, 35, SceneryItem.Conifer],
    [11, 32, SceneryItem.Conifer],
    [9, 35, SceneryItem.OakTree],
    [7, 32, SceneryItem.Conifer],
    [6, 28, SceneryItem.OakTree],
    [5, 24, SceneryItem.Conifer],
  ];
  // Ensure scenery spots skip water tiles cleanly
  for (const [sx, sy, item] of scenerySpots) {
    const idx = world.map.index(sx, sy);
    if ((world.map.waterLevel[idx] ?? 0) > world.map.heights[idx]!) continue;
    placeScenery(world.map, sx, sy, item, 0);
  }

  // 7. Sunlit Savanna Zoo Exhibit (south-west, x=8..14, y=24..29) spanned by Timber bridge
  act({
    type: 'paintBiome',
    x0: 8,
    y0: 24,
    x1: 14,
    y1: 29,
    material: LandMaterial.SavannaGrass,
  });
  for (let x = 8; x <= 14; x++) {
    act({ type: 'placeBarrier', x, y: 24, edge: 3, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x, y: 29, edge: 1, barrierId: BarrierId.Glass });
  }
  for (let y = 24; y <= 29; y++) {
    act({ type: 'placeBarrier', x: 8, y, edge: 2, barrierId: BarrierId.Glass });
    act({ type: 'placeBarrier', x: 14, y, edge: 0, barrierId: BarrierId.Glass });
  }
  act({ type: 'setGate', x: 14, y: 27, edge: 0, gate: true, open: false });
  placeScenery(world.map, 9, 25, SceneryItem.SavannaAcacia, 0);
  placeScenery(world.map, 13, 25, SceneryItem.ExhibitFeeder, 0);

  // 8. Deep-Water Aquarium Glass Tank (south-east, x=21..28, y=24..29, H=2 -> waterLevel=6)
  paintRect(21, 24, 28, 29, LandMaterial.Sand);
  for (let x = 21; x <= 28; x++) {
    act({ type: 'placeBarrier', x, y: 24, edge: 3, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x, y: 29, edge: 1, barrierId: BarrierId.AquariumGlass });
  }
  for (let y = 24; y <= 29; y++) {
    act({ type: 'placeBarrier', x: 21, y, edge: 2, barrierId: BarrierId.AquariumGlass });
    act({ type: 'placeBarrier', x: 28, y, edge: 0, barrierId: BarrierId.AquariumGlass });
  }
  for (let step = 0; step < 4; step++) {
    run({ type: 'raiseWater', x: 24, y: 26, width: 1, height: 1 });
  }
  refreshExhibits(world);

  const zooId = world.exhibits.exhibitOf(world.map.index(10, 26));
  const tankId = world.exhibits.exhibitOf(world.map.index(25, 26));

  placeScenery(world.map, 20, 27, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 20, 28, SceneryItem.WaterFilter, 0);
  placeScenery(world.map, 24, 31, SceneryItem.DonationBox, 0);
  placeScenery(world.map, 26, 31, SceneryItem.ExhibitInfoSign, 0);

  const placeAnimalAt = (
    speciesId: number,
    exhibitId: number,
    x: number,
    y: number,
    zLevels: number,
    sex: AnimalSex,
    pose: number,
    heading: number,
  ) => {
    const tile = world.map.index(Math.floor(x), Math.floor(y));
    const slot = spawnAnimal(world, SPECIES_BY_ID[speciesId]!, exhibitId, tile, sex, 0);
    world.animals.cols.x[slot] = Math.round(x * TILE_UNITS);
    world.animals.cols.y[slot] = Math.round(y * TILE_UNITS);
    world.animals.cols.z[slot] = Math.round(zLevels * Z_STEP);
    world.animals.cols.state[slot] = pose;
    world.animals.cols.heading[slot] = heading;
    world.animals.cols.happiness[slot] = 245;
    world.animals.cols.health[slot] = 255;
    world.animals.cols.hunger[slot] = 225;
  };
  placeAnimalAt(0, zooId, 10.2, 27.4, baseH, AnimalSex.Male, AnimalPoseState.Idle, 0);
  placeAnimalAt(3, zooId, 13.0, 26.8, baseH, AnimalSex.Male, AnimalPoseState.Idle, 2);

  placeAnimalAt(20, tankId, 25.2, 27.5, 6.2, AnimalSex.Female, AnimalPoseState.Playing, 0);
  placeAnimalAt(20, tankId, 23.6, 28.4, 4.2, AnimalSex.Male, AnimalPoseState.Walking, 1);
  placeAnimalAt(21, tankId, 25.8, 28.6, 4.3, AnimalSex.Male, AnimalPoseState.Walking, 0);
  placeAnimalAt(21, tankId, 26.6, 26.4, 4.7, AnimalSex.Female, AnimalPoseState.Walking, 2);
  placeAnimalAt(22, tankId, 27.3, 28.2, 3.6, AnimalSex.Male, AnimalPoseState.Stalking, 0);
  placeAnimalAt(23, tankId, 26.8, 25.4, 3.8, AnimalSex.Female, AnimalPoseState.Playing, 1);

  if (hireStaff(world, StaffKind.Zookeeper)) {
    const s = world.staff.count - 1;
    world.staff.cols.x[s] = Math.round(20.5 * TILE_UNITS);
    world.staff.cols.y[s] = Math.round(29.5 * TILE_UNITS);
    world.staff.cols.z[s] = baseH * Z_STEP;
  }
  const spawnGuestAt = (gx: number, gy: number, gz: number, heading: number) => {
    const slot = world.guests.spawn();
    if (slot < 0) return;
    world.guests.cols.x[slot] = Math.round((gx + 0.5) * TILE_UNITS);
    world.guests.cols.y[slot] = Math.round((gy + 0.5) * TILE_UNITS);
    world.guests.cols.z[slot] = gz * Z_STEP;
    world.guests.cols.heading[slot] = heading;
    world.guests.cols.state[slot] = GuestState.Wandering;
    world.guests.cols.cash[slot] = 8000;
    world.guests.cols.happiness[slot] = 225;
    world.guests.cols.energy[slot] = 225;
  };
  for (const gx of [17, 18, 19, 21, 23, 25, 27]) spawnGuestAt(gx, 21, baseH, 0);
  for (const gx of [17, 19, 22, 24]) spawnGuestAt(gx, 22, baseH, 2);
  for (const gx of [21, 23, 24, 25, 26, 27, 28]) spawnGuestAt(gx, 30, baseH, 3);
  for (const gy of [25, 27, 28]) spawnGuestAt(29, gy, baseH, 2);
  for (const gy of [25, 27]) spawnGuestAt(22, gy, baseH + 4, 0);
  for (const gy of [16, 18]) spawnGuestAt(20, gy, baseH + 2, 1);

  for (let t = 0; t < 18; t++) sim.step();

  return {
    world,
    bytes: serialize(world),
    cliffTopTile: { x: 17, y: 14 },
    editableFlatTile: { x: 15, y: 24 },
  };
}

for (const backend of ['WebGL2', 'Canvas2D'] as const) {
  test(`captures pixel-ratio audit views + verifies zero regressions on ${backend}`, async ({
    page,
  }) => {
    test.setTimeout(backend === 'Canvas2D' ? 240_000 : 180_000);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    if (backend === 'Canvas2D') {
      await forceCanvas2D(page);
    }

    expect(SAVE_VERSION).toBe(62);
    const park = buildPixelRatioPark();
    await startStarterPark(page);
    await expect(page.locator('.hud')).toContainText(backend);
    await toolbarAction(page, 'Pause');
    await importWorld(page, park.bytes);

    const tag = backend.toLowerCase();
    const saveProof = async (name: string) => {
      if (!PROOF_DIR) return;
      fs.mkdirSync(PROOF_DIR, { recursive: true });
      await page.screenshot({ path: path.join(PROOF_DIR, `${PROOF_PREFIX}-${name}-${tag}.png`) });
    };

    // Warm up lazy atlas pages across the park
    await centerCameraOn(page, park.world, { x: 20, y: 20 }, 1.0);
    await page.waitForTimeout(5500);
    await centerCameraOn(page, park.world, { x: 24, y: 21 }, 2.4);
    await page.waitForTimeout(2500);
    await centerCameraOn(page, park.world, { x: 25, y: 27 }, 2.4);
    await page.waitForTimeout(2500);

    // 1. 1x Gameplay Overview (hills + cliffs + lake + mixed trees + stalls + coasters + zoo + aquarium)
    await centerCameraOn(page, park.world, { x: 19, y: 19 }, 1.0);
    await page.waitForTimeout(1800);
    await saveProof('01-overview');

    // 2. Close-up (>= 2.2x): grass + rolling hills + mixed trees/blossoms + cliffs + lake water
    await centerCameraOn(page, park.world, { x: 14, y: 15 }, 2.4);
    await page.waitForTimeout(1800);
    await saveProof('02-grass-trees-cliffs-water');

    // 3. Close-up (>= 2.2x): stalls (Burger/Drink/IceCream/Restroom/Kiosk) + cobblestone/brick/tarmac paths + coaster
    await centerCameraOn(page, park.world, { x: 23, y: 20 }, 2.4);
    await page.waitForTimeout(1800);
    await saveProof('03-stalls-paths-coaster');

    // 4. Close-up (>= 2.2x): Aquarium tank with underwater gallery & overhead bridge + Orcas/Dolphins/Sharks + Zoo
    await centerCameraOn(page, park.world, { x: 23, y: 27 }, 2.25);
    await page.waitForTimeout(1800);
    await saveProof('04-aquarium-zoo-closeup');

    // 5. Cross-feature regression checks (PR #316 sheer-cliff picking + Ctrl+Z + PR #324 Cut-Away/See-Through)
    await centerCameraOn(page, park.world, park.cliffTopTile, 1.5);
    await page.waitForTimeout(500);
    await toolbarAction(page, 'Land');
    const landWin = page.getByRole('group', { name: 'Land', exact: true });
    await expect(landWin).toBeVisible();
    const [cliffX, cliffY] = await tileScreenPoint(page, park.world, park.cliffTopTile);
    const expectedCliffIndex = park.world.map.index(park.cliffTopTile.x, park.cliffTopTile.y);
    const cursor = page.locator('.land-overlay .land-sel').first();
    await expect(async () => {
      await page.mouse.move(cliffX, cliffY);
      await expect(cursor).toBeVisible({ timeout: 1500 });
      const tileAttr = await cursor.getAttribute('data-tile');
      expect(Number(tileAttr)).toBe(expectedCliffIndex);
    }).toPass({ timeout: 20_000, intervals: [500] });
    await landWin.getByRole('button', { name: 'Close Land' }).click();

    await toolbarAction(page, 'View options');
    const viewWin = page.getByRole('group', { name: 'View options', exact: true });
    await expect(viewWin).toBeVisible();
    const slider = viewWin.getByRole('slider', { name: 'Cut-Away height' });
    await slider.fill('4');
    await slider.dispatchEvent('input');
    const seePathsBox = viewWin.getByRole('checkbox', { name: 'See-Through Paths & Supports' });
    await seePathsBox.check();
    const filterHud = page.locator('.view-filter-hud');
    await expect(filterHud).toContainText('Cut-Away H=4');
    await viewWin.getByRole('button', { name: 'Reset All View Toggles' }).click();
    await expect(filterHud).toBeHidden();
    await viewWin.getByRole('button', { name: 'Close View options' }).click();

    expect(consoleErrors).toEqual([]);
  });
}
