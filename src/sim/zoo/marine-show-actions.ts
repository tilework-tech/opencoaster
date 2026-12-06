import type { World } from '../core/world';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { actionHandler, integer, isRecord, ZooResult } from './action';
import type { ZooActionResult } from './action';
import { collectAquariumMetrics } from './aquarium';
import {
  beginMarineShow,
  exhibitMarinePerformers,
  hasMarineShowPodiumAtTile,
  isShowInterval,
  showPodiumExhibit,
  ShowPhase,
  syncMarineShowPodiums,
} from './marine-shows';
import type { ShowIntervalMonths } from './marine-shows';

export type MarineShowAction =
  | { type: 'setMarineShowSchedule'; tile: number; intervalMonths: ShowIntervalMonths }
  | { type: 'startMarineShow'; tile: number };

function accepts(value: unknown): value is MarineShowAction {
  if (!isRecord(value)) return false;
  if (!integer(value.tile, 0, 512 * 512 - 1)) return false;
  if (value.type === 'startMarineShow') return true;
  if (value.type === 'setMarineShowSchedule') return isShowInterval(value.intervalMonths);
  return false;
}

function apply(world: World, action: MarineShowAction): ZooActionResult {
  if (!hasMarineShowPodiumAtTile(world, action.tile)) {
    return { code: ZooResult.NotFound, detail: 'Marine Show Podium not found at that tile.' };
  }
  syncMarineShowPodiums(world, true);
  const podium = world.marineShows.podiums.get(action.tile);
  if (!podium) {
    return { code: ZooResult.NotFound, detail: 'Marine Show Podium not found at that tile.' };
  }
  if (action.type === 'setMarineShowSchedule') {
    podium.intervalMonths = action.intervalMonths;
    podium.nextShowTick =
      action.intervalMonths > 0 ? world.tick + action.intervalMonths * TICKS_PER_MONTH : 0;
    const label = action.intervalMonths === 0 ? 'Manual' : `Every ${action.intervalMonths} months`;
    return {
      code: ZooResult.Ok,
      subject: action.tile,
      detail: `Marine Splash Show schedule set to ${label}.`,
    };
  }
  if (podium.phase !== ShowPhase.Idle) {
    return {
      code: ZooResult.Invalid,
      detail: 'A Marine Splash Show is already underway at this podium.',
    };
  }
  const exhibitId = showPodiumExhibit(world, action.tile);
  if (exhibitId <= 0) {
    return {
      code: ZooResult.Invalid,
      detail:
        'Place this podium beside a water-filled Aquarium tank before starting a Splash Show.',
    };
  }
  const metrics = collectAquariumMetrics(world, exhibitId);
  if (!metrics || metrics.waterTiles === 0) {
    return {
      code: ZooResult.Invalid,
      detail: 'Fill the linked Aquarium tank with water before starting a Splash Show.',
    };
  }
  if (exhibitMarinePerformers(world, exhibitId).length === 0) {
    return {
      code: ZooResult.Invalid,
      detail:
        'Adopt at least one marine animal (Dolphin, Orca, or Beluga) into the linked tank first.',
    };
  }
  if (!beginMarineShow(world, podium)) {
    return {
      code: ZooResult.Invalid,
      detail: 'Could not start Marine Splash Show.',
    };
  }
  return {
    code: ZooResult.Ok,
    subject: action.tile,
    detail: 'Marine Splash Show started!',
  };
}

export const marineShowActions = actionHandler(accepts, apply);
