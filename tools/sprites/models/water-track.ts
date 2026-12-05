import { beam, box, cylinder, loft, material, polygon, quad, rotateY, rotateZ } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { CAR_PITCH_DEGREES } from '../../../src/render/coaster-art';
import { carRiderMesh } from './coaster/cars';
import { offsetPoint, pieceFrames, toLevels } from './coaster/frames';
import { seatedPassenger } from './transport-track';

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const WATER_RAMP = ramp('blue');
const FOAM_RAMP = ramp('foam');
const WATER = material(WATER_RAMP, {
  finish: 'glass',
  shader: ([x, y, z], level) => {
    const ripple = Math.sin(x * 34 + y * 18) + Math.cos(x * 16 - y * 36 + z * 12);
    if (ripple > 1.32) return FOAM_RAMP[Math.min(4, level + 1)]!;
    if (ripple > 0.7) return WATER_RAMP[Math.min(4, level + 1)]!;
    return WATER_RAMP[Math.max(0, Math.min(4, level))]!;
  },
});
const FOAM = mat('foam', { finish: 'paint' });
const WHITE = mat('white', { finish: 'paint' });
const BLUE = mat('blue', { finish: 'paint' });
const STONE = mat('stone', { finish: 'masonry' });
const BOULDER = mat('asphalt', { finish: 'masonry' });
const WOOD_RAMP = ramp('wood');
const TIMBER_RAMP = ramp('timber');
const BARK = material(WOOD_RAMP, {
  finish: 'wood',
  shader: ([x, y, z], level) => {
    const ridge = Math.abs(Math.floor(x * 52 + y * 28 + z * 40)) % 5;
    if (ridge === 0) return WOOD_RAMP[Math.max(0, level - 1)]!;
    if (ridge === 2) return TIMBER_RAMP[Math.min(4, level)]!;
    return WOOD_RAMP[Math.max(0, Math.min(4, level))]!;
  },
});
const WOOD = mat('wood', { finish: 'wood' });
const TIMBER = mat('timber', { finish: 'wood' });
const STEEL = mat('steel', { finish: 'metal' });
const RUBBER = mat('gloom', { finish: 'masonry' });
const RED = mat('red', { finish: 'paint' });
const ORANGE = mat('orange', { finish: 'paint' });
const YELLOW = mat('yellow', { finish: 'paint' });
const GREEN = mat('green', { finish: 'paint' });
const SKIN = mat('skin', { finish: 'paint' });
const SKIN_WARM = mat('animal-chestnut', { finish: 'paint' });
const HAIR_DARK = mat('gloom', { finish: 'paint' });
const HAIR_BROWN = mat('wood', { finish: 'paint' });
const SIGNAL = mat('signal', { fixedLevel: 4 });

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

/**
 * Rich timber-and-steel water flume / rapids trough with masonry exterior walls, timber guide
 * rails, churning white-water foam streaks, trestle bents, planked catwalk handrails along lift
 * sections, curling splashdown plumes, and hydraulic brake gantries.
 */
