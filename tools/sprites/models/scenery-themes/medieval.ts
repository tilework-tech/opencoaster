import {
  beam,
  box,
  cylinder,
  loft,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  translateMesh,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, ellipsoid, line, turn } from './landmark-mesh';

const clamp = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/** Mossy weathered castle ashlar granite with running-bond mortar & subtle base dampness/moss. */
const castleStone: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 10.5;
    const row = Math.floor(course);
    const fz = course - row;
    const block = along * 4.5 + (row & 1) * 0.5;
    const col = Math.floor(block);
    const fx = block - col;
    const isVert = Math.abs(normal[2]) < 0.55;
    const mortarLine = isVert && (fz < 0.11 || fx < 0.085);
    const blockVar = (hash2(col, row, 101) - 0.5) * 30;
    const grit = (hash2(Math.floor(along * 46), Math.floor(pz * 46), 107) - 0.5) * 14;
    const mossN = hash2(Math.floor(along * 9), Math.floor(pz * 9), 113);
    const moss = pz < 0.42 && mossN > 0.62 ? (0.42 - pz) * 2.1 : 0;
    if (mortarLine) {
      return [clamp(88 - moss * 20), clamp(92 + moss * 14), clamp(96 - moss * 22)];
    }
    const bevel = isVert ? (fz > 0.86 ? 12 : fz < 0.22 ? -8 : 0) : 0;
    const r = 144 + blockVar + grit + bevel - moss * 44;
    const g = 142 + blockVar * 0.96 + grit + bevel + moss * 18;
    const b = 136 + blockVar * 0.9 + grit + bevel - moss * 42;
    return [clamp(r), clamp(g), clamp(b)];
  },
});

/** Warm dressed limestone quoins, battlements, corbels & trim stonework. */
const limestone: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grit = (hash2(Math.floor((x + y) * 44), Math.floor(pz * 44), 127) - 0.5) * 16;
    const seam = Math.abs(((((x - y) * 5) % 1) + 1) % 1) < 0.055 ? -18 : 0;
    const d = grit + seam;
    return [clamp(184 + d), clamp(176 + d * 0.96), clamp(158 + d * 0.9)];
  },
});

/** Deep weathered foundation cobble & plinth granite. */
const mortarPlinth: Material = material(ramp('stone'), {
  finish: 'masonry',
  levelBias: -0.5,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const cx = Math.floor((x + 2) * 7);
    const cy = Math.floor((y + 2) * 7);
    const stoneVar = (hash2(cx, cy, 131) - 0.5) * 26;
    const grit = (hash2(Math.floor(x * 48), Math.floor(y * 48 + pz * 32), 137) - 0.5) * 14;
    const d = stoneVar + grit;
    return [clamp(108 + d), clamp(106 + d * 0.96), clamp(102 + d * 0.92)];
  },
});

/** Weathered medieval slate-blue/charcoal overlapping roof shingles (zero electric neon cobalt). */
const slateShingle: Material = material(ramp('blue'), {
  finish: 'masonry',
  rgbShader: ([x, y, z], normal) => {
    const pz = z / PHYSICAL_Z;
    const along = Math.abs(normal[0]) > Math.abs(normal[1]) ? y : x;
    const course = pz * 16.5;
    const row = Math.floor(course);
    const fz = course - row;
    const shingle = along * 10 + (row & 1) * 0.5;
    const col = Math.floor(shingle);
    const fx = shingle - col;
    const scallop = fz < 0.16 || fx < 0.1;
    const tileVar = (hash2(col, row, 149) - 0.5) * 24;
    const grain = (hash2(Math.floor(x * 46), Math.floor(y * 46), 151) - 0.5) * 10;
    const d = (scallop ? -26 : fz > 0.82 ? 10 : 0) + tileVar + grain;
    return [clamp(68 + d * 0.8), clamp(82 + d * 0.9), clamp(104 + d)];
  },
});

/** Rough-hewn dark aged medieval oak timber. */
const oak: Material = material(ramp('wood'), {
  finish: 'wood',
  levelBias: -0.25,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 34), Math.floor(pz * 68), 157) - 0.5) * 22;
    const plank = Math.abs(((((x - y) * 9) % 1) + 1) % 1) < 0.07 ? -18 : 0;
    const d = grain + plank;
    return [clamp(94 + d), clamp(64 + d * 0.78), clamp(42 + d * 0.62)];
  },
});

/** Warm seasoned cedar carpentry & timber planking. */
const cedar: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const grain = (hash2(Math.floor((x + y) * 32), Math.floor(pz * 64), 163) - 0.5) * 20;
    const plank = Math.abs((((pz * 11) % 1) + 1) % 1) < 0.08 ? -18 : 0;
    const d = grain + plank;
    return [clamp(138 + d), clamp(98 + d * 0.82), clamp(62 + d * 0.65)];
  },
});

/** Warm hand-troweled wattle-and-daub Tudor lime plaster. */
const plaster: Material = material(ramp('animal-ivory'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const trowel = Math.sin((x + y) * 16 + pz * 14) * 7;
    const grit = (hash2(Math.floor(x * 46), Math.floor((y + pz) * 46), 167) - 0.5) * 14;
    const damp = pz < 0.35 ? (0.35 - pz) * -32 : 0;
    const d = trowel + grit + damp;
    return [clamp(204 + d), clamp(192 + d * 0.96), clamp(168 + d * 0.88)];
  },
});

/** Hammered dark wrought iron for portcullis, hinges, braziers & chains. */
const iron: Material = material(ramp('animal-slate'), {
  finish: 'metal',
  levelBias: -0.35,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const hammer = (hash2(Math.floor((x + y) * 44), Math.floor(pz * 44), 173) - 0.5) * 22;
    return [clamp(68 + hammer), clamp(72 + hammer), clamp(82 + hammer * 1.05)];
  },
});

