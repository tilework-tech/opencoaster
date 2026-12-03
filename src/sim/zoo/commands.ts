import { FeedbackDomain, reportFeedback } from '../core/feedback';
import type { World } from '../core/world';
import { ZooResult } from './action';
import { animalActions } from './animal-actions';
import type { AnimalAction } from './animal-actions';
import { barrierActions } from './barrier-actions';
import type { BarrierAction } from './barrier-actions';
import { habitatActions } from './habitat-actions';
import type { HabitatAction } from './habitat-actions';
import { keeperActions } from './keeper-actions';
import type { KeeperAction } from './keeper-actions';

export { ZooResult } from './action';
export type { ZooActionResult } from './action';

export type ZooAction = AnimalAction | BarrierAction | HabitatAction | KeeperAction;
export type ZooCommand = { type: 'zoo'; action: ZooAction };

const handlers = [barrierActions, habitatActions, animalActions, keeperActions] as const;

export function isZooAction(value: unknown): value is ZooAction {
  return handlers.some((handler) => handler.accepts(value));
}

export function applyZooCommand(world: World, action: ZooAction): void {
  if (!world.scenario.zoo?.enabled) {
    reportFeedback(world.feedback, FeedbackDomain.Zoo, ZooResult.Disabled);
    return;
  }
  for (const handler of handlers) {
    const result = handler.apply(world, action);
    if (result !== undefined) {
      reportFeedback(
        world.feedback,
        FeedbackDomain.Zoo,
        result.code,
        result.subject,
        result.detail,
      );
      return;
    }
  }
  reportFeedback(world.feedback, FeedbackDomain.Zoo, ZooResult.NotImplemented);
}
