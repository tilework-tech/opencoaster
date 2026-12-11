import { ZOO_WALL_STYLES } from '../../src/render/barrier-art';
import { COASTER_FAMILIES } from '../../src/render/coaster-art';
import { PATH_RAILINGS } from '../../src/sim/map/styles';
import type { PathRailing } from '../../src/sim/map/styles';
import { writeSpriteDef } from './output';
import type { SpriteDef } from './output';
import { SPRITE_PIXEL_SCALE, TILE_W, renderWorldMesh as renderMesh } from './raster';
import { ramp } from './palette';
import type { Sprite } from './raster';
import { placeOnFootprint, rideCellContext, rideCellMesh } from './ride-cells';
import { iterCoasterSprites, suspendedRiderSprites } from './models/coaster/sprites';
import { PATH_STYLES, pathMesh, queueRailMesh } from './models/paths';
import {
  pathSupportBaseMesh,
  pathSupportCapMesh,
  pathSupportColumnMesh,
} from './models/path-supports';
import { trenchArchTexture, trenchFloorTexture, trenchWallTexture } from './models/trench';
import { WATER_FRAMES, waterTexture } from './models/water';
import { RIDE_CATALOG } from '../../src/sim/rides/ride-types';
import type { RideCategory, RideTypeDef } from '../../src/sim/rides/ride-types';
import { goKartsSupportSprites } from './models/go-karts';
import { setBakedAo } from './models/hifi/ao';
import { setModelDetail } from './models/hifi/geom';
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
import {
  autumnTreeMesh,
  birchTreeMesh,
  blossomTreeMesh,
  coniferTreeMesh,
  oakTreeMesh,
  topiaryTreeMesh,
} from './models/botanical-trees';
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
  pathDonationBoxMesh,
  pathInfoSignMesh,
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
import { liftShaftMesh, liftTopMesh } from './models/district-attractions';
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
// Sprite bakes carry ambient occlusion; enable it before any model is built.
setBakedAo(true);
setModelDetail(1);

export function rideFitScale(poses: readonly Mesh[]): number {
  let extent = 0;
  let width = 0;
  for (const mesh of poses) {
    for (const triangle of mesh)
      for (const [x, y] of triangle.v) extent = Math.max(extent, Math.abs(x), Math.abs(y));
    const rendered = renderMesh(mesh);
    width = Math.max(width, rendered.width / (rendered.pixelScale ?? 1));
  }
  if (extent === 0) return 1;
  const toEdge = TILE_HALF_EXTENT / extent;
  const toTileWidth = TILE_W / width;
  return Math.min(MAX_RIDE_FIT, Math.max(1, Math.min(toEdge, toTileWidth)));
}

function rockTexture(width: number, height: number, direction = 0): SpriteDef['frames'][number] {
  const stone = ramp('stone');
  const pixels = new Uint8Array(width * height);
  // Upper-left sun lights left-facing (odd) cliff faces and shades right-facing (even) faces.
  const sunlit = (direction & 1) === 1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      // Chiseled horizontal rock strata with crisp overhanging ledges, vertical fractures & rim bevel
      const wave = Math.sin(x * 0.14 + direction * 1.4) * 1.4 + Math.cos(x * 0.06) * 1.1;
      const sy = y + wave;
      const course = Math.floor((sy + 16) / 7);
      const cy = ((sy + 16) % 7) / 7;
      const blockW = 17;
      const bx = (x + course * 7 + direction * 5) % blockW;
      const crack = bx < 1.3 && cy > 0.15;
      const crevice = cy < 0.16;
      const ledgeHighlight = cy >= 0.16 && cy < 0.32;
      const topRim = y < 2;
      const seam = x < 2 || x >= width - 2;
      const grain = (x * 37 + y * 71 + ((x * y) % 19) * 13 + direction * 29) % 23;
      const facetVar =
        ((course * 13 + Math.floor((x + course * 7) / blockW) * 7 + direction) % 3) - 1;
      let shade = (sunlit ? 3 : 1) + facetVar + (grain < 5 ? -1 : grain > 17 ? 1 : 0);
      if (topRim) shade += 1;
      if (ledgeHighlight) shade += 1;
      if (crevice || crack) shade -= 2;
      if (seam) shade -= 1;
      pixels[y * width + x] = stone[Math.max(0, Math.min(4, shade))]!;
    }
  return { width, height, anchor: { x: 0, y: 0 }, pixels };
}

