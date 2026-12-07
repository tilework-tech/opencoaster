import { beam, box, cylinder, material, orientedBox, quad } from '../mesh';
import type { Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { ellipseHeading, ellipsePoint } from './ride-model';
import type { RideModel } from './ride-model';

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const WATER_RAMP = ramp('blue');
const FOAM_RAMP = ramp('foam');
const WATER = material(WATER_RAMP, {
  finish: 'glass',
  shader: ([x, y], level) => {
    const wave = Math.sin(x * 38 + y * 24) + Math.cos(x * 22 - y * 40);
    if (wave > 1.25) return FOAM_RAMP[Math.min(4, level + 1)]!;
    return WATER_RAMP[Math.max(0, Math.min(4, level))]!;
  },
});
const FOAM = mat('foam', { finish: 'paint' });
const WOOD_RAMP = ramp('wood');
const BARK = material(WOOD_RAMP, {
  finish: 'wood',
  rgbShader: (p, normal, ndotl) => {
    const furrow = Math.sin(p[0] * 48 + p[1] * 30) * 0.5 + Math.cos(p[2] * 60) * 0.25;
    const t = Math.max(0, Math.min(1, furrow * 0.5 + 0.5));
    const spec = Math.pow(Math.max(0, ndotl), 3.4) * 24 + Math.max(0, normal[2]) * 8;
    return [
      Math.min(255, Math.round(92 + t * 72 + spec)),
      Math.min(255, Math.round(52 + t * 50 + spec * 0.88)),
      Math.min(255, Math.round(30 + t * 30 + spec * 0.7)),
    ];
  },
});
const TIMBER = mat('timber', { finish: 'wood' });
const WOOD = mat('wood', { finish: 'wood' });
const STEEL = mat('steel', { finish: 'metal' });
const IRON = mat('gloom', { finish: 'metal' });
const GRASS = mat('grass', { finish: 'masonry' });
const RED = mat('red', { finish: 'paint' });
const BLUE = mat('blue', { finish: 'paint' });
const YELLOW = mat('yellow', { finish: 'paint' });
const SKIN = mat('skin', { finish: 'paint' });

const RX = 0.335;
const RY = 0.255;
const CHANNEL = 0.088;
const SEGMENTS = 32;
const WALL_TOP = 0.145;
const WATER_Z = 0.09;

/** Timber-and-steel flume trough with planked catwalk handrails, foam ripples, and trestle bents. */
function trough(frame: number): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = (i / SEGMENTS) * Math.PI * 2;
    const a1 = ((i + 1) / SEGMENTS) * Math.PI * 2;
    const lane = (offset: number, a: number, z: number): Vec3 =>
      ellipsePoint(RX + offset, RY + offset, a, z);
    const isFoam = (i + frame * 2) % 4 === 0;

    // Churning water channel surface
    mesh.push(
      ...quad(
        [
          lane(-CHANNEL, a0, WATER_Z),
          lane(-CHANNEL, a1, WATER_Z),
          lane(CHANNEL, a1, WATER_Z),
          lane(CHANNEL, a0, WATER_Z),
        ],
        isFoam ? FOAM : WATER,
      ),
    );

    // Timber plank flume walls with steel exterior rib bands & smooth timber gunwale rails
    for (const sign of [-1, 1]) {
      const inner = sign * CHANNEL;
      const outer = sign * (CHANNEL + 0.022);
      mesh.push(
        ...quad(
          [
            lane(inner, a0, 0.03),
            lane(inner, a1, 0.03),
            lane(inner, a1, WALL_TOP),
            lane(inner, a0, WALL_TOP),
          ],
          WOOD,
        ),
        ...quad(
          [
            lane(outer, a0, 0.03),
            lane(outer, a1, 0.03),
            lane(outer, a1, WALL_TOP),
            lane(outer, a0, WALL_TOP),
          ],
          i % 4 === 0 ? STEEL : TIMBER,
        ),
        ...beam(
          lane(sign * (CHANNEL + 0.01), a0, WALL_TOP + 0.006),
          lane(sign * (CHANNEL + 0.01), a1, WALL_TOP + 0.006),
          0.028,
          TIMBER,
          0.02,
        ),
      );
    }

    // Sturdy timber trestle bents supporting the elevated flume every 4 segments
    if (i % 4 === 0) {
      const bIn = lane(-CHANNEL - 0.02, a0, 0.02);
      const bOut = lane(CHANNEL + 0.02, a0, 0.02);
      mesh.push(
        ...beam(bIn, lane(-CHANNEL - 0.015, a0, WALL_TOP), 0.02, WOOD),
        ...beam(bOut, lane(CHANNEL + 0.015, a0, WALL_TOP), 0.02, WOOD),
      );
    }

    // Planked service catwalk + steel handrails along the upper back lift section
    if (i >= 4 && i <= 12) {
      const walkIn = CHANNEL + 0.02;
      const walkOut = CHANNEL + 0.075;
      mesh.push(
        ...quad(
          [
            lane(walkIn, a0, WALL_TOP - 0.01),
            lane(walkIn, a1, WALL_TOP - 0.01),
            lane(walkOut, a1, WALL_TOP - 0.01),
            lane(walkOut, a0, WALL_TOP - 0.01),
          ],
          TIMBER,
        ),
        ...beam(
          lane(walkOut, a0, WALL_TOP + 0.055),
          lane(walkOut, a1, WALL_TOP + 0.055),
          0.01,
          STEEL,
        ),
      );
      if (i % 2 === 0) {
        mesh.push(
          ...beam(
            lane(walkOut, a0, WALL_TOP - 0.01),
            lane(walkOut, a0, WALL_TOP + 0.058),
            0.01,
            STEEL,
          ),
        );
      }
    }
  }
  return mesh;
}