/** Brushed knight plate-armor steel with cool specular sheen. */
const plateSteel: Material = material(ramp('steel'), {
  finish: 'metal',
  levelBias: 0.15,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const sheen = Math.sin(pz * 22 + (x - y) * 14) * 16;
    const grain = (hash2(Math.floor(x * 50), Math.floor((y + pz) * 50), 179) - 0.5) * 14;
    const d = sheen + grain;
    return [clamp(146 + d), clamp(154 + d), clamp(168 + d * 1.04)];
  },
});

/** Deep shadowed recess & leaded diamond-pane window glass. */
const darkWindow: Material = material(ramp('gloom'), {
  finish: 'glass',
  levelBias: -0.4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const d1 = Math.abs(((((x + y) * 16 + pz * 16) % 1) + 1) % 1);
    const d2 = Math.abs(((((x + y) * 16 - pz * 16) % 1) + 1) % 1);
    const lead = d1 < 0.12 || d2 < 0.12;
    if (lead) return [42, 40, 44];
    return [56, 62, 74];
  },
});

/** Deep woven medieval heraldic crimson wool. */
const crimson: Material = material(ramp('red'), {
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const weave = (hash2(Math.floor((x + y) * 56), Math.floor(pz * 56), 181) - 0.5) * 18;
    const fold = Math.sin((x - y) * 18 + pz * 8) * 12;
    const d = weave + fold;
    return [clamp(158 + d), clamp(44 + d * 0.45), clamp(42 + d * 0.42)];
  },
});

/** Woven natural cream tournament canvas fabric. */
const canvasCream: Material = material(ramp('animal-ivory'), {
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const weave = (hash2(Math.floor(x * 52), Math.floor((y + pz) * 52), 191) - 0.5) * 14;
    const fold = Math.sin(x * 22) * 10;
    const d = weave + fold;
    return [clamp(212 + d), clamp(200 + d * 0.95), clamp(174 + d * 0.88)];
  },
});

/** Burnished heraldic gilt brass. */
const gold: Material = material(ramp('yellow'), {
  finish: 'metal',
  levelBias: 0.15,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const sheen = Math.sin((x + y) * 18 + pz * 16) * 14;
    const grit = (hash2(Math.floor(x * 46), Math.floor(pz * 46), 193) - 0.5) * 14;
    const d = sheen + grit;
    return [clamp(212 + d), clamp(168 + d * 0.82), clamp(64 + d * 0.5)];
  },
});

/** Natural sunlit slate-teal medieval fountain water. */
const water: Material = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const r = Math.hypot(x, y);
    const rip = Math.sin(r * 38 - pz * 16) * 14;
    return [clamp(64 + rip), clamp(112 + rip), clamp(122 + rip)];
  },
});

const waterFoam: Material = material(ramp('foam'), {
  finish: 'glass',
  levelBias: 0.2,
  rgbShader: ([x, y, z]) => {
    const s = Math.sin((z / PHYSICAL_Z) * 42 + (x + y) * 20) * 14;
    return [clamp(188 + s), clamp(216 + s), clamp(224 + s * 0.8)];
  },
});

const emberBed: Material = material(ramp('red'), {
  fixedLevel: 4,
  rgbShader: ([x, y]) => {
    const glow = hash2(Math.floor(x * 64), Math.floor(y * 64), 197);
    if (glow > 0.65) return [242, 132, 34];
    if (glow > 0.3) return [196, 58, 22];
    return [74, 30, 24];
  },
});

const flameOuter: Material = material(ramp('orange'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const flick = Math.sin(pz * 28 + (x + y) * 20) * 18;
    return [clamp(238 + flick * 0.5), clamp(124 + flick), clamp(32 + flick * 0.4)];
  },
});

const flameInner: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const pz = z / PHYSICAL_Z;
    const flick = Math.cos(pz * 32 - (x - y) * 18) * 14;
    return [clamp(252), clamp(216 + flick), clamp(94 + flick)];
  },
});

const juniperSun = botanicalFoliageMaterial('grass', [22, 46, 22], [44, 78, 34], [78, 114, 48], {
  seed: 3201,
  zMin: 0.05,
  zMax: 0.75,
  freq: 15,
  canopyR: 0.35,
  fringe: 0.36,
});
const juniperDeep = botanicalFoliageMaterial('green', [16, 36, 18], [34, 62, 28], [60, 94, 40], {
  seed: 3202,
  zMin: 0.05,
  zMax: 0.75,
  freq: 15,
  canopyR: 0.35,
  fringe: 0.32,
});

/** Smooth 16-segment flared medieval slate-shingle turret spire with lead hip ribs & weathervane. */
function turretRoof(x = 0, y = 0, z = 0, radius = 0.45): Mesh {
  const profile: readonly [number, number][] = [
    [0, 1.02],
    [0.08, 0.94],
    [0.2, 0.7],
    [0.38, 0.44],
    [0.58, 0.22],
    [0.76, 0.055],
  ];
  return [
    // Carved timber eaves soffit collar
    ...cylinder(x, y, z - 0.03, z + 0.02, radius * 0.96, radius * 1.02, 16, oak),
    ...turn(
      x,
      y,
      profile.map(([dz, r]) => [z + dz, r * radius, slateShingle]),
      16,
    ),
    // 8 raised lead ridge-ribs converging to the apex
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return line(
        profile.map(([dz, r]) => [
          x + r * radius * Math.cos(a),
          y + r * radius * Math.sin(a),
          z + dz + 0.012,
        ]),
        0.018,
        iron,
      );
    }).flat(),
    // Turned brass spire finial & miniature pennon vane
    ...turn(
      x,
      y,
      [
        [z + 0.74, 0.048, iron],
        [z + 0.79, 0.032, gold],
        [z + 0.85, 0.052, gold],
        [z + 0.91, 0.014, gold],
      ],
      10,
    ),
  ];
}

