import { beam, box, cylinder, loft } from '../../mesh';
import type { Material, Mesh, Triangle, Vec3 } from '../../mesh';
import type { ThemeMaterials } from './world-props';

export type WallPattern =
  | 'trellis'
  | 'balustrade'
  | 'blocks'
  | 'mullions'
  | 'pilings'
  | 'rivets'
  | 'guardrail'
  | 'lanterns'
  | 'ribs'
  | 'snow'
  | 'logs'
  | 'relief'
  | 'pennants'
  | 'coral'
  | 'bulkhead';

const edge = 0.43;

function panel(y0: number, y1: number, z0: number, z1: number, material: Material): Mesh {
  return box([edge - 0.039, y0, z0], [edge + 0.04, y1, z1], material);
}

function uprights(positions: readonly number[], top: number, material: Material): Mesh {
  return positions.flatMap((y) => panel(y - 0.033, y + 0.033, 0, top, material));
}

export function wall(pattern: WallPattern, { primary, accent, frame }: ThemeMaterials): Mesh {
  switch (pattern) {
    case 'trellis': {
      const sticks = [-0.48, -0.31, -0.13, 0.05, 0.23, 0.41];
      return [
        ...uprights([-0.437, 0.437], 1, frame),
        ...panel(-0.47, 0.47, 0.81, 0.91, frame),
        ...sticks.flatMap((start) => {
          const end = Math.min(start + 0.46, 0.47);
          const low = Math.max(0.03, 0.8 - ((end - start) / 0.46) * 0.78);
          return [
            ...beam([edge, start, low], [edge, end, 0.81], 0.032, primary),
            ...beam([edge, -start, low], [edge, -end, 0.81], 0.032, accent),
          ];
        }),
      ];
    }
    case 'balustrade':
      return [
        ...panel(-0.47, 0.47, 0, 0.17, frame),
        ...panel(-0.47, 0.47, 0.79, 0.94, primary),
        ...[-0.39, -0.2, 0, 0.2, 0.39].flatMap((y) => [
          ...cylinder(edge, y, 0.16, 0.48, 0.065, 0.032, 6, primary),
          ...cylinder(edge, y, 0.48, 0.81, 0.032, 0.058, 6, accent),
        ]),
      ];
    case 'blocks':
      return [
        ...panel(-0.47, 0.47, 0, 0.09, frame),
        ...Array.from({ length: 4 }, (_, row) =>
          Array.from({ length: 4 }, (_, col) => {
            const y0 = Math.max(-0.47, -0.59 + col * 0.26 + (row % 2) * 0.1);
            const y1 = Math.min(0.47, -0.342 + col * 0.26 + (row % 2) * 0.1);
            return panel(
              y0,
              y1,
              row * 0.22 + 0.015,
              row * 0.22 + 0.21,
              (col + row) % 3 ? primary : accent,
            );
          }).flat(),
        ).flat(),
        ...panel(-0.47, 0.47, 0.89, 1, frame),
      ];
    case 'mullions':
      return [
        ...panel(-0.46, 0.46, 0.05, 0.89, primary),
        ...uprights([-0.433, -0.2, 0.033, 0.266, 0.433], 1, frame),
        ...panel(-0.47, 0.47, 0.81, 0.96, accent),
        ...panel(-0.47, 0.47, 0.05, 0.22, frame),
        ...panel(-0.47, 0.47, 0.47, 0.51, frame),
      ];
    case 'pilings':
      return [
        ...[-0.39, -0.195, 0, 0.195, 0.39].flatMap((y, i) =>
          cylinder(edge, y, 0, 0.79 + (i % 2) * 0.14, 0.07, 0.065, 6, frame),
        ),
        ...panel(-0.47, 0.47, 0.62, 0.76, accent),
        ...panel(-0.47, 0.47, 0.3, 0.42, primary),
      ];
    case 'rivets':
      return [
        ...panel(-0.47, 0.47, 0.02, 0.88, frame),
        ...uprights([-0.43, -0.15, 0.15, 0.43], 0.99, primary),
        ...[-0.32, 0, 0.32].flatMap((y) =>
          box([0.468, y - 0.02, 0.68], [0.479, y + 0.02, 0.76], accent),
        ),
        ...panel(-0.48, 0.48, 0.84, 0.96, primary),
      ];
    case 'guardrail':
      return [
        ...uprights([-0.43, 0, 0.43], 1, primary),
        ...panel(-0.48, 0.48, 0.68, 0.83, accent),
        ...panel(-0.48, 0.48, 0.41, 0.54, accent),
        ...panel(-0.48, 0.48, 0.21, 0.31, frame),
      ];
    case 'lanterns':
      return [
        ...uprights([-0.43, 0, 0.43], 0.94, primary),
        ...panel(-0.48, 0.48, 0.78, 0.92, frame),
        ...panel(-0.48, 0.48, 0.14, 0.24, frame),
        ...[-0.23, 0.23].flatMap((y) => [
          ...box([0.402, y - 0.11, 0.32], [0.473, y + 0.11, 0.7], frame),
          ...box([0.471, y - 0.075, 0.37], [0.485, y + 0.075, 0.65], accent),
        ]),
      ];
    case 'ribs':
      return [
        ...panel(-0.46, 0.46, 0, 0.79, primary),
        ...uprights([-0.3, 0, 0.3], 0.93, accent),
        ...panel(-0.48, 0.48, 0.86, 0.98, frame),
        ...panel(-0.48, 0.48, 0.03, 0.21, frame),
      ];
    case 'snow':
      return [
        ...panel(-0.44, 0.44, 0, 0.95, primary),
        ...panel(-0.47, 0.47, 0.8, 0.96, accent),
        ...panel(-0.47, 0.47, 0.17, 0.25, frame),
        ...panel(-0.47, 0.47, 0.42, 0.52, frame),
        ...panel(-0.33, 0.4, 0.87, 1.02, accent),
      ];
    case 'logs':
      return [
        ...[-0.43, 0.43].flatMap((y) => cylinder(edge, y, 0, 0.91, 0.065, 0.04, 5, frame)),
        ...beam([edge, -0.48, 0.25], [edge, 0.48, 0.34], 0.086, accent),
        ...beam([edge, -0.48, 0.63], [edge, 0.48, 0.54], 0.093, accent),
      ];
    case 'relief':
      return [
        ...panel(-0.465, 0.465, 0, 0.93, primary),
        ...panel(-0.48, 0.48, 0.88, 0.97, frame),
        ...[-0.28, 0, 0.28].flatMap((y) => [
          ...box([0.463, y - 0.11, 0.31], [0.486, y + 0.11, 0.69], accent),
          ...box([0.485, y - 0.078, 0.45], [0.491, y + 0.078, 0.55], frame),
        ]),
      ];
    case 'pennants':
      return [
        ...uprights([-0.44, 0.44], 1, accent),
        ...panel(-0.485, 0.485, 0.74, 0.82, frame),
        ...panel(-0.485, 0.485, 0.03, 0.24, accent),
        ...[-0.3, -0.1, 0.1, 0.3].flatMap<Triangle>((y, i) => {
          const x = 0.473;
          return [
            {
              v: [
                [x, y - 0.09, 0.764],
                [x, y + 0.09, 0.764],
                [x, y + 0.055, 0.37],
              ],
              material: i % 2 ? accent : primary,
            },
          ];
        }),
      ];
    case 'coral':
      return [
        ...panel(-0.47, 0.47, 0, 0.23, frame),
        ...[-0.41, -0.2, 0, 0.2, 0.41].flatMap((y, i) => [
          ...cylinder(edge - 0.02, y, 0.14, 0.81 + (i % 2) * 0.15, 0.077, 0.035, 5, primary),
          ...cylinder(edge - 0.02, y - 0.028, 0.42, 0.56, 0.091, 0.065, 6, accent),
        ]),
      ];
    case 'bulkhead':
      return [
        ...panel(-0.47, 0.47, 0, 0.97, primary),
        ...[-0.26, 0, 0.26].flatMap((y) => [
          ...box([0.469, y - 0.097, 0.25], [0.486, y + 0.097, 0.68], frame),
          ...box([0.483, y - 0.06, 0.48], [0.493, y + 0.06, 0.55], accent),
        ]),
        ...panel(-0.47, 0.47, 0.84, 1, frame),
      ];
  }
}

