import { box, beam, loft, material, orientedBox, polygon, quad, rotateY, rotateZ } from '../mesh';
import type { Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { CAR_PITCH_DEGREES } from '../../../src/render/coaster-art';
import { carRiderMesh } from './coaster/cars';
import { offsetPoint, pieceFrames, toLevels } from './coaster/frames';

const WATER = material(ramp('blue'));
const FOAM = material(ramp('foam'));
const BLUE = material(ramp('blue'));
const STONE = material(ramp('stone'));
const WOOD = material(ramp('wood'));
const TIMBER = material(ramp('timber'));
const RED = material(ramp('red'));
const SKIN = material(ramp('skin'));

export const WATER_RIDE_FAMILIES = ['log-flume', 'river-rapids'] as const;
export const WATER_CAR_PITCHES = [
  'down90',
  'down60',
  'down25',
  'flat',
  'up25',
  'up60',
  'up90',
] as const;

export function waterTrackMesh(
  piece: TrackPieceDef,
  splash = false,
  powered = false,
  brake: '' | '+brake' | '+block' = '',
): Mesh {
  const mesh: Mesh = [];
  const frames = pieceFrames(piece);
  for (let i = 0; i + 1 < frames.length; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    const surface = (frame: (typeof frames)[number], side: number) =>
      offsetPoint(frame, side * 0.15, 0.06);
    mesh.push(...quad([surface(a, -1), surface(a, 1), surface(b, 1), surface(b, -1)], WATER));
    for (const side of [-1, 1]) {
      const bottomA = offsetPoint(a, side * 0.18, 0.03);
      const bottomB = offsetPoint(b, side * 0.18, 0.03);
      const wallA = offsetPoint(a, side * 0.18, 0.18);
      const wallB = offsetPoint(b, side * 0.18, 0.18);
      mesh.push(...quad([bottomA, bottomB, wallB, wallA], STONE));
      mesh.push(...beam(wallA, wallB, 0.025, WOOD, 0.025));
    }
    if (powered) {
      const left = surface(a, -0.45);
      const right = surface(b, 0.45);
      mesh.push(...beam(left, right, 0.018, FOAM, 0.02));
    }
  }
  if (splash) {
    const exit = frames[frames.length - 1];
    for (let i = 0; i < 5; i++) {
      const side = (i - 2) * 0.055;
      const at = offsetPoint(exit, side, 0.12 + (i % 2) * 0.05);
      mesh.push(
        ...box(
          [at[0] - 0.025, at[1] - 0.025, at[2]],
          [at[0] + 0.025, at[1] + 0.025, at[2] + 0.08],
          FOAM,
        ),
      );
    }
  }
  if (brake) {
    const middle = frames[Math.floor(frames.length / 2)]!;
    mesh.push(
      ...beam(
        offsetPoint(middle, -0.15, 0.23),
        offsetPoint(middle, 0.15, 0.23),
        0.045,
        brake === '+block' ? BLUE : RED,
        0.045,
      ),
    );
  }
  return toLevels(mesh);
}

function logBoat(passengers: number, pitch: number): Mesh {
  const section = (x: number, w: number, top: number): Vec3[] => [
    [x, -w * 0.63, 0.038],
    [x, -w, 0.085],
    [x, -w * 0.91, top],
    [x, -w * 0.66, top],
    [x, -w * 0.56, 0.063],
    [x, w * 0.56, 0.063],
    [x, w * 0.66, top],
    [x, w * 0.91, top],
    [x, w, 0.085],
    [x, w * 0.63, 0.038],
    [x, -w * 0.63, 0.038],
  ];
  const stern = section(-0.2, 0.056, 0.13);
  const mid = section(-0.12, 0.105, 0.126);
  const bow = section(0.125, 0.102, 0.13);
  const tip = section(0.208, 0.032, 0.146);
  const mesh = [
    ...loft(stern, mid, TIMBER),
    ...loft(mid, bow, TIMBER),
    ...loft(bow, tip, TIMBER),
    ...polygon(stern.slice(0, -1).reverse(), WOOD),
    ...polygon(tip.slice(0, -1), WOOD),
  ];
  for (const [from, to] of [
    [stern, mid],
    [mid, bow],
    [bow, tip],
  ])
    for (const edge of [2, 7]) mesh.push(...beam(from[edge], to[edge], 0.016, WOOD));

  for (let seat = 0; seat < 4; seat++) {
    const x = -0.128 + seat * 0.078;
    mesh.push(...box([x - 0.02, -0.067, 0.068], [x + 0.02, 0.067, 0.089], WOOD));
    if (seat < passengers) mesh.push(...carRiderMesh(x, 0, 0.086, seat, pitch <= -2));
  }
  for (const x of [-0.154, 0.155])
    mesh.push(...beam([x, -0.077, 0.132], [x, 0.077, 0.132], 0.019, STONE));
  return mesh;
}

export function waterCarMesh(family: string, heading: number, pitch: number, passengers = 0): Mesh {
  const angle = (heading * Math.PI) / 4;
  if (family === 'log-flume') {
    const mesh = rotateY(
      logBoat(passengers, pitch),
      (-CAR_PITCH_DEGREES[pitch + 3] * Math.PI) / 180,
      0,
      0.06,
    );
    return toLevels(rotateZ(mesh, angle));
  }
  const mesh: Mesh = [
    ...orientedBox(0, 0, 0.1, 0.19, 0.19, 0.045, angle, STONE),
    ...orientedBox(0, 0, 0.15, 0.16, 0.16, 0.035, angle, FOAM),
  ];
  for (let i = 0; i < Math.min(7, passengers); i++) {
    const a = angle + i * ((Math.PI * 2) / 7);
    const x = Math.cos(a) * 0.085;
    const y = Math.sin(a) * 0.085;
    mesh.push(...box([x - 0.015, y - 0.015, 0.19], [x + 0.015, y + 0.015, 0.27], SKIN));
  }
  const shift = ([x, y, z]: Vec3): Vec3 => [
    x,
    y,
    z + (x * Math.cos(angle) + y * Math.sin(angle)) * pitch * 0.08,
  ];
  return mesh.map((triangle) => {
    const [a, b, c] = triangle.v.map(shift);
    return { material: triangle.material, v: [a!, b!, c!] };
  });
}
