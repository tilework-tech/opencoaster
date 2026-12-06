import type { World } from '../core/world';
import { TICKS_PER_MONTH } from '../economy/calendar';
import { actionHandler, integer, isRecord, ZooResult } from './action';
import type { ZooActionResult } from './action';
import {
  beginKeeperTalk,
  hasPodiumAtTile,
  isTalkInterval,
  podiumExhibit,
  syncKeeperTalkPodiums,
  TalkPhase,
} from './keeper-talks';
import type { TalkIntervalMonths } from './keeper-talks';

export type TalkAction =
  | { type: 'setTalkSchedule'; tile: number; intervalMonths: TalkIntervalMonths }
  | { type: 'startKeeperTalk'; tile: number };

function accepts(value: unknown): value is TalkAction {
  if (!isRecord(value)) return false;
  if (!integer(value.tile, 0, 512 * 512 - 1)) return false;
  if (value.type === 'startKeeperTalk') return true;
  if (value.type === 'setTalkSchedule') return isTalkInterval(value.intervalMonths);
  return false;
}

function apply(world: World, action: TalkAction): ZooActionResult {
  if (!hasPodiumAtTile(world, action.tile)) {
    return { code: ZooResult.NotFound, detail: 'Keeper Talk Podium not found at that tile.' };
  }
  syncKeeperTalkPodiums(world, true);
  const podium = world.keeperTalks.podiums.get(action.tile);
  if (!podium) {
    return { code: ZooResult.NotFound, detail: 'Keeper Talk Podium not found at that tile.' };
  }
  if (action.type === 'setTalkSchedule') {
    podium.intervalMonths = action.intervalMonths;
    podium.nextTalkTick =
      action.intervalMonths > 0 ? world.tick + action.intervalMonths * TICKS_PER_MONTH : 0;
    const label = action.intervalMonths === 0 ? 'Manual' : `Every ${action.intervalMonths} months`;
    return {
      code: ZooResult.Ok,
      subject: action.tile,
      detail: `Keeper Talk schedule set to ${label}.`,
    };
  }
  if (podium.phase !== TalkPhase.Idle) {
    return {
      code: ZooResult.Invalid,
      detail: 'A Keeper Talk is already underway at this podium.',
    };
  }
  const exhibitId = podiumExhibit(world, action.tile);
  if (exhibitId <= 0) {
    return {
      code: ZooResult.Invalid,
      detail: 'Place this podium beside a closed exhibit before starting a Keeper Talk.',
    };
  }
  if (!beginKeeperTalk(world, podium)) {
    return {
      code: ZooResult.Invalid,
      detail: 'Add at least one animal to the linked exhibit before starting a Keeper Talk.',
    };
  }
  return {
    code: ZooResult.Ok,
    subject: action.tile,
    detail: 'Keeper Talk & Feeding Show started!',
  };
}

export const talkActions = actionHandler(accepts, apply);
