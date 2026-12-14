import { describe, expect, it } from 'vitest';
import { wildlifePark } from '../src/sim/integration/wildlife-award-fixture';
import { previewScenery } from '../src/sim/map/map-commands';
import { placeScenery, SceneryItem, SceneryResult } from '../src/sim/map/scenery';
import { AnimalMovement } from '../src/sim/zoo/animal-movement';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import { collectHabitatComposition } from '../src/sim/zoo/habitat';
import { SPECIES_BY_ID } from '../src/sim/zoo/species';
import { projectZoo } from '../src/worker/zoo-snapshot';

import { BarrierId } from '../src/sim/zoo/barriers';
import { ZooResult } from '../src/sim/zoo/commands';
import { layPath } from '../src/sim/integration/fixtures';
import { ElementType } from '../src/sim/map/tile-map';
describe('Shade canopy', () => {
  const item = SceneryItem.ShadeCanopy;
  it.each([
    [0, 2, 5],
    [1, 5, 2],
    [2, 8, 5],
    [3, 5, 8],
  ])(
    'shelters the inside tile of a canopy crossing a zoo fence at rotation %i',
    (rotation, x, y) => {
      const sim = wildlifePark(false);
      const { world } = sim;
      const spot = { x, y, item, rotation };
      const before = projectZoo(world).exhibits[0];
      expect(before.composition?.shelterCapacity).toBe(0);
      expect(previewScenery(world, spot)).toBe(SceneryResult.Ok);
      sim.enqueue({ type: 'placeScenery', ...spot });
      sim.applyPendingCommands();
      const after = projectZoo(world).exhibits[0];
      expect(after.composition?.shelterCapacity).toBe(4);
      expect(after.suitability).toBeGreaterThan(before.suitability!);
    },
  );
  it('counts each canopy once even if only the second tile is in the exhibit', () => {
    const { map } = wildlifePark(false).world;
    expect(placeScenery(map, 4, 5, item)).toBe(true);
    expect(placeScenery(map, 4, 6, item)).toBe(true);
    const a = map.index(4, 5),
      b = map.index(5, 5),
      c = map.index(5, 6);
    expect(collectHabitatComposition(map, [b, a]).shelterCapacity).toBe(4);
    expect(collectHabitatComposition(map, [b]).shelterCapacity).toBe(4);
    expect(collectHabitatComposition(map, [b, a, c]).shelterCapacity).toBe(8);
  });
  it('lets a tired zebra rest immediately on the second tile', () => {
    const { world } = wildlifePark(false);
    expect(placeScenery(world.map, 4, 5, item)).toBe(true);
    const { cols, slotToId } = world.animals;
    cols.rest[0] = 20;
    new AnimalMovement(world).update(0, slotToId[0], SPECIES_BY_ID[cols.species[0]]!);
    expect(cols.state[0]).toBe(AnimalPoseState.Sleeping);
    expect(cols.rest[0]).toBeGreaterThan(20);
  });
  it('lets a zoo fence go up on the edge of an existing canopy tile', () => {
    const sim = wildlifePark(false);
    expect(placeScenery(sim.world.map, 4, 5, item)).toBe(true);
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 4, y: 5, edge: 2, barrierId: BarrierId.ChainLink },
    });
    sim.applyPendingCommands();
    expect(sim.world.feedback.code).toBe(ZooResult.Ok);
    const { map } = sim.world;
    expect(map.wallAcrossEdge(map.index(4, 5), 2, 4)).toBe(true);
  });
  it('keeps a path or an ordinary wall on the second tile blocking placement', () => {
    const { world } = wildlifePark(false);
    const { map } = world;
    layPath(world, [[5, 4]]);
    map.addElement(map.index(5, 6), ElementType.Wall, 4, 6, 0, 0);
    for (const y of [4, 6])
      expect(previewScenery(world, { x: 4, y, item, rotation: 0 })).toBe(SceneryResult.Blocked);
  });
});
