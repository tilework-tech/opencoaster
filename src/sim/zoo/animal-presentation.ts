/** Stable species presentations with explicit fixed IDs (0–11 terrestrial, 12–19 reserved, 20+ marine). */
export const ANIMAL_PRESENTATIONS = [
  { id: 0, spriteKey: 'lion', name: 'Lion', callVoice: 'roar' },
  { id: 1, spriteKey: 'zebra', name: 'Zebra', callVoice: 'bray' },
  { id: 2, spriteKey: 'elephant', name: 'Elephant', callVoice: 'trumpet' },
  { id: 3, spriteKey: 'giraffe', name: 'Giraffe', callVoice: 'grunt' },
  { id: 4, spriteKey: 'bison', name: 'Bison', callVoice: 'grunt' },
  { id: 5, spriteKey: 'moose', name: 'Moose', callVoice: 'bray' },
  { id: 6, spriteKey: 'brown-bear', name: 'Brown bear', callVoice: 'growl' },
  { id: 7, spriteKey: 'gray-wolf', name: 'Gray wolf', callVoice: 'howl' },
  { id: 8, spriteKey: 'red-fox', name: 'Red fox', callVoice: 'bark' },
  { id: 9, spriteKey: 'snow-leopard', name: 'Snow leopard', callVoice: 'growl' },
  { id: 10, spriteKey: 'ostrich', name: 'Ostrich', callVoice: 'grunt' },
  { id: 11, spriteKey: 'penguin', name: 'Penguin', callVoice: 'chirp' },
  { id: 12, spriteKey: 'bengal-tiger', name: 'Bengal tiger', callVoice: 'chuff' },
  { id: 13, spriteKey: 'polar-bear', name: 'Polar bear', callVoice: 'bear-growl' },
  { id: 14, spriteKey: 'hippopotamus', name: 'Hippopotamus', callVoice: 'wheeze-honk' },
  { id: 15, spriteKey: 'black-rhinoceros', name: 'Black rhinoceros', callVoice: 'snort' },
  { id: 16, spriteKey: 'giant-panda', name: 'Giant panda', callVoice: 'bleat' },
  { id: 17, spriteKey: 'greater-flamingo', name: 'Greater flamingo', callVoice: 'honk' },
  { id: 18, spriteKey: 'western-gorilla', name: 'Western gorilla', callVoice: 'hoot' },
  { id: 19, spriteKey: 'nile-crocodile', name: 'Nile crocodile', callVoice: 'bellow' },
  // IDs 20+ assigned to marine aquarium species.
  { id: 20, spriteKey: 'bottlenose-dolphin', name: 'Bottlenose dolphin', callVoice: 'whistle' },
  { id: 21, spriteKey: 'orca', name: 'Orca', callVoice: 'orca' },
  { id: 22, spriteKey: 'great-white-shark', name: 'Great white shark', callVoice: 'shark' },
  { id: 23, spriteKey: 'manta-ray', name: 'Manta ray', callVoice: 'manta' },
] as const;

export type AnimalPresentation = (typeof ANIMAL_PRESENTATIONS)[number];
export type AnimalSpriteKey = AnimalPresentation['spriteKey'];
export type AnimalCallVoice = AnimalPresentation['callVoice'];

export const ANIMAL_PRESENTATION_BY_ID: Readonly<Partial<Record<number, AnimalPresentation>>> =
  Object.fromEntries(ANIMAL_PRESENTATIONS.map((entry) => [entry.id, entry]));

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
