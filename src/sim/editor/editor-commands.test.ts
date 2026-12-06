import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/simulation';
import {
  applySetLandOwnership,
  enterEditorMode,
  finalizeEditorScenario,
  generateEditorPreset,
  placeEditorEntrance,
  validateEditorEntrance,
} from './editor-commands';
import { MAP_BORDER, OWNED, SALE_LAND, SALE_RIGHTS } from '../map/tile-map';
import { SceneryItem } from '../map/scenery';
import { RideType } from '../rides/ride-types';
import { PriceMode } from '../economy/ledger';
import { ObjectiveKind, ScenarioStatus } from '../scenario/scenario';
import type { ScenarioDef } from '../scenario/scenario';
import { Climate } from '../weather/weather';
import { spawnGuest } from '../guests/guest-store';
import { isUnlocked } from '../research/research';
import { WORLD_THEMES } from '../map/scenery/themes/world';
import { sceneryThemeResearchId } from '../research/scenery-research';
import { planLand, LandAction, LandResult } from '../map/land-tool';
import { planArea } from '../map/area-tools';
import { previewScenery } from '../map/map-commands';
import { SceneryResult } from '../map/scenery';

function makeScenarioDef(overrides: Partial<ScenarioDef> = {}): ScenarioDef {
  return {
    id: 'custom-test-scenario',
    name: 'Test Custom Park',
    seed: 1,
    mapWidth: 32,
    mapHeight: 32,
    startingCash: 432_100,
    startingLoan: 50_000,
    maxLoan: 200_000,
    annualInterestBps: 800,
    averageGuestCashCents: 6_000,
    difficultRating: false,
    priceMode: PriceMode.PerRide,
    admissionPrice: 0,
    availableItemIds: [RideType.MerryGoRound, RideType.FoodStall],
    inventions: [],
    climate: Climate.Warm,
    restrictions: { forbidLandscaping: true },
    objective: {
      kind: ObjectiveKind.Guests,
      target: 150,
      rating: 0,
      categoryMask: 0,
      byTick: 50_000,
    },
    ...overrides,
  };
}

