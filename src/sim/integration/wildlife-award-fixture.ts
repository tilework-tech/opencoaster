import { Simulation } from '../core/simulation';
import { placeScenery, SceneryItem } from '../map/scenery';
import { LandMaterial } from '../map/styles';
import { spawnAnimal } from '../zoo/animal-placement';
import { AnimalSex } from '../zoo/animal-store';
import { BarrierId } from '../zoo/barriers';
import { SPECIES_BY_ID } from '../zoo/species';
import { flatWorld } from './fixtures';

export function wildlifePark(suitable = true): Simulation {
  const world = flatWorld(16, 51);
  world.scenario.zoo = { enabled: true };
  const sim = new Simulation(world);
  const fence = (x: number, y: number, edge: number) => {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x, y, edge, barrierId: BarrierId.ChainLink },
    });
  };
  for (let tile = 3; tile <= 7; tile++) {
    fence(tile, 3, 3);
    fence(tile, 7, 1);
    fence(3, tile, 2);
    fence(7, tile, 0);
  }
  if (suitable) {
    world.map.terrain.fill(LandMaterial.SavannaGrass);
    placeScenery(world.map, 4, 4, SceneryItem.ShadeCanopy);
  }
  sim.applyPendingCommands();
  const firstTile = world.map.index(5, 5);
  const exhibit = world.exhibits.exhibitOf(firstTile);
  if (!exhibit) throw new Error('Wildlife award fixture requires an enclosed exhibit');
  const zebra = SPECIES_BY_ID[1]!;
  spawnAnimal(world, zebra, exhibit, firstTile, AnimalSex.Female, 0);
  spawnAnimal(world, zebra, exhibit, world.map.index(6, 5), AnimalSex.Female, 0);
  return sim;
}
