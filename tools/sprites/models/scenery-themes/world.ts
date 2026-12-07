import { box, mapMesh, material, PHYSICAL_Z } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { ramp } from '../../palette';
import { WORLD_SCENERY } from '../../../../src/sim/map/scenery/themes/world';
import type { SceneryDefinition } from '../../../../src/sim/map/scenery/definitions';
import {
  classicalCopperRoof,
  classicalPillarWall,
  crownRoof,
  quarrySlateRoof,
  ribbedRoof,
  wall,
} from './world-architecture';
import type { RoofProfile, WallPattern } from './world-architecture';
import { landmarks } from './world-landmarks';
import { queueMonitor, smallProps, wayfinder } from './world-props';
import type { ThemeMaterials } from './world-props';
import { EGYPTIAN_MODELS } from './egyptian';
import { SPACE_MODELS } from './space';
import { SPOOKY_MODELS } from './spooky';

import { PIRATE_MODELS } from './pirate';
import { MEDIEVAL_MODELS } from './medieval';
import { PREHISTORIC_MODELS } from './prehistoric';
import { WILD_WEST_MODELS } from './wild-west';
import { PAGODA_MODELS } from './pagoda';
import { JUNGLE_MODELS, jungleFountain } from './jungle';
import { CLASSICAL_MODELS } from './classical';
import { BOTANICAL_MODELS } from './botanical';
import { AVIATION_MODELS } from './aviation';
import { WINTER_MODELS } from './winter';
import { WONDERLAND_MODELS } from './wonderland';
import { OCEAN_MODELS } from './ocean';
import { ATLANTIS_MODELS } from './atlantis';

const flagshipModels: Readonly<Record<string, () => Mesh>> = {
  ...EGYPTIAN_MODELS,
  ...SPACE_MODELS,
  ...SPOOKY_MODELS,
  ...PIRATE_MODELS,
  ...MEDIEVAL_MODELS,
  ...PREHISTORIC_MODELS,
  ...WILD_WEST_MODELS,
  ...PAGODA_MODELS,
  ...JUNGLE_MODELS,
  ...CLASSICAL_MODELS,
  ...BOTANICAL_MODELS,
  ...AVIATION_MODELS,
  ...WINTER_MODELS,
  ...WONDERLAND_MODELS,
  ...OCEAN_MODELS,
  ...ATLANTIS_MODELS,
};

interface ThemeArt {
  palette: readonly [primary: string, accent: string, frame: string];
  wall: WallPattern;
  roof: RoofProfile | 'pagoda' | 'ridge';
  strips?: number;
  alternating?: true;
}

const styles: Readonly<Record<string, ThemeArt>> = {
  'fern-observatory': {
    palette: ['green', 'timber', 'wood'],
    wall: 'trellis',
    roof: [
      [-0.46, 0.13],
      [-0.26, 0.45],
      [0.08, 0.89],
      [0.27, 0.48],
      [0.46, 0.13],
    ],
    strips: 6,
  },
  'sundial-court': {
    palette: ['brick', 'yellow', 'paving'],
    wall: 'balustrade',
    roof: [
      [-0.46, 0.1],
      [-0.37, 0.42],
      [-0.17, 0.81],
      [0.14, 0.81],
      [0.45, 0.14],
    ],
    strips: 5,
  },
  'glasshouse-row': {
    palette: ['glass', 'foam', 'steel'],
    wall: 'mullions',
    roof: [
      [-0.46, 0.18],
      [-0.4, 0.54],
      [-0.26, 0.8],
      [0, 0.92],
      [0.26, 0.8],
      [0.4, 0.54],
      [0.46, 0.18],
    ],
    strips: 4,
    alternating: true,
  },
  'starling-aerodrome': {
    palette: ['white', 'blue', 'steel'],
    wall: 'guardrail',
    roof: [
      [-0.46, 0.13],
      [-0.35, 0.59],
      [-0.13, 0.82],
      [0.13, 0.82],
      [0.35, 0.59],
      [0.46, 0.13],
    ],
    strips: 5,
    alternating: true,
  },
  'winter-weir': {
    palette: ['blue', 'white', 'glass'],
    wall: 'snow',
    roof: [
      [-0.45, 0.1],
      [-0.02, 0.96],
      [0.05, 0.95],
      [0.45, 0.1],
    ],
    strips: 3,
    alternating: true,
  },
  'orchard-fair': {
    palette: ['pink', 'white', 'timber'],
    wall: 'pennants',
    roof: [
      [-0.46, 0.02],
      [-0.46, 0.35],
      [0.02, 0.9],
      [0.46, 0.35],
      [0.46, 0.02],
    ],
    strips: 8,
    alternating: true,
  },
  'tideglass-reef': {
    palette: ['pink', 'foam', 'blue'],
    wall: 'coral',
    roof: [
      [-0.45, 0.33],
      [-0.31, 0.67],
      [-0.22, 0.63],
      [-0.105, 0.89],
      [0, 0.71],
      [0.12, 0.89],
      [0.24, 0.6],
      [0.33, 0.65],
      [0.45, 0.33],
    ],
    strips: 3,
    alternating: true,
  },
};

