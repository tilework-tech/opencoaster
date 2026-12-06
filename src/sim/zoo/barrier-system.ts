import type { System } from '../core/system';
import { isBoundary, TICKS_PER_MONTH } from '../economy/calendar';
import { ElementType } from '../map/tile-map';
import { refreshRideQueueConnections } from '../rides/ride-commands';
import { barrierCondition, barrierDefinition, withBarrierCondition } from './barriers';
import { updateAquariumClarity } from './aquarium';
import { refreshExhibits } from './exhibits';
import { updateKeeperTalks } from './keeper-talks';
import { updateMarineShows } from './marine-shows';

export const barrierSystem: System = {
  name: 'barriers',
  update(world) {
    const { map } = world;
    if (isBoundary(world.tick, TICKS_PER_MONTH)) {
      const wallVersion = map.wallVersion;
      for (let tile = 0; tile < map.heights.length; tile++) {
        for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
          if (map.elType[e] !== ElementType.Wall) continue;
          const data = map.elData[e];
          const decay = barrierDefinition(data)?.decayPerMonth ?? 0;
          const condition = barrierCondition(data);
          if (decay && condition)
            map.setBarrierData(tile, e, withBarrierCondition(data, condition - decay));
        }
      }
      if (map.wallVersion !== wallVersion) refreshRideQueueConnections(world);
    }
    refreshExhibits(world);
    updateKeeperTalks(world);
    updateMarineShows(world);
    updateAquariumClarity(world);
  },
};
