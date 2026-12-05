import { ZOO_WALL_STYLES } from '../../src/render/barrier-art';
import { COASTER_FAMILIES } from '../../src/render/coaster-art';
import { PATH_RAILINGS } from '../../src/sim/map/styles';
import type { PathRailing } from '../../src/sim/map/styles';
import { alignFrames, writeSpriteDef } from './output';
import type { SpriteDef } from './output';
import { TILE_W, renderWorldMesh as renderMesh } from './raster';
import { ramp } from './palette';
import type { Sprite } from './raster';
import { placeOnFootprint, rideCellContext, rideCellMesh } from './ride-cells';
import { coasterSprites, suspendedRiderSprites } from './models/coaster/sprites';
import { PATH_STYLES, pathMesh, queueRailMesh } from './models/paths';
import {
  pathSupportBaseMesh,
  pathSupportCapMesh,
  pathSupportColumnMesh,
} from './models/path-supports';
import { trenchArchTexture, trenchFloorTexture, trenchWallTexture } from './models/trench';
import { WATER_FRAMES, waterTexture } from './models/water';
import { RIDE_CATALOG, RideType } from '../../src/sim/rides/ride-types';
import type { RideCategory, RideTypeDef } from '../../src/sim/rides/ride-types';
import { rideSpriteName, themedWallSpriteName, wallSpriteName } from '../../src/render/world-art';
import { RIDE_MODELS } from './models/ride-catalog';
import { FLAT_SPRITE_MODULES } from './models/flat-ride-models';
import { WATER_MODELS } from './models/water-ride-models';
import { rideMesh } from './models/rides';
import type { RideModel } from './models/rides';
import {
  clipMesh,
  mapMesh,
  physicalToLevels,
  rotateMesh,
  rotatePoint,
  translateMesh,
} from './mesh';
import type { Mesh } from './mesh';
import { FACILITY_MODELS } from './models/facilities';
import { parkEntranceMesh } from './models/park-entrance';
import { STATION_CATEGORIES, stationHutMesh, themedStationHutMesh } from './models/stations';
import { STATION_STYLES } from '../../src/sim/rides/station-styles';
import { cactusTreeMesh, palmTreeMesh } from './models/trees';
import { flowerBedMesh } from './models/flower-bed';
import { SCENERY_MODELS } from './models/scenery';
import { worldSceneryAnimation } from './models/scenery-themes/world';
import { SCENERY_CATALOG } from '../../src/sim/map/scenery';
import { shrubMesh } from './models/shrub';
import { wallMesh, zooWallMesh } from './models/walls';
import { animalSprites } from './models/animals';
import {
  benchSitterMesh,
  carriedItemMesh,
  entertainerMesh,
  guestPropMesh,
  personMesh,
  seatedRiderMesh,
} from './models/people';
import { BALLOON_RAMPS, HELD_PROP_STYLES, peopleSpriteKey } from '../../src/render/people-art';
import { EntertainerCostume, StaffKind } from '../../src/sim/staff/staff-store';
import { rideMesh as transportRideMesh } from './models/ride-model';
import {
  benchMesh,
  binMesh,
  brokenBenchMesh,
  brokenBinMesh,
  brokenLampMesh,
  lampMesh,
  shelterMesh,
  queueTvMesh,
} from './models/path-additions';
import {
  bowlMesh,
  burgerBoxMesh,
  canMesh,
  cartonMesh,
  drinkCupMesh,
  exhibitWasteMesh,
  friesBoxMesh,
  iceCreamConeMesh,
  pizzaBoxMesh,
  popcornBoxMesh,
  stickMesh,
  trashMesh,
  vomitMesh,
  wrapperMesh,
} from './models/litter';
import { TRANSPORT_PIECES, TRANSPORT_STYLES } from './models/transport';
import { miniGolfBall } from './models/mini-golf';
import { WATER_CAR_PITCHES } from './models/water-track';
import { PIECES } from '../../src/sim/track/catalog';
import { PieceFlag } from '../../src/sim/track/track-types';
import type { TrackPieceDef } from '../../src/sim/track/track-types';

const ONE_TILE = { width: 1, height: 1 };

/** Distance from a tile centre to its edge, in tile units. */
const TILE_HALF_EXTENT = 0.5;
/** Flat rides are enlarged at most this much to reach the tile edge. */
const MAX_RIDE_FIT = 1.3;

