import { beam, box, cylinder, material, quad } from '../mesh';
import type { Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { ellipsePoint } from './ride-model';
import type { RideModel } from './ride-model';

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const STONE = mat('stone', { finish: 'masonry' });
const BOULDER_DARK = mat('asphalt', { finish: 'masonry' });
const WATER = mat('blue', { finish: 'glass' });
const FOAM = mat('foam', { finish: 'paint' });
const GRASS = mat('grass', { finish: 'masonry' });
const TIMBER = mat('timber', { finish: 'wood' });
const WOOD = mat('wood', { finish: 'wood' });
const RUBBER = material(ramp('gloom'), {
  finish: 'paint',
  rgbShader: (_p, normal, ndotl) => {
    const spec = Math.pow(Math.max(0, ndotl), 2.8) * 34 + Math.max(0, normal[2]) * 10;
    return [
      Math.min(255, Math.round(42 + spec)),
      Math.min(255, Math.round(46 + spec)),
      Math.min(255, Math.round(56 + spec)),
    ];
  },
});
const STEEL = mat('steel', { finish: 'metal' });
const RED = mat('red', { finish: 'paint' });
const ORANGE = mat('orange', { finish: 'paint' });
const YELLOW = mat('yellow', { finish: 'paint' });
const BLUE = mat('blue', { finish: 'paint' });
const SKIN = mat('skin', { finish: 'paint' });

const CHANNEL_RADIUS = 0.33;
const CHANNEL_HALF = 0.105;
const ISLAND_RADIUS = 0.155;
const SEGMENTS = 32;
const WATER_Z = 0.07;

/** Rugged boulder-lined circular rapids channel with churning foam, timber guide rails & stone walls. */
function channel(frame: number): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = (i / SEGMENTS) * Math.PI * 2;
    const a1 = ((i + 1) / SEGMENTS) * Math.PI * 2;
    const ring = (r: number, a: number, z: number): Vec3 => ellipsePoint(r, r, a, z);
    const foam = (i + frame * 3) % 5 < 2;

    // Churning white-water rapids surface
    mesh.push(
      ...quad(
        [
          ring(CHANNEL_RADIUS - CHANNEL_HALF, a0, WATER_Z),
          ring(CHANNEL_RADIUS - CHANNEL_HALF, a1, WATER_Z),
          ring(CHANNEL_RADIUS + CHANNEL_HALF, a1, WATER_Z),
          ring(CHANNEL_RADIUS + CHANNEL_HALF, a0, WATER_Z),
        ],
        foam ? FOAM : WATER,
      ),
    );

    // Stone masonry walls + timber guide rails along inner & outer banks
    for (const r of [CHANNEL_RADIUS - CHANNEL_HALF, CHANNEL_RADIUS + CHANNEL_HALF]) {
      mesh.push(
        ...quad(
          [ring(r, a0, 0.02), ring(r, a1, 0.02), ring(r, a1, 0.115), ring(r, a0, 0.115)],
          i % 3 === 0 ? BOULDER_DARK : STONE,
        ),
        ...beam(ring(r, a0, 0.115), ring(r, a1, 0.115), 0.022, WOOD, 0.018),
      );
    }

    // Rugged riverside boulders placed around outer bank
    if (i % 5 === 0) {
      const [bx, by] = ellipsePoint(
        CHANNEL_RADIUS + CHANNEL_HALF + 0.014,
        CHANNEL_RADIUS + CHANNEL_HALF + 0.014,
        a0,
      );
      mesh.push(
        ...cylinder(
          bx,
          by,
          0.025,
          0.13 + (i % 2) * 0.03,
          0.034,
          0.022,
          6,
          i % 10 === 0 ? STONE : BOULDER_DARK,
        ),
      );
    }
  }

  // Central rocky rapids island with boulders & timber post
  mesh.push(
    ...cylinder(0, 0, 0.02, 0.125, ISLAND_RADIUS, ISLAND_RADIUS - 0.028, 12, STONE, {
      capTop: true,
    }),
    ...cylinder(0.03, -0.02, 0.11, 0.185, 0.068, 0.036, 7, BOULDER_DARK),
    ...cylinder(-0.045, 0.035, 0.11, 0.165, 0.055, 0.028, 7, STONE),
    ...cylinder(-0.01, -0.055, 0.11, 0.145, 0.045, 0.022, 6, TIMBER),
  );
  return mesh;
}

/** Wide circular inflatable white-water raft with dark bumper tube, segmented hull, grab ring & riders. */
function raft(angle: number, spin: number): Mesh {
  const [x, y] = ellipsePoint(CHANNEL_RADIUS, CHANNEL_RADIUS, angle);
  const z = WATER_Z;
  const mesh: Mesh = [];

  // Dark rubber inflatable outer bumper tube
  mesh.push(
    ...cylinder(x, y, z, z + 0.042, 0.098, 0.104, 14, RUBBER, { capBottom: true }),
    ...cylinder(x, y, z + 0.042, z + 0.062, 0.104, 0.088, 14, RUBBER),
    // Bright segmented yellow/orange inner buoyancy hull
    ...cylinder(x, y, z + 0.048, z + 0.068, 0.082, 0.076, 12, YELLOW),
    ...cylinder(x, y, z + 0.05, z + 0.072, 0.064, 0.064, 12, BLUE),
    // Central grab ring & stainless steel post
    ...cylinder(x, y, z + 0.065, z + 0.115, 0.014, 0.014, 8, STEEL),
    ...cylinder(x, y, z + 0.102, z + 0.118, 0.034, 0.034, 10, YELLOW),
  );

  // Segmented bright orange bumper patches & 4 seated riders facing inward
  const vests = [ORANGE, RED, YELLOW, BLUE];
  for (let k = 0; k < 4; k++) {
    const a = spin + (k * Math.PI) / 2;
    const sx = x + Math.cos(a) * 0.088;
    const sy = y + Math.sin(a) * 0.088;
    mesh.push(
      ...box([sx - 0.014, sy - 0.014, z + 0.046], [sx + 0.014, sy + 0.014, z + 0.07], ORANGE),
    );

    const px = x + Math.cos(a + 0.35) * 0.056;
    const py = y + Math.sin(a + 0.35) * 0.056;
    mesh.push(
      ...cylinder(px, py, z + 0.068, z + 0.115, 0.018, 0.02, 6, vests[k]!),
      ...cylinder(px, py, z + 0.112, z + 0.148, 0.018, 0.018, 7, SKIN),
    );
  }
  return mesh;
}

/** Three circular white-water rafts spinning down a boulder-lined foaming rapids channel. */
function riverRapids(frame: number): Mesh {
  const mesh: Mesh = [];
  mesh.push(...box([-0.46, -0.46, 0], [0.46, 0.46, 0.03], GRASS));
  mesh.push(...channel(frame));
  for (let k = 0; k < 3; k++) {
    const angle = (k / 3 + frame / 12) * Math.PI * 2;
    mesh.push(...raft(angle, (frame * Math.PI) / 2 + k));
  }
  return mesh;
}

export const RIVER_RAPIDS_MODEL: RideModel = {
  key: 'rides/river-rapids',
  frames: 4,
  build: riverRapids,
};
