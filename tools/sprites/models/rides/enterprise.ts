import {
  beam,
  box,
  cylinder,
  material,
  orientedBox,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateZ,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { sculptedRider } from '../flat-rides/parts';
import type { RideModel } from '../rides';

const TAU = Math.PI * 2;
const ENTERPRISE_HUB_Z = 1.46;
const ENTERPRISE_RADIUS = 1.4;
const ENTERPRISE_TILT = (42 * Math.PI) / 180;
const ENTERPRISE_AZIMUTH = (-26 * Math.PI) / 180;
const ENTERPRISE_CARS = 16;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Weathered radial ashlar granite & slate fairground deck (replaces glaring flat yellow deck). */
const GRANITE_DECK: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y]) => {
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x);
    const ringIdx = Math.floor(r * 5.2);
    const radialJoint = Math.abs((r * 5.2) % 1) < 0.08;
    const spokeCount = Math.max(8, (ringIdx + 2) * 4);
    const spokePos = ((((a / TAU + 1) * spokeCount) % 1) + 1) % 1;
    const spokeJoint = spokePos < 0.06;
    const blockVar = (hash2(ringIdx, Math.floor((a + Math.PI) * 8), 23) - 0.5) * 20;
    const grit = (hash2(Math.floor(x * 36), Math.floor(y * 36), 41) - 0.5) * 16;
    const d = (radialJoint || spokeJoint ? -24 : 0) + blockVar + grit;
    return [clampByte(132 + d), clampByte(130 + d * 0.98), clampByte(124 + d * 0.94)];
  },
});

const GRANITE_CURB: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const grit = (hash2(Math.floor((x + y) * 38), Math.floor(z * 38), 19) - 0.5) * 18;
    return [clampByte(112 + grit), clampByte(110 + grit), clampByte(106 + grit)];
  },
});

/** Riveted brushed structural steel for the lift boom, slewing ring & wheel trusses. */
const RIVETED_STEEL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const seam = Math.abs(((z / PHYSICAL_Z) * 8 + (x + y) * 4) % 1) < 0.08 ? -20 : 0;
    const brush = (hash2(Math.floor((x + y) * 42), Math.floor(z * 42), 31) - 0.5) * 16;
    const d = seam + brush;
    return [clampByte(114 + d), clampByte(124 + d), clampByte(138 + d)];
  },
});

const GUNMETAL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const pit = (hash2(Math.floor((x + y) * 46), Math.floor(z * 46), 37) - 0.5) * 14;
    return [clampByte(56 + pit), clampByte(64 + pit), clampByte(76 + pit)];
  },
});

const CHROME: Material = material(ramp('white'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const sheen = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 43) - 0.5) * 12;
    return [clampByte(192 + sheen), clampByte(198 + sheen), clampByte(206 + sheen)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 53) - 0.5) * 14;
    return [clampByte(194 + brush), clampByte(156 + brush * 0.9), clampByte(66 + brush * 0.6)];
  },
});

const HERITAGE_CRIMSON: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 59) - 0.5) * 14;
    return [clampByte(152 + g), clampByte(42 + g * 0.6), clampByte(44 + g * 0.6)];
  },
});

const HERITAGE_NAVY: Material = material(ramp('blue'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 61) - 0.5) * 14;
    return [clampByte(44 + g * 0.7), clampByte(68 + g * 0.9), clampByte(108 + g)];
  },
});

const HERITAGE_CREAM: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 67) - 0.5) * 12;
    return [clampByte(196 + g), clampByte(186 + g * 0.95), clampByte(164 + g * 0.9)];
  },
});

const POD_OCHRE: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 71) - 0.5) * 14;
    return [clampByte(196 + g), clampByte(146 + g * 0.85), clampByte(52 + g * 0.6)];
  },
});

const POD_EMERALD: Material = material(ramp('green'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const g = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 73) - 0.5) * 14;
    return [clampByte(46 + g * 0.7), clampByte(106 + g), clampByte(66 + g * 0.8)];
  },
});

const POD_GLASS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const diag = ((x + y) * 5 + (z / PHYSICAL_Z) * 4.5) % 1;
    const p = diag < 0 ? diag + 1 : diag;
    const glint = p > 0.22 && p < 0.35 ? 64 : 0;
    return [clampByte(30 + glint), clampByte(48 + glint), clampByte(72 + glint * 1.15)];
  },
});