/** 16-segment fortified round castle stone tower with corbel machicolations, arrow loops & merlons. */
function stoneTower(x: number, y: number, height: number): Mesh {
  return [
    ...turn(
      x,
      y,
      [
        [0, 0.425, mortarPlinth],
        [0.14, 0.395, castleStone],
        [0.26, 0.34, castleStone],
        [height - 0.32, 0.315, castleStone],
        [height - 0.24, 0.365, limestone],
        [height - 0.16, 0.415, castleStone],
        [height, 0.415, castleStone],
      ],
      16,
    ),
    // Carved stone corbel brackets beneath the parapet ring
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      const cx = x + 0.355 * Math.cos(a);
      const cy = y + 0.355 * Math.sin(a);
      return box(
        [cx - 0.032, cy - 0.032, height - 0.28],
        [cx + 0.032, cy + 0.032, height - 0.16],
        limestone,
      );
    }).flat(),
    // Alternating crenellated merlons with dressed limestone coping caps
    ...Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const mx = x + 0.342 * Math.cos(a);
      const my = y + 0.342 * Math.sin(a);
      return [
        ...box(
          [mx - 0.068, my - 0.068, height - 0.01],
          [mx + 0.068, my + 0.068, height + 0.165],
          castleStone,
        ),
        ...box(
          [mx - 0.074, my - 0.074, height + 0.16],
          [mx + 0.074, my + 0.074, height + 0.195],
          limestone,
        ),
      ];
    }).flat(),
    // Chamfered stone arrow slits with sills & warm interior torch flicker on upper loops
    ...[0.52, 1.28, 1.92].flatMap((z, idx) => [
      ...box(
        [x - 0.044, y + 0.308, z],
        [x + 0.044, y + 0.338, z + 0.24],
        idx === 1 ? flameOuter : darkWindow,
      ),
      ...box([x - 0.088, y + 0.285, z - 0.025], [x + 0.088, y + 0.35, z + 0.005], limestone),
      ...box([x + 0.302, y - 0.044, z + 0.08], [x + 0.335, y + 0.044, z + 0.3], darkWindow),
      ...box([x + 0.285, y - 0.086, z + 0.055], [x + 0.348, y + 0.086, z + 0.085], limestone),
    ]),
  ];
}

/** 13-voussoir dressed medieval stone gatehouse arch with projecting keystone. */
function stoneArch(cx: number, y: number, bottom: number, radius: number): Mesh {
  return Array.from({ length: 13 }, (_, i) => {
    const a = (i / 13) * Math.PI + 0.014;
    const b = ((i + 1) / 13) * Math.PI - 0.014;
    const isKey = i === 6;
    const thickness = isKey ? 0.21 : 0.175;
    const point = (angle: number, r: number, dy: number): Vec3 => [
      cx + r * Math.cos(angle),
      y + dy,
      bottom + r * Math.sin(angle),
    ];
    const panel = (dy: number): readonly [Vec3, Vec3, Vec3, Vec3] => [
      point(a, radius, dy),
      point(b, radius, dy),
      point(b, radius + thickness, dy),
      point(a, radius + thickness, dy),
    ];
    const front = panel(isKey ? 0.145 : 0.125);
    const back = panel(-0.165);
    const mat = isKey || i % 3 === 1 ? limestone : castleStone;
    return [
      ...quad(front, mat),
      ...quad(back, mat),
      ...loft([...front, front[0]!], [...back, back[0]!], mat),
    ];
  }).flat();
}

function keep(): Mesh {
  return [
    // Stepped cobble & ashlar castle foundation plinth
    ...box([-0.46, -0.44, 0], [2.46, 1.45, 0.1], mortarPlinth),
    ...box([0.2, -0.28, 0.09], [1.8, 0.96, 2.18], castleStone),
    // Molded corbel stringcourse & parapet walk
    ...box([0.16, -0.32, 1.94], [1.84, 1.05, 2.05], limestone),
    // Four flanking round stone towers — rear twin taller towers + front crenellated gate towers
    ...[-0.02, 1.99].flatMap((x) => stoneTower(x, 1.0, 2.66)),
    ...stoneTower(1.89, -0.02, 2.32),
    ...turretRoof(1.89, -0.02, 2.45, 0.43),
    ...stoneTower(0.0, -0.02, 2.38),
    ...turretRoof(0.0, -0.02, 2.5, 0.43),
    // Recessed Gothic-arched castle portal with studded oak gate & wrought-iron portcullis
    ...box([0.6, 0.93, 0.1], [1.4, 0.995, 0.68], oak),
    ...polygon(
      [
        [0.6, 0.99, 0.68],
        [1.4, 0.99, 0.68],
        [1.0, 0.995, 1.08],
      ],
      oak,
    ),
    ...stoneArch(1, 1.035, 0.67, 0.4),
    // Portcullis iron vertical & horizontal bars
    ...[0.7, 0.85, 1.0, 1.15, 1.3].flatMap((x) =>
      beam([x, 1.015, 0.14], [x, 1.015, 0.97 - Math.abs(x - 1) * 0.66], 0.03, iron),
    ),
    ...[0.35, 0.62].flatMap((z) => beam([0.62, 1.018, z], [1.38, 1.018, z], 0.028, iron)),
    // Flanking iron gatehouse wall torches with glowing flames
    ...[0.5, 1.5].flatMap((tx) => [
      ...beam([tx, 1.03, 0.66], [tx, 1.1, 0.88], 0.032, iron),
      ...ellipsoid([tx, 1.1, 0.94], [0.042, 0.042, 0.068], flameOuter, 8),
      ...ellipsoid([tx, 1.1, 0.96], [0.022, 0.022, 0.04], flameInner, 6),
    ]),
    // Battlement merlons across the central curtain wall
    ...[0.46, 0.78, 1.1, 1.42].flatMap((x) => [
      ...box([x, 0.89, 2.06], [x + 0.17, 1.06, 2.3], castleStone),
      ...box([x - 0.01, 0.88, 2.29], [x + 0.18, 1.07, 2.33], limestone),
    ]),
    // High rooftop oak flagpole & rippling crimson swallowtail castle banner
    ...cylinder(0.95, 0.36, 2.14, 3.5, 0.034, 0.024, 10, oak),
    ...ellipsoid([0.95, 0.36, 3.53], [0.048, 0.048, 0.056], gold, 8),
    ...polygon(
      [
        [0.95, 0.36, 3.46],
        [1.7, 0.44, 3.36],
        [1.42, 0.41, 3.24],
        [1.68, 0.44, 3.13],
        [0.95, 0.36, 3.17],
      ],
      crimson,
    ),
    // Draped heraldic tapestry shield banner above the gatehouse arch
    ...beam([0.78, 1.045, 1.77], [1.22, 1.045, 1.77], 0.03, gold),
    ...polygon(
      [
        [0.81, 1.03, 1.76],
        [1.19, 1.03, 1.76],
        [1.19, 1.055, 1.32],
        [1.0, 1.06, 1.24],
        [0.81, 1.055, 1.32],
      ],
      crimson,
    ),
    // Golden crown emblem on gate tapestry
    ...line(
      [
        [0.86, 1.065, 1.62],
        [0.93, 1.065, 1.46],
        [1.0, 1.065, 1.6],
        [1.07, 1.065, 1.46],
        [1.14, 1.065, 1.62],
      ],
      0.03,
      gold,
    ),
  ];
}

