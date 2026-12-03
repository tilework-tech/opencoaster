import { actionHandler, exhibitId, integer, isRecord, ZooResult } from './action';
import { MAX_ANIMALS } from './animal-store';

export type AnimalAction =
  | { type: 'buyAnimal'; speciesId: number; exhibitId: number }
  | { type: 'captureAnimal'; animalId: number; exhibitId: number }
  | { type: 'adoptOutAnimal'; animalId: number };

function accepts(value: unknown): value is AnimalAction {
  if (!isRecord(value)) return false;
  if (value.type === 'buyAnimal') {
    return integer(value.speciesId, 0, 255) && exhibitId(value.exhibitId);
  }
  if (!integer(value.animalId, 0, MAX_ANIMALS - 1)) return false;
  return (
    value.type === 'adoptOutAnimal' ||
    (value.type === 'captureAnimal' && exhibitId(value.exhibitId))
  );
}

export const animalActions = actionHandler(accepts, () => ({ code: ZooResult.NotImplemented }));