function rockSprites(): SpriteDef[] {
  return Array.from({ length: 4 }, (_, direction): SpriteDef => ({
    key: `terrain/rock/cliff-face-${direction}`,
    frames: [rockTexture(64 * SPRITE_PIXEL_SCALE, 16 * SPRITE_PIXEL_SCALE, direction)],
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
  return !ride.usesTrack && (ride.category === 'gentle' || ride.category === 'thrill');
}

function sameFrames(frames: readonly Sprite[]): boolean {
  if (frames.length <= 1) return true;
  const base = frames[0]!;
  for (let index = 1; index < frames.length; index++) {
    const other = frames[index]!;
    if (
      other.width === base.width &&
      other.height === base.height &&
      other.anchor.x === base.anchor.x &&
      other.anchor.y === base.anchor.y
    ) {
      for (let i = 0; i < base.pixels.length; i++)
        if (base.pixels[i] !== other.pixels[i]) return false;
      continue;
    }
    // Different bounds: compare anchored pixel positions without copying Float32 height maps.
    const left = Math.max(base.anchor.x, other.anchor.x);
    const right = Math.max(base.width - base.anchor.x, other.width - other.anchor.x);
    const up = Math.max(base.anchor.y, other.anchor.y);
    const down = Math.max(base.height - base.anchor.y, other.height - other.anchor.y);
    const w = left + right;
    const h = up + down;
    const bx0 = left - base.anchor.x;
    const by0 = up - base.anchor.y;
    const ox0 = left - other.anchor.x;
    const oy0 = up - other.anchor.y;
    for (let y = 0; y < h; y++) {
      const by = y - by0;
      const oy = y - oy0;
      const bInY = by >= 0 && by < base.height;
      const oInY = oy >= 0 && oy < other.height;
      for (let x = 0; x < w; x++) {
        const bx = x - bx0;
        const ox = x - ox0;
        const bp = bInY && bx >= 0 && bx < base.width ? base.pixels[by * base.width + bx] : 255;
        const op = oInY && ox >= 0 && ox < other.width ? other.pixels[oy * other.width + ox] : 255;
        if (bp !== op) return false;
      }
    }
  }
  return true;
}

function* iterFlatRideCellSprites(
  ride: RideTypeDef,
  model: RideModel,
  prebuiltPoses?: readonly Mesh[],
): IterableIterator<SpriteDef> {
  const poses =
    prebuiltPoses ??
    Array.from({ length: model.frames }, (_, frame) =>
      placeOnFootprint(rideMesh(model, frame), ride.footprint),
    );
  const name = rideSpriteName(ride.id);
  for (let view = 0; view < 4; view++)
    for (let cell = 0; cell < ride.footprint.length; cell++) {
      const slices = poses.map((pose) => rideCellMesh(pose, ride.footprint, cell, view));
      if (slices.every((slice) => slice.length === 0)) continue;
      const frames = slices.map((slice, frame) =>
        renderMesh(slice, {
          continuedBy: rideCellContext(poses[frame], ride.footprint, cell, view),
        }),
      );
      yield {
        key: `${name}/view-${view}/cell-${cell}`,
        frames: sameFrames(frames) ? [frames[0]] : frames,
        footprint: ONE_TILE,
      };
    }
}

/**
 * Per-tile slices of a flat ride, keyed `<ride>/view-<view>/cell-<footprint index>`. `view` is
 * the camera rotation plus the ride's orientation, so a slice is rendered once for every
 * combination of the two. Tiles without geometry get no slice; tiles whose art does not change
 * between poses keep a single frame.
 */
export function flatRideCellSprites(
  ride: RideTypeDef,
  model: RideModel,
  prebuiltPoses?: readonly Mesh[],
): SpriteDef[] {
  return [...iterFlatRideCellSprites(ride, model, prebuiltPoses)];
}

/** Complete, animated flat-ride views for the ride window preview. */
function* iterFlatRidePreviewSprites(
  ride: RideTypeDef,
  model: RideModel,
  prebuiltPoses?: readonly Mesh[],
): IterableIterator<SpriteDef> {
  const poses =
    prebuiltPoses ??
    Array.from({ length: model.frames }, (_, frame) =>
      placeOnFootprint(rideMesh(model, frame), ride.footprint),
    );
  const name = rideSpriteName(ride.id);
  for (let view = 0; view < 4; view++) {
    const frames = poses.map((pose) => renderMesh(rotateMesh(pose, view)));
    yield {
      key: `${name}/preview/view-${view}`,
      frames: sameFrames(frames) ? [frames[0]!] : frames,
      footprint: ONE_TILE,
    };
  }
}

export function flatRidePreviewSprites(
  ride: RideTypeDef,
  model: RideModel,
  prebuiltPoses?: readonly Mesh[],
): SpriteDef[] {
  return [...iterFlatRidePreviewSprites(ride, model, prebuiltPoses)];
}

function* iterRideSprites(): IterableIterator<SpriteDef> {
  for (const baseModel of RIDE_MODELS) {
    const module = FLAT_SPRITE_MODULES.get(baseModel.key);
    if (module?.parts && !module.sliced) continue;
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
      continue;
    if (ride && isFlatRide(ride)) {
      const poses = Array.from({ length: model.frames }, (_, frame) =>
        placeOnFootprint(rideMesh(model, frame), ride.footprint),
      );
      yield* iterFlatRideCellSprites(ride, model, poses);
      yield* iterFlatRidePreviewSprites(ride, model, poses);
      continue;
    }
    const spriteName = ride ? rideSpriteName(ride.id) : model.key;
    const fit = rideFitScale(
      Array.from({ length: model.frames }, (_, frame) => rideMesh(model, frame)),
    );
    for (let view = 0; view < 4; view++) {
      yield {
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
      };
    }
  }
  for (const { parts } of FLAT_SPRITE_MODULES.values()) {
    if (parts) yield* parts();
  }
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
  const coreTrees: readonly (readonly [string, () => Mesh])[] = [
    ['trees/tree-oak', oakTreeMesh],
    ['trees/tree-conifer', coniferTreeMesh],
    ['trees/tree-birch', birchTreeMesh],
    ['trees/tree-blossom', blossomTreeMesh],
    ['trees/tree-autumn', autumnTreeMesh],
    ['trees/tree-topiary', topiaryTreeMesh],
  ];
  return [
    ...coreTrees.map(([key, build]) => ({
      key,
      frames: [renderMesh(physicalToLevels(build()))],
      footprint: ONE_TILE,
      raw: true,
    })),
    ...(['palm', 'cactus'] as const).flatMap((tree) =>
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
    ),
  ];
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
    ['scenery/path-donation-box', pathDonationBoxMesh, false],
    ['scenery/path-info-sign', pathInfoSignMesh, false],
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
  const out: SpriteDef[] = [...goKartsSupportSprites()];
  for (const transport of TRANSPORT_STYLES) {
    for (const piece of transport.pieces ?? TRANSPORT_PIECES)
      out.push(...transportTrackCellSprites(transport.style, piece, transport.track(piece)));
    if (transport.style === 'terrace-lift') {
      const shaft = liftShaftMesh();
      const top = liftTopMesh();
      for (let view = 0; view < 4; view++) {
        out.push(
          {
            key: `track/terrace-lift/liftShaft/view-${view}`,
            frames: [renderMesh(rotateMesh(shaft, view))],
            footprint: ONE_TILE,
          },
          {
            key: `track/terrace-lift/liftTop/view-${view}`,
            frames: [renderMesh(rotateMesh(top, view))],
            footprint: ONE_TILE,
          },
        );
      }
    }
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

const SPRITE_GROUPS: ReadonlyArray<() => Iterable<SpriteDef>> = [
  rockSprites,
  trenchSprites,
  pathSprites,
  waterSprites,
  iterRideSprites,
  transportRideSprites,
  facilitySprites,
  stationSprites,
  parkEntranceSprites,
  pathAdditionSprites,
  litterSprites,
  treeSprites,
  wallSprites,
  shrubSprites,
  decorationSprites,
  flowerBedSprites,
  iterCoasterSprites,
  waterTrackSprites,
  transportSprites,
  peopleSprites,
  animalSprites,
];

export function forEachSpriteGroup(visit: (defs: Iterable<SpriteDef>) => void): void {
  for (const group of SPRITE_GROUPS) visit(group());
}

export function buildSpriteKeys(): Set<string> {
  const keys = new Set<string>();
  for (const group of SPRITE_GROUPS) for (const def of group()) keys.add(def.key);
  return keys;
}

export function buildSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (const group of SPRITE_GROUPS) for (const def of group()) out.push(def);
  return out;
}

/** Generates and writes sprites in small streaming batches to bound peak memory at 2x density. */
export async function renderSprites(outputDir: string): Promise<void> {
  const batchSize = 16;
  let batch: SpriteDef[] = [];
  const flush = async () => {
    if (batch.length === 0) return;
    const current = batch;
    batch = [];
    await Promise.all(current.map((def) => writeSpriteDef(outputDir, def)));
  };
  for (const group of SPRITE_GROUPS) {
    for (const def of group()) {
      // Write long multi-frame strips (e.g. 105-frame Swinging Ship) individually to cap peak RAM.
      if (def.frames.length > 16) {
        await flush();
        await writeSpriteDef(outputDir, def);
        continue;
      }
      batch.push(def);
      if (batch.length >= batchSize) await flush();
    }
    await flush();
  }
}