/**
 * Uniform scale that brings a ride's widest ground extent to its tile edge without drawing wider
 * than the 64px tile diamond. Rides that already fill their tile keep their size.
 */
export function rideFitScale(poses: readonly Mesh[]): number {
  let extent = 0;
  let width = 0;
  for (const mesh of poses) {
    for (const triangle of mesh)
      for (const [x, y] of triangle.v) extent = Math.max(extent, Math.abs(x), Math.abs(y));
    width = Math.max(width, renderMesh(mesh).width);
  }
  if (extent === 0) return 1;
  const toEdge = TILE_HALF_EXTENT / extent;
  const toTileWidth = TILE_W / width;
  return Math.min(MAX_RIDE_FIT, Math.max(1, Math.min(toEdge, toTileWidth)));
}

function rockTexture(width: number, height: number, direction = 0): SpriteDef['frames'][number] {
  const stone = ramp('stone');
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const grain = (x * 37 + y * 71 + ((x * y) % 19) * 13 + direction * 29) % 31;
      const strata = (y + Math.floor(x / 11) + direction) % 7 === 0 ? -1 : 0;
      const shade = Math.max(0, Math.min(4, 1 + Math.floor(grain / 9) + strata + (direction % 2)));
      pixels[y * width + x] = stone[shade]!;
    }
  return { width, height, anchor: { x: 0, y: 0 }, pixels };
}

function rockSprites(): SpriteDef[] {
  return Array.from({ length: 4 }, (_, direction): SpriteDef => ({
    key: `terrain/rock/cliff-face-${direction}`,
    frames: [rockTexture(64, 16, direction)],
    footprint: ONE_TILE,
    raw: true,
  }));
}

function trenchSprites(): SpriteDef[] {
  return [
    { key: 'terrain/trench/wall', frames: [trenchWallTexture()], footprint: ONE_TILE, raw: true },
    { key: 'terrain/trench/arch', frames: [trenchArchTexture()], footprint: ONE_TILE, raw: true },
    { key: 'terrain/trench/floor', frames: [trenchFloorTexture()], footprint: ONE_TILE, raw: true },
  ];
}

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function pathSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (const key of [...PATH_STYLES, 'queue-bare'] as const) {
    const style = key === 'queue-bare' ? 'queue' : key;
    const bare = key === 'queue-bare' ? true : undefined;
    for (let mask = 0; mask < 16; mask++)
      out.push({
        key: `paths/${key}/connection-${hex2(mask)}`,
        frames: [renderMesh(pathMesh({ style, mask, bare }), { outline: false })],
        footprint: ONE_TILE,
      });
    for (let direction = 0; direction < 4; direction++)
      out.push({
        key: `paths/${key}/ramp-${direction}`,
        frames: [
          renderMesh(pathMesh({ style, mask: 0, slope: direction, bare }), { outline: false }),
        ],
        footprint: ONE_TILE,
      });
  }
  out.push({
    key: 'paths/support/base',
    frames: [renderMesh(pathSupportBaseMesh())],
    footprint: ONE_TILE,
  });
  for (const style of PATH_STYLES)
    out.push(
      {
        key: `paths/support/${style}/column`,
        frames: [renderMesh(pathSupportColumnMesh(style))],
        footprint: ONE_TILE,
      },
      {
        key: `paths/support/${style}/cap`,
        frames: [renderMesh(pathSupportCapMesh(style))],
        footprint: ONE_TILE,
      },
    );
  for (let direction = 0; direction < 2; direction++)
    out.push({
      key: `paths/queue/rail-${direction}`,
      frames: [renderMesh(queueRailMesh(direction), { outline: false })],
      footprint: ONE_TILE,
    });
  for (const [railing, { key }] of PATH_RAILINGS.entries()) {
    for (let edge = 0; edge < 4; edge++) {
      for (const slope of [undefined, (edge + 1) & 3, (edge + 3) & 3]) {
        const suffix = slope === undefined ? '' : `-ramp-${slope}`;
        out.push({
          key: `paths/rail/${key}/edge-${edge}${suffix}`,
          frames: [
            renderMesh(queueRailMesh(edge, railing as PathRailing, slope), { outline: false }),
          ],
          footprint: ONE_TILE,
        });
      }
    }
  }
  return out;
}

