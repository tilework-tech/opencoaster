import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { PieceId, PIECES } from '../../../src/sim/track/catalog';
import { RIDE_CATALOG } from '../../../src/sim/rides/ride-types';
import { LIFT_RISE_LEVELS } from '../../../src/sim/track/pieces/water-transport';
import { DISTRICT_RIDES } from '../../../src/render/ride-modules/district-tracks';
import { beam, box, cylinder, mapMesh, material } from '../mesh';
import type { Material, Mesh } from '../mesh';
import { ramp } from '../palette';
import { offsetPoint, orientVehicle, pieceFrames, toLevels } from './coaster';
import type { TransportStyle } from './transport-track';

type Style = (typeof DISTRICT_RIDES)[number]['style'];

const paint = (name: string) => material(ramp(name));
const steel = paint('steel');
const white = paint('white');
const glass = paint('glass');
const timber = paint('wood');
const rubber = paint('gloom');
const grass = paint('green');
const water = paint('blue');
const amber = paint('yellow');

function dockTrack(): Mesh {
  return toLevels([
    ...box([-0.46, -0.36, -0.05], [0.48, 0.36, 0.02], timber),
    ...box([-0.46, -0.39, 0.02], [0.48, -0.33, 0.17], white),
    ...box([-0.46, 0.33, 0.02], [0.48, 0.39, 0.17], white),
    ...cylinder(0.39, 0.27, 0, 0.16, 0.035, 0.035, 8, steel),
  ]);
}

function liftTrack(accent: Material): Mesh {
  const height = LIFT_RISE_LEVELS / 4;
  return toLevels([
    ...box([-0.35, -0.34, -0.05], [0.35, 0.34, 0.03], steel),
    ...box([-0.23, -0.27, 0], [-0.16, -0.2, height], steel),
    ...box([0.16, -0.27, 0], [0.23, -0.2, height], steel),
    ...box([-0.29, -0.32, height], [0.29, 0.32, height + 0.12], accent),
    ...box([-0.35, -0.35, height - 0.035], [0.35, 0.35, height], steel),
  ]);
}

function routeTrack(style: Style, piece: TrackPieceDef, accent: Material): Mesh {
  if (style === 'dock') return dockTrack();
  if (style === 'lift') return liftTrack(accent);
  const mesh: Mesh = [];
  const frames = pieceFrames(piece);
  const wide = style === 'channel' || style === 'golf' || style === 'truck';
  const railHeight =
    style === 'hanging' ? 0.41 : style === 'cycle' || style === 'helicopter' ? 0.1 : 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    const bed =
      style === 'channel' ? water : style === 'golf' ? grass : style === 'truck' ? timber : steel;
    mesh.push(
      ...beam(
        offsetPoint(a, 0, railHeight - 0.035),
        offsetPoint(b, 0, railHeight - 0.035),
        wide ? 0.49 : 0.22,
        bed,
        0.05,
      ),
    );
    if (style !== 'golf') {
      for (const sign of [-1, 1]) {
        const edge = sign * (wide ? 0.24 : 0.097);
        mesh.push(
          ...beam(
            offsetPoint(a, edge, railHeight + 0.015),
            offsetPoint(b, edge, railHeight + 0.015),
            0.035,
            accent,
            0.035,
          ),
        );
      }
    }
    if (style === 'hanging' && i % 4 === 1) {
      const [x, y, z] = a.position;
      mesh.push(...beam([x, y + 0.22, z], [x, y + 0.22, z + railHeight], 0.035, steel));
      mesh.push(...beam([x, y + 0.22, z + railHeight], [x, y, z + railHeight], 0.035, steel));
    }
  }
  if (piece.id === PieceId.puttingGreen) {
    mesh.push(...box([-0.45, -0.24, -0.005], [0.45, 0.24, 0.025], grass));
    mesh.push(...cylinder(0.24, 0.14, 0.025, 0.032, 0.035, 0.035, 8, rubber));
    mesh.push(...beam([0.24, 0.14, 0.025], [0.24, 0.14, 0.31], 0.012, white));
    mesh.push(...box([0.24, 0.137, 0.23], [0.35, 0.148, 0.31], amber));
  }
  return toLevels(mesh);
}

function boat(style: Style, accent: Material, variant: number): Mesh {
  const hullPaint =
    style === 'dock' ? paint(['wood', 'blue', 'green', 'red', 'white', 'purple'][variant]) : accent;
  const round = style === 'channel' && accent === grass;
  const scale: [number, number] = round
    ? [1, 0.84]
    : style !== 'dock'
      ? [1.65, 0.86]
      : ([
          [1.34, 0.69],
          [1.15, 0.85],
          [1.68, 0.52],
          [1.62, 0.39],
          [1.45, 0.72],
          [1.7, 0.75],
        ][variant] as [number, number]);
  const body = mapMesh(cylinder(0, 0, -0.07, 0.025, 0.09, 0.155, 10, hullPaint), ([x, y, z]) => [
    x * scale[0],
    y * scale[1],
    z,
  ]);
  body.push(...box([-0.06, -0.055, 0.026], [-0.02, 0.055, 0.06], timber));
  if (style === 'dock' && variant === 4) {
    body.push(...beam([0.02, 0, 0.025], [0.02, 0, 0.38], 0.015, steel));
    body.push(...box([-0.1, -0.01, 0.16], [0.03, 0.01, 0.34], white));
  }
  if (style === 'dock' && (variant === 1 || variant === 5))
    body.push(...box([0.015, -0.06, 0.025], [0.12, 0.06, 0.095], glass));
  if (style === 'dock' && (variant === 0 || variant === 2 || variant === 3))
    body.push(...beam([-0.05, -0.16, 0.055], [0.08, 0.16, 0.085], 0.014, timber));
  return body;
}

