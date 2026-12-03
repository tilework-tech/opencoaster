import { SceneryItem } from '../../src/sim/map/scenery';
import { LandMaterial } from '../../src/sim/map/styles';
import { StaffKind } from '../../src/sim/staff/staff-store';
import { BarrierId } from '../../src/sim/zoo/barriers';
import type { ParkBuilder } from './builder';
import type { StrategyFactory } from './run';

export function withWildlifeTrail(rides: StrategyFactory): StrategyFactory {
  return (def) => {
    const park = rides(def);
    return {
      step(builder) {
        if (builder.tick === 0) {
          builder.reserve(1, 0, 7);
          buildTrail(builder);
        }
        park.step(builder);
      },
    };
  };
}

function buildTrail(builder: ParkBuilder): void {
  const { sim } = builder;
  const { park, map } = sim.world;
  const x = park.entranceX;
  const y = park.entranceY;
  const west = x + 1;
  const east = x + 6;
  const north = y - 5;
  const south = y - 1;
  for (let ty = north; ty <= y - 4; ty++) sim.enqueue({ type: 'placePath', x, y: ty });
  const pond = { x: x + 4, y: y - 4, width: 3, height: 3 };
  sim.enqueue({ type: 'lowerLand', ...pond });
  sim.enqueue({ type: 'raiseWater', ...pond });
  const buildWall = (tx: number, ty: number, edge: number, opaque = false) =>
    sim.enqueue({
      type: 'zoo',
      action: {
        type: 'placeBarrier',
        x: tx,
        y: ty,
        edge,
        barrierId: opaque ? BarrierId.Concrete : BarrierId.ChainLink,
      },
    });
  for (let tx = west; tx <= east; tx++) {
    buildWall(tx, north, 3);
    buildWall(tx, south, 1);
  }
  for (let ty = north; ty <= south; ty++) {
    buildWall(west, ty, 2, ty !== north);
    buildWall(east, ty, 0);
  }
  sim.enqueue({
    type: 'zoo',
    action: { type: 'setGate', x: west, y: y - 4, edge: 2, gate: true, open: false },
  });
  sim.enqueue({
    type: 'zoo',
    action: {
      type: 'paintBiome',
      x0: west,
      y0: north,
      x1: east - 1,
      y1: south,
      material: LandMaterial.SavannaGrass,
    },
  });
  for (const [item, tx, ty] of [
    [SceneryItem.ExhibitFeeder, x + 2, y - 4],
    [SceneryItem.SavannaAcacia, x + 2, y - 2],
    [SceneryItem.DonationBox, x, north - 1],
    [SceneryItem.ExhibitInfoSign, x - 1, north],
  ])
    sim.enqueue({ type: 'placeScenery', x: tx, y: ty, item, rotation: 0 });
  sim.applyPendingCommands();
  const id = sim.world.exhibits.exhibitOf(map.index(west, north));
  if (id === 0) throw new Error(`Could not build the wildlife trail in ${builder.def.id}`);
  for (let i = 0; i < 2; i++)
    sim.enqueue({ type: 'zoo', action: { type: 'buyAnimal', exhibitId: id, speciesId: 1 } });
  sim.enqueue({ type: 'hireStaff', kind: StaffKind.Zookeeper });
}