function drawbridge(): Mesh {
  return [
    ...[-0.32, 1.32].flatMap((x) => [
      ...box([x - 0.165, -0.32, 0], [x + 0.165, 0.29, 0.13], mortarPlinth),
      // Alternating dressed stone pier courses with projecting limestone quoins
      ...Array.from({ length: 5 }, (_, course) => {
        const z = 0.13 + course * 0.184;
        return box(
          [x - 0.148, -0.25, z],
          [x + 0.148, 0.22 + (course % 2) * 0.03, z + 0.175],
          course % 2 ? limestone : castleStone,
        );
      }).flat(),
      // Iron wall-anchor ring & heavy drawbridge hoist chain
      ...ellipsoid([x + (x < 0.5 ? -0.02 : 0.02), 0.26, 0.94], [0.04, 0.035, 0.04], iron, 8),
      ...beam(
        [x + (x < 0.5 ? -0.02 : 0.02), 0.27, 0.94],
        [x + (x < 0.5 ? -0.02 : 0.02), 0.42, 0.14],
        0.028,
        iron,
      ),
    ]),
    // 13-voussoir dressed stone arch + parapet cornice & crenellations
    ...stoneArch(0.5, 0.06, 0.85, 0.67),
    ...box([-0.36, -0.06, 1.54], [1.36, 0.22, 1.65], limestone),
    ...[-0.28, 0.08, 0.42, 0.78, 1.12].flatMap((mx) => [
      ...box([mx, -0.04, 1.65], [mx + 0.16, 0.2, 1.84], castleStone),
      ...box([mx - 0.01, -0.05, 1.83], [mx + 0.17, 0.21, 1.87], limestone),
    ]),
    // Raised iron-and-oak portcullis grille with bottom iron spikes
    ...[0.04, 0.27, 0.5, 0.73, 0.96].flatMap((x) => [
      ...beam([x, -0.06, 1.1], [x, -0.06, 1.44], 0.038, oak),
      ...cylinder(x, -0.06, 1.02, 1.1, 0, 0.024, 6, iron),
    ]),
    ...beam([-0.14, -0.06, 1.24], [1.14, -0.06, 1.24], 0.046, iron),
    ...beam([-0.14, -0.06, 1.4], [1.14, -0.06, 1.4], 0.042, iron),
  ];
}

function paladin(): Mesh {
  return [
    // Stepped stone monument plinth with brass inscription plaque
    ...box([-0.4, -0.42, 0], [0.42, 0.42, 0.12], mortarPlinth),
    ...box([-0.34, -0.36, 0.12], [0.36, 0.36, 0.23], castleStone),
    ...box([-0.36, -0.38, 0.22], [0.38, 0.38, 0.265], limestone),
    ...box([0.365, -0.14, 0.135], [0.39, 0.14, 0.21], gold),
    // Articulated armored legs (sabatons, greaves, knee poleyns, cuisses)
    ...[-0.125, 0.125].flatMap((y) => [
      ...ellipsoid([0.065, y, 0.31], [0.16, 0.085, 0.052], plateSteel, 12),
      ...line(
        [
          [-0.01, y, 0.33],
          [0.045, y, 0.6],
          [-0.045, y, 0.84],
        ],
        0.122,
        plateSteel,
      ),
      ...ellipsoid([0.062, y, 0.6], [0.068, 0.076, 0.078], limestone, 10),
    ]),
    // Sculpted waist tassets, fluted breastplate cuirass & golden belt
    ...turn(
      -0.04,
      0,
      [
        [0.78, 0.2, plateSteel],
        [0.88, 0.175, gold],
        [0.94, 0.185, plateSteel],
        [1.16, 0.235, plateSteel],
        [1.26, 0.155, plateSteel],
      ],
      14,
    ),
    // Sculpted visored armet helm with brow reinforce, visor slit & crimson horsehair plume
    ...ellipsoid([-0.035, 0, 1.4], [0.145, 0.155, 0.178], plateSteel, 14),
    ...box([0.078, -0.102, 1.395], [0.122, 0.102, 1.435], darkWindow),
    ...line(
      [
        [-0.06, 0, 1.56],
        [-0.2, 0, 1.58],
        [-0.33, 0, 1.46],
      ],
      0.085,
      crimson,
    ),
    // Layered shoulder pauldrons & armored vambrace arms
    ...[-1, 1].flatMap((side) => [
      ...ellipsoid([-0.04, side * 0.24, 1.21], [0.14, 0.125, 0.115], plateSteel, 12),
      ...beam([-0.03, side * 0.25, 1.15], [0.15, side * 0.25, 0.84], 0.1, plateSteel),
      ...ellipsoid([0.16, side * 0.25, 0.82], [0.06, 0.06, 0.06], iron, 8),
    ]),
    // Curved heraldic crimson heater shield with golden border & cross emblem
    ...polygon(
      [
        [0.205, 0.065, 1.05],
        [0.195, 0.425, 1.12],
        [0.218, 0.44, 0.83],
        [0.246, 0.305, 0.61],
        [0.233, 0.09, 0.78],
      ],
      crimson,
    ),
    ...line(
      [
        [0.216, 0.09, 1.03],
        [0.208, 0.41, 1.09],
        [0.227, 0.425, 0.835],
        [0.253, 0.302, 0.645],
        [0.242, 0.108, 0.785],
        [0.216, 0.09, 1.03],
      ],
      0.032,
      gold,
    ),
    ...beam([0.235, 0.26, 0.71], [0.222, 0.26, 1.03], 0.032, gold),
    ...beam([0.232, 0.15, 0.91], [0.222, 0.37, 0.91], 0.032, gold),
    // Grounded broadsword with fuller blade, gilded crossguard & wheel pommel
    ...beam([0.275, -0.26, 0.27], [0.185, -0.25, 0.86], 0.048, plateSteel, 0.022),
    ...beam([0.195, -0.38, 0.84], [0.195, -0.12, 0.84], 0.048, gold),
    ...beam([0.185, -0.25, 0.86], [0.175, -0.25, 0.97], 0.032, oak),
    ...ellipsoid([0.175, -0.25, 0.99], [0.042, 0.042, 0.042], gold, 8),
  ];
}