export type RoofProfile = readonly (readonly [across: number, elevation: number])[];

export function ribbedRoof(
  profile: RoofProfile,
  { primary, accent, frame }: ThemeMaterials,
  strips: number,
  alternating: boolean,
): Mesh {
  function section(x: number): Vec3[] {
    return profile.map(([y, height]) => [x, y, height]);
  }
  return [
    ...box([-0.465, -0.39, 0], [0.465, 0.39, 0.1], frame),
    ...Array.from({ length: strips }, (_, i) => {
      const left = -0.47 + (i * 0.94) / strips;
      const right = -0.47 + ((i + 1) * 0.94) / strips;
      const cross = section(left + 0.004);
      return [
        ...loft(section(left), section(right), alternating && i % 2 ? accent : primary),
        ...cross.slice(1).flatMap((vertex, index) => beam(cross[index]!, vertex, 0.017, frame)),
      ];
    }).flat(),
  ];
}

export function crownRoof(
  { primary, accent, frame }: ThemeMaterials,
  shape: 'pagoda' | 'dome' | 'ridge' | 'hex',
): Mesh {
  if (shape === 'dome')
    return [
      ...cylinder(0, 0, 0, 0.19, 0.445, 0.445, 12, frame),
      ...cylinder(0, 0, 0.19, 0.51, 0.445, 0.37, 12, primary),
      ...cylinder(0, 0, 0.51, 0.77, 0.37, 0.22, 12, accent),
      ...cylinder(0, 0, 0.77, 0.98, 0.22, 0.035, 12, primary),
    ];
  if (shape === 'hex')
    return [
      ...cylinder(0, 0, 0, 0.13, 0.45, 0.45, 6, frame),
      ...cylinder(0, 0, 0.13, 0.75, 0.45, 0.21, 6, primary),
      ...cylinder(0, 0, 0.75, 1, 0.21, 0.16, 6, accent),
    ];
  const phase = { phase: Math.PI / 4 };
  return [
    ...cylinder(0, 0, 0, 0.22, 0.66, 0.66, 4, frame, phase),
    ...cylinder(0, 0, 0.22, 0.475, 0.66, 0.34, 4, primary, phase),
    ...cylinder(0, 0, 0.475, 0.91, 0.34, 0.027, 4, shape === 'pagoda' ? frame : primary, phase),
    ...cylinder(0, 0, 0.84, 0.98, 0.11, 0.035, 8, accent),
  ];
}
