import { expect, it } from 'vitest';
import { AnimalPoseState } from '../sim/zoo/animal-presentation';
import { animalSprite } from './animal-art';

it('starts a care animation at the first frame of the animal update that selected it', () => {
  const animalId = 11;
  const updateTick = 21; // Animal updates are staggered by ID; the next snapshot has tick 22.
  for (const [state, name, last] of [
    [AnimalPoseState.Eating, 'eat', 5],
    [AnimalPoseState.Sleeping, 'sleep', 3],
  ] as const) {
    const sprite = (tick: number) => animalSprite(state << 8, tick, 0, animalId);
    expect(sprite(updateTick + 1)).toBe(`animals/lion/adult/${name}/direction-0#0`);
    expect(sprite(updateTick + 8)).toBe(`animals/lion/adult/${name}/direction-0#${last}`);
  }
});

it('loops the play pose across multiple animal updates', () => {
  const packed = AnimalPoseState.Playing << 8;
  const sprite = (tick: number) => animalSprite(packed, tick, 0, 0);
  expect(sprite(0)).toBe('animals/lion/adult/play/direction-0#0');
  expect(sprite(10)).toBe('animals/lion/adult/play/direction-0#2');
  expect(sprite(40)).toBe(sprite(0));
});
