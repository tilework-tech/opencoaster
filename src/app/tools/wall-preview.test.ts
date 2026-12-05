import { describe, expect, it } from 'vitest';
import { flatWorld } from '../../sim/integration/fixtures';
import { placeScenery, SceneryItem } from '../../sim/map/scenery';
import { applyZooCommand } from '../../sim/zoo/commands';
import { BarrierId } from '../../sim/zoo/barriers';
import { extractMapData } from '../../worker/map-data';
import { previewWallRun } from '../../sim/map/wall-preview';
import { wallGhosts } from './wall-preview';

describe('wall placement ghosts', () => {
  it('levels a fence and supplies its foundation to the ghost on a slope and when lifted', () => {
    const world = flatWorld();
    world.map.slope[world.map.index(5, 5)] = 3;
    const fence = {
      type: 'placeScenery',
      x: 5,
      y: 5,
      item: SceneryItem.WoodenFence,
      rotation: 2,
    } as const;
    const ground = previewWallRun(world, [fence]);
    const raised = previewWallRun(world, [{ ...fence, z: 7 }]);
    const map = extractMapData(world.map);
    expect(wallGhosts(map, ground, 3)).toMatchObject([
      {
        x: 5,
        y: 5,
        level: 5,
        sprite: 'scenery/wooden-fence/edge-2/slope-0/view-3',
        foundation: { item: SceneryItem.WoodenFence, facing: 2 },
        tone: 'ok',
      },
    ]);
    expect(wallGhosts(map, raised, 1)).toMatchObject([
      { x: 5, y: 5, level: 7, sprite: 'scenery/wooden-fence/edge-2/slope-0/view-1', tone: 'ok' },
    ]);
  });

  it('keeps the selected sprite on every edge of a run, including blocked and unaffordable edges', () => {
    const world = flatWorld();
    world.scenario.zoo = { enabled: true };
    world.economy.cash = 3000;
    expect(placeScenery(world.map, 5, 7, SceneryItem.StoneFence, 3)).toBe(true);
    const edges = [5, 6, 7].map((x) => ({
      type: 'placeBarrier' as const,
      x,
      y: 6,
      edge: 1,
      barrierId: BarrierId.Glass,
    }));
    const previews = previewWallRun(world, edges);
    expect(wallGhosts(extractMapData(world.map), previews, 2)).toMatchObject(
      ['refused', 'ok', 'refused'].map((tone, index) => ({
        x: index + 5,
        y: 6,
        level: 4,
        sprite: 'scenery/barrier-glass/edge-1/slope-0/view-2',
        tone,
      })),
    );
    expect(world.economy.cash).toBe(3000);
    expect(world.map.elementCount).toBe(1);
  });

  it('projects a gate edit on the stored owner edge even when approached from the opposite tile', () => {
    const world = flatWorld();
    world.scenario.zoo = { enabled: true };
    applyZooCommand(world, {
      type: 'placeBarrier',
      x: 6,
      y: 5,
      edge: 2,
      barrierId: BarrierId.Glass,
    });
    const gate = { type: 'setGate', x: 5, y: 5, edge: 0, gate: true, open: true } as const;
    const map = extractMapData(world.map);
    expect(wallGhosts(map, previewWallRun(world, [gate]), 1)).toMatchObject([
      { x: 6, y: 5, sprite: 'scenery/keeper-gate-open/edge-2/slope-0/view-1', tone: 'ok' },
    ]);
    expect(
      wallGhosts(map, previewWallRun(world, [{ ...gate, y: 6, open: false }]), 0),
    ).toMatchObject([
      { x: 5, y: 6, sprite: 'scenery/keeper-gate-closed/edge-0/slope-0/view-0', tone: 'ok' },
    ]);
  });

  it('shows an open gate in red when no barrier occupies the edge', () => {
    const world = flatWorld();
    const previews = previewWallRun(world, [
      { type: 'setGate', x: 5, y: 5, edge: 0, gate: true, open: true },
    ]);
    expect(wallGhosts(extractMapData(world.map), previews, 0)).toMatchObject([
      { sprite: 'scenery/keeper-gate-open/edge-0/slope-0/view-0', tone: 'refused' },
    ]);
  });
});
