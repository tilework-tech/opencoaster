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
  // Lion (0), Moose (5), Ostrich (10), and Western gorilla (18) support dedicated female art when variant bits === 2.
  const lionFemale = (0 << 16) | (AnimalPoseState.Idle << 8) | 2;
  const mooseFemale = (5 << 16) | (AnimalPoseState.Walking << 8) | 2;
  const ostrichFemale = (10 << 16) | (AnimalPoseState.Walking << 8) | 2;
  const gorillaFemale = (18 << 16) | (AnimalPoseState.Playing << 8) | 2;
  const gorillaMale = (18 << 16) | (AnimalPoseState.Playing << 8) | 0;
  const gorillaBaby = (18 << 16) | (AnimalPoseState.Idle << 8) | 1;
  const tigerStalk = (12 << 16) | (AnimalPoseState.Stalking << 8) | 0;
  const crocStalk = (19 << 16) | (AnimalPoseState.Stalking << 8) | 0;
  const zebraFemale = (1 << 16) | (AnimalPoseState.Idle << 8) | 2;
  const bearFemale = (6 << 16) | (AnimalPoseState.Stalking << 8) | 2;
  const lionCub = (0 << 16) | (AnimalPoseState.Stalking << 8) | 1;
  const penguinChick = (11 << 16) | (AnimalPoseState.Playing << 8) | 1;
  expect(animalSprite(lionFemale, 0, 0, 0)).toBe('animals/lion/female/idle/direction-0#0');
  expect(animalSprite(mooseFemale, 0, 0, 0)).toBe('animals/moose/female/walk/direction-0#0');
  expect(animalSprite(ostrichFemale, 0, 0, 0)).toBe('animals/ostrich/female/walk/direction-0#0');
  expect(animalSprite(gorillaFemale, 0, 0, 0)).toBe(
    'animals/western-gorilla/female/play/direction-0#0',
  );
  expect(animalSprite(gorillaMale, 0, 0, 0)).toBe(
    'animals/western-gorilla/adult/play/direction-0#0',
  );
  expect(animalSprite(gorillaBaby, 0, 0, 0)).toBe(
    'animals/western-gorilla/juvenile/idle/direction-0#0',
  );
  expect(animalSprite(tigerStalk, 0, 0, 0)).toBe('animals/bengal-tiger/adult/stalk/direction-0#0');
  expect(animalSprite(crocStalk, 0, 0, 0)).toBe('animals/nile-crocodile/adult/stalk/direction-0#0');
  expect(animalSprite(zebraFemale, 0, 0, 0)).toBe('animals/zebra/adult/idle/direction-0#0');
  expect(animalSprite(bearFemale, 0, 0, 0)).toBe('animals/brown-bear/adult/stalk/direction-0#0');
  expect(animalSprite(lionCub, 0, 0, 0)).toBe('animals/lion/juvenile/stalk/direction-0#0');
  expect(animalSprite(penguinChick, 0, 0, 0)).toBe('animals/penguin/juvenile/play/direction-0#0');
});