export function waterTrackMesh(
  piece: TrackPieceDef,
  splash = false,
  powered = false,
  brake: '' | '+brake' | '+block' = '',
): Mesh {
  const mesh: Mesh = [];
  const frames = pieceFrames(piece);

  for (let i = 0; i + 1 < frames.length; i++) {
    const a = frames[i]!;
    const b = frames[i + 1]!;
    const surface = (frame: (typeof frames)[number], side: number) =>
      offsetPoint(frame, side * 0.165, 0.088);

    // Churning water channel surface
    mesh.push(...quad([surface(a, -1), surface(a, 1), surface(b, 1), surface(b, -1)], WATER));

    // Churning white-water foam current ribbons along the edges & center
    for (const side of [-0.72, 0.72]) {
      if ((i + (side > 0 ? 1 : 0)) % 2 === 0) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.16, 0.094),
            offsetPoint(b, side * 0.16, 0.094),
            0.022,
            FOAM,
            0.008,
          ),
        );
      }
    }

    // Structural underside keel & trough floor
    mesh.push(
      ...beam(offsetPoint(a, 0, 0.02), offsetPoint(b, 0, 0.02), 0.24, WOOD, 0.04),
      ...beam(offsetPoint(a, 0, -0.008), offsetPoint(b, 0, -0.008), 0.1, STEEL, 0.03),
    );

    // Beveled masonry/timber flume walls (low enough that log boats & circular rafts ride proudly visible!)
    for (const side of [-1, 1]) {
      const inBotA = offsetPoint(a, side * 0.158, 0.04);
      const inBotB = offsetPoint(b, side * 0.158, 0.04);
      const inTopA = offsetPoint(a, side * 0.18, 0.145);
      const inTopB = offsetPoint(b, side * 0.18, 0.145);
      const outBotA = offsetPoint(a, side * 0.195, 0.025);
      const outBotB = offsetPoint(b, side * 0.195, 0.025);
      const outTopA = offsetPoint(a, side * 0.212, 0.145);
      const outTopB = offsetPoint(b, side * 0.212, 0.145);

      // Inner timber plank chute lining & exterior rugged stone masonry wall
      mesh.push(
        ...quad([inBotA, inBotB, inTopB, inTopA], TIMBER),
        ...quad([outBotA, outBotB, outTopB, outTopA], i % 3 === 0 ? BOULDER : STONE),
        // Thick weathered timber guide rail coping on top of wall
        ...beam(
          offsetPoint(a, side * 0.196, 0.152),
          offsetPoint(b, side * 0.196, 0.152),
          0.038,
          WOOD,
          0.022,
        ),
        // Exterior longitudinal steel stiffener strap
        ...beam(
          offsetPoint(a, side * 0.214, 0.088),
          offsetPoint(b, side * 0.214, 0.088),
          0.014,
          STEEL,
          0.016,
        ),
      );
    }

    // Sturdy timber-and-steel trestle bent ribs wrapping under the trough at interior stations
    if (i > 0 && i % 2 === 1) {
      mesh.push(
        ...beam(offsetPoint(a, -0.22, 0.018), offsetPoint(a, 0.22, 0.018), 0.028, WOOD, 0.028),
      );
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.218, 0.02),
            offsetPoint(a, side * 0.218, 0.148),
            0.02,
            STEEL,
            0.02,
          ),
        );
      }
    }

    // Powered water lift: central conveyor belt cleats + planked catwalk & steel handrails along right side
    if (powered) {
      mesh.push(
        ...beam(offsetPoint(a, 0, 0.095), offsetPoint(b, 0, 0.095), 0.068, RUBBER, 0.012),
        ...beam(offsetPoint(a, -0.05, 0.104), offsetPoint(a, 0.05, 0.104), 0.014, STEEL, 0.01),
        // Churning foam wash along lift trough
        ...beam(surface(a, -0.58), surface(b, -0.58), 0.02, FOAM, 0.012),
        ...beam(surface(a, 0.58), surface(b, 0.58), 0.02, FOAM, 0.012),
        // Planked service catwalk deck outside right wall (+side)
        ...quad(
          [
            offsetPoint(a, 0.215, 0.135),
            offsetPoint(b, 0.215, 0.135),
            offsetPoint(b, 0.305, 0.135),
            offsetPoint(a, 0.305, 0.135),
          ],
          TIMBER,
        ),
        // Upper and mid steel handrails along outer edge of catwalk
        ...beam(offsetPoint(a, 0.305, 0.22), offsetPoint(b, 0.305, 0.22), 0.012, STEEL, 0.012),
        ...beam(offsetPoint(a, 0.305, 0.178), offsetPoint(b, 0.305, 0.178), 0.01, STEEL, 0.01),
      );
      if (i % 2 === 1) {
        mesh.push(
          ...beam(offsetPoint(a, 0.305, 0.132), offsetPoint(a, 0.305, 0.224), 0.012, STEEL, 0.012),
          // Diagonal catwalk support bracket
          ...beam(offsetPoint(a, 0.21, 0.03), offsetPoint(a, 0.3, 0.132), 0.014, WOOD, 0.014),
        );
      }
    }
  }

  // Dramatic twin curling white-water splash plumes on splashdown pieces
  if (splash) {
    const exit = frames[frames.length - 1]!;
    const prev = frames[Math.max(0, frames.length - 3)]!;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const spread = side * (0.09 + k * 0.038);
        const h = 0.15 + (k === 1 || k === 2 ? 0.09 : 0.03);
        const base = offsetPoint(k < 2 ? prev : exit, spread, 0.095);
        mesh.push(
          ...cylinder(
            base[0],
            base[1],
            base[2],
            base[2] + h,
            0.028,
            0.008,
            6,
            k % 2 === 0 ? FOAM : WHITE,
          ),
        );
      }
    }
  }

  // Hydraulic brake / block-brake overhead steel frame & friction clamp pads
  if (brake) {
    const middle = frames[Math.floor(frames.length / 2)]!;
    const accent = brake === '+block' ? BLUE : RED;
    for (const side of [-1, 1]) {
      mesh.push(
        ...beam(
          offsetPoint(middle, side * 0.205, 0.145),
          offsetPoint(middle, side * 0.205, 0.255),
          0.024,
          STEEL,
        ),
        // Friction clamp fin pads inside trough
        ...beam(
          offsetPoint(middle, side * 0.145, 0.125, -0.045),
          offsetPoint(middle, side * 0.145, 0.125, 0.045),
          0.022,
          accent,
          0.026,
        ),
      );
    }
    mesh.push(
      ...beam(
        offsetPoint(middle, -0.215, 0.252),
        offsetPoint(middle, 0.215, 0.252),
        0.036,
        accent,
        0.036,
      ),
    );
    if (brake === '+block') {
      const lamp = offsetPoint(middle, 0, 0.278);
      mesh.push(
        ...box(
          [lamp[0] - 0.02, lamp[1] - 0.02, lamp[2] - 0.015],
          [lamp[0] + 0.02, lamp[1] + 0.02, lamp[2] + 0.018],
          SIGNAL,
        ),
      );
    }
  }

  return toLevels(mesh);
}

