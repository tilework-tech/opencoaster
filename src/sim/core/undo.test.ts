import { describe, expect, it } from 'vitest';
import { Simulation } from './simulation';
import { MAX_UNDO_STEPS, UndoManager } from './undo';
import type { Command } from './commands';
import { OWNED, PathFlag, PathRailing, PathStyle, Surface } from '../map/tile-map';
import { PathAddition } from '../map/paths';
import { SceneryItem } from '../map/scenery';
import { LandMaterial } from '../map/styles';
import { RideType } from '../rides/ride-types';
import { RidePhase, RideState } from '../rides/ride-store';
import { PIECES } from '../track/catalog';
import { PieceMode, Slope, Bank } from '../track/track-types';
import { getConstructionCursor } from '../track/construction';
import {
  BarrierId,
  barrierCondition,
  FULL_BARRIER_CONDITION,
  withBarrierCondition,
} from '../zoo/barriers';
import { SPECIES_CATALOG } from '../zoo/species';
import { barrierResearchId, speciesResearchId } from '../research/zoo-research';
import { FLOWER_BED } from '../staff/grounds';
import { MazeWallStyle } from '../rides/maze-store';
import { SimRunner } from '../../worker/sim-runner';
import type { FromWorker, UndoResultMessage, UndoStateMessage } from '../../worker/protocol';
import { BUILTIN_DESIGNS } from '../../designs/builtin';
import { planDesign } from '../../designs/planner';

function createOwnedSim(width = 32, height = 32): { sim: Simulation; undo: UndoManager } {
  const sim = new Simulation({ seed: 42, width, height });
  const { map } = sim.world;
  map.fillFlat(2);
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      map.ownership[map.index(x, y)] = OWNED;
    }
  }
  sim.world.economy.cash = 5_000_000;
  sim.world.scenario.zoo = { enabled: true };
  sim.world.research.unlocked.add(RideType.MerryGoRound);
  sim.world.research.unlocked.add(RideType.BurgerStall);
  sim.world.research.unlocked.add(RideType.WoodenCoaster);
  sim.world.research.unlocked.add(RideType.Maze);
  sim.world.research.unlocked.add(barrierResearchId(BarrierId.Concrete));
  for (const species of SPECIES_CATALOG) {
    sim.world.research.unlocked.add(speciesResearchId(species.id));
  }
  const undo = new UndoManager();
  sim.setCommandHook(undo);
  return { sim, undo };
}

function run(sim: Simulation, command: Command, groupId?: number, groupLabel?: string): void {
  sim.enqueue(command, undefined, groupId, groupLabel);
  sim.applyPendingCommands();
}

