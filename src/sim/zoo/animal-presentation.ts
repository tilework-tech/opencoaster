/** Array indices are stable species IDs. Append new animals without reordering existing entries. */
export const ANIMAL_PRESENTATIONS = [
  { spriteKey: 'lion', name: 'Lion', callVoice: 'roar' },
  { spriteKey: 'zebra', name: 'Zebra', callVoice: 'bray' },
  { spriteKey: 'elephant', name: 'Elephant', callVoice: 'trumpet' },
  { spriteKey: 'giraffe', name: 'Giraffe', callVoice: 'grunt' },
  { spriteKey: 'bison', name: 'Bison', callVoice: 'grunt' },
  { spriteKey: 'moose', name: 'Moose', callVoice: 'bray' },
  { spriteKey: 'brown-bear', name: 'Brown bear', callVoice: 'growl' },
  { spriteKey: 'gray-wolf', name: 'Gray wolf', callVoice: 'howl' },
  { spriteKey: 'red-fox', name: 'Red fox', callVoice: 'bark' },
  { spriteKey: 'snow-leopard', name: 'Snow leopard', callVoice: 'growl' },
  { spriteKey: 'ostrich', name: 'Ostrich', callVoice: 'grunt' },
  { spriteKey: 'penguin', name: 'Penguin', callVoice: 'chirp' },
  { spriteKey: 'bengal-tiger', name: 'Bengal tiger', callVoice: 'chuff' },
  { spriteKey: 'polar-bear', name: 'Polar bear', callVoice: 'bear-growl' },
  { spriteKey: 'hippopotamus', name: 'Hippopotamus', callVoice: 'wheeze-honk' },
  { spriteKey: 'black-rhinoceros', name: 'Black rhinoceros', callVoice: 'snort' },
  { spriteKey: 'giant-panda', name: 'Giant panda', callVoice: 'bleat' },
  { spriteKey: 'greater-flamingo', name: 'Greater flamingo', callVoice: 'honk' },
  { spriteKey: 'western-gorilla', name: 'Western gorilla', callVoice: 'hoot' },
  { spriteKey: 'nile-crocodile', name: 'Nile crocodile', callVoice: 'bellow' },
] as const;

export type AnimalSpriteKey = (typeof ANIMAL_PRESENTATIONS)[number]['spriteKey'];
export type AnimalCallVoice = (typeof ANIMAL_PRESENTATIONS)[number]['callVoice'];

/** Simulation ticks between behavior updates for a given animal. */
export const ANIMAL_UPDATE_STRIDE = 8;

/** Values of the state byte in animal snapshot rows. */
export const AnimalPoseState = {
  Idle: 0,
  Walking: 1,
  Eating: 2,
  Sleeping: 3,
  Stalking: 4,
  Playing: 5,
} as const;
