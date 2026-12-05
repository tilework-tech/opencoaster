import { beam, box, cylinder, material, orientedBox, quad } from '../mesh';
import type { Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { ellipseHeading, ellipsePoint } from './ride-model';
import type { RideModel } from './ride-model';

const mat = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const ASPHALT_RAMP = ramp('asphalt');
const ASPHALT = material(ASPHALT_RAMP, {
  finish: 'masonry',
  shader: ([x, y], level) => {
    const h = Math.abs(
      Math.imul(Math.floor(x * 64), 374761393) ^ Math.imul(Math.floor(y * 64), 668265263),
    );
    const delta = h % 5 === 0 ? -1 : h % 7 === 0 ? 1 : 0;
    return ASPHALT_RAMP[Math.max(0, Math.min(4, level + delta))]!;
  },
});
const GRASS = mat('grass', { finish: 'masonry' });
const PAVING = mat('paving', { finish: 'masonry' });
const WHITE = mat('white', { finish: 'paint' });
const RED = mat('red', { finish: 'paint' });
const BLUE = mat('blue', { finish: 'paint' });
const YELLOW = mat('yellow', { finish: 'paint' });
const GREEN = mat('green', { finish: 'paint' });
const ORANGE = mat('orange', { finish: 'paint' });
const STEEL = mat('steel', { finish: 'metal' });
const TIRE = mat('gloom', { finish: 'masonry' });
const VISOR = mat('glass', { finish: 'glass' });
const LIGHT_RED = mat('red', { fixedLevel: 4 });
const LIGHT_GREEN = mat('green', { fixedLevel: 4 });

const RX = 0.33;
const RY = 0.255;
const HALF = 0.088;
const SEGMENTS = 32;
const SURFACE_Z = 0.026;

/** Crisp asphalt race circuit with beveled red/white rumble curbs, lane dashes, and tire barriers. */
function circuit(): Mesh {
  const mesh: Mesh = [];

  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = (i / SEGMENTS) * Math.PI * 2;
    const a1 = ((i + 1) / SEGMENTS) * Math.PI * 2;
    const lane = (offset: number, a: number, z: number): Vec3 =>
      ellipsePoint(RX + offset, RY + offset, a, z);

    // Wide textured dark asphalt racing surface
    mesh.push(
      ...quad(
        [
          lane(-HALF, a0, SURFACE_Z),
          lane(-HALF, a1, SURFACE_Z),
          lane(HALF, a1, SURFACE_Z),
          lane(HALF, a0, SURFACE_Z),
        ],
        ASPHALT,
      ),
    );

    // Subtle crisp white center racing dashes on alternate segments
    if (i % 2 === 0 && i !== 0 && i !== SEGMENTS - 1) {
      mesh.push(
        ...quad(
          [
            lane(-0.007, a0, SURFACE_Z + 0.004),
            lane(-0.007, a1, SURFACE_Z + 0.004),
            lane(0.007, a1, SURFACE_Z + 0.004),
            lane(0.007, a0, SURFACE_Z + 0.004),
          ],
          WHITE,
        ),
      );
    }

    // Textured alternating red/white raised rumble curbs on both inner and outer edges
    const kerbMat = i % 2 === 0 ? RED : WHITE;
    for (const sign of [-1, 1]) {
      const innerEdge = sign * HALF;
      const outerEdge = sign * (HALF + 0.026);
      const lowEdge = sign < 0 ? outerEdge : innerEdge;
      const highEdge = sign < 0 ? innerEdge : outerEdge;
      mesh.push(
        ...quad(
          [
            lane(lowEdge, a0, SURFACE_Z + 0.012),
            lane(lowEdge, a1, SURFACE_Z + 0.012),
            lane(highEdge, a1, SURFACE_Z + 0.012),
            lane(highEdge, a0, SURFACE_Z + 0.012),
          ],
          kerbMat,
        ),
        ...beam(
          lane(sign * (HALF + 0.014), a0, SURFACE_Z + 0.008),
          lane(sign * (HALF + 0.014), a1, SURFACE_Z + 0.008),
          0.024,
          kerbMat,
          0.016,
        ),
      );
    }

    // Outer steel guard rail + stacked rubber tire-wall barriers around high-speed bends
    const guardA = lane(HALF + 0.044, a0, SURFACE_Z + 0.038);
    const guardB = lane(HALF + 0.044, a1, SURFACE_Z + 0.038);
    mesh.push(...beam(guardA, guardB, 0.014, STEEL, 0.018));
    if (i % 2 === 0) {
      const tirePos = lane(HALF + 0.036, (a0 + a1) * 0.5, SURFACE_Z);
      const capMat = i % 4 === 0 ? RED : WHITE;
      mesh.push(
        ...cylinder(tirePos[0], tirePos[1], SURFACE_Z, SURFACE_Z + 0.034, 0.022, 0.022, 8, TIRE),
        ...cylinder(
          tirePos[0],
          tirePos[1],
          SURFACE_Z + 0.034,
          SURFACE_Z + 0.052,
          0.021,
          0.021,
          8,
          capMat,
        ),
      );
    }
  }

  // Checkered start/finish line across the front (+x) straightaway
  const checkAngle = 0;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 6; col++) {
      const a = checkAngle + (row - 0.5) * 0.09;
      const off = -HALF + ((col + 0.5) / 6) * (HALF * 2);
      const [px, py] = ellipsePoint(RX + off, RY + off, a);
      const heading = ellipseHeading(RX, RY, a);
      mesh.push(
        ...orientedBox(
          px,
          py,
          SURFACE_Z + 0.004,
          0.024,
          0.026,
          0.004,
          heading,
          (row + col) % 2 === 0 ? WHITE : TIRE,
        ),
      );
    }
  }

  // Infield pit lane apron, low pit wall & spare tire rack
  mesh.push(
    ...box([-0.16, -0.1, SURFACE_Z - 0.004], [0.16, 0.1, SURFACE_Z + 0.008], PAVING),
    ...box([-0.14, 0.075, SURFACE_Z + 0.008], [0.14, 0.098, SURFACE_Z + 0.042], WHITE),
    ...box([-0.14, 0.073, SURFACE_Z + 0.032], [0.14, 0.1, SURFACE_Z + 0.044], RED),
    // Infield pit shelter canopy & spare tire stacks
    ...box([-0.08, -0.07, SURFACE_Z + 0.008], [0.08, 0.01, SURFACE_Z + 0.035], STEEL),
    ...cylinder(-0.11, -0.05, SURFACE_Z + 0.008, SURFACE_Z + 0.05, 0.02, 0.02, 8, TIRE),
    ...cylinder(-0.07, -0.05, SURFACE_Z + 0.008, SURFACE_Z + 0.05, 0.02, 0.02, 8, TIRE),
  );

  return mesh;
}

