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

it('selects dedicated female sprites for dimorphic species and preserves adult/juvenile keys', () => {
  // Lion (species 0) and Moose (species 5) support dedicated female art when variant bits === 2.
  const lionFemale = (0 << 16) | (AnimalPoseState.Idle << 8) | 2;
  const mooseFemale = (5 << 16) | (AnimalPoseState.Walking << 8) | 2;
  const zebraFemale = (1 << 16) | (AnimalPoseState.Idle << 8) | 2;
  const lionCub = (0 << 16) | (AnimalPoseState.Stalking << 8) | 1;
  expect(animalSprite(lionFemale, 0, 0, 0)).toBe('animals/lion/female/idle/direction-0#0');
  expect(animalSprite(mooseFemale, 0, 0, 0)).toBe('animals/moose/female/walk/direction-0#0');
  expect(animalSprite(zebraFemale, 0, 0, 0)).toBe('animals/zebra/adult/idle/direction-0#0');
  expect(animalSprite(lionCub, 0, 0, 0)).toBe('animals/lion/juvenile/stalk/direction-0#0');
});