function waterSprites(): SpriteDef[] {
  const out: SpriteDef[] = [
    {
      key: 'water/surface',
      frames: Array.from({ length: WATER_FRAMES }, (_, f) => waterTexture(f)),
      footprint: ONE_TILE,
      raw: true,
    },
  ];
  return out;
}

/** Flat rides are drawn as one slice per footprint tile; everything else is one sprite per view. */
function isFlatRide(ride: RideTypeDef): boolean {
  return (
    ride.id !== RideType.GoKarts &&
    !ride.usesTrack &&
    (ride.category === 'gentle' || ride.category === 'thrill')
  );
}

function sameFrames(frames: readonly Sprite[]): boolean {
  const aligned = alignFrames(frames);
  const first = Buffer.from(aligned[0].pixels);
  return aligned.every((frame) => Buffer.from(frame.pixels).equals(first));
}

/**
 * Per-tile slices of a flat ride, keyed `<ride>/view-<view>/cell-<footprint index>`. `view` is
 * the camera rotation plus the ride's orientation, so a slice is rendered once for every
 * combination of the two. Tiles without geometry get no slice; tiles whose art does not change
 * between poses keep a single frame.
 */
export function flatRideCellSprites(ride: RideTypeDef, model: RideModel): SpriteDef[] {
  const out: SpriteDef[] = [];
  const poses = Array.from({ length: model.frames }, (_, frame) =>
    placeOnFootprint(rideMesh(model, frame), ride.footprint),
  );
  const name = rideSpriteName(ride.id);
  for (let view = 0; view < 4; view++)
    ride.footprint.forEach((_, cell) => {
      const slices = poses.map((pose) => rideCellMesh(pose, ride.footprint, cell, view));
      if (slices.every((slice) => slice.length === 0)) return;
      const frames = slices.map((slice, frame) =>
        renderMesh(slice, {
          continuedBy: rideCellContext(poses[frame], ride.footprint, cell, view),
        }),
      );
      out.push({
        key: `${name}/view-${view}/cell-${cell}`,
        frames: sameFrames(frames) ? [frames[0]] : frames,
        footprint: ONE_TILE,
      });
    });
  return out;
}

/** Complete, animated flat-ride views for the ride window preview. */
export function flatRidePreviewSprites(ride: RideTypeDef, model: RideModel): SpriteDef[] {
  const poses = Array.from({ length: model.frames }, (_, frame) =>
    placeOnFootprint(rideMesh(model, frame), ride.footprint),
  );
  const name = rideSpriteName(ride.id);
  return Array.from({ length: 4 }, (_, view): SpriteDef => {
    const frames = poses.map((pose) => renderMesh(rotateMesh(pose, view)));
    return {
      key: `${name}/preview/view-${view}`,
      frames: sameFrames(frames) ? [frames[0]!] : frames,
      footprint: ONE_TILE,
    };
  });
}

function rideSprites(): SpriteDef[] {
  return [
    ...RIDE_MODELS.flatMap((baseModel) => {
      const module = FLAT_SPRITE_MODULES.get(baseModel.key);
      if (module?.parts && !module.sliced) return [];
      const model = module?.worldModel ?? baseModel;
      const ride = Object.values(RIDE_CATALOG).find(
        (definition) =>
          `rides/${definition.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` === model.key,
      );
      if (
        ride &&
        (['shop', 'stall', 'facility', 'water'].includes(ride.category) ||
          ride.category === 'coaster')
      )
        return [];
      if (ride && isFlatRide(ride))
        return [...flatRideCellSprites(ride, model), ...flatRidePreviewSprites(ride, model)];
      const spriteName = ride ? rideSpriteName(ride.id) : model.key;
      const fit = rideFitScale(
        Array.from({ length: model.frames }, (_, frame) => rideMesh(model, frame)),
      );
      return Array.from({ length: 4 }, (_, view): SpriteDef => ({
        key: `${spriteName}/view-${view}`,
        frames: Array.from({ length: model.frames }, (_, frame) =>
          renderMesh(
            rotateMesh(
              mapMesh(rideMesh(model, frame), (p) => [p[0] * fit, p[1] * fit, p[2] * fit]),
              view,
            ),
          ),
        ),
        footprint: ONE_TILE,
      }));
    }),
    ...[...FLAT_SPRITE_MODULES.values()].flatMap(({ parts }) => parts?.() ?? []),
  ];
}

function facilitySprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (const model of FACILITY_MODELS)
    for (let facing = 0; facing < 4; facing++)
      for (let view = 0; view < 4; view++)
        out.push({
          key: `${model.key.replace(/^facilities\//, 'stalls/')}/facing-${facing}/view-${view}`,
          frames: Array.from({ length: model.frames }, (_, frame) =>
            renderMesh(
              rotateMesh(rotateMesh(physicalToLevels(model.build(frame)), (facing + 3) & 3), view),
            ),
          ),
          footprint: ONE_TILE,
        });
  return out;
}

function stationSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  const combinations: { category: RideCategory; family: string }[] = [];
  for (const category of STATION_CATEGORIES) {
    if (category === 'coaster') {
      for (const family of COASTER_FAMILIES) combinations.push({ category, family });
    } else combinations.push({ category, family: '' });
  }
  for (const { category, family } of combinations) {
    const group = category === 'transport' || category === 'water' ? 'transport' : 'rides/flat';
    for (const part of ['entrance', 'exit'] as const)
      for (let facing = 0; facing < 4; facing++)
        for (let view = 0; view < 4; view++)
          out.push({
            key:
              category === 'coaster'
                ? `rides/coaster/${family}/stations/${part}/facing-${facing}/view-${view}`
                : `${group}/stations/${category}/${part}/facing-${facing}/view-${view}`,
            frames: [
              renderMesh(
                rotateMesh(
                  rotateMesh(physicalToLevels(stationHutMesh(category, part)), (facing + 3) & 3),
                  view,
                ),
              ),
            ],
            footprint: ONE_TILE,
          });
  }
  for (const style of STATION_STYLES) {
    if (!style.sprite) continue;
    for (const part of ['entrance', 'exit'] as const) {
      const mesh = physicalToLevels(themedStationHutMesh(style.id, part));
      for (let facing = 0; facing < 4; facing++)
        for (let view = 0; view < 4; view++)
          out.push({
            key: `rides/stations/${style.sprite}/${part}/facing-${facing}/view-${view}`,
            frames: [renderMesh(rotateMesh(mesh, (facing + 3 + view) & 3))],
            footprint: ONE_TILE,
          });
    }
  }
  return out;
}

function treeSprites(): SpriteDef[] {
  return (['palm', 'cactus'] as const).flatMap((tree) =>
    Array.from({ length: 4 }, (_, view) => ({
      key: `trees/tree-${tree}/view-${view}`,
      frames: [
        renderMesh(
          rotateMesh(physicalToLevels(tree === 'palm' ? palmTreeMesh() : cactusTreeMesh()), view),
        ),
      ],
      footprint: ONE_TILE,
      raw: true,
    })),
  );
}

function flowerBedSprites(): SpriteDef[] {
  return Array.from({ length: 16 }, (_, slopeMask) =>
    Array.from({ length: 4 }, (_, variant) =>
      Array.from({ length: 4 }, (_, view) => ({
        key:
          slopeMask === 0
            ? `scenery/flower-bed/variant-${variant}/view-${view}`
            : `scenery/flower-bed/slope-${slopeMask}/variant-${variant}/view-${view}`,
        frames: [
          renderMesh(rotateMesh(physicalToLevels(flowerBedMesh(variant, slopeMask, view)), view), {
            outline: false,
          }),
        ],
        footprint: ONE_TILE,
      })),
    ),
  ).flat(2);
}

function shrubSprites(): SpriteDef[] {
  return Array.from({ length: 4 }, (_, variant) =>
    Array.from({ length: 4 }, (_, view) => ({
      key: `scenery/shrub/variant-${variant}/view-${view}`,
      frames: [renderMesh(rotateMesh(physicalToLevels(shrubMesh(variant)), view))],
      footprint: ONE_TILE,
    })),
  ).flat();
}