function materials([primary, accent, frame]: ThemeArt['palette']): ThemeMaterials {
  return {
    primary: material(ramp(primary)),
    accent: material(ramp(accent), { levelBias: 1 }),
    frame: material(ramp(frame), { levelBias: -1 }),
  };
}

const architecturalOverrides: Readonly<Record<string, () => Mesh>> = {
  'sundial-court-wall': classicalPillarWall,
  'sundial-court-roof': classicalCopperRoof,
  'amber-quarry-roof': quarrySlateRoof,
};

function roofSoffitMaterial(theme: string): Material {
  switch (theme) {
    case 'glasshouse-row':
      return material(ramp('green'), { levelBias: -2, finish: 'metal' });
    case 'copper-garden':
      return material(ramp('animal-slate'), { levelBias: -1, finish: 'masonry' });
    case 'moss-lanterns':
    case 'winter-weir':
    case 'fern-observatory':
      return material(ramp('wood'), { levelBias: -1, finish: 'wood' });
    case 'saltwind-harbor':
    case 'orchard-fair':
      return material(ramp('timber'), { levelBias: -1, finish: 'wood' });
    case 'cinderworks':
    case 'moonseed-station':
      return material(ramp('steel'), { levelBias: -1, finish: 'metal' });
    case 'starling-aerodrome':
      return material(ramp('steel'), { levelBias: 0, finish: 'metal' });
    case 'juniper-ridge':
      return material(ramp('stone'), { levelBias: -1, finish: 'masonry' });
    case 'atlantis':
      return material(ramp('animal-ivory'), { levelBias: 0, finish: 'masonry' });
    case 'tideglass-reef':
      return material(ramp('blue'), { levelBias: -1, finish: 'masonry' });
    default:
      return material(ramp('paving'), { levelBias: 0, finish: 'masonry' });
  }
}

function fitHeight(mesh: Mesh, height: number): Mesh {
  const top = Math.max(...mesh.flatMap((triangle) => triangle.v.map((point) => point[2])));
  const scale = (height - 0.2) / (top * PHYSICAL_Z);
  return mapMesh(mesh, ([x, y, z]) => [x, y, z * scale]);
}

/**
 * Fits a stackable architectural wall so its height matches exact `height` Z-levels
 * (`z = 0 .. (height - 0.002) / PHYSICAL_Z`), its length spans the full tile edge
 * (`y = -0.50 .. +0.50`), and its outer face sits flush at `x = 0.498` so stacked stories,
 * adjacent tiles, and 90° corners lock together with zero gaps and zero Z-fighting.
 */
function fitFlushWall(mesh: Mesh, height: number): Mesh {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const tri of mesh) {
    for (const [x, y, z] of tri.v) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  const zSpan = Math.max(1e-4, maxZ - minZ);
  const targetTop = (height - 0.002) / PHYSICAL_Z;
  const zScale = targetTop / zSpan;

  const ySpan = maxY - minY;
  const stretchY = ySpan >= 0.8 && ySpan < 0.996;
  const yCenter = (minY + maxY) * 0.5;
  const yScale = stretchY ? 0.998 / ySpan : 1;

  // Align outer face flush to x = 0.498 (within [-0.5, 0.5]) so perpendicular corners interlock
  const shiftX = maxX < 0.495 && minX + (0.498 - maxX) >= -0.5 ? 0.498 - maxX : 0;

  return mapMesh(mesh, ([x, y, z]) => [
    Math.max(-0.5, Math.min(0.5, x + shiftX)),
    Math.max(-0.5, Math.min(0.5, stretchY ? (y - yCenter) * yScale : y)),
    Math.max(0, (z - minZ) * zScale),
  ]);
}

/**
 * Fits a roof piece so its eaves/soffit seat dead-flush at `z = 0` (`base === wall.elClear`),
 * its footprint expands cleanly to `[-0.498 .. +0.498]` covering the outer wall cornices on all
 * 4 sides, and open/vaulted roofs gain a crisp matching cornice deck at `z = 0` so zero daylight
 * leaks underneath.
 */