const WARM_BULB: Material = material(ramp('yellow'), { fixedLevel: 4 });
const HAIR_DARK: Material = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const RIDER_SHIRTS = [HERITAGE_CRIMSON, HERITAGE_NAVY, POD_OCHRE, POD_EMERALD] as const;
const POD_COLOURS = [HERITAGE_CRIMSON, HERITAGE_NAVY, POD_OCHRE, POD_EMERALD] as const;

function enterpriseRim(a: number, r = ENTERPRISE_RADIUS): Vec3 {
  const c = Math.cos(ENTERPRISE_TILT);
  const s = Math.sin(ENTERPRISE_TILT);
  const x = Math.cos(a) * r;
  const z = Math.sin(a) * r;
  const y0 = -z * s;
  const ca = Math.cos(ENTERPRISE_AZIMUTH);
  const sa = Math.sin(ENTERPRISE_AZIMUTH);
  return [x * ca - y0 * sa, x * sa + y0 * ca, ENTERPRISE_HUB_Z + z * c];
}

function bead(center: Vec3, radius: number, height: number, m: Material): Mesh {
  const [x, y, z] = center;
  const top: Vec3 = [x, y, z + height];
  const bot: Vec3 = [x, y, z - height];
  const p0: Vec3 = [x + radius, y, z];
  const p1: Vec3 = [x, y + radius, z];
  const p2: Vec3 = [x - radius, y, z];
  const p3: Vec3 = [x, y - radius, z];
  return [
    ...polygon([p0, p1, top], m),
    ...polygon([p1, p2, top], m),
    ...polygon([p2, p3, top], m),
    ...polygon([p3, p0, top], m),
    ...polygon([p1, p0, bot], m),
    ...polygon([p2, p1, bot], m),
    ...polygon([p3, p2, bot], m),
    ...polygon([p0, p3, bot], m),
  ];
}

function ringHoop(
  cx: number,
  cy: number,
  z: number,
  radius: number,
  segments: number,
  width: number,
  m: Material,
  depth = width,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * TAU;
    const a1 = ((i + 1) / segments) * TAU;
    out.push(
      ...beam(
        [cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius, z],
        [cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius, z],
        width,
        m,
        depth,
      ),
    );
  }
  return out;
}

function stripedCurb(
  r: number,
  z0: number,
  z1: number,
  segs: number,
  a: Material,
  b: Material,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * TAU;
    const a1 = ((i + 1) / segs) * TAU;
    out.push(
      ...quad(
        [
          [Math.cos(a0) * r, Math.sin(a0) * r, z0],
          [Math.cos(a1) * r, Math.sin(a1) * r, z0],
          [Math.cos(a1) * r, Math.sin(a1) * r, z1],
          [Math.cos(a0) * r, Math.sin(a0) * r, z1],
        ],
        i % 2 === 0 ? a : b,
      ),
    );
  }
  return out;
}