/** Checkered start/finish gantry arch straddling the front straightaway with flags & start lights. */
function startGantry(frame: number): Mesh {
  const mesh: Mesh = [];
  const inner = ellipsePoint(RX - HALF - 0.025, RY - HALF - 0.025, 0, SURFACE_Z);
  const outer = ellipsePoint(RX + HALF + 0.028, RY + HALF + 0.028, 0, SURFACE_Z);
  const topZ = SURFACE_Z + 0.19;

  // Twin steel truss towers flanking the asphalt straightaway
  for (const post of [inner, outer]) {
    mesh.push(
      ...box(
        [post[0] - 0.016, post[1] - 0.016, SURFACE_Z],
        [post[0] + 0.016, post[1] + 0.016, topZ + 0.02],
        STEEL,
      ),
      ...box(
        [post[0] - 0.022, post[1] - 0.022, SURFACE_Z],
        [post[0] + 0.022, post[1] + 0.022, SURFACE_Z + 0.025],
        RED,
      ),
    );
  }

  // Overhead timing bridge with checkered fascia squares
  mesh.push(...beam([inner[0], inner[1], topZ], [outer[0], outer[1], topZ], 0.026, STEEL, 0.044));
  const squares = 6;
  for (let s = 0; s < squares; s++) {
    const t0 = s / squares;
    const t1 = (s + 1) / squares;
    const x0 = inner[0] + (outer[0] - inner[0]) * t0;
    const x1 = inner[0] + (outer[0] - inner[0]) * t1;
    const y = inner[1];
    mesh.push(
      ...box(
        [x0, y - 0.018, topZ - 0.002],
        [x1, y + 0.018, topZ + 0.018],
        s % 2 === 0 ? WHITE : TIRE,
      ),
      ...box(
        [x0, y - 0.018, topZ - 0.022],
        [x1, y + 0.018, topZ - 0.002],
        s % 2 === 0 ? TIRE : WHITE,
      ),
    );
  }

  // Starting light pod centered on gantry (alternating red/green across frames)
  const midX = (inner[0] + outer[0]) * 0.5;
  const lightMat = frame % 2 === 0 ? LIGHT_GREEN : LIGHT_RED;
  mesh.push(
    ...box(
      [midX - 0.032, inner[1] - 0.022, topZ - 0.042],
      [midX + 0.032, inner[1] + 0.022, topZ - 0.02],
      TIRE,
    ),
    ...box(
      [midX - 0.022, inner[1] - 0.025, topZ - 0.038],
      [midX - 0.004, inner[1] + 0.025, topZ - 0.024],
      lightMat,
    ),
    ...box(
      [midX + 0.004, inner[1] - 0.025, topZ - 0.038],
      [midX + 0.022, inner[1] + 0.025, topZ - 0.024],
      lightMat,
    ),
  );

  // Twin checkered/red racing pennant flags atop gantry posts
  const wave = frame % 2 === 0 ? 0.012 : -0.012;
  for (const [idx, post] of [inner, outer].entries()) {
    const flagMat = idx === 0 ? RED : YELLOW;
    mesh.push(
      ...beam([post[0], post[1], topZ + 0.018], [post[0], post[1], topZ + 0.095], 0.008, WHITE),
      ...quad(
        [
          [post[0], post[1], topZ + 0.06],
          [post[0], post[1], topZ + 0.095],
          [post[0] - 0.044, post[1] + wave, topZ + 0.088],
          [post[0] - 0.044, post[1] + wave, topZ + 0.064],
        ],
        flagMat,
      ),
    );
  }

  return mesh;
}