function standard(): Mesh {
  return [
    ...turn(
      -0.25,
      -0.04,
      [
        [0, 0.17, mortarPlinth],
        [0.09, 0.155, castleStone],
        [0.16, 0.11, limestone],
        [0.21, 0.075, iron],
      ],
      12,
    ),
    ...cylinder(-0.25, -0.04, 0.15, 1.64, 0.032, 0.026, 10, oak),
    // Turned brass spearhead finial & acorn-capped banner crossbar
    ...turn(
      -0.25,
      -0.04,
      [
        [1.62, 0.048, gold],
        [1.7, 0.056, gold],
        [1.82, 0.01, gold],
      ],
      10,
    ),
    ...beam([-0.34, -0.04, 1.52], [0.44, -0.04, 1.52], 0.046, gold),
    ...[-0.36, 0.45].flatMap((cx) => ellipsoid([cx, -0.04, 1.52], [0.04, 0.04, 0.04], gold, 8)),
    // Rippled double-layered crimson heraldic tapestry with golden border & wyvern emblem
    ...polygon(
      [
        [-0.215, -0.042, 1.5],
        [0.385, -0.032, 1.5],
        [0.395, 0.022, 0.65],
        [0.08, 0.038, 0.81],
        [-0.215, 0.02, 0.65],
      ],
      crimson,
    ),
    ...line(
      [
        [-0.215, 0.022, 0.65],
        [0.08, 0.04, 0.81],
        [0.395, 0.024, 0.65],
      ],
      0.026,
      gold,
    ),
    // Gold rampant wyvern heraldic crest
    ...polygon(
      [
        [-0.09, 0.002, 1.36],
        [0.115, 0.005, 1.225],
        [0.24, 0.002, 1.39],
        [0.18, 0.015, 1.095],
        [0.085, 0.015, 1.16],
        [-0.08, 0.015, 1.045],
      ],
      gold,
    ),
    ...line(
      [
        [-0.11, 0.018, 0.96],
        [0.03, 0.02, 0.91],
        [0.15, 0.02, 1.025],
        [0.12, 0.022, 1.195],
        [0.24, 0.022, 1.23],
      ],
      0.032,
      gold,
    ),
  ];
}

function battlement(): Mesh {
  return [
    // Deep recessed mortar core + staggered projecting dressed granite ashlar courses
    ...box([0.392, -0.49, 0], [0.456, 0.49, 0.78], mortarPlinth),
    ...Array.from({ length: 4 }, (_, row) =>
      Array.from({ length: 4 }, (_, col) => {
        const y = -0.49 + col * 0.25 + (row % 2) * 0.058;
        return box(
          [0.376, y, row * 0.178],
          [0.474, Math.min(0.49, y + 0.228), row * 0.178 + 0.158],
          (row + col) % 3 ? castleStone : limestone,
        );
      }).flat(),
    ).flat(),
    // Molded stringcourse coping + corbel teeth
    ...box([0.368, -0.49, 0.73], [0.482, 0.49, 0.822], limestone),
    ...[-0.36, -0.12, 0.12, 0.36].flatMap((y) =>
      box([0.468, y - 0.03, 0.67], [0.49, y + 0.03, 0.735], limestone),
    ),
    // Three stepped battlement merlons with chamfered coping caps
    ...[-0.49, -0.095, 0.296].flatMap((y) => [
      ...edge(y, y + 0.188, 0.812, 1.068, castleStone),
      ...box([0.368, y - 0.005, 1.065], [0.484, y + 0.193, 1.115], limestone),
    ]),
  ];
}

