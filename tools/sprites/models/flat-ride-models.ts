import { RIDE_CATALOG, RideType } from '../../../src/sim/rides/ride-types';
import { rideSpriteName } from '../../../src/render/world-art';
import type { RideModel } from './rides';
import { physicalToLevels, rotateMesh } from '../mesh';
import type { Mesh } from '../mesh';
import { renderWorldMesh as renderMesh } from '../raster';
import { placeOnFootprint, rideCellContext, rideCellMesh } from '../ride-cells';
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
import {
  launchedFreefallBase,
  launchedFreefallCarriage,
  launchedFreefallShaftSection,
  launchedFreefallTop,
  model as launchedFreefall,
} from './flat-rides/launched-freefall';
import {
  model as rotoDrop,
  rotoDropBase,
  rotoDropRing,
  rotoDropShaftSection,
  rotoDropTop,
} from './flat-rides/roto-drop';
import { model as magicCarpet } from './flat-rides/magic-carpet';
import { model as motionSimulator } from './flat-rides/motion-simulator';
import { model as spaceRings } from './flat-rides/space-rings';
import { model as swingingInverterShip } from './flat-rides/swinging-inverter-ship';
import { hedgeMazeWalkerSprites, model as hedgeMaze } from './flat-rides/hedge-maze';
import { model as enterprise } from './rides/enterprise';
import { model as ferrisWheel } from './rides/ferris-wheel';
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
  [observationTower.key, { parts: observationTowerPartSprites }],
  [launchedFreefall.key, { parts: launchedFreefallPartSprites }],
  [rotoDrop.key, { parts: rotoDropPartSprites }],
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

/**
 * Generates modular sprites for a 3x3 variable-height drop tower:
 * - `base/view-${view}/cell-${cell}`: per-tile sliced 3x3 base station plaza & canopy
 * - `shaft/view-${view}`: repeatable 1-level steel lattice truss section
 * - `top/view-${view}`: 3-frame crown headframe with flashing warning beacons
 * - `cabin/view-${view}`: animated carriage / rotating ring gondola
 */
function dropTowerPartSprites(
  type: RideType,
  base: Mesh,
  shaft: Mesh,
  topFrames: readonly Mesh[],
  cabinFrames: readonly Mesh[],
): SpriteDef[] {
  const footprint = RIDE_CATALOG[type].footprint;
  const root = `${rideSpriteName(type)}/parts`;
  const placedBase = placeOnFootprint(physicalToLevels(base), footprint);
  const out: SpriteDef[] = [];

  for (let view = 0; view < 4; view++) {
    footprint.forEach((_, cell) => {
      const slice = rideCellMesh(placedBase, footprint, cell, view);
      if (slice.length === 0) return;
      out.push({
        key: `${root}/base/view-${view}/cell-${cell}`,
        frames: [
          renderMesh(slice, {
            continuedBy: rideCellContext(placedBase, footprint, cell, view),
          }),
        ],
        footprint: { width: 1, height: 1 },
      });
    });

    out.push({
      key: `${root}/shaft/view-${view}`,
      frames: [renderMesh(rotateMesh(physicalToLevels(shaft), view))],
      footprint: { width: 1, height: 1 },
    });

    out.push({
      key: `${root}/top/view-${view}`,
      frames: topFrames.map((mesh) => renderMesh(rotateMesh(physicalToLevels(mesh), view))),
      footprint: { width: 1, height: 1 },
    });

    out.push({
      key: `${root}/cabin/view-${view}`,
      frames: cabinFrames.map((mesh) => renderMesh(rotateMesh(physicalToLevels(mesh), view))),
      footprint: { width: 1, height: 1 },
    });
  }
  return out;
}

function launchedFreefallPartSprites(): SpriteDef[] {
  return dropTowerPartSprites(
    RideType.LaunchedFreefall,
    launchedFreefallBase(),
    launchedFreefallShaftSection(),
    [launchedFreefallTop(0), launchedFreefallTop(1), launchedFreefallTop(2)],
    [launchedFreefallCarriage(false), launchedFreefallCarriage(true)],
  );
}

function rotoDropPartSprites(): SpriteDef[] {
  return dropTowerPartSprites(
    RideType.RotoDrop,
    rotoDropBase(),
    rotoDropShaftSection(),
    [rotoDropTop(0), rotoDropTop(1), rotoDropTop(2)],
    Array.from({ length: 9 }, (_, frame) => rotoDropRing(frame)),
  );
}
