import { RideType } from '../../../src/sim/rides/ride-types/ids';
import { rideSpriteName } from '../../../src/render/world-art';
import { GO_KARTS_MODEL } from './go-karts';
import type { RideModel } from './rides';
import { physicalToLevels, rotateMesh } from '../mesh';
import { renderWorldMesh as renderMesh } from '../raster';
import type { SpriteDef } from '../output';
import {
  observationTowerBase,
  observationTowerCabin,
  observationTowerShaftSection,
  observationTowerTop,
} from './flat-rides';
import { model as cinema3d } from './flat-rides/cinema-3d';
import { model as circus } from './flat-rides/circus';
import { model as crookedHouse } from './flat-rides/crooked-house';
import { model as flyingSaucers } from './flat-rides/flying-saucers';
import { model as dodgems } from './flat-rides/dodgems';
import { model as launchedFreefall } from './flat-rides/launched-freefall';
import { model as rotoDrop } from './flat-rides/roto-drop';
import { model as magicCarpet } from './flat-rides/magic-carpet';
import { model as motionSimulator } from './flat-rides/motion-simulator';
import { model as spaceRings } from './flat-rides/space-rings';
import { model as swingingInverterShip } from './flat-rides/swinging-inverter-ship';
import { hedgeMazeWalkerSprites, model as hedgeMaze } from './flat-rides/hedge-maze';
import { model as enterprise } from './rides/enterprise';
import { model as ferrisWheel } from './rides/ferris-wheel';
import { model as goKarts } from './rides/go-karts';
import { model as hauntedHouse } from './rides/haunted-house';
import { model as merryGoRound } from './rides/merry-go-round';
import { model as observationTower } from './rides/observation-tower';
import { model as spiralSlide } from './rides/spiral-slide';
import { model as swingingShip } from './rides/swinging-ship';
import { model as topSpin } from './rides/top-spin';
import { model as twist } from './rides/twist';

export const detailedRideModels = [
  merryGoRound,
  swingingShip,
  ferrisWheel,
  twist,
  hauntedHouse,
  spiralSlide,
  topSpin,
  enterprise,
  goKarts,
  observationTower,
  cinema3d,
  circus,
  crookedHouse,
  flyingSaucers,
  dodgems,
  launchedFreefall,
  rotoDrop,
  magicCarpet,
  motionSimulator,
  spaceRings,
  swingingInverterShip,
  hedgeMaze,
];

interface FlatSpriteModule {
  worldModel?: RideModel;
  /** Separately rendered parts; they replace the model's slices unless `sliced` is set. */
  parts?: () => SpriteDef[];
  sliced?: true;
}

/** Optional world-model overrides or separately rendered parts for flat rides. */
export const FLAT_SPRITE_MODULES: ReadonlyMap<string, FlatSpriteModule> = new Map<
  string,
  FlatSpriteModule
>([
  [GO_KARTS_MODEL.key, { worldModel: GO_KARTS_MODEL }],
  [observationTower.key, { parts: observationTowerPartSprites }],
  [hedgeMaze.key, { parts: hedgeMazeWalkerSprites, sliced: true }],
]);

function observationTowerPartSprites(): SpriteDef[] {
  const parts = [
    ['base', observationTowerBase()],
    ['shaft', observationTowerShaftSection()],
    ['top', observationTowerTop()],
    ['cabin', observationTowerCabin()],
  ] as const;
  const root = `${rideSpriteName(RideType.ObservationTower)}/parts`;
  return parts.flatMap(([part, mesh]) =>
    Array.from({ length: 4 }, (_, view): SpriteDef => ({
      key: `${root}/${part}/view-${view}`,
      frames: [renderMesh(rotateMesh(physicalToLevels(mesh), view))],
      footprint: { width: 1, height: 1 },
    })),
  );
}