function fitFlushRoof(mesh: Mesh, height: number, theme: string, sprite: string): Mesh {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const tri of mesh) {
    for (const [x, y, z] of tri.v) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  const zSpan = Math.max(1e-4, maxZ - minZ);
  const targetTop = (height - 0.004) / PHYSICAL_Z;
  const zScale = targetTop / zSpan;

  const xSpan = maxX - minX;
  const ySpan = maxY - minY;
  const xCenter = (minX + maxX) * 0.5;
  const yCenter = (minY + maxY) * 0.5;
  const stretchX = xSpan >= 0.72 && xSpan <= 1.04;
  const stretchY = ySpan >= 0.72 && ySpan <= 1.04;
  const xScale = stretchX ? 0.996 / xSpan : 1;
  const yScale = stretchY ? 0.996 / ySpan : 1;

  const seated = mapMesh(mesh, ([x, y, z]) => [
    Math.max(-0.5, Math.min(0.5, stretchX ? (x - xCenter) * xScale : x)),
    Math.max(-0.5, Math.min(0.5, stretchY ? (y - yCenter) * yScale : y)),
    Math.max(0, (z - minZ) * zScale),
  ]);

  // Add a flush architectural cornice/soffit deck at z = 0 for roofs without an authored base plate
  // (excluding checkerberry plinth which is already a solid floor slab).
  const hasAuthoredBase =
    sprite === 'sundial-court-roof' ||
    sprite === 'amber-quarry-roof' ||
    sprite === 'orchard-fair-plinth';
  if (hasAuthoredBase) return seated;

  const soffitTop = Math.min(0.038, targetTop * 0.14);
  if (sprite === 'glasshouse-row-roof') {
    const iron = roofSoffitMaterial(theme);
    const glazed = material(ramp('signal'), { levelBias: -1, finish: 'glass' });
    const rim = 0.088;
    const deck = [
      ...box([-0.498, -0.498, 0], [0.498, -0.498 + rim, soffitTop], iron),
      ...box([-0.498, 0.498 - rim, 0], [0.498, 0.498, soffitTop], iron),
      ...box([-0.498, -0.498, 0], [-0.498 + rim, 0.498, soffitTop], iron),
      ...box([0.498 - rim, -0.498, 0], [0.498, 0.498, soffitTop], iron),
      ...box([-0.42, -0.42, 0], [0.42, 0.42, soffitTop * 0.65], glazed),
    ];
    return [...deck, ...seated];
  }
  const deck = box([-0.498, -0.498, 0], [0.498, 0.498, soffitTop], roofSoffitMaterial(theme));
  return [...deck, ...seated];
}

export function worldSceneryAnimation(item: SceneryDefinition): readonly Mesh[] | undefined {
  if (item.sprite === 'fern-observatory-fountain')
    return Array.from({ length: 8 }, (_, phase) => fitHeight(jungleFountain(phase), item.height));
  if (item.sprite === 'moonseed-station-monitor') {
    const colors = materials(['steel', 'purple', 'white']);
    return Array.from({ length: 4 }, (_, phase) =>
      fitHeight(queueMonitor(colors, phase), item.height),
    );
  }
  return undefined;
}

function model(item: SceneryDefinition): Mesh {
  const override = architecturalOverrides[item.sprite];
  if (override) {
    if (item.edgeWall) return fitFlushWall(override(), item.height);
    if (item.roof) return fitFlushRoof(override(), item.height, item.theme ?? '', item.sprite);
    return fitHeight(override(), item.height);
  }
  const flagship = flagshipModels[item.sprite];
  if (flagship) {
    if (item.edgeWall) return fitFlushWall(flagship(), item.height);
    if (item.roof) return fitFlushRoof(flagship(), item.height, item.theme ?? '', item.sprite);
    return fitHeight(flagship(), item.height);
  }
  if (item.animated) return worldSceneryAnimation(item)![0]!;

  const theme = item.theme!;
  const style = styles[theme];
  const colors = materials(style.palette);

  let mesh: Mesh;
  if (item.edgeWall) return fitFlushWall(wall(style.wall, colors), item.height);
  if (item.roof) {
    mesh =
      typeof style.roof === 'string'
        ? crownRoof(colors, style.roof)
        : ribbedRoof(style.roof, colors, style.strips ?? 4, style.alternating ?? false);
    return fitFlushRoof(mesh, item.height, theme, item.sprite);
  }
  if (item.footprint) mesh = landmarks[theme](colors);
  else if (item.sign) mesh = wayfinder(colors);
  else mesh = smallProps[theme](colors);

  return fitHeight(mesh, item.height);
}

export const WORLD_MODELS: Readonly<Record<string, () => Mesh>> = Object.fromEntries(
  WORLD_SCENERY.map((item) => [item.sprite, () => model(item)]),
);