/**
 * Richly sculpted open-wheel racing kart: tapered nose cone, side pods, roll bar, rear wing,
 * distinct driver helmet with visor, steering column, and four wide racing slick tires.
 */
function kart(
  angle: number,
  bodyMat: ReturnType<typeof mat>,
  helmetMat: ReturnType<typeof mat>,
  trimMat: ReturnType<typeof mat>,
): Mesh {
  const [cx, cy] = ellipsePoint(RX, RY, angle);
  const heading = ellipseHeading(RX, RY, angle);
  const z = SURFACE_Z;
  const fwd = [Math.cos(heading), Math.sin(heading)] as const;
  const side = [-fwd[1], fwd[0]] as const;
  const at = (f: number, s: number): [number, number] => [
    cx + fwd[0] * f + side[0] * s,
    cy + fwd[1] * f + side[1] * s,
  ];
  const mesh: Mesh = [];

  // Main low-slung racing chassis floorpan + tapered formula nose cone + front wing
  mesh.push(
    ...orientedBox(cx, cy, z + 0.012, 0.145, 0.068, 0.022, heading, bodyMat),
    ...orientedBox(...at(0.068, 0), z + 0.014, 0.048, 0.044, 0.02, heading, bodyMat),
    ...orientedBox(...at(0.086, 0), z + 0.012, 0.022, 0.082, 0.012, heading, trimMat),
  );
  // Sculpted side pods flanking cockpit
  for (const s of [-0.042, 0.042]) {
    mesh.push(
      ...orientedBox(...at(-0.005, s), z + 0.014, 0.082, 0.026, 0.026, heading, bodyMat),
      ...orientedBox(...at(-0.005, s), z + 0.036, 0.072, 0.022, 0.008, heading, trimMat),
    );
  }

  // Bucket seat, roll bar hoop & elevated rear racing wing on twin pylons
  mesh.push(
    ...orientedBox(...at(-0.02, 0), z + 0.032, 0.056, 0.048, 0.032, heading, TIRE),
    ...orientedBox(...at(-0.045, 0), z + 0.06, 0.016, 0.046, 0.034, heading, STEEL),
    ...orientedBox(...at(-0.066, 0), z + 0.052, 0.026, 0.088, 0.012, heading, trimMat),
    ...orientedBox(...at(-0.062, -0.026), z + 0.028, 0.014, 0.01, 0.028, heading, STEEL),
    ...orientedBox(...at(-0.062, 0.026), z + 0.028, 0.014, 0.01, 0.028, heading, STEEL),
  );

  // Driver torso, distinct racing helmet & dark visor + steering column
  const [dx, dy] = at(-0.014, 0);
  const [hx, hy] = at(-0.012, 0);
  const [vx, vy] = at(0.004, 0);
  mesh.push(
    ...cylinder(dx, dy, z + 0.042, z + 0.086, 0.022, 0.024, 8, bodyMat),
    ...cylinder(hx, hy, z + 0.084, z + 0.124, 0.024, 0.021, 8, helmetMat),
    ...orientedBox(vx, vy, z + 0.094, 0.016, 0.034, 0.016, heading, VISOR),
    ...beam(
      [cx + fwd[0] * 0.032, cy + fwd[1] * 0.032, z + 0.028],
      [dx + fwd[0] * 0.02, dy + fwd[1] * 0.02, z + 0.068],
      0.009,
      STEEL,
    ),
  );

  // Four wide rubber racing slick tires with metallic wheel hubs
  for (const f of [-0.048, 0.052]) {
    for (const s of [-0.056, 0.056]) {
      const [wx, wy] = at(f, s);
      const r = f < 0 ? 0.026 : 0.022;
      mesh.push(
        ...cylinder(wx, wy, z, z + 0.036, r, r, 8, TIRE, { capBottom: true }),
        ...cylinder(wx, wy, z + 0.008, z + 0.038, r * 0.45, r * 0.45, 6, STEEL),
      );
    }
  }

  return mesh;
}

