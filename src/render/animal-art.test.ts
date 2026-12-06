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

  // Aviary exotic birds (IDs 28..33) including dimorphic Indian Peafowl (32)
  const macawFly = (28 << 16) | (AnimalPoseState.Walking << 8) | 0;
  const toucanIdle = (29 << 16) | (AnimalPoseState.Idle << 8) | 0;
  const owlFly = (30 << 16) | (AnimalPoseState.Walking << 8) | 0;
  const eagleFly = (31 << 16) | (AnimalPoseState.Walking << 8) | 0;
  const peafowlMalePlay = (32 << 16) | (AnimalPoseState.Playing << 8) | 0;
  const peafowlFemalePlay = (32 << 16) | (AnimalPoseState.Playing << 8) | 2;
  const peafowlChick = (32 << 16) | (AnimalPoseState.Idle << 8) | 1;
  const craneDance = (33 << 16) | (AnimalPoseState.Playing << 8) | 0;
  expect(animalSprite(macawFly, 0, 0, 0)).toBe('animals/scarlet-macaw/adult/walk/direction-0#0');
  expect(animalSprite(toucanIdle, 0, 0, 0)).toBe('animals/toco-toucan/adult/idle/direction-0#0');
  expect(animalSprite(owlFly, 0, 0, 0)).toBe('animals/snowy-owl/adult/walk/direction-0#0');
  expect(animalSprite(eagleFly, 0, 0, 0)).toBe('animals/bald-eagle/adult/walk/direction-0#0');
  expect(animalSprite(peafowlMalePlay, 0, 0, 0)).toBe(
    'animals/indian-peafowl/adult/play/direction-0#0',
  );
  expect(animalSprite(peafowlFemalePlay, 0, 0, 0)).toBe(
    'animals/indian-peafowl/female/play/direction-0#0',
  );
  expect(animalSprite(peafowlChick, 0, 0, 0)).toBe(
    'animals/indian-peafowl/juvenile/idle/direction-0#0',
  );
  expect(animalSprite(craneDance, 0, 0, 0)).toBe('animals/crowned-crane/adult/play/direction-0#0');
});