function decorationSprites(): SpriteDef[] {
  return SCENERY_CATALOG.filter((item) => item.native).flatMap((item) => {
    const frames = worldSceneryAnimation(item) ?? [SCENERY_MODELS[item.sprite]!()];
    const footprint = item.footprint
      ? { width: item.footprint[0], height: item.footprint[1] }
      : ONE_TILE;
    const levels = frames.map(physicalToLevels);
    return (item.edgeWall ? [0, 1, 2, 3] : [0]).flatMap((profile) => {
      const first = profile & 1;
      const second = (profile >> 1) & 1;
      const fitted =
        profile === 0
          ? levels
          : levels.map((mesh) =>
              mapMesh(mesh, ([x, y, z]) => {
                const along = Math.max(0, Math.min(1, y + 0.5));
                return [x, y, z + first + (second - first) * along];
              }),
            );
      return Array.from({ length: 4 }, (_, view) => ({
        key: item.edgeWall
          ? themedWallSpriteName(item.sprite, profile, view)
          : `scenery/${item.sprite}/view-${view}`,
        frames: fitted.map((mesh) => renderMesh(rotateMesh(mesh, view))),
        footprint,
      }));
    });
  });
}

function wallSprites(): SpriteDef[] {
  return [
    ...(['hedge', 'wooden-fence', 'stone-fence', 'park-fence'] as const).map((style) => ({
      style,
      mesh: (edge: number, slope: number) => wallMesh(style, edge, slope),
    })),
    ...ZOO_WALL_STYLES.map((style) => ({
      style,
      mesh: (edge: number, slope: number) => zooWallMesh(style, edge, slope),
    })),
  ]
    .flatMap(({ style, mesh }) =>
      Array.from({ length: 4 }, (_, edge) =>
        Array.from({ length: 16 }, (_, slope) =>
          Array.from({ length: 4 }, (_, view) => ({
            key: wallSpriteName(style, edge, slope, view),
            frames: [
              renderMesh(
                rotateMesh(physicalToLevels(mesh(edge, slope)), view),
                style === 'hedge' ? { outline: false } : undefined,
              ),
            ],
            footprint: ONE_TILE,
          })),
        ),
      ),
    )
    .flat(2);
}

function parkEntranceSprites(): SpriteDef[] {
  return Array.from({ length: 4 }, (_, view) => ({
    key: `scenery/park-entrance/view-${view}`,
    frames: [renderMesh(rotateMesh(physicalToLevels(parkEntranceMesh(0)), view))],
    footprint: ONE_TILE,
  }));
}

function pathAdditionSprites(): SpriteDef[] {
  const models: readonly (readonly [string, () => Mesh, boolean])[] = [
    ['scenery/shelter', shelterMesh, true],
    ['scenery/bench', benchMesh, false],
    ['scenery/bin', binMesh, false],
    ['scenery/lamp', lampMesh, false],
    ['scenery/queue-tv', queueTvMesh, false],
    ['scenery/bench-broken', brokenBenchMesh, false],
    ['scenery/bin-broken', brokenBinMesh, false],
    ['scenery/lamp-broken', brokenLampMesh, false],
  ] as const;
  return models.flatMap(([key, build, raw]) =>
    Array.from({ length: 4 }, (_, view) => ({
      key: `${key}/view-${view}`,
      frames: [renderMesh(rotateMesh(physicalToLevels(build()), view))],
      footprint: ONE_TILE,
      raw,
    })),
  );
}

function litterSprites(): SpriteDef[] {
  const models: readonly (readonly [string, () => Mesh])[] = [
    ['litter/trash', trashMesh],
    ['litter/vomit', vomitMesh],
    ['litter/can', canMesh],
    ['litter/burger-box', burgerBoxMesh],
    ['litter/exhibit-waste', exhibitWasteMesh],
    ['litter/drink-cup', drinkCupMesh],
    ['litter/fries-box', friesBoxMesh],
    ['litter/ice-cream-cone', iceCreamConeMesh],
    ['litter/stick', stickMesh],
    ['litter/pizza-box', pizzaBoxMesh],
    ['litter/popcorn-box', popcornBoxMesh],
    ['litter/wrapper', wrapperMesh],
    ['litter/bowl', bowlMesh],
    ['litter/carton', cartonMesh],
  ];
  return models.flatMap(([key, build]) =>
    Array.from({ length: 4 }, (_, view) => ({
      key: `${key}/view-${view}`,
      frames: [renderMesh(rotateMesh(physicalToLevels(build()), view))],
      footprint: ONE_TILE,
    })),
  );
}

function transportRideSprites(): SpriteDef[] {
  return WATER_MODELS.flatMap(({ legacyModel: model }) =>
    !model
      ? []
      : Array.from({ length: 4 }, (_, view) => ({
          key: `transport/${model.key.split('/').at(-1)}/view-${view}`,
          frames: Array.from({ length: model.frames }, (_, frame) =>
            renderMesh(rotateMesh(transportRideMesh(model, frame), view)),
          ),
          footprint: ONE_TILE,
        })),
  );
}