/**
 * Authentic carved hollowed-out wooden log boat with bark-textured exterior, upturned nose prow,
 * forged iron hull bands, padded bench seats, grab bars, and seated riders with raised arms on drops.
 */
function logBoat(passengers: number, pitch: number): Mesh {
  const section = (x: number, w: number, bottom: number, top: number): Vec3[] => [
    [x, -w * 0.62, bottom],
    [x, -w * 0.96, bottom + 0.035],
    [x, -w, (bottom + top) * 0.56],
    [x, -w * 0.9, top],
    [x, -w * 0.68, top],
    [x, -w * 0.58, bottom + 0.032],
    [x, w * 0.58, bottom + 0.032],
    [x, w * 0.68, top],
    [x, w * 0.9, top],
    [x, w, (bottom + top) * 0.56],
    [x, w * 0.96, bottom + 0.035],
    [x, w * 0.62, bottom],
    [x, -w * 0.62, bottom],
  ];

  const stern = section(-0.225, 0.072, 0.072, 0.165);
  const aft = section(-0.14, 0.112, 0.068, 0.162);
  const mid = section(0.02, 0.116, 0.068, 0.162);
  const bow = section(0.145, 0.105, 0.074, 0.168);
  const prow = section(0.232, 0.036, 0.092, 0.195);

  const mesh: Mesh = [
    // Bark-textured hollowed cedar log hull
    ...loft(stern, aft, BARK),
    ...loft(aft, mid, BARK),
    ...loft(mid, bow, BARK),
    ...loft(bow, prow, BARK),
    // Cut-log stern face & upturned carved wooden nose prow
    ...polygon(stern.slice(0, -1).reverse(), TIMBER),
    ...polygon(prow.slice(0, -1), WOOD),
    // Smooth hollowed wooden floor deck inside log
    ...box([-0.155, -0.068, 0.092], [0.15, 0.068, 0.108], TIMBER),
  ];

  // Carved timber gunwale rims along both sides
  for (const [from, to] of [
    [stern, aft],
    [aft, mid],
    [mid, bow],
    [bow, prow],
  ] as const) {
    for (const edge of [3, 8]) {
      mesh.push(...beam(from[edge]!, to[edge]!, 0.018, WOOD));
    }
  }

  // Forged iron structural hull straps & nose bumper collar
  for (const bx of [-0.155, 0.155]) {
    mesh.push(
      ...beam([bx, -0.095, 0.164], [bx, 0.095, 0.164], 0.018, STEEL),
      ...beam([bx, -0.114, 0.118], [bx, -0.095, 0.164], 0.016, RUBBER),
      ...beam([bx, 0.114, 0.118], [bx, 0.095, 0.164], 0.016, RUBBER),
    );
  }
  mesh.push(...box([0.215, -0.038, 0.13], [0.244, 0.038, 0.186], RUBBER));

  // Four padded bench seats + front steel grab bars + seated riders
  const raised = pitch <= -2;
  for (let seat = 0; seat < 4; seat++) {
    const x = -0.125 + seat * 0.082;
    mesh.push(
      ...box([x - 0.022, -0.068, 0.105], [x + 0.022, 0.068, 0.126], WOOD),
      ...box([x - 0.018, -0.062, 0.124], [x + 0.018, 0.062, 0.136], RED),
      // Grab handrail in front of seat
      ...beam([x + 0.036, -0.062, 0.156], [x + 0.036, 0.062, 0.156], 0.01, STEEL),
    );
    if (seat < passengers) {
      mesh.push(...carRiderMesh(x, 0, 0.132, seat, raised));
    }
  }

  return mesh;
}