function buildEnterprise(frame: number): Mesh {
  const mesh: Mesh = [];
  const f = Math.max(frame, 0);
  const spin = (f * Math.PI) / 16;

  // --- Weathered Radial Granite Circular Deck, Heritage Striped Curb & Wrought-Iron Safety Fence ---
  mesh.push(
    ...cylinder(0, 0, 0, 0.072, 1.92, 1.92, 24, GRANITE_CURB, { capBottom: true }),
    ...stripedCurb(1.88, 0.048, 0.102, 24, HERITAGE_CRIMSON, HERITAGE_CREAM),
    ...cylinder(0, 0, 0.078, 0.11, 1.79, 1.79, 24, GRANITE_DECK, { capBottom: true }),
    ...ringHoop(0, 0, 0.112, 1.66, 24, 0.026, ANTIQUE_BRASS, 0.014),
    // Perimeter low wrought-iron & brass deck guardrail with 12 stanchions
    ...ringHoop(0, 0, 0.255, 1.84, 24, 0.02, ANTIQUE_BRASS, 0.02),
    ...ringHoop(0, 0, 0.185, 1.84, 24, 0.014, GUNMETAL, 0.014),
  );
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const px = Math.cos(a) * 1.84;
    const py = Math.sin(a) * 1.84;
    mesh.push(...cylinder(px, py, 0.105, 0.27, 0.02, 0.018, 6, GUNMETAL));
    if (i % 3 === 0) {
      mesh.push(...bead([px, py, 0.295], 0.032, 0.034, frame >= 0 ? WARM_BULB : HERITAGE_CREAM));
    }
  }

  // --- Riveted Turntable Machinery Base, Cantilevered Box-Girder Lift Boom & Hydraulic Rams ---
  const machine: Mesh = [
    ...cylinder(0, 0, 0.11, 0.245, 0.68, 0.64, 16, GUNMETAL),
    ...ringHoop(0, 0, 0.245, 0.65, 16, 0.038, ANTIQUE_BRASS),
    ...cylinder(0, 0, 0.245, 0.395, 0.56, 0.46, 16, HERITAGE_NAVY),
    ...box([-0.34, 0.24, 0.12], [0.34, 0.72, 0.44], HERITAGE_CRIMSON),
    ...box([-0.36, 0.52, 0.14], [0.36, 0.76, 0.4], ANTIQUE_BRASS),
    // Lateral hydraulic pump cabinets with bronze vents
    ...box([-0.58, -0.22, 0.12], [-0.36, 0.26, 0.36], RIVETED_STEEL),
    ...box([0.36, -0.22, 0.12], [0.58, 0.26, 0.36], RIVETED_STEEL),
    ...box([-0.6, -0.14, 0.18], [-0.56, 0.16, 0.31], GUNMETAL),
    ...box([0.56, -0.14, 0.18], [0.6, 0.16, 0.31], GUNMETAL),
    // Heavy pivot trunnion cheeks supporting the inclined box-girder lift boom
    ...box([-0.24, 0.3, 0.34], [-0.14, 0.56, 0.6], GUNMETAL),
    ...box([0.14, 0.3, 0.34], [0.24, 0.56, 0.6], GUNMETAL),
    ...beam([0, 0.46, 0.38], [0, 0, ENTERPRISE_HUB_Z], 0.22, RIVETED_STEEL, 0.26),
    ...beam([-0.11, 0.46, 0.42], [-0.09, 0, ENTERPRISE_HUB_Z - 0.04], 0.042, HERITAGE_CRIMSON),
    ...beam([0.11, 0.46, 0.42], [0.09, 0, ENTERPRISE_HUB_Z - 0.04], 0.042, HERITAGE_CRIMSON),
    ...beam([0, 0.46, 0.52], [0, 0, ENTERPRISE_HUB_Z + 0.06], 0.05, ANTIQUE_BRASS),
    // Twin gleaming chrome & crimson telescoping hydraulic lift rams
    ...beam([-0.2, -0.28, 0.22], [-0.15, 0.14, 0.88], 0.078, HERITAGE_CRIMSON),
    ...beam([0.2, -0.28, 0.22], [0.15, 0.14, 0.88], 0.078, HERITAGE_CRIMSON),
    ...beam([-0.15, 0.14, 0.88], [-0.11, 0.06, 1.24], 0.048, CHROME),
    ...beam([0.15, 0.14, 0.88], [0.11, 0.06, 1.24], 0.048, CHROME),
  ];
  mesh.push(...rotateZ(machine, ENTERPRISE_AZIMUTH));

  // --- Ornate Sunburst Spinner Hubcap & Spoked Steel Wheel Truss ---
  const hub: Vec3 = [0, 0, ENTERPRISE_HUB_Z];
  const ca = Math.cos(ENTERPRISE_AZIMUTH);
  const sa = Math.sin(ENTERPRISE_AZIMUTH);
  const ny0 = Math.cos(ENTERPRISE_TILT);
  const nx = -ny0 * sa;
  const ny = ny0 * ca;
  const nz = Math.sin(ENTERPRISE_TILT);
  mesh.push(
    ...beam(
      [hub[0] - nx * 0.16, hub[1] - ny * 0.16, hub[2] - nz * 0.16],
      [hub[0] + nx * 0.15, hub[1] + ny * 0.15, hub[2] + nz * 0.15],
      0.36,
      HERITAGE_NAVY,
      0.36,
    ),
    ...bead(
      [hub[0] + nx * 0.17, hub[1] + ny * 0.17, hub[2] + nz * 0.17],
      0.18,
      0.16,
      ANTIQUE_BRASS,
    ),
    ...bead([hub[0] + nx * 0.24, hub[1] + ny * 0.24, hub[2] + nz * 0.24], 0.075, 0.075, WARM_BULB),
  );

  const segments = ENTERPRISE_CARS * 2;
  for (let i = 0; i < segments; i++) {
    const a0 = spin + (i / segments) * TAU;
    const a1 = spin + ((i + 1) / segments) * TAU;
    const o0 = enterpriseRim(a0, ENTERPRISE_RADIUS);
    const o1 = enterpriseRim(a1, ENTERPRISE_RADIUS);
    const m0 = enterpriseRim(a0, ENTERPRISE_RADIUS * 0.56);
    const m1 = enterpriseRim(a1, ENTERPRISE_RADIUS * 0.56);
    mesh.push(
      ...beam(o0, o1, 0.062, HERITAGE_CREAM),
      ...beam(
        [o0[0] - nx * 0.07, o0[1] - ny * 0.07, o0[2] - nz * 0.07],
        [o1[0] - nx * 0.07, o1[1] - ny * 0.07, o1[2] - nz * 0.07],
        0.044,
        RIVETED_STEEL,
      ),
      ...beam(m0, m1, 0.042, ANTIQUE_BRASS),
    );
  }

  // 16 radial steel spokes, golden web cross-bracing, chasing bulbs & 16 aerodynamic enclosed gondolas
  for (let i = 0; i < ENTERPRISE_CARS; i++) {
    const a = spin + (i / ENTERPRISE_CARS) * TAU;
    const p = enterpriseRim(a, ENTERPRISE_RADIUS);
    const inner = enterpriseRim(a, ENTERPRISE_RADIUS * 0.56);
    const nextInner = enterpriseRim(a + TAU / ENTERPRISE_CARS, ENTERPRISE_RADIUS * 0.56);
    const col = POD_COLOURS[i % POD_COLOURS.length]!;
    const lit = frame < 0 ? i % 2 === 0 : (i + f) % 3 !== 0;

    mesh.push(
      ...beam(hub, p, 0.05, HERITAGE_NAVY),
      ...beam(
        inner,
        enterpriseRim(a + TAU / ENTERPRISE_CARS, ENTERPRISE_RADIUS),
        0.028,
        ANTIQUE_BRASS,
      ),
      ...beam(nextInner, p, 0.024, RIVETED_STEEL),
      ...bead(
        [p[0] + nx * 0.055, p[1] + ny * 0.055, p[2] + nz * 0.055],
        0.03,
        0.03,
        lit ? WARM_BULB : ANTIQUE_BRASS,
      ),
    );

    const tangent = a + Math.PI / 2 + ENTERPRISE_AZIMUTH;
    const gx = p[0];
    const gy = p[1];
    const gz = p[2];
    mesh.push(
      // Twin pivot hanger yoke arms suspending the aerodynamic pod
      ...beam([gx, gy, gz + 0.025], [gx, gy, gz - 0.072], 0.038, GUNMETAL),
      // Sleek tapered heritage lacquered gondola fuselage + brass belt + reflective panoramic canopy
      ...orientedBox(gx, gy, gz - 0.13, 0.255, 0.18, 0.095, tangent, col),
      ...orientedBox(gx, gy, gz - 0.042, 0.268, 0.19, 0.028, tangent, ANTIQUE_BRASS),
      ...orientedBox(gx, gy, gz - 0.012, 0.22, 0.16, 0.108, tangent, POD_GLASS),
      ...orientedBox(gx, gy, gz + 0.092, 0.165, 0.14, 0.044, tangent, col),
      ...orientedBox(gx, gy, gz + 0.02, 0.042, 0.175, 0.112, tangent, CHROME),
    );
    if (frame >= 0) {
      mesh.push(
        ...sculptedRider(
          gx,
          gy,
          gz - 0.04,
          tangent,
          RIDER_SHIRTS[(i + 1) % RIDER_SHIRTS.length]!,
          HAIR_DARK,
        ),
      );
    }
  }

  return mesh;
}

export const model: RideModel = {
  key: 'rides/enterprise',
  frames: 9,
  build: (frame) => buildEnterprise(frame === 0 ? -1 : frame - 1),
};