describe('Scenario Editor simulation commands', () => {
  it('enables free $0 editing across the full map and unlocks all items in editorMode', () => {
    const sim = new Simulation({ seed: 1, width: 32, height: 32 });
    generateEditorPreset(sim.world, {
      kind: 'flat',
      width: 32,
      height: 32,
      surface: 'grass',
      seed: 1,
    });
    sim.world.economy.cash = 0;

    expect(sim.world.editorMode).toBe(true);
    expect(isUnlocked(sim.world, RideType.SteelLoopingCoaster)).toBe(true);
    expect(isUnlocked(sim.world, sceneryThemeResearchId(WORLD_THEMES[0]!))).toBe(true);

    // Unowned corner tile (2, 2) can be raised with sheer cliffs for $0!
    expect(sim.world.map.ownership[sim.world.map.index(2, 2)]! & OWNED).toBe(0);
    const landPlan = planLand(sim.world, {
      action: LandAction.Raise,
      x: 2,
      y: 2,
      width: 2,
      height: 2,
      sheer: true,
    });
    expect(landPlan.result).toBe(LandResult.Ok);
    expect(landPlan.costCents).toBe(0);

    sim.enqueue({
      type: 'raiseLand',
      x: 2,
      y: 2,
      width: 2,
      height: 2,
      sheer: true,
    });
    // Also place scenery on unowned tile and a ride on owned tile with $0 cash!
    expect(previewScenery(sim.world, { x: 2, y: 2, item: SceneryItem.OakTree, rotation: 0 })).toBe(
      SceneryResult.Ok,
    );
    sim.enqueue({ type: 'placeScenery', x: 2, y: 2, item: SceneryItem.OakTree, rotation: 0 });
    sim.enqueue({ type: 'createRide', rideType: RideType.MerryGoRound, x: 14, y: 14, dir: 0 });
    sim.applyPendingCommands();

    expect(sim.world.map.heights[sim.world.map.index(2, 2)]).toBe(7);
    expect(sim.world.rides.count).toBe(1);
    expect(sim.world.economy.cash).toBe(0);

    // Water basin on unowned land also costs $0.
    sim.enqueue({ type: 'lowerLand', x: 3, y: 20, width: 2, height: 2, sheer: true });
    sim.applyPendingCommands();
    const waterPlan = planArea(sim.world, {
      tool: 'water',
      x: 3,
      y: 20,
      width: 2,
      height: 2,
      lower: false,
    });
    expect(waterPlan.result).toBe(LandResult.Ok);
    expect(waterPlan.costCents).toBe(0);
  });

  it('paints ownership flags (OWNED, SALE_LAND, SALE_RIGHTS, 0), clamps MAP_BORDER, and supports lossless tile restore', () => {
    const sim = new Simulation({ seed: 2, width: 24, height: 24 });
    enterEditorMode(sim.world);
    sim.world.map.ownership.fill(0);

    // Painting overlapping MAP_BORDER leaves border tiles unowned.
    const changed = applySetLandOwnership(sim.world, {
      type: 'setLandOwnership',
      x: 0,
      y: 0,
      width: 5,
      height: 5,
      flags: OWNED,
    });
    expect(changed).toBe(true);
    expect(sim.world.map.ownership[sim.world.map.index(0, 0)]).toBe(0);
    expect(sim.world.map.ownership[sim.world.map.index(MAP_BORDER, MAP_BORDER)]).toBe(OWNED);

    applySetLandOwnership(sim.world, {
      type: 'setLandOwnership',
      x: 6,
      y: 6,
      width: 2,
      height: 2,
      flags: SALE_LAND,
    });
    applySetLandOwnership(sim.world, {
      type: 'setLandOwnership',
      x: 8,
      y: 6,
      width: 2,
      height: 2,
      flags: SALE_RIGHTS,
    });
    expect(sim.world.map.ownership[sim.world.map.index(6, 6)]).toBe(SALE_LAND);
    expect(sim.world.map.ownership[sim.world.map.index(8, 6)]).toBe(SALE_RIGHTS);

    // Explicit tiles array restores exact previous values (used by Ctrl+Z undo).
    applySetLandOwnership(sim.world, {
      type: 'setLandOwnership',
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      flags: 0,
      tiles: [
        [6, 6, 0],
        [8, 6, OWNED],
      ],
    });
    expect(sim.world.map.ownership[sim.world.map.index(6, 6)]).toBe(0);
    expect(sim.world.map.ownership[sim.world.map.index(8, 6)]).toBe(OWNED);
  });

  it('places and moves the Park Entrance with an approach footpath to the map edge and validates bad spots', () => {
    const sim = new Simulation({ seed: 3, width: 32, height: 32 });
    generateEditorPreset(sim.world, {
      kind: 'flat',
      width: 32,
      height: 32,
      surface: 'grass',
      seed: 3,
    });
    const m = sim.world.map;

    // Invalid: completely unowned area far from owned border.
    expect(validateEditorEntrance(sim.world, 2, 2, 'west').ok).toBe(false);

    // Invalid: underwater tile.
    const wetIdx = m.index(15, 24);
    m.waterLevel[wetIdx] = m.heights[wetIdx]! + 2;
    expect(validateEditorEntrance(sim.world, 15, 24, 'south').ok).toBe(false);
    m.waterLevel[wetIdx] = 0;

    // Move gate to the west border of owned land (x=6, y=15) facing west.
    const oldX = sim.world.park.entranceX;
    const oldY = sim.world.park.entranceY;
    expect(placeEditorEntrance(sim.world, 6, 15, 'west')).toBe(true);
    expect(sim.world.park.entranceX).toBe(6);
    expect(sim.world.park.entranceY).toBe(15);
    expect(sim.world.park.spawns).toEqual([{ x: 0, y: 15 }]);
    // Approach footpath connects all the way to x=0.
    for (let x = 0; x <= 6; x++) {
      expect(m.isWalkable(m.index(x, 15))).toBe(true);
    }
    // Old unowned south approach was cleaned up.
    expect(m.isWalkable(m.index(oldX, oldY + 1))).toBe(false);
  });

  it('generates all 5 landscape presets with valid owned land, entrance, and spawns', () => {
    for (const kind of ['flat', 'hills', 'lakefront', 'island', 'canyon'] as const) {
      const sim = new Simulation({ seed: 7, width: 48, height: 48 });
      generateEditorPreset(sim.world, {
        kind,
        width: 48,
        height: 48,
        surface: kind === 'canyon' ? 'dirt' : 'grass',
        seed: 7,
      });
      expect(sim.world.park.entranceX).toBeGreaterThan(0);
      expect(sim.world.park.entranceY).toBeGreaterThan(0);
      expect(sim.world.park.spawns.length).toBeGreaterThan(0);
      let owned = 0;
      let water = 0;
      for (let i = 0; i < sim.world.map.ownership.length; i++) {
        if (sim.world.map.ownership[i]! & OWNED) owned++;
        if (sim.world.map.waterLevel[i]! > sim.world.map.heights[i]!) water++;
      }
      expect(owned).toBeGreaterThan(50);
      if (kind === 'lakefront' || kind === 'island' || kind === 'canyon') {
        expect(water).toBeGreaterThan(20);
      }
    }
  });

  it('finalizes an edited world into Day-1 play with finances, rules, research locks, and guests entering the custom gate', () => {
    const sim = new Simulation({ seed: 9, width: 32, height: 32 });
    generateEditorPreset(sim.world, {
      kind: 'flat',
      width: 32,
      height: 32,
      surface: 'grass',
      seed: 9,
    });
    // Move entrance to west border and lay an inward footpath so guests can walk straight into the park.
    expect(placeEditorEntrance(sim.world, 6, 15, 'west')).toBe(true);
    for (let x = 7; x <= 14; x++) {
      sim.enqueue({ type: 'placePath', x, y: 15 });
    }
    sim.applyPendingCommands();
    sim.world.tick = 1234;

    const def = makeScenarioDef();
    finalizeEditorScenario(sim.world, def);

    expect(sim.world.editorMode).toBe(false);
    expect(sim.world.tick).toBe(0);
    expect(sim.world.economy.cash).toBe(432_100);
    expect(sim.world.economy.loan).toBe(50_000);
    expect(sim.world.economy.maxLoan).toBe(200_000);
    expect(sim.world.scenario.status).toBe(ScenarioStatus.Active);
    expect(sim.world.scenario.objective?.kind).toBe(ObjectiveKind.Guests);
    expect(sim.world.scenario.objective?.target).toBe(150);
    expect(sim.world.scenario.restrictions.forbidLandscaping).toBe(true);
    // Research restrictions now enforced!
    expect(isUnlocked(sim.world, RideType.MerryGoRound)).toBe(true);
    expect(isUnlocked(sim.world, RideType.SteelLoopingCoaster)).toBe(false);
    // Guests spawn at the custom edge spawn and walk toward/through the custom gate!
    expect(spawnGuest(sim.world)).toBe(true);
    expect(sim.world.guests.count).toBe(1);
    const startX = sim.world.guests.cols.x[0]!;
    for (let t = 0; t < 180; t++) sim.step();
    expect(sim.world.guests.cols.x[0]!).toBeGreaterThan(startX);
  });
});