function guildhall(): Mesh {
  const profile: Vec3[] = [
    [-0.45, 0, 1.4],
    [-0.22, 0, 1.66],
    [0.5, 0, 2.3],
    [1.22, 0, 1.66],
    [1.45, 0, 1.4],
  ];
  return [
    // Mossy stone foundation plinth
    ...box([-0.42, -0.39, 0], [1.42, 0.43, 0.22], castleStone),
    // Ground floor recessed wattle-and-daub wall + overhanging jettied upper story
    ...box([-0.37, -0.33, 0.21], [1.37, 0.35, 0.78], plaster),
    ...box([-0.4, -0.35, 0.78], [1.4, 0.395, 1.42], plaster),
    // Carved oak jetty corbel brackets under the upper overhang
    ...[-0.32, 0.02, 0.36, 0.7, 1.04, 1.32].flatMap((x) =>
      beam([x, 0.34, 0.68], [x, 0.4, 0.8], 0.055, oak),
    ),
    ...polygon(
      profile.map(([x, , z]) => [x, 0.388, z]),
      plaster,
    ),
    // Heavy half-timbered oak sills, posts & diagonal Tudor braces
    ...[0.23, 0.78, 1.4].flatMap((z) => beam([-0.41, 0.402, z], [1.41, 0.402, z], 0.06, oak)),
    ...[-0.36, 0.23, 0.77, 1.36].flatMap((x) =>
      beam([x, 0.402, 0.22], [x, 0.402, 1.41], 0.068, oak),
    ),
    // Leaded diamond-pane mullioned windows with cedar shutters & sills
    ...[-0.31, 0.81].flatMap((x) => [
      ...beam([x, 0.404, 0.8], [x + 0.5, 0.404, 1.39], 0.048, oak),
      ...beam([x + 0.5, 0.404, 0.8], [x, 0.404, 1.39], 0.042, oak),
      ...box([x + 0.11, 0.398, 0.92], [x + 0.36, 0.432, 1.24], darkWindow),
      ...box([x + 0.08, 0.39, 0.885], [x + 0.39, 0.45, 0.925], cedar),
      ...beam([x + 0.235, 0.436, 0.92], [x + 0.235, 0.436, 1.24], 0.024, cedar),
      ...beam([x + 0.11, 0.436, 1.08], [x + 0.36, 0.436, 1.08], 0.022, cedar),
    ]),
    // Iron-banded arched oak market doorway & miniature hanging gilt guild sign
    ...box([0.27, 0.35, 0.21], [0.73, 0.41, 0.76], oak),
    ...beam([0.28, 0.415, 0.36], [0.72, 0.415, 0.36], 0.028, iron),
    ...beam([0.28, 0.415, 0.62], [0.72, 0.415, 0.62], 0.028, iron),
    ...beam([0.78, 0.41, 0.72], [0.95, 0.46, 0.72], 0.024, iron),
    ...box([0.82, 0.44, 0.56], [0.94, 0.47, 0.7], crimson),
    // Attic gable dormer window
    ...box([0.36, 0.395, 1.49], [0.64, 0.435, 1.8], darkWindow),
    ...beam([0.5, 0.44, 1.49], [0.5, 0.44, 1.8], 0.024, cedar),
    // Weathered slate-shingle pitched roof with ridge beam & carved oak bargeboards
    ...Array.from({ length: 8 }, (_, i) => {
      const y = -0.47 + i * 0.118;
      return loft(
        profile.map(([x, , z]) => [x, y, z]),
        profile.map(([x, , z]) => [x, y + 0.116, z]),
        slateShingle,
      );
    }).flat(),
    ...beam([0.5, -0.465, 2.31], [0.5, 0.465, 2.31], 0.056, oak),
    ...line(
      profile.map(([x, , z]) => [x, 0.455, z]),
      0.056,
      oak,
    ),
    // Stone chimney stack with corbeled chimney pot
    ...box([-0.24, -0.31, 1.5], [-0.03, -0.1, 2.08], castleStone),
    ...box([-0.26, -0.33, 2.06], [-0.01, -0.08, 2.13], limestone),
  ];
}

function fountain(): Mesh {
  return [
    // 16-segment molded stone basin with carved limestone coping & sunlit slate-teal water
    ...turn(
      0,
      0,
      [
        [0, 0.435, mortarPlinth],
        [0.06, 0.455, castleStone],
        [0.18, 0.425, castleStone],
        [0.22, 0.462, limestone],
        [0.24, 0.44, castleStone],
      ],
      16,
    ),
    ...cylinder(0, 0, 0.215, 0.228, 0.382, 0.382, 16, water),
    // Sculpted stone pedestal & scalloped upper basin
    ...turn(
      0,
      0,
      [
        [0.22, 0.14, castleStone],
        [0.34, 0.105, limestone],
        [0.52, 0.085, castleStone],
        [0.64, 0.265, castleStone],
        [0.72, 0.295, limestone],
        [0.74, 0.27, castleStone],
      ],
      16,
    ),
    ...cylinder(0, 0, 0.728, 0.74, 0.245, 0.245, 16, water),
    // Carved central pillar & gilded triple-crown finial
    ...turn(
      0,
      0,
      [
        [0.74, 0.095, castleStone],
        [0.88, 0.065, limestone],
        [0.98, 0.088, gold],
        [1.06, 0.055, gold],
        [1.11, 0.018, gold],
      ],
      12,
    ),
    // 3 graceful frothy parabolic water streams with splash rings
    ...[0.15, 2.24, 4.34].flatMap((a) => [
      ...line(
        [
          [0.255 * Math.cos(a), 0.255 * Math.sin(a), 0.745],
          [0.325 * Math.cos(a), 0.325 * Math.sin(a), 0.64],
          [0.36 * Math.cos(a), 0.36 * Math.sin(a), 0.44],
          [0.372 * Math.cos(a), 0.372 * Math.sin(a), 0.23],
        ],
        0.036,
        waterFoam,
      ),
      ...ellipsoid(
        [0.372 * Math.cos(a), 0.372 * Math.sin(a), 0.232],
        [0.045, 0.045, 0.016],
        waterFoam,
        7,
      ),
    ]),
  ];
}