/**
 * Wide circular multi-passenger inflatable white-water raft with thick dark rubber bumper tube,
 * bright segmented hull panels, cushioned circular seating, central stainless grab ring, and
 * up to 7 seated riders facing inward.
 */
function rapidsRaft(angle: number, passengers: number): Mesh {
  const z = 0.088;
  const mesh: Mesh = [];

  // Thick dark rubber outer inflatable bumper torus (multi-ring sculpted tube)
  mesh.push(
    ...cylinder(0, 0, z, z + 0.034, 0.145, 0.168, 16, RUBBER, { capBottom: true }),
    ...cylinder(0, 0, z + 0.034, z + 0.068, 0.168, 0.168, 16, RUBBER, { capTop: false }),
    ...cylinder(0, 0, z + 0.068, z + 0.092, 0.168, 0.142, 16, RUBBER),
    // Recessed waterproof deck floor
    ...cylinder(0, 0, z + 0.036, z + 0.052, 0.126, 0.126, 14, BLUE),
    // Inner cushioned seating ring
    ...cylinder(0, 0, z + 0.052, z + 0.076, 0.128, 0.118, 14, STEEL),
  );

  // Eight bright segmented inflatable buoyancy panels & outer grab ropes around the bumper tube
  const panelColors: readonly Material[] = [
    YELLOW,
    ORANGE,
    YELLOW,
    RED,
    YELLOW,
    ORANGE,
    YELLOW,
    RED,
  ];
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const a0 = angle + (i / segs) * Math.PI * 2;
    const a1 = angle + ((i + 1) / segs) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const p0: Vec3 = [Math.cos(a0) * 0.152, Math.sin(a0) * 0.152, z + 0.086];
    const p1: Vec3 = [Math.cos(a1) * 0.152, Math.sin(a1) * 0.152, z + 0.086];
    const in0: Vec3 = [Math.cos(a0) * 0.118, Math.sin(a0) * 0.118, z + 0.082];
    const in1: Vec3 = [Math.cos(a1) * 0.118, Math.sin(a1) * 0.118, z + 0.082];
    mesh.push(...quad([in0, p0, p1, in1], panelColors[i]!));
    // White perimeter grab-rope line between bumper cleats
    mesh.push(
      ...beam(
        [Math.cos(a0) * 0.172, Math.sin(a0) * 0.172, z + 0.064],
        [Math.cos(a1) * 0.172, Math.sin(a1) * 0.172, z + 0.064],
        0.009,
        WHITE,
      ),
    );
    // Molded bumper rub cleat
    const cx = Math.cos(am) * 0.168;
    const cy = Math.sin(am) * 0.168;
    mesh.push(
      ...box(
        [cx - 0.012, cy - 0.012, z + 0.052],
        [cx + 0.012, cy + 0.012, z + 0.074],
        panelColors[i]!,
      ),
    );
  }

  // Central stainless-steel grab ring & raised yellow hub cap
  mesh.push(
    ...cylinder(0, 0, z + 0.048, z + 0.128, 0.022, 0.018, 10, STEEL),
    ...cylinder(0, 0, z + 0.122, z + 0.138, 0.032, 0.026, 10, YELLOW),
  );
  const ringSegs = 10;
  for (let k = 0; k < ringSegs; k++) {
    const a0 = (k / ringSegs) * Math.PI * 2;
    const a1 = ((k + 1) / ringSegs) * Math.PI * 2;
    mesh.push(
      ...beam(
        [Math.cos(a0) * 0.052, Math.sin(a0) * 0.052, z + 0.124],
        [Math.cos(a1) * 0.052, Math.sin(a1) * 0.052, z + 0.124],
        0.012,
        STEEL,
      ),
    );
    if (k % 2 === 0) {
      mesh.push(
        ...beam(
          [0, 0, z + 0.118],
          [Math.cos(a0) * 0.05, Math.sin(a0) * 0.05, z + 0.124],
          0.01,
          STEEL,
        ),
      );
    }
  }

  // Up to 7 seated riders arranged around the raft facing inward toward the grab ring
  const vests: readonly Material[] = [ORANGE, BLUE, RED, GREEN, YELLOW, ORANGE, BLUE];
  const skins: readonly Material[] = [SKIN, SKIN_WARM];
  const hairs: readonly Material[] = [HAIR_DARK, HAIR_BROWN];
  const count = Math.min(7, passengers);
  for (let i = 0; i < count; i++) {
    const a = angle + i * ((Math.PI * 2) / 7);
    const rx = Math.cos(a) * 0.095;
    const ry = Math.sin(a) * 0.095;
    const rider = seatedPassenger(
      0,
      0,
      z + 0.072,
      vests[i % vests.length]!,
      skins[i % skins.length]!,
      hairs[i % hairs.length]!,
      0.92,
    );
    // Rotate rider to face inward toward center grab ring (angle + PI)
    const turned = rotateZ(rider, a + Math.PI, 0, 0);
    for (const tri of turned) {
      mesh.push({
        material: tri.material,
        v: [
          [tri.v[0][0] + rx, tri.v[0][1] + ry, tri.v[0][2]],
          [tri.v[1][0] + rx, tri.v[1][1] + ry, tri.v[1][2]],
          [tri.v[2][0] + rx, tri.v[2][1] + ry, tri.v[2][2]],
        ],
      });
    }
  }

  return mesh;
}

export function waterCarMesh(family: string, heading: number, pitch: number, passengers = 0): Mesh {
  const angle = (heading * Math.PI) / 4;
  if (family === 'log-flume') {
    const mesh = rotateY(
      logBoat(passengers, pitch),
      (-CAR_PITCH_DEGREES[pitch + 3]! * Math.PI) / 180,
      0,
      0.09,
    );
    return toLevels(rotateZ(mesh, angle));
  }

  const mesh = rotateY(
    rapidsRaft(angle, passengers),
    (-CAR_PITCH_DEGREES[pitch + 3]! * Math.PI) / 180,
    0,
    0.09,
  );
  return toLevels(mesh);
}