/** Two-seat inflatable hull with rounded tubes, a splash rail and a bow grab line. */
function dinghy(accent: Material): Mesh {
  const ring = (z0: number, z1: number, rad0: number, rad1: number, mat: Material) =>
    mapMesh(cylinder(0, 0, z0, z1, rad0, rad1, 14, mat, { capTop: false }), ([x, y, z]) => [
      x * 1.65,
      y * 0.86 * (x > 0 ? 1 - x * 1.2 : 1),
      z,
    ]);
  return [
    ...ring(-0.041, 0.004, 0.096, 0.15, rubber),
    ...ring(0.004, 0.031, 0.15, 0.159, accent),
    ...ring(0.031, 0.068, 0.159, 0.137, accent),
    ...ring(0.068, 0.072, 0.137, 0.117, white),
    ...ring(0.072, 0.023, 0.117, 0.102, accent),
    ...box([-0.16, -0.075, 0.008], [0.147, 0.075, 0.026], rubber),
    ...box([-0.091, -0.073, 0.028], [-0.04, 0.073, 0.047], steel),
    ...box([0.025, -0.07, 0.028], [0.069, 0.07, 0.047], steel),
    ...beam([0.171, -0.059, 0.079], [0.226, 0, 0.085], 0.014, white),
    ...beam([0.226, 0, 0.085], [0.171, 0.059, 0.079], 0.014, white),
  ];
}

function vehicle(style: Style, accent: Material, variant: number): Mesh {
  if (style === 'dock' || style === 'channel') return boat(style, accent, variant);
  if (style === 'submarine') {
    return [
      ...mapMesh(cylinder(0, 0, -0.08, 0.1, 0.105, 0.15, 12, accent), ([x, y, z]) => [
        x * 1.75,
        y,
        z,
      ]),
      ...box([-0.14, -0.137, 0.016], [0.12, 0.137, 0.063], glass),
      ...cylinder(-0.06, 0, 0.09, 0.23, 0.035, 0.015, 7, steel),
    ];
  }
  if (style === 'lift' || style === 'hanging') {
    const z = style === 'hanging' ? 0.04 : 0;
    return [
      ...box([-0.17, -0.14, z], [0.17, 0.14, z + 0.04], steel),
      ...box([-0.15, -0.13, z + 0.04], [0.15, 0.13, z + 0.21], glass),
      ...box([-0.17, -0.14, z + 0.21], [0.17, 0.14, z + 0.25], accent),
      ...box([-0.024, -0.033, z + 0.25], [0.024, 0.033, style === 'hanging' ? 0.43 : 0.32], steel),
    ];
  }
  if (style === 'helicopter') {
    return [
      ...box([-0.13, -0.08, 0.08], [0.14, 0.08, 0.22], accent),
      ...box([0.04, -0.084, 0.16], [0.14, 0.084, 0.22], glass),
      ...beam([-0.12, 0, 0.16], [-0.28, 0, 0.24], 0.035, rubber),
      ...beam([0, 0, 0.22], [0, 0, 0.31], 0.029, steel),
      ...beam([-0.27, 0.025, 0.31], [0.27, -0.025, 0.31], 0.035, rubber),
      ...beam([-0.15, 0.08, 0.035], [0.16, 0.08, 0.035], 0.025, steel),
      ...beam([-0.15, -0.08, 0.035], [0.16, -0.08, 0.035], 0.025, steel),
    ];
  }
  if (style === 'golf') {
    return [
      ...box([-0.065, -0.036, 0.01], [0.048, 0.031, 0.083], rubber),
      ...box([-0.05, -0.052, 0.079], [0.055, 0.052, 0.173], accent),
      ...cylinder(0.008, 0, 0.173, 0.225, 0.037, 0.034, 7, paint('skin')),
      ...beam([0.024, -0.056, 0.13], [0.098, -0.093, 0.024], 0.015, steel),
    ];
  }
  const truck = style === 'truck';
  const ghost = style === 'ghost';
  const cycle = style === 'cycle';
  const mesh = [
    ...box([-0.19, -0.095, 0.013], [0.18, 0.095, cycle ? 0.055 : 0.101], accent),
    ...box(
      [-0.12, -0.065, 0.062],
      [0.02, 0.065, ghost || truck ? 0.24 : 0.145],
      truck ? glass : accent,
    ),
    ...box([0.096, -0.07, 0.07], [0.16, 0.07, 0.112], ghost ? amber : glass),
  ];
  for (const x of [-0.13, 0.12]) {
    for (const y of [-0.093, 0.093])
      mesh.push(
        ...box([x - 0.04, y - 0.026, -0.022], [x + 0.04, y + 0.026, truck ? 0.085 : 0.055], rubber),
      );
  }
  if (ghost) mesh.push(...box([-0.18, -0.096, 0.24], [0.07, 0.096, 0.28], rubber));
  if (cycle) mesh.push(...beam([0.11, 0, 0.045], [0.1, 0, 0.19], 0.02, steel));
  return mesh;
}

export const DISTRICT_STYLES: readonly TransportStyle[] = DISTRICT_RIDES.map(
  ({ ride, family, style, paint: color }) => {
    const accent = color === 'green' ? grass : paint(color);
    return {
      style: family,
      pieces: PIECES.filter((piece) =>
        RIDE_CATALOG[ride].trackRules?.allowedPieces?.includes(piece.id),
      ),
      variants: style === 'dock' ? 6 : undefined,
      track: (piece) => routeTrack(style, piece, accent),
      car: (heading, pitch, variant = 0) =>
        orientVehicle(
          family === 'spiral-creek-dinghies' ? dinghy(accent) : vehicle(style, accent, variant),
          heading,
          style === 'lift' ? 'flat' : pitch,
        ),
    };
  },
);