function stocks(): Mesh {
  return [
    // Cobble base pad
    ...box([-0.44, -0.36, 0], [0.42, 0.42, 0.04], mortarPlinth),
    // Heavy bolted oak A-frame trestle legs & wrought-iron brackets
    ...[-0.36, 0.32].flatMap((x) => [
      ...box([x - 0.072, -0.32, 0.03], [x + 0.072, 0.39, 0.1], oak),
      ...beam([x, 0, 0.09], [x, 0, 0.81], 0.105, oak),
      ...beam([x, 0.01, 0.55], [x, 0.29, 0.09], 0.064, cedar),
      ...beam([x, -0.01, 0.52], [x, -0.25, 0.09], 0.058, cedar),
      ...box([x - 0.06, -0.06, 0.77], [x + 0.06, 0.06, 0.83], iron),
      ...ellipsoid([x, 0.1, 0.66], [0.032, 0.025, 0.032], iron, 8),
    ]),
    // Chamfered dual cedar stock boards with recessed semicircular neck/wrist cutouts
    ...box([-0.35, -0.065, 0.37], [0.315, 0.082, 0.585], cedar),
    ...box([-0.35, -0.062, 0.602], [0.315, 0.078, 0.76], cedar),
    ...[-0.225, -0.018, 0.19].flatMap((x) => [
      ...ellipsoid([x, 0.084, 0.59], [x === -0.018 ? 0.086 : 0.056, 0.022, 0.072], darkWindow, 12),
      ...ellipsoid([x, -0.068, 0.59], [x === -0.018 ? 0.086 : 0.056, 0.022, 0.072], darkWindow, 12),
    ]),
    // Forged iron hinge strap (left) & padlock hasp (right)
    ...box([-0.35, 0.078, 0.48], [-0.28, 0.108, 0.7], iron),
    ...box([0.255, 0.08, 0.5], [0.33, 0.115, 0.7], iron),
    ...ellipsoid([0.292, 0.12, 0.54], [0.038, 0.022, 0.044], gold, 8),
  ];
}

function brazier(): Mesh {
  return [
    // Forged iron tripod with flared lion-paw feet & bracing ring
    ...[0.2, 2.29, 4.39].flatMap((a) => [
      ...beam(
        [0.255 * Math.cos(a), 0.255 * Math.sin(a), 0.025],
        [0.125 * Math.cos(a), 0.125 * Math.sin(a), 0.49],
        0.066,
        iron,
      ),
      ...ellipsoid([0.26 * Math.cos(a), 0.26 * Math.sin(a), 0.03], [0.055, 0.055, 0.03], iron, 8),
    ]),
    // Bracing tripod collar ring
    ...cylinder(0, 0, 0.24, 0.28, 0.185, 0.185, 14, iron, { capTop: false }),
    // 14-segment riveted wrought-iron fire-basket bowl with brass stud collar
    ...turn(
      0,
      0,
      [
        [0.42, 0.11, iron],
        [0.52, 0.19, iron],
        [0.64, 0.26, iron],
        [0.71, 0.285, gold],
        [0.765, 0.295, iron],
      ],
      14,
    ),
    // Glowing red-orange charcoal ember mound
    ...cylinder(0, 0, 0.755, 0.785, 0.248, 0.235, 14, emberBed),
    // Organically layered flickering fire tongues (outer amber-orange + bright golden core)
    ...[
      [-0.105, 0.065, 1.14, 0.092],
      [0.085, 0.072, 1.24, 0.098],
      [0.025, -0.095, 1.16, 0.088],
      [0.0, 0.01, 1.32, 0.084],
    ].flatMap(([fx, fy, topZ, r], i) => [
      ...turn(
        fx!,
        fy!,
        [
          [0.76, r!, flameOuter],
          [0.92, r! * 0.76, flameOuter],
          [topZ!, 0, flameInner],
        ],
        8,
      ),
      ...(i === 3
        ? turn(
            fx!,
            fy!,
            [
              [0.78, 0.055, flameInner],
              [1.12, 0.025, flameInner],
              [1.24, 0, flameInner],
            ],
            8,
          )
        : []),
    ]),
  ];
}

function pavilion(): Mesh {
  return [
    // Dressed stone tournament platform with stepped curb
    ...box([-0.45, -0.45, 0], [1.45, 0.45, 0.085], castleStone),
    ...box([-0.42, -0.42, 0.082], [1.42, 0.42, 0.115], limestone),
    // Four turned oak pavilion posts with gilded caps & mounted heraldic shields
    ...[-0.31, 1.31].flatMap((x) =>
      [-0.315, 0.315].flatMap((y) => [
        ...cylinder(x, y, 0.11, 1.04, 0.048, 0.044, 10, oak),
        ...cylinder(x, y, 0.11, 0.2, 0.072, 0.06, 10, limestone),
        ...ellipsoid([x, y, 1.05], [0.055, 0.055, 0.045], gold, 8),
      ]),
    ),
    // Side & rear carved wooden railings
    ...beam([-0.31, -0.315, 0.48], [1.31, -0.315, 0.48], 0.042, cedar),
    ...[-0.31, 1.31].flatMap((x) => beam([x, -0.315, 0.48], [x, 0.315, 0.48], 0.042, cedar)),
    // 10-panel scalloped crimson-and-cream striped woven canvas tournament roof
    ...Array.from({ length: 10 }, (_, i) => {
      const x = -0.455 + i * 0.191;
      const mat = i % 2 ? canvasCream : crimson;
      const section = (dx: number): Vec3[] => [
        [dx, -0.455, 1.03],
        [dx, -0.28, 1.18],
        [dx, -0.1, 1.48],
        [dx, 0, 1.72],
        [dx, 0.1, 1.48],
        [dx, 0.28, 1.18],
        [dx, 0.455, 1.03],
      ];
      return [
        ...loft(section(x), section(x + 0.192), mat),
        // Fringed scalloped front valance
        ...polygon(
          [
            [x, 0.456, 1.045],
            [x + 0.192, 0.456, 1.045],
            [x + 0.096, 0.462, 0.89],
          ],
          mat,
        ),
      ];
    }).flat(),
    // Gilded ridge pole, end finials & central tournament pennant
    ...beam([-0.44, 0, 1.725], [1.44, 0, 1.725], 0.036, gold),
    ...[-0.44, 1.44].flatMap((x) => ellipsoid([x, 0, 1.74], [0.042, 0.042, 0.052], gold, 8)),
    ...cylinder(0.5, 0, 1.68, 2.12, 0.028, 0.022, 8, oak),
    ...ellipsoid([0.5, 0, 2.14], [0.04, 0.04, 0.04], gold, 8),
    ...polygon(
      [
        [0.5, 0, 2.11],
        [0.94, 0.065, 2.02],
        [0.5, 0, 1.92],
      ],
      crimson,
    ),
  ];
}