describe('Global Undo / Redo engine', () => {
  it('undoes and redoes sloped land, sheer cliffs, and surface paint with exact cash restoration', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const { map } = world;
    const initialCash = world.economy.cash;
    const tile = map.index(10, 10);
    const neighbor = map.index(11, 10);

    // 1. Sloped raise land
    run(sim, { type: 'raiseLand', x: 10, y: 10, width: 1, height: 1 });
    expect(map.heights[tile]).toBe(3);
    expect(map.slope[neighbor]).not.toBe(0);
    const afterSlopedCash = world.economy.cash;
    expect(afterSlopedCash).toBeLessThan(initialCash);

    // 2. Sheer vertical cliff raise on (14, 14)
    const sheerTile = map.index(14, 14);
    const sheerNeighbor = map.index(15, 14);
    run(sim, { type: 'raiseLand', x: 14, y: 14, width: 1, height: 1, sheer: true });
    expect(map.heights[sheerTile]).toBe(3);
    expect(map.slope[sheerTile]).toBe(0);
    expect(map.heights[sheerNeighbor]).toBe(2);
    expect(map.slope[sheerNeighbor]).toBe(0);
    const afterSheerCash = world.economy.cash;
    expect(afterSheerCash).toBeLessThan(afterSlopedCash);

    // 3. Paint land surface
    run(sim, { type: 'paintLand', x: 14, y: 14, width: 1, height: 1, surface: LandMaterial.Sand });
    expect(map.terrain[sheerTile]).toBe(LandMaterial.Sand);

    // Undo paint -> sheer -> sloped
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Paint land' });
    expect(map.terrain[sheerTile]).toBe(0);

    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Raise land' });
    expect(map.heights[sheerTile]).toBe(2);
    expect(map.slope[sheerTile]).toBe(0);
    expect(world.economy.cash).toBe(afterSlopedCash);

    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Raise land' });
    expect(map.heights[tile]).toBe(2);
    expect(map.slope[neighbor]).toBe(0);
    expect(world.economy.cash).toBe(initialCash);

    // Nothing left to undo
    expect(undo.undo(world)).toEqual({ ok: false, message: 'Nothing to undo' });

    // Redo sloped & sheer & paint
    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Raise land' });
    expect(map.heights[tile]).toBe(3);
    expect(world.economy.cash).toBe(afterSlopedCash);

    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Raise land' });
    expect(map.heights[sheerTile]).toBe(3);
    expect(map.slope[sheerNeighbor]).toBe(0);
    expect(world.economy.cash).toBe(afterSheerCash);

    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Paint land' });
    expect(map.terrain[sheerTile]).toBe(LandMaterial.Sand);
  });

  it('undoes and redoes water raise/lower and clear/bulldoze cleanly', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const { map } = world;
    // Dig a 2x2 basin first
    run(sim, { type: 'lowerLand', x: 10, y: 10, width: 2, height: 2, sheer: true });
    const basinTile = map.index(10, 10);
    expect(map.heights[basinTile]).toBe(1);
    const beforeWaterCash = world.economy.cash;

    run(sim, { type: 'raiseWater', x: 10, y: 10, width: 2, height: 2 });
    expect(map.waterLevel[basinTile]).toBe(2);
    expect(map.surface[basinTile]).toBe(Surface.Water);
    const afterWaterCash = world.economy.cash;
    expect(afterWaterCash).toBeLessThan(beforeWaterCash);

    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Raise water' });
    expect(map.waterLevel[basinTile]).toBe(0);
    expect(world.economy.cash).toBe(beforeWaterCash);

    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Raise water' });
    expect(map.waterLevel[basinTile]).toBe(2);
    expect(world.economy.cash).toBe(afterWaterCash);

    // Clear / bulldoze scenery & path addition
    run(sim, { type: 'placeScenery', x: 16, y: 16, item: SceneryItem.OakTree });
    run(sim, { type: 'placePath', x: 17, y: 16 });
    run(sim, { type: 'setPathAddition', x: 17, y: 16, addition: PathAddition.Bench });
    const beforeClearCash = world.economy.cash;
    const treeTile = map.index(16, 16);
    const pathTile = map.index(17, 16);
    expect(map.firstElement(treeTile)).toBeGreaterThanOrEqual(0);
    expect(map.elFlags[map.pathElement(pathTile, -1)]! & PathFlag.Bench).not.toBe(0);

    run(sim, { type: 'clearScenery', x: 16, y: 16, width: 2, height: 1 });
    expect(map.firstElement(treeTile)).toBe(-1);
    expect(map.elFlags[map.pathElement(pathTile, -1)]! & PathFlag.Bench).toBe(0);

    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Clear scenery' });
    expect(map.firstElement(treeTile)).toBeGreaterThanOrEqual(0);
    expect(map.elFlags[map.pathElement(pathTile, -1)]! & PathFlag.Bench).not.toBe(0);
    expect(world.economy.cash).toBe(beforeClearCash);
  });

  it('undoes and redoes footpath runs, queues, railings, path additions, and prevents cash exploits', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const { map } = world;
    const startCash = world.economy.cash;

    // 5-tile footpath run in a single command
    run(sim, {
      type: 'placePathRun',
      placements: [
        { x: 8, y: 8, style: PathStyle.CrazyPaving, railing: PathRailing.Iron },
        { x: 9, y: 8, style: PathStyle.CrazyPaving, railing: PathRailing.Iron },
        { x: 10, y: 8, style: PathStyle.CrazyPaving, railing: PathRailing.Iron },
        { x: 11, y: 8, style: PathStyle.CrazyPaving, railing: PathRailing.Iron },
        { x: 12, y: 8, style: PathStyle.CrazyPaving, railing: PathRailing.Iron },
      ],
    });
    const afterRunCash = world.economy.cash;
    expect(afterRunCash).toBeLessThan(startCash);
    for (let x = 8; x <= 12; x++) {
      expect(map.isWalkable(map.index(x, 8))).toBe(true);
    }

    // Queue tile + path addition
    run(sim, { type: 'placePath', x: 10, y: 9, queue: true });
    expect(map.isQueue(map.index(10, 9))).toBe(true);
    run(sim, { type: 'setPathAddition', x: 9, y: 8, addition: PathAddition.Bin });
    expect(map.elFlags[map.pathElement(map.index(9, 8), -1)]! & PathFlag.Bin).not.toBe(0);

    // Undo addition, queue, and entire 5-tile run in 3 presses
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Place path item' });
    expect(map.elFlags[map.pathElement(map.index(9, 8), -1)]! & PathFlag.Bin).toBe(0);

    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Place queue' });
    expect(map.isQueue(map.index(10, 9))).toBe(false);

    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Place footpath' });
    for (let x = 8; x <= 12; x++) {
      expect(map.isWalkable(map.index(x, 8))).toBe(false);
    }
    expect(world.economy.cash).toBe(startCash);

    // Redo restores path style & railing accurately
    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Place footpath' });
    expect(world.economy.cash).toBe(afterRunCash);
    expect(map.isWalkable(map.index(8, 8))).toBe(true);

    // Cash exploit guard: remove path (+refund), drain cash to 0 -> undo refuses instead of going negative
    run(sim, { type: 'removePath', x: 8, y: 8 });
    expect(map.isWalkable(map.index(8, 8))).toBe(false);
    world.economy.cash = 0;
    const refused = undo.undo(world);
    expect(refused.ok).toBe(false);
    expect(refused.message).toContain('insufficient funds');
    expect(map.isWalkable(map.index(8, 8))).toBe(false);
    expect(world.economy.cash).toBe(0);
  });

  it('undoes and redoes single-tile scenery, multi-tile landmarks, walls, signs, and flowerbeds with zero phantom elements', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const { map } = world;
    const baseElements = map.elementCount;
    const startCash = world.economy.cash;

    // 2x2 landmark (Ancient Giant Sequoia = 2600)
    run(sim, { type: 'placeScenery', x: 6, y: 6, item: 2600 as SceneryItem, rotation: 0 });
    expect(map.elementCount).toBe(baseElements + 4);
    const afterLandmarkCash = world.economy.cash;
    expect(afterLandmarkCash).toBeLessThan(startCash);

    // Edge wall
    run(sim, { type: 'placeScenery', x: 10, y: 10, item: SceneryItem.WoodenFence, rotation: 1 });
    expect(map.elementCount).toBe(baseElements + 5);

    // Sign with custom text
    run(sim, {
      type: 'placeScenery',
      x: 11,
      y: 10,
      item: SceneryItem.SignBoard,
      rotation: 0,
      text: 'Welcome!',
    });
    expect(map.scenerySignText.size).toBe(1);

    // Flowerbed brush
    run(sim, {
      type: 'sceneryBrush',
      brush: {
        flowers: true,
        tiles: [
          { x: 12, y: 12 },
          { x: 13, y: 12 },
        ],
      },
    });
    expect(world.grounds[map.index(12, 12)]! & FLOWER_BED).toBe(FLOWER_BED);
    expect(world.grounds[map.index(13, 12)]! & FLOWER_BED).toBe(FLOWER_BED);

    // Undo all 4 steps
    expect(undo.undo(world).ok).toBe(true);
    expect(world.grounds[map.index(12, 12)]! & FLOWER_BED).toBe(0);
    expect(world.grounds[map.index(13, 12)]! & FLOWER_BED).toBe(0);

    expect(undo.undo(world).ok).toBe(true);
    expect(map.scenerySignText.size).toBe(0);

    expect(undo.undo(world).ok).toBe(true);
    expect(map.elementCount).toBe(baseElements + 4);

    expect(undo.undo(world).ok).toBe(true);
    expect(map.elementCount).toBe(baseElements);
    expect(world.economy.cash).toBe(startCash);

    // Redo landmark & sign text
    expect(undo.redo(world).ok).toBe(true);
    expect(map.elementCount).toBe(baseElements + 4);
    expect(world.economy.cash).toBe(afterLandmarkCash);

    expect(undo.redo(world).ok).toBe(true);
    expect(undo.redo(world).ok).toBe(true);
    expect([...map.scenerySignText.values()]).toEqual(['Welcome!']);
  });

  it('undoes and redoes coaster starter station batch and individual track pieces with exact cursor & cash restoration', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const startCash = world.economy.cash;

    run(sim, { type: 'createRide', rideType: RideType.WoodenCoaster, x: 10, y: 10, dir: 0 });
    expect(world.rides.count).toBe(1);
    const rideId = world.rides.slotToId[0]!;
    const afterCreateCash = world.economy.cash;

    // Starter station batch (3 station pieces grouped as 1 undo step)
    const stationId = PIECES.find((p) => p.shape === 'station')!.id;
    const straightId = PIECES.find(
      (p) =>
        p.shape === 'straight' &&
        p.entrySlope === Slope.Flat &&
        p.exitSlope === Slope.Flat &&
        p.entryBank === Bank.None &&
        p.exitBank === Bank.None &&
        !p.diagonalEntry,
    )!.id;
    run(
      sim,
      {
        type: 'placeTrack',
        rideId,
        pieceType: stationId,
        x: 10,
        y: 10,
        z: 4,
        dir: 0,
        mode: PieceMode.Normal,
      },
      101,
      'Starter station',
    );
    run(
      sim,
      {
        type: 'placeTrack',
        rideId,
        pieceType: stationId,
        x: 11,
        y: 10,
        z: 4,
        dir: 0,
        mode: PieceMode.Normal,
      },
      101,
      'Starter station',
    );
    run(
      sim,
      {
        type: 'placeTrack',
        rideId,
        pieceType: stationId,
        x: 12,
        y: 10,
        z: 4,
        dir: 0,
        mode: PieceMode.Normal,
      },
      101,
      'Starter station',
    );
    expect(world.track.count[rideId]).toBe(3);
    const afterStationCash = world.economy.cash;
    expect(afterStationCash).toBeLessThan(afterCreateCash);

    // Individual track piece
    run(sim, {
      type: 'placeTrack',
      rideId,
      pieceType: straightId,
      x: 13,
      y: 10,
      z: 4,
      dir: 0,
      mode: PieceMode.Normal,
    });
    expect(world.track.count[rideId]).toBe(4);
    expect(getConstructionCursor(world, rideId).x).toBe(14);
    const afterPieceCash = world.economy.cash;

    // Undo single piece
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Track piece' });
    expect(world.track.count[rideId]).toBe(3);
    expect(getConstructionCursor(world, rideId).x).toBe(13);
    expect(world.economy.cash).toBe(afterStationCash);

    // Undo entire starter station in ONE press
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Starter station' });
    expect(world.track.count[rideId]).toBe(0);
    expect(getConstructionCursor(world, rideId).hasTrack).toBe(false);
    expect(world.economy.cash).toBe(afterCreateCash);

    // Undo createRide removes the empty closed coaster
    expect(undo.undo(world).ok).toBe(true);
    expect(world.rides.count).toBe(0);
    expect(world.economy.cash).toBe(startCash);

    // Redo coaster + starter station + track piece
    expect(undo.redo(world).ok).toBe(true);
    expect(world.rides.count).toBe(1);
    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Starter station' });
    expect(world.track.count[rideId]).toBe(3);
    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Track piece' });
    expect(world.track.count[rideId]).toBe(4);
    expect(world.economy.cash).toBe(afterPieceCash);
  });

  it('undoes and redoes Hedge Maze tile builds, carvings, style changes, and removals', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const startCash = world.economy.cash;

    run(sim, { type: 'createRide', rideType: RideType.Maze, x: 10, y: 10, dir: 0, mazeSize: 1 });
    expect(world.rides.count).toBe(1);
    const rideId = world.rides.slotToId[0]!;
    expect(world.mazes.get(rideId)?.tiles.size).toBe(1);
    const afterCreateCash = world.economy.cash;

    // Expand maze by 2 tiles in a drag group
    run(sim, { type: 'mazeBuildTile', rideId, x: 11, y: 10, carveFromX: 10, carveFromY: 10 }, 202);
    run(sim, { type: 'mazeBuildTile', rideId, x: 12, y: 10, carveFromX: 11, carveFromY: 10 }, 202);
    expect(world.mazes.get(rideId)?.tiles.size).toBe(3);
    const afterBuildCash = world.economy.cash;

    // Change wall style
    run(sim, { type: 'setMazeStyle', rideId, style: MazeWallStyle.Brick });
    expect(world.mazes.get(rideId)?.style).toBe(MazeWallStyle.Brick);

    // Undo style
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Maze style' });
    expect(world.mazes.get(rideId)?.style).toBe(MazeWallStyle.Hedges);

    // Undo entire 2-tile drag in ONE press
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Maze tile' });
    expect(world.mazes.get(rideId)?.tiles.size).toBe(1);
    expect(world.economy.cash).toBe(afterCreateCash);

    // Undo maze creation removes all starter hedges too
    expect(undo.undo(world).ok).toBe(true);
    expect(world.rides.count).toBe(0);
    expect(world.mazes.has(rideId)).toBe(false);
    expect(world.economy.cash).toBe(startCash);

    // Redo maze + 2-tile drag
    expect(undo.redo(world).ok).toBe(true);
    expect(undo.redo(world).ok).toBe(true);
    expect(world.mazes.get(rideId)?.tiles.size).toBe(3);
    expect(world.economy.cash).toBe(afterBuildCash);
  });

  it('undoes and redoes Zoo barriers, keeper gates, repairs, biome paint, and re-adopts enclosed animals', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const { map } = world;

    // Build a 6x6 enclosed exhibit (x: 10..15, y: 10..15) so species space requirements are satisfied
    const wallCmds: Command[] = [];
    for (let x = 10; x <= 15; x++) {
      wallCmds.push({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 10, edge: 3, barrierId: BarrierId.Concrete },
      });
      wallCmds.push({
        type: 'zoo',
        action: { type: 'placeBarrier', x, y: 15, edge: 1, barrierId: BarrierId.Concrete },
      });
    }
    for (let y = 10; y <= 15; y++) {
      wallCmds.push({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 10, y, edge: 2, barrierId: BarrierId.Concrete },
      });
      wallCmds.push({
        type: 'zoo',
        action: { type: 'placeBarrier', x: 15, y, edge: 0, barrierId: BarrierId.Concrete },
      });
    }
    for (const cmd of wallCmds) run(sim, cmd, 303, 'Barrier');

    const centerTile = map.index(12, 12);
    const exhibitId = world.exhibits.exhibitOf(centerTile);
    expect(exhibitId).toBeGreaterThan(0);

    // Add a keeper gate on (10, 10) edge 3 with a path outside at (10, 9)
    run(sim, { type: 'placePath', x: 10, y: 9 });
    run(sim, {
      type: 'zoo',
      action: { type: 'setGate', x: 10, y: 10, edge: 3, gate: true, open: false },
    });
    // Adopt an animal into the exhibit
    const species = SPECIES_CATALOG[0]!;
    run(sim, { type: 'zoo', action: { type: 'buyAnimal', speciesId: species.id, exhibitId } });
    expect(world.animals.count).toBe(1);
    expect(world.animals.cols.exhibit[0]).toBe(exhibitId);

    // Damage a barrier and repair it, then undo repair
    const topLeft = map.index(10, 10);
    const wallEl = map.firstElement(topLeft);
    map.setBarrierData(topLeft, wallEl, withBarrierCondition(map.elData[wallEl]!, 80));
    const beforeRepairCash = world.economy.cash;
    run(sim, { type: 'zoo', action: { type: 'repairExhibitBarriers', exhibitId } });
    expect(barrierCondition(map.elData[wallEl]!)).toBe(FULL_BARRIER_CONDITION);
    expect(world.economy.cash).toBeLessThan(beforeRepairCash);
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Repair barriers' });
    expect(world.economy.cash).toBe(beforeRepairCash);
    expect(barrierCondition(map.elData[map.firstElement(topLeft)]!)).toBe(80);
    expect(undo.redo(world)).toEqual({ ok: true, message: 'Redid Repair barriers' });

    // Remove a barrier (opens enclosure) -> Undo removing barrier closes enclosure & keeps animal adopted
    run(sim, { type: 'zoo', action: { type: 'removeBarrier', x: 11, y: 10, edge: 3 } });
    expect(world.exhibits.exhibitOf(centerTile)).toBe(0);

    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Remove barrier' });
    expect(world.exhibits.exhibitOf(centerTile)).toBe(exhibitId);
    expect(world.animals.cols.exhibit[0]).toBe(exhibitId);

    // Paint biome undo/redo
    run(sim, {
      type: 'zoo',
      action: {
        type: 'paintBiome',
        x0: 10,
        y0: 10,
        x1: 12,
        y1: 12,
        material: LandMaterial.SavannaGrass,
      },
    });
    expect(map.terrain[centerTile]).toBe(LandMaterial.SavannaGrass);
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Paint biome' });
    expect(map.terrain[centerTile]).toBe(0);
  });

  it('undoes closed flat rides, newly placed stalls, and entrance/exit relocations, while refusing open rides with riders', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;
    const startCash = world.economy.cash;

    // 1. Newly placed Burger Stall (auto-opened, 0 guests served) -> undoes cleanly
    run(sim, { type: 'createRide', rideType: RideType.BurgerStall, x: 8, y: 8, dir: 0 });
    expect(world.rides.count).toBe(1);
    expect(world.economy.cash).toBeLessThan(startCash);
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Place Burger Stall' });
    expect(world.rides.count).toBe(0);
    expect(world.economy.cash).toBe(startCash);

    // 2. Flat Ride (Merry-Go-Round) + Entrance + Relocate Entrance
    run(sim, { type: 'createRide', rideType: RideType.MerryGoRound, x: 12, y: 12, dir: 0 });
    expect(world.rides.count).toBe(1);
    const rideId = world.rides.slotToId[0]!;
    const afterCarouselCash = world.economy.cash;

    run(sim, { type: 'placeRideEntrance', rideId, x: 10, y: 12 });
    expect(world.rides.cols.entrancePlaced[0]).toBe(1);
    expect(world.rides.cols.entranceX[0]).toBe(10);
    const afterEntrance1Cash = world.economy.cash;

    // Relocate entrance to (10, 13)
    run(sim, { type: 'placeRideEntrance', rideId, x: 10, y: 13 });
    expect(world.rides.cols.entranceX[0]).toBe(10);
    expect(world.rides.cols.entranceY[0]).toBe(13);

    // Undo relocation -> restores previous entrance at (10, 12)
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Ride entrance' });
    expect(world.rides.cols.entranceX[0]).toBe(10);
    expect(world.rides.cols.entranceY[0]).toBe(12);
    expect(world.economy.cash).toBe(afterEntrance1Cash);

    // Undo original entrance -> removes entrance & refunds path cost
    expect(undo.undo(world)).toEqual({ ok: true, message: 'Undid Ride entrance' });
    expect(world.rides.cols.entrancePlaced[0]).toBe(0);
    expect(world.economy.cash).toBe(afterCarouselCash);

    // Now mark ride Open with active riders -> Undo refuses safely without corrupting state
    world.rides.cols.state[0] = RideState.Open;
    world.rides.cols.phase[0] = RidePhase.Running;
    world.rides.cols.boarded[0] = 4;
    const blocked = undo.undo(world);
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toBe('Cannot undo: ride is open or has riders.');
    expect(world.rides.count).toBe(1);

    // Close ride and clear riders -> Undo now removes the ride cleanly and refunds exact cost
    world.rides.cols.state[0] = RideState.Closed;
    world.rides.cols.phase[0] = RidePhase.Closed;
    world.rides.cols.boarded[0] = 0;
    expect(undo.undo(world).ok).toBe(true);
    expect(world.rides.count).toBe(0);
    expect(world.economy.cash).toBe(startCash);
  });

  it('clears redo stack on new edit, respects MAX_UNDO_STEPS, and groups drag strokes in SimRunner', () => {
    const { sim, undo } = createOwnedSim();
    const { world } = sim;

    // Redo clears when a new edit is made after undoing
    run(sim, { type: 'placeScenery', x: 5, y: 5, item: SceneryItem.OakTree });
    run(sim, { type: 'placeScenery', x: 6, y: 5, item: SceneryItem.OakTree });
    expect(undo.undo(world).ok).toBe(true);
    expect(undo.canRedo).toBe(true);
    run(sim, { type: 'placeScenery', x: 7, y: 5, item: SceneryItem.OakTree });
    expect(undo.canRedo).toBe(false);
    expect(undo.redo(world)).toEqual({ ok: false, message: 'Nothing to redo' });

    // Bounded history stack
    const small = new UndoManager(3);
    sim.setCommandHook(small);
    for (let i = 0; i < 6; i++) {
      run(sim, { type: 'placeScenery', x: 10 + i, y: 20, item: SceneryItem.Shrub });
    }
    expect(small.undoCount).toBe(3);
    expect(MAX_UNDO_STEPS).toBe(40);
  });

  it('integrates drag-stroke grouping, reset on init, and multiplayer guard through SimRunner', () => {
    const posted: FromWorker[] = [];
    let now = 0;
    const runner = new SimRunner({ post: (msg) => posted.push(msg) }, () => (now += 16));
    runner.handle({
      type: 'init',
      seed: 7,
      width: 32,
      height: 32,
      initialGuests: 0,
    });
    runner.handle({ type: 'setPaused', paused: true });

    // 5-tile grouped stroke via beginUndoGroup / endUndoGroup
    runner.handle({ type: 'beginUndoGroup', label: 'Place scenery' });
    for (let x = 10; x < 15; x++) {
      runner.handle({
        type: 'command',
        command: { type: 'placeScenery', x, y: 12, item: SceneryItem.OakTree },
      });
    }
    runner.handle({ type: 'endUndoGroup' });

    const beforeUndoMaps = posted.filter((m) => m.type === 'map');
    const sceneryBefore = beforeUndoMaps.at(-1)?.sceneryCount ?? 0;

    // Single undo removes all 5 trees
    const stateBeforeUndo = posted.findLast((m): m is UndoStateMessage => m.type === 'undoState');
    expect(stateBeforeUndo).toMatchObject({
      canUndo: true,
      canRedo: false,
      nextUndoLabel: 'Place scenery',
      nextRedoLabel: null,
    });

    runner.handle({ type: 'undo' });
    const undoReply = posted.findLast((m): m is UndoResultMessage => m.type === 'undoResult');
    expect(undoReply).toMatchObject({
      direction: 'undo',
      ok: true,
      message: 'Undid Place scenery',
      canUndo: false,
      canRedo: true,
      nextUndoLabel: null,
      nextRedoLabel: 'Place scenery',
    });
    const afterUndoMaps = posted.filter((m) => m.type === 'map');
    expect(afterUndoMaps.at(-1)!.sceneryCount).toBe(sceneryBefore - 5);

    // Single redo restores all 5 trees
    runner.handle({ type: 'redo' });
    const redoReply = posted.findLast((m): m is UndoResultMessage => m.type === 'undoResult');
    expect(redoReply).toMatchObject({
      direction: 'redo',
      ok: true,
      message: 'Redid Place scenery',
      canUndo: true,
      canRedo: false,
      nextUndoLabel: 'Place scenery',
      nextRedoLabel: null,
    });
    expect(posted.filter((m) => m.type === 'map').at(-1)!.sceneryCount).toBe(sceneryBefore);

    // Multiplayer disables undo cleanly without mutating world and emits cleared undoState
    runner.handle({ type: 'setSharedPark', enabled: true });
    const mpState = posted.findLast((m): m is UndoStateMessage => m.type === 'undoState');
    expect(mpState).toMatchObject({
      canUndo: false,
      canRedo: false,
      nextUndoLabel: null,
      nextRedoLabel: null,
    });
    runner.handle({ type: 'undo' });
    const mpReply = posted.findLast((m): m is UndoResultMessage => m.type === 'undoResult');
    expect(mpReply).toMatchObject({
      direction: 'undo',
      ok: false,
      message: 'Undo is not available in multiplayer.',
      canUndo: false,
      canRedo: false,
      nextUndoLabel: null,
      nextRedoLabel: null,
    });
    expect(posted.filter((m) => m.type === 'map').at(-1)!.sceneryCount).toBe(sceneryBefore);
  });

  it('undoes and redoes a placed built-in coaster that automatically entered Testing with 0 riders', () => {
    const { sim, undo } = createOwnedSim(48, 48);
    const { world } = sim;
    const design = BUILTIN_DESIGNS.find((d) => d.name === 'Shadowbraid')!;
    world.research.unlocked.add(design.rideType);
    const startCash = world.economy.cash;

    run(sim, { type: 'createRide', rideType: design.rideType, x: 20, y: 26, dir: 0 });
    const rideId = world.rides.slotToId[0]!;
    const afterCreateCash = world.economy.cash;

    for (const cmd of planDesign(design, rideId, { x: 20, y: 26, level: 2, dir: 0 }).commands) {
      run(sim, cmd, 404, design.name);
    }
    const slot = world.rides.idToSlot[rideId]!;
    expect(world.rides.cols.state[slot]).toBe(RideState.Testing);
    expect(world.track.count[rideId]).toBe(design.pieces.length);
    const afterDesignCash = world.economy.cash;

    // Undo aborts the empty test train and removes the entire placed design in one step
    expect(undo.undo(world)).toEqual({ ok: true, message: `Undid ${design.name}` });
    expect(world.rides.cols.state[slot]).toBe(RideState.Closed);
    expect(world.track.count[rideId]).toBe(0);
    expect(world.vehicles.count).toBe(0);
    expect(world.economy.cash).toBe(afterCreateCash);

    // Undo createRide removes the ride cleanly and restores exact starting cash
    expect(undo.undo(world).ok).toBe(true);
    expect(world.rides.count).toBe(0);
    expect(world.economy.cash).toBe(startCash);

    // Redo restores the ride and full placed design
    expect(undo.redo(world).ok).toBe(true);
    expect(undo.redo(world)).toEqual({ ok: true, message: `Redid ${design.name}` });
    expect(world.rides.count).toBe(1);
    expect(world.track.count[rideId]).toBe(design.pieces.length);
    expect(world.economy.cash).toBe(afterDesignCash);
  });
});