function peopleSprites(): SpriteDef[] {
  const out: SpriteDef[] = [
    {
      key: 'people/guest-walk',
      frames: Array.from({ length: 8 * 4 * 4 }, (_, index) => {
        const tint = Math.floor(index / 16);
        const direction = Math.floor(index / 4) % 4;
        const frame = index % 4;
        return renderMesh(personMesh(tint, direction, frame));
      }),
      footprint: ONE_TILE,
    },
    {
      key: 'people/guest-sit',
      frames: Array.from({ length: 8 * 4 }, (_, index) =>
        renderMesh(benchSitterMesh(Math.floor(index / 4), index % 4)),
      ),
      footprint: ONE_TILE,
    },
    {
      key: 'people/carried',
      frames: [0, 1, 2].map((item) => renderMesh(carriedItemMesh(item))),
      footprint: ONE_TILE,
    },
    {
      key: 'people/rider-seated',
      frames: Array.from({ length: 8 * 4 }, (_, index) =>
        renderMesh(seatedRiderMesh(Math.floor(index / 4), index % 4)),
      ),
      footprint: ONE_TILE,
    },
  ];
  out.push(
    ...suspendedRiderSprites(),
    {
      key: 'people/guest-shirt',
      frames: Array.from({ length: 8 * 4 * 4 }, (_, index) =>
        renderMesh(personMesh(index >>> 4, (index >>> 2) & 3, index & 3, false, true)),
      ),
      footprint: ONE_TILE,
    },
    {
      key: 'people/carried/hat',
      frames: Array.from({ length: 8 * 4 }, (_, index) =>
        renderMesh(guestPropMesh('hat', index & 3, 0, index >>> 2)),
      ),
      footprint: ONE_TILE,
    },
    {
      key: 'people/carried/umbrella',
      frames: Array.from({ length: 16 }, (_, index) =>
        renderMesh(guestPropMesh('umbrella', index >>> 2, index & 3)),
      ),
      footprint: ONE_TILE,
    },
    ...BALLOON_RAMPS.map((_, tint) => ({
      key: `people/carried/balloon-${tint}`,
      frames: Array.from({ length: 16 }, (_, index) =>
        renderMesh(guestPropMesh('balloon', index >>> 2, index & 3, tint)),
      ),
      footprint: ONE_TILE,
    })),
    ...HELD_PROP_STYLES.map((prop) => ({
      key: `people/carried/${prop}`,
      frames: Array.from({ length: 32 }, (_, index) =>
        renderMesh(guestPropMesh(prop, (index >>> 2) & 3, index & 3, 0, index >= 16)),
      ),
      footprint: ONE_TILE,
    })),
  );
  for (let kind = StaffKind.Handyman; kind <= StaffKind.Zookeeper; kind++)
    for (let direction = 0; direction < 4; direction++)
      out.push({
        key: `people/staff/${kind}/direction-${direction}`,
        frames: Array.from({ length: 4 }, (_, frame) =>
          renderMesh(personMesh(kind, direction, frame, true)),
        ),
        footprint: ONE_TILE,
      });
  for (let costume = EntertainerCostume.Panda; costume <= EntertainerCostume.Pirate; costume++) {
    for (let direction = 0; direction < 4; direction++) {
      out.push({
        key: peopleSpriteKey(StaffKind.Entertainer, direction, 0, costume),
        frames: Array.from({ length: 4 }, (_, frame) =>
          renderMesh(entertainerMesh(costume, direction, frame)),
        ),
        footprint: ONE_TILE,
      });
    }
  }
  return out;
}

function transportTrackCellSprites(style: string, piece: TrackPieceDef, local: Mesh): SpriteDef[] {
  const out: SpriteDef[] = [];
  piece.footprint.forEach((cell, index) => {
    for (let view = 0; view < 4; view++) {
      const turned = rotateMesh(local, view);
      const centre = rotatePoint([cell.i, cell.j, 0], view);
      const clipped = clipMesh(
        turned,
        centre[0] - 0.5,
        centre[0] + 0.5,
        centre[1] - 0.5,
        centre[1] + 0.5,
      );
      if (clipped.length === 0) continue;
      out.push({
        key: `track/${style}/${piece.name}/view-${view}/cell-${index}`,
        frames: [renderMesh(translateMesh(clipped, -centre[0], -centre[1], 0))],
        footprint: ONE_TILE,
      });
    }
  });
  return out;
}