/** Three open-wheel racing karts battling around the asphalt circuit under the checkered gantry. */
function goKarts(frame: number): Mesh {
  const mesh: Mesh = [];
  // Ground pad with dark curb border
  mesh.push(
    ...box([-0.47, -0.47, 0], [0.47, 0.47, 0.024], GRASS),
    ...box([-0.48, -0.48, 0], [0.48, -0.46, 0.03], STEEL),
    ...box([-0.48, 0.46, 0], [0.48, 0.48, 0.03], STEEL),
    ...box([-0.48, -0.48, 0], [-0.46, 0.48, 0.03], STEEL),
    ...box([0.46, -0.48, 0], [0.48, 0.48, 0.03], STEEL),
  );
  mesh.push(...circuit());
  mesh.push(...startGantry(frame));

  const liveries = [
    [RED, WHITE, YELLOW],
    [BLUE, YELLOW, WHITE],
    [GREEN, ORANGE, WHITE],
  ] as const;
  for (let k = 0; k < 3; k++) {
    const [body, helmet, trim] = liveries[k]!;
    mesh.push(...kart((k / 3 + frame / 12) * Math.PI * 2, body, helmet, trim));
  }

  return mesh;
}

export const GO_KARTS_MODEL: RideModel = {
  key: 'rides/go-karts',
  frames: 4,
  build: goKarts,
};