function rook(): Mesh {
  return [
    // Carved octagonal mossy stone & oak garden perch pedestal
    ...turn(
      0,
      0,
      [
        [0, 0.32, mortarPlinth],
        [0.12, 0.285, castleStone],
        [0.16, 0.24, limestone],
        [0.38, 0.19, oak],
        [0.45, 0.24, cedar],
        [0.49, 0.21, limestone],
      ],
      12,
    ),
    // Small botanical juniper foliage cluster nestled at the base of the perch
    ...leafCluster([-0.19, 0.16, 0.22], [0.11, 0.11, 0.09], juniperSun, juniperDeep, 3210, 7),
    // Sculpted layered emerald-plumage Juniper bird/rook
    ...ellipsoid([-0.04, 0, 0.65], [0.22, 0.155, 0.22], juniperSun, 14),
    ...ellipsoid([0.08, 0, 0.84], [0.118, 0.105, 0.125], juniperSun, 12),
    // Curved golden beak
    ...polygon(
      [
        [0.155, -0.055, 0.86],
        [0.34, 0, 0.805],
        [0.155, 0.055, 0.835],
      ],
      gold,
    ),
    // Sculpted fanned tail feathers & folded wings
    ...beam([-0.16, 0, 0.63], [-0.38, 0, 0.52], 0.072, juniperDeep),
    ...[-1, 1].flatMap((s) => [
      ...ellipsoid([-0.075, s * 0.12, 0.66], [0.165, 0.062, 0.098], juniperDeep, 10),
      ...ellipsoid([0.125, s * 0.09, 0.868], [0.025, 0.016, 0.025], darkWindow, 8),
    ]),
  ];
}

function lookout(): Mesh {
  return [
    // Dressed mossy cobble courtyard foundation
    ...box([-0.44, -0.44, 0], [1.44, 1.44, 0.1], mortarPlinth),
    ...box([-0.4, -0.4, 0.095], [1.4, 1.4, 0.13], castleStone),
    // Heavy chamfered oak lookout corner posts on stone footings
    ...[0.08, 0.94].flatMap((x) =>
      [0.08, 0.94].flatMap((y) => [
        ...box([x - 0.11, y - 0.11, 0.12], [x + 0.11, y + 0.11, 0.28], limestone),
        ...beam([x, y, 0.25], [x, y, 1.48], 0.135, oak),
      ]),
    ),
    // Crossed timber diagonal braces on all bays
    ...line(
      [
        [0.08, 0.94, 0.26],
        [0.94, 0.94, 1.18],
        [0.94, 0.08, 0.26],
      ],
      0.078,
      cedar,
    ),
    ...beam([0.08, 0.94, 1.18], [0.94, 0.94, 0.26], 0.068, cedar),
    // Timber plank lookout platform + defensive wooden railing balustrade
    ...box([-0.04, -0.04, 1.12], [1.06, 1.06, 1.37], cedar),
    ...box([-0.06, -0.06, 1.34], [1.08, 1.08, 1.4], oak),
    // 16-segment flared weathered slate-shingle lookout roof
    ...turretRoof(0.51, 0.51, 1.4, 0.79),
    // Lush botanical juniper shrubs flanking the lookout base (replacing low-poly spheres!)
    ...[-0.22, 1.22].flatMap((x, i) => [
      ...leafCluster([x, 1.14, 0.28], [0.23, 0.22, 0.24], juniperSun, juniperDeep, 3220 + i, 9),
      ...leafCluster(
        [x + (i ? -0.1 : 0.1), 1.05, 0.21],
        [0.15, 0.15, 0.16],
        juniperDeep,
        juniperDeep,
        3230 + i,
        8,
      ),
    ]),
    // Timber ladder with rails & 6 rungs leaning up to the platform
    ...translateMesh(beam([0.2, 0, 0.13], [0.2, 0, 1.16], 0.048, oak), 0, 1.02, 0),
    ...translateMesh(beam([0.4, 0, 0.13], [0.4, 0, 1.16], 0.048, oak), 0, 1.02, 0),
    ...[0.24, 0.4, 0.56, 0.72, 0.88, 1.04].flatMap((z) =>
      beam([0.19, 1.02, z], [0.41, 1.02, z], 0.036, cedar),
    ),
  ];
}

function splitRail(): Mesh {
  return [
    // Rough-hewn 10-segment rounded oak fence posts with iron collar bands & chamfered caps
    ...[-0.39, 0.385].flatMap((y) => [
      ...cylinder(0.42, y, 0, 0.88, 0.078, 0.068, 10, oak),
      ...cylinder(0.42, y, 0.88, 0.975, 0.068, 0, 10, cedar),
      ...cylinder(0.42, y, 0.67, 0.72, 0.074, 0.074, 10, iron),
    ]),
    // Twin hand-split rustic horizontal cedar/oak rails + diagonal brace
    ...beam([0.416, -0.49, 0.37], [0.413, 0.49, 0.43], 0.072, cedar),
    ...beam([0.419, -0.49, 0.715], [0.417, 0.49, 0.69], 0.08, oak),
    ...beam([0.417, -0.36, 0.41], [0.422, 0.35, 0.7], 0.048, cedar),
  ];
}

export const MEDIEVAL_MODELS = {
  'juniper-ridge-small': rook,
  'juniper-ridge-large': lookout,
  'juniper-ridge-wall': splitRail,
  'juniper-ridge-roof': turretRoof,
  'juniper-ridge-keep': keep,
  'juniper-ridge-drawbridge': drawbridge,
  'juniper-ridge-knight': paladin,
  'juniper-ridge-banner': standard,
  'juniper-ridge-battlement': battlement,
  'juniper-ridge-tudor': guildhall,
  'juniper-ridge-fountain': fountain,
  'juniper-ridge-stocks': stocks,
  'juniper-ridge-brazier': brazier,
  'juniper-ridge-pavilion': pavilion,
};
