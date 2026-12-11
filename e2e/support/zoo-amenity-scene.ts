import { Simulation } from '../../src/sim/core/simulation';
import type { World } from '../../src/sim/core/world';
import { setParkEntrance } from '../../src/sim/guests/park';
import { flatWorld, layPath, row } from '../../src/sim/integration/fixtures';
import { BarrierId } from '../../src/sim/zoo/barriers';
import { refreshExhibits } from '../../src/sim/zoo/exhibits';
import { spawnAnimal } from '../../src/sim/zoo/animal-placement';
import { AnimalSex } from '../../src/sim/zoo/animal-store';
import { SPECIES_BY_ID } from '../../src/sim/zoo/species';

/** Viewing path tiles beside the exhibit, and a path tile too far along to serve it. */
export const AMENITY_SCENE = {
  box: { x: 7, y: 5 },
  sign: { x: 8, y: 5 },
  far: { x: 3, y: 5 },
  centre: { x: 7, y: 6 },
} as const;

/**
 * A 3×3 glass exhibit at (6..8, 6..8) holding three zebras, with an ordinary footpath along its
 * north side at y = 5. `place` adds the amenities before the world is saved.
 */
export function zooAmenityScene(place: (world: World) => void = () => undefined): World {
  const world = flatWorld(18, 11, 32);
  const sim = new Simulation(world);
  world.scenario.zoo = { enabled: true };
  world.economy.cash = 500_000;
  refreshExhibits(world, true);
  const wall = (x: number, y: number, edge: number) =>
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x, y, edge, barrierId: BarrierId.Glass },
    });
  for (let x = 6; x <= 8; x++) {
    wall(x, 6, 3);
    wall(x, 8, 1);
  }
  for (let y = 6; y <= 8; y++) {
    wall(6, y, 2);
    wall(8, y, 0);
  }
  sim.applyPendingCommands();
  layPath(world, row(5, 1, 12));
  setParkEntrance(world, 1, 5);
  refreshExhibits(world, true);
  const exhibit = world.exhibits.exhibitOf(world.map.index(7, 7));
  if (exhibit <= 0) throw new Error('scene exhibit was not enclosed');
  const tile = world.map.index(7, 7);
  for (let i = 0; i < 3; i++)
    spawnAnimal(
      world,
      SPECIES_BY_ID[1]!,
      exhibit,
      tile,
      i % 2 ? AnimalSex.Male : AnimalSex.Female,
      0,
    );
  place(world);
  return world;
}