export function transportSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (const transport of TRANSPORT_STYLES) {
    for (const piece of transport.pieces ?? TRANSPORT_PIECES)
      out.push(...transportTrackCellSprites(transport.style, piece, transport.track(piece)));
    for (const pitch of ['flat', 'up25', 'up60', 'down25', 'down60'] as const)
      for (let heading = 0; heading < 8; heading++)
        for (let variant = 0; variant < (transport.variants ?? 1); variant++)
          out.push({
            key: `vehicles/${transport.style}/car${transport.variants ? `/variant-${variant}` : ''}/${pitch}/heading-${heading}`,
            frames: [renderMesh(transport.car(heading, pitch, variant))],
            footprint: ONE_TILE,
          });
  }
  out.push({
    key: 'vehicles/pocket-putt/ball',
    frames: [renderMesh(miniGolfBall())],
    footprint: ONE_TILE,
  });
  return out;
}

/** Every sprite this tool renders, keyed as in the atlas manifest. */
export function waterTrackSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (const { family, ride: type, car, track } of WATER_MODELS) {
    const ride = RIDE_CATALOG[type];
    for (const piece of PIECES) {
      if (!ride.trackRules?.allowedPieces?.includes(piece.id)) continue;
      const variants: Array<'' | '+water-lift' | '+brake' | '+block'> = [''];
      if (piece.flags & PieceFlag.LiftOk) variants.push('+water-lift');
      if (piece.flags & PieceFlag.BrakeOk) variants.push('+brake', '+block');
      for (let view = 0; view < 4; view++)
        for (const variant of variants)
          for (let cell = 0; cell < piece.footprint.length; cell++) {
            const centre = rotatePoint([piece.footprint[cell].i, piece.footprint[cell].j, 0], view);
            const local = track(
              piece,
              !!(piece.flags & PieceFlag.WaterSplash),
              variant === '+water-lift',
              variant === '+brake' || variant === '+block' ? variant : '',
            );
            const turned = rotateMesh(local, view);
            const clipped = clipMesh(
              turned,
              centre[0] - 0.5,
              centre[0] + 0.5,
              centre[1] - 0.5,
              centre[1] + 0.5,
            );
            if (clipped.length === 0) continue;
            out.push({
              key: `rides/water/${family}/track/${piece.name}${variant}/view-${view}/cell-${cell}`,
              frames: [renderMesh(translateMesh(clipped, -centre[0], -centre[1], 0))],
              footprint: ONE_TILE,
            });
          }
    }
    for (let pitchIndex = 0; pitchIndex < WATER_CAR_PITCHES.length; pitchIndex++)
      for (let heading = 0; heading < 8; heading++)
        for (let passengers = 0; passengers <= 7; passengers++)
          out.push({
            key: `rides/water/${family}/vehicles/car/${WATER_CAR_PITCHES[pitchIndex]}/heading-${heading}/passengers-${passengers}`,
            frames: [renderMesh(car(heading, pitchIndex - 3, passengers))],
            footprint: ONE_TILE,
          });
  }
  return out;
}

export function buildSprites(): SpriteDef[] {
  return [
    ...rockSprites(),
    ...trenchSprites(),
    ...pathSprites(),
    ...waterSprites(),
    ...rideSprites(),
    ...transportRideSprites(),
    ...facilitySprites(),
    ...stationSprites(),
    ...parkEntranceSprites(),
    ...pathAdditionSprites(),
    ...litterSprites(),
    ...treeSprites(),
    ...wallSprites(),
    ...shrubSprites(),
    ...decorationSprites(),
    ...flowerBedSprites(),
    ...coasterSprites(),
    ...waterTrackSprites(),
    ...transportSprites(),
    ...peopleSprites(),
    ...animalSprites(),
  ];
}

export async function renderSprites(outputDir: string): Promise<SpriteDef[]> {
  const defs = buildSprites();
  const batchSize = 32;
  for (let index = 0; index < defs.length; index += batchSize)
    await Promise.all(
      defs.slice(index, index + batchSize).map((def) => writeSpriteDef(outputDir, def)),
    );
  return defs;
}