/** Carved hollowed-out wooden log boat with bark texture, nose prow, padded benches & riders. */
function logBoat(t: number, variant: number): Mesh {
  const angle = t * Math.PI * 2;
  const centre = ellipsePoint(RX, RY, angle, WATER_Z);
  const heading = ellipseHeading(RX, RY, angle);
  const fwd = [Math.cos(heading), Math.sin(heading)] as const;
  const at = (along: number): [number, number] => [
    centre[0] + fwd[0] * along,
    centre[1] + fwd[1] * along,
  ];
  const mesh: Mesh = [];

  // Rounded carved cedar log hull + upturned prow + iron binding straps
  mesh.push(
    ...orientedBox(centre[0], centre[1], WATER_Z - 0.005, 0.21, 0.098, 0.052, heading, BARK),
    ...orientedBox(...at(0.112), WATER_Z + 0.01, 0.045, 0.068, 0.048, heading, BARK),
    ...orientedBox(centre[0], centre[1], WATER_Z + 0.036, 0.175, 0.072, 0.022, heading, TIMBER),
    ...orientedBox(...at(0.068), WATER_Z + 0.002, 0.016, 0.104, 0.056, heading, IRON),
    ...orientedBox(...at(-0.068), WATER_Z + 0.002, 0.016, 0.104, 0.056, heading, IRON),
  );

  // Two padded benches & seated riders
  const shirts = variant === 0 ? [RED, YELLOW] : [BLUE, RED];
  for (const [idx, along] of [-0.042, 0.042].entries()) {
    const [rx, ry] = at(along);
    mesh.push(
      ...orientedBox(rx, ry, WATER_Z + 0.052, 0.032, 0.064, 0.016, heading, RED),
      ...cylinder(rx, ry, WATER_Z + 0.065, WATER_Z + 0.115, 0.022, 0.025, 8, shirts[idx]!),
      ...cylinder(rx, ry, WATER_Z + 0.112, WATER_Z + 0.152, 0.021, 0.021, 8, SKIN),
    );
  }

  return mesh;
}

/** Churning white-water splash plume at the drop, animated across the four frames. */
function splash(frame: number): Mesh {
  const mesh: Mesh = [];
  const base = ellipsePoint(RX, RY, -Math.PI / 4, WATER_Z);
  const height = [0.09, 0.15, 0.115, 0.065][frame % 4]!;
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + frame * 0.65;
    const r = 0.03 + (k % 2) * 0.028;
    const x = base[0] + Math.cos(a) * r;
    const y = base[1] + Math.sin(a) * r;
    mesh.push(
      ...cylinder(x, y, WATER_Z, WATER_Z + height * (k % 2 ? 0.72 : 1), 0.022, 0.007, 6, FOAM),
    );
  }
  return mesh;
}

/** Sculpted Log Flume ride preview with carved wooden log boats, catwalk, and splash drop. */
function logFlume(frame: number): Mesh {
  const mesh: Mesh = [];
  mesh.push(...box([-0.46, -0.46, 0], [0.46, 0.46, 0.03], GRASS));
  mesh.push(...trough(frame));
  const progress = frame / 4;
  mesh.push(...logBoat(progress, 0));
  mesh.push(...logBoat(progress + 0.5, 1));
  mesh.push(...splash(frame));
  return mesh;
}

export const LOG_FLUME_MODEL: RideModel = {
  key: 'rides/log-flume',
  frames: 4,
  build: logFlume,
};
