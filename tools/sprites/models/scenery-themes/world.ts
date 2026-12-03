import { mapMesh, material, PHYSICAL_Z } from '../../mesh';
import type { Mesh } from '../../mesh';
import { ramp } from '../../palette';
import { WORLD_SCENERY } from '../../../../src/sim/map/scenery/themes/world';
import type { SceneryDefinition } from '../../../../src/sim/map/scenery/definitions';
import { crownRoof, ribbedRoof, wall } from './world-architecture';
import type { RoofProfile, WallPattern } from './world-architecture';
import { landmarks } from './world-landmarks';
import { fernspring, queueMonitor, smallProps, wayfinder } from './world-props';
import type { ThemeMaterials } from './world-props';

interface ThemeArt {
  palette: readonly [primary: string, accent: string, frame: string];
  wall: WallPattern;
  roof: RoofProfile | 'pagoda' | 'dome' | 'ridge' | 'hex';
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
  'amber-quarry': {
    palette: ['orange', 'yellow', 'stone'],
    wall: 'blocks',
    roof: [
      [-0.44, 0.11],
      [0.38, 0.88],
      [0.44, 0.83],
    ],
    strips: 7,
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
  'saltwind-harbor': {
    palette: ['red', 'white', 'timber'],
    wall: 'pilings',
    roof: [
      [-0.45, 0.12],
      [-0.34, 0.22],
      [0.07, 0.81],
      [0.41, 0.29],
      [0.46, 0.13],
    ],
    strips: 7,
  },
  cinderworks: {
    palette: ['steel', 'orange', 'asphalt'],
    wall: 'rivets',
    roof: [
      [-0.46, 0.11],
      [-0.17, 0.79],
      [-0.17, 0.22],
      [0.12, 0.83],
      [0.12, 0.28],
      [0.44, 0.9],
      [0.44, 0.1],
    ],
    strips: 3,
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
  'moss-lanterns': {
    palette: ['purple', 'yellow', 'green'],
    wall: 'lanterns',
    roof: 'pagoda',
  },
  'copper-garden': {
    palette: ['orange', 'green', 'wood'],
    wall: 'ribs',
    roof: 'dome',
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
  'juniper-ridge': {
    palette: ['grass', 'timber', 'wood'],
    wall: 'logs',
    roof: 'ridge',
  },
  'dune-archive': {
    palette: ['paving', 'blue', 'timber'],
    wall: 'relief',
    roof: [
      [-0.44, 0.14],
      [-0.33, 0.14],
      [-0.33, 0.39],
      [-0.22, 0.39],
      [-0.22, 0.67],
      [-0.11, 0.67],
      [-0.11, 0.92],
      [0.11, 0.92],
      [0.11, 0.67],
      [0.24, 0.67],
      [0.24, 0.39],
      [0.37, 0.39],
      [0.37, 0.14],
      [0.44, 0.14],
    ],
    strips: 2,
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
  'moonseed-station': {
    palette: ['steel', 'purple', 'white'],
    wall: 'bulkhead',
    roof: 'hex',
  },
};

function materials([primary, accent, frame]: ThemeArt['palette']): ThemeMaterials {
  return {
    primary: material(ramp(primary)),
    accent: material(ramp(accent), { levelBias: 1 }),
    frame: material(ramp(frame), { levelBias: -1 }),
  };
}

function fitHeight(mesh: Mesh, height: number): Mesh {
  const top = Math.max(...mesh.flatMap((triangle) => triangle.v.map((point) => point[2])));
  const scale = (height - 0.2) / (top * PHYSICAL_Z);
  return mapMesh(mesh, ([x, y, z]) => [x, y, z * scale]);
}

export function worldSceneryAnimation(item: SceneryDefinition): readonly Mesh[] | undefined {
  if (item.sprite === 'fern-observatory-fountain') {
    const colors = {
      ...materials(styles[item.theme!].palette),
      accent: material(ramp('foam'), { levelBias: 1 }),
    };
    return Array.from({ length: 8 }, (_, phase) =>
      fitHeight(fernspring(colors, phase), item.height),
    );
  }
  if (item.sprite === 'moonseed-station-monitor') {
    const colors = materials(styles[item.theme!].palette);
    return Array.from({ length: 4 }, (_, phase) =>
      fitHeight(queueMonitor(colors, phase), item.height),
    );
  }
  return undefined;
}

function model(item: SceneryDefinition): Mesh {
  const theme = item.theme!;
  const style = styles[theme];
  const colors = materials(style.palette);

  let mesh: Mesh;
  if (item.edgeWall) mesh = wall(style.wall, colors);
  else if (item.roof)
    mesh =
      typeof style.roof === 'string'
        ? crownRoof(colors, style.roof)
        : ribbedRoof(style.roof, colors, style.strips ?? 4, style.alternating ?? false);
  else if (item.footprint) mesh = landmarks[theme](colors);
  else if (item.sign) mesh = wayfinder(colors);
  else if (item.animated) return worldSceneryAnimation(item)![0]!;
  else mesh = smallProps[theme](colors);

  return fitHeight(mesh, item.height);
}

export const WORLD_MODELS: Readonly<Record<string, () => Mesh>> = Object.fromEntries(
  WORLD_SCENERY.map((item) => [item.sprite, () => model(item)]),
);
