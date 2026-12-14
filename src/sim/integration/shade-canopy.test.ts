import { describe, expect, it } from 'vitest';
import { projectZoo } from '../../worker/zoo-snapshot';
import { previewScenery } from '../map/map-commands';
import { placeScenery, SceneryItem, SceneryResult } from '../map/scenery';
import { ElementType } from '../map/tile-map';
import { RideType } from '../rides/ride-types';
import { AnimalMovement } from '../zoo/animal-movement';
import { animalTile, placeAnimal } from '../zoo/animal-placement';
import { AnimalPoseState } from '../zoo/animal-presentation';
import { BarrierId } from '../zoo/barriers';
import { ZooResult } from '../zoo/commands';
import { ExhibitGrid } from '../zoo/exhibit-grid';
import { collectHabitatComposition } from '../zoo/habitat';
import { SPECIES_BY_ID } from '../zoo/species';
import { layPath } from './fixtures';
import { wildlifePark } from './wildlife-award-fixture';

function dividedPark() {
  const sim = wildlifePark(false);
  for (let y = 3; y <= 7; y++) {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x: 5, y, edge: 0, barrierId: BarrierId.ChainLink },
    });
  }
  sim.applyPendingCommands();
  return sim;
}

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
  it.each([
    [5, 0],
    [6, 2],
  ])('credits only the anchor side at x=%i and keeps each zebra on its own side', (x, rotation) => {
    const sim = dividedPark();
    const { world } = sim;
    const { map, exhibits, animals } = world;
    const left = map.index(5, 5);
    const right = map.index(6, 5);
    const owner = exhibits.exhibitOf(map.index(x, 5));
    expect(exhibits.exhibitOf(left)).not.toBe(exhibits.exhibitOf(right));
    sim.enqueue({ type: 'placeScenery', x, y: 5, rotation, item });
    sim.applyPendingCommands();
    const grid = new ExhibitGrid(map);
    const movement = new AnimalMovement(world);
    for (const [slot, tile, other] of [
      [0, left, right],
      [1, right, left],
    ]) {
      const id = exhibits.exhibitOf(tile);
      expect(exhibits.composition(id)?.shelterCapacity).toBe(id === owner ? 4 : 0);
      grid.configure(exhibits, id, false);
      expect(grid.hasResource(other, 'shelter')).toBe(false);
      expect(grid.nextStep(tile, other)).toBe(-1);
      placeAnimal(world, slot, id, tile + (slot === 0 ? map.width : -map.width));
      animals.cols.rest[slot] = 20;
      for (let tick = 0; tick < 16; tick++) {
        movement.update(slot, animals.slotToId[slot], SPECIES_BY_ID[1]!);
        if (animals.cols.state[slot] === AnimalPoseState.Sleeping) break;
      }
      expect(animalTile(world, slot)).toBe(tile);
      expect(animals.cols.state[slot]).toBe(AnimalPoseState.Sleeping);
    }
  });
  it('moves all four places back to the anchor exhibit when its last ride is removed', () => {
    const sim = dividedPark();
    const { world } = sim;
    const { map, exhibits } = world;
    const left = map.index(5, 5),
      right = map.index(6, 5);
    world.research.unlocked.add(RideType.BurgerStall);
    const stall = { type: 'createRide', rideType: RideType.BurgerStall, x: 4, y: 4 } as const;
    sim.enqueue(stall);
    sim.applyPendingCommands();
    expect(exhibits.exhibitOf(left)).toBe(0);
    sim.enqueue({ type: 'placeScenery', x: 5, y: 5, item, rotation: 0 });
    sim.applyPendingCommands();
    const capacity = (tile: number) =>
      exhibits.composition(exhibits.exhibitOf(tile))?.shelterCapacity;
    expect(capacity(right)).toBe(4);
    sim.enqueue({ type: 'demolishRide', rideId: world.rides.slotToId[0] });
    sim.applyPendingCommands();
    expect([capacity(left), capacity(right)]).toEqual([4, 0]);
    sim.enqueue(stall);
    sim.applyPendingCommands();
    expect(capacity(right)).toBe(4);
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
