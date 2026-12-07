import {
  beam,
  box,
  cylinder,
  loft,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateX,
  translateMesh,
} from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';
import { ellipsoid, glow } from './scenery-themes/landmark-mesh';

const SPRING_Z = 0.48;
const ARCH_STONES = 13;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Coursed warm weathered red-brick masonry for the park entrance gatehouse towers. */
const BRICK_MASONRY: Material = material(ramp('brick'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 20;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y) * 8.5 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const mortar = fz < 0.16 || fx < 0.1;
    const tone = (hash2(col, row, 19) - 0.5) * 26;
    const warm = (hash2(col, row, 53) - 0.5) * 14;
    if (mortar) return [96, 88, 78];
    const bevel = fz > 0.84 ? 12 : fz < 0.24 ? -10 : 0;
    return [
      clampByte(152 + tone + warm + bevel),
      clampByte(76 + tone * 0.75 + bevel * 0.8),
      clampByte(58 + tone * 0.6 - warm * 0.3 + bevel * 0.6),
    ];
  },
});

/** Dressed warm ashlar limestone for plinths, quoins, voussoirs & keystones. */
const ASHLAR_STONE: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 14;
    const row = Math.floor(course);
    const fz = course - row;
    const along = (x + y) * 6.0 + (row & 1) * 0.5;
    const col = Math.floor(along);
    const fx = along - col;
    const seam = fz < 0.12 || fx < 0.08;
    const grit = (hash2(Math.floor(x * 38), Math.floor(z * 38), 31) - 0.5) * 14;
    const block = (hash2(col, row, 47) - 0.5) * 18;
    const d = (seam ? -28 : fz > 0.85 ? 10 : 0) + grit + block;
    return [clampByte(174 + d), clampByte(166 + d * 0.96), clampByte(150 + d * 0.9)];
  },
});

const STONE_DARK: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const grit = (hash2(Math.floor((x + y) * 32), Math.floor(z * 32), 71) - 0.5) * 18;
    return [clampByte(126 + grit), clampByte(122 + grit), clampByte(116 + grit)];
  },
});

/** Weathered verdigris-patina heritage green copper/slate shingled roof. */
const COPPER_SHINGLES: Material = material(ramp('green'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const course = (z / PHYSICAL_Z) * 20;
    const row = Math.floor(course);
    const fz = course - row;
    const across = (x + y) * 11 + (row & 1) * 0.5;
    const col = Math.floor(across);
    const fx = across - col;
    const seam = fz < 0.16 || fx < 0.11;
    const tileVar = (hash2(col, row, 83) - 0.5) * 22;
    const patina = hash2(col, row, 97) > 0.65 ? 12 : 0;
    const d = (seam ? -30 : fz > 0.8 ? 12 : 0) + tileVar;
    return [
      clampByte(56 + d * 0.75 + patina * 0.4),
      clampByte(104 + d * 0.95 + patina),
      clampByte(84 + d * 0.85 + patina * 0.9),
    ];
  },
});

/** Oiled dark heritage oak timber with wood grain. */
const OAK_TIMBER: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 36), Math.floor(z * 18), 29) - 0.5) * 16;
    return [clampByte(92 + grain), clampByte(58 + grain * 0.85), clampByte(38 + grain * 0.7)];
  },
});

const WARM_TIMBER: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 34), Math.floor(z * 20), 61) - 0.5) * 16;
    return [clampByte(152 + grain), clampByte(116 + grain * 0.9), clampByte(74 + grain * 0.75)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 43) - 0.5) * 14;
    return [clampByte(194 + brush), clampByte(156 + brush * 0.9), clampByte(66 + brush * 0.6)];
  },
});

const WROUGHT_IRON: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const pit = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 11) - 0.5) * 12;
    return [clampByte(52 + pit), clampByte(58 + pit), clampByte(68 + pit)];
  },
});

const BRUSHED_STEEL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const streak = (hash2(Math.floor((x + y) * 40), Math.floor(z * 28), 37) - 0.5) * 16;
    return [clampByte(122 + streak), clampByte(132 + streak), clampByte(144 + streak)];
  },
});

const CRIMSON_ENAMEL: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 32), Math.floor((y + z) * 32), 73) - 0.5) * 12;
    return [clampByte(142 + grain), clampByte(38 + grain * 0.6), clampByte(42 + grain * 0.6)];
  },
});

const WARM_CREAM: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 36), Math.floor(z * 36), 59) - 0.5) * 10;
    return [clampByte(208 + grain), clampByte(198 + grain * 0.95), clampByte(176 + grain * 0.9)];
  },
});

const TELLER_GLASS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const warm = Math.max(0, Math.min(1, (0.37 - z / PHYSICAL_Z) * 4.5));
    const glint = Math.abs(((x + y) * 6 + z * 5) % 1) < 0.16 ? 38 : 0;
    return [
      clampByte(44 + warm * 64 + glint),
      clampByte(54 + warm * 52 + glint),
      clampByte(68 + warm * 16 + glint * 1.1),
    ];
  },
});

const LANTERN_GLOW: Material = glow('yellow');
const DARK_HAND: Material = material(ramp('gloom'));

/** Steep weathered copper-shingled gabled roof with carved timber bargeboards & ridge cresting. */
function gateRoof(
  width: number,
  depth: number,
  eave: number,
  ridge: number,
  withCrest = false,
): Mesh {
  const x = width / 2;
  const y = depth / 2;
  const peak = (end: number): Vec3 => [0, end, ridge];
  const out: Mesh = [
    ...beam([0, -y - 0.014, ridge + 0.008], [0, y + 0.014, ridge + 0.008], 0.032, ANTIQUE_BRASS),
  ];
  for (const side of [-1, 1]) {
    const edge = (end: number): Vec3 => [x * side, end, eave];
    out.push(
      ...quad([edge(-y), edge(y), peak(y), peak(-y)], COPPER_SHINGLES),
      ...beam([x * side, -y, eave - 0.006], [x * side, y, eave - 0.006], 0.024, OAK_TIMBER),
    );
    for (const end of [-y, y]) {
      out.push(...beam(edge(end), peak(end), 0.03, OAK_TIMBER));
    }
    for (let i = 1; i < 4; i++) {
      const t = i / 4;
      const seam = (end: number): Vec3 => [side * x * t, end, ridge + (eave - ridge) * t];
      out.push(...beam(seam(-y), seam(y), 0.012, ANTIQUE_BRASS));
    }
  }
  for (const end of [-y, y]) {
    out.push(
      ...polygon([[-x * 0.92, end, eave], [x * 0.92, end, eave], peak(end)], WARM_CREAM),
      ...beam([0, end, eave], [0, end, ridge - 0.01], 0.022, OAK_TIMBER),
      ...beam([-x * 0.46, end, eave], [0, end, eave + (ridge - eave) * 0.5], 0.018, OAK_TIMBER),
      ...beam([x * 0.46, end, eave], [0, end, eave + (ridge - eave) * 0.5], 0.018, OAK_TIMBER),
    );
  }
  if (withCrest) {
    for (let i = -2; i <= 2; i++) {
      const cy = i * (y * 0.36);
      out.push(...cylinder(0, cy, ridge + 0.015, ridge + 0.055, 0.01, 0.004, 6, ANTIQUE_BRASS));
    }
  }
  return out;
}

/** Molded 13-voussoir ashlar stone & brick archway with protruding carved keystone and wrought-iron fanlight. */
function arch(): Mesh {
  const mesh: Mesh = [];
  for (let i = 0; i < ARCH_STONES; i++) {
    const keystone = i === Math.floor(ARCH_STONES / 2);
    const section = (radius: number, angle: number, y: number): Vec3 => [
      radius * Math.cos(angle),
      y,
      SPRING_Z + radius * Math.sin(angle),
    ];
    const a = (i / ARCH_STONES) * Math.PI + 0.006;
    const b = ((i + 1) / ARCH_STONES) * Math.PI - 0.006;
    const inner = keystone ? 0.258 : 0.278;
    const outer = keystone ? 0.422 : 0.386;
    const halfY = keystone ? 0.21 : 0.194;
    const row = (y: number) => [
      section(inner, a, y),
      section(inner, b, y),
      section(outer, b, y),
      section(outer, a, y),
      section(inner, a, y),
    ];
    const stone = keystone || i % 2 === 0 ? ASHLAR_STONE : BRICK_MASONRY;
    mesh.push(
      ...loft(row(-halfY), row(halfY), stone),
      ...loft(row(-halfY).slice(0, 2), row(-halfY).slice(2, 4).reverse(), stone),
      ...loft(row(halfY).slice(0, 2), row(halfY).slice(2, 4).reverse(), stone),
    );
  }
  // Carved brass emblem boss on the keystone front & back
  for (const sy of [-1, 1]) {
    mesh.push(
      ...box(
        [-0.032, sy * 0.205, SPRING_Z + 0.32],
        [0.032, sy * 0.222, SPRING_Z + 0.38],
        ANTIQUE_BRASS,
      ),
    );
  }
  // Delicate wrought-iron fanlight scroll ring & radial spokes tucked in the upper arch opening
  for (let i = 1; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    mesh.push(
      ...beam(
        [Math.cos(a) * 0.16, 0, SPRING_Z + Math.sin(a) * 0.16],
        [Math.cos(a) * 0.28, 0, SPRING_Z + Math.sin(a) * 0.28],
        0.012,
        WROUGHT_IRON,
      ),
    );
  }
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI;
    const a1 = ((i + 1) / 8) * Math.PI;
    mesh.push(
      ...beam(
        [Math.cos(a0) * 0.21, 0, SPRING_Z + Math.sin(a0) * 0.21],
        [Math.cos(a1) * 0.21, 0, SPRING_Z + Math.sin(a1) * 0.21],
        0.014,
        WROUGHT_IRON,
      ),
    );
  }
  return mesh;
}

/** Flanking Victorian brick-and-ashlar ticket gatehouse turret with recessed window, quoins & copper roof. */
function ticketBooth(x: number): Mesh {
  const mesh: Mesh = [
    // Two-tier stepped ashlar stone base plinth
    ...box([-0.125, -0.225, 0], [0.125, 0.24, 0.042], STONE_DARK),
    ...box([-0.112, -0.208, 0.042], [0.112, 0.222, 0.082], ASHLAR_STONE),
    // Coursed red-brick tower shaft
    ...box([-0.098, -0.178, 0.082], [0.098, 0.188, 0.675], BRICK_MASONRY),
    // Moulded limestone belt course at arch springline & upper cornice
    ...box([-0.114, -0.2, 0.435], [0.114, 0.206, SPRING_Z], ASHLAR_STONE),
    ...box([-0.114, -0.202, 0.638], [0.114, 0.212, 0.678], ASHLAR_STONE),
    // Alternating dressed limestone corner quoins up both front & rear edges
    ...[0.11, 0.22, 0.33, 0.51, 0.59].flatMap((qz) => [
      ...box([-0.106, 0.155, qz], [-0.072, 0.196, qz + 0.055], ASHLAR_STONE),
      ...box([0.072, 0.155, qz], [0.106, 0.196, qz + 0.055], ASHLAR_STONE),
      ...box([-0.106, -0.186, qz], [-0.072, -0.145, qz + 0.055], ASHLAR_STONE),
      ...box([0.072, -0.186, qz], [0.106, -0.145, qz + 0.055], ASHLAR_STONE),
    ]),
    // Front (+y) recessed ticket teller window with oak frame, glowing glass, brass speaking grille & counter ledge
    ...box([-0.082, 0.182, 0.205], [0.082, 0.214, 0.388], OAK_TIMBER),
    ...box([-0.062, 0.206, 0.242], [0.062, 0.224, 0.365], TELLER_GLASS),
    ...box([-0.012, 0.22, 0.242], [0.012, 0.232, 0.368], WARM_CREAM),
    ...box([-0.062, 0.22, 0.296], [0.062, 0.232, 0.31], WARM_CREAM),
    // Brass ticket speaking bars & cantilevered timber counter shelf
    ...box([-0.042, 0.224, 0.246], [0.042, 0.236, 0.278], ANTIQUE_BRASS),
    ...box([-0.094, 0.212, 0.206], [0.094, 0.254, 0.238], WARM_TIMBER),
    ...box([-0.096, 0.248, 0.212], [0.096, 0.26, 0.232], ANTIQUE_BRASS),
    // Miniature sloped copper teller hood over the ticket window
    ...quad(
      [
        [-0.094, 0.188, 0.415],
        [0.094, 0.188, 0.415],
        [0.094, 0.258, 0.38],
        [-0.094, 0.258, 0.38],
      ],
      COPPER_SHINGLES,
    ),
    // Steep weathered copper-shingled turret roof & turned brass finial spire
    ...gateRoof(0.252, 0.448, 0.674, 0.842),
    ...cylinder(0, 0, 0.84, 0.905, 0.014, 0.005, 8, ANTIQUE_BRASS),
    ...ellipsoid([0, 0, 0.912], [0.022, 0.022, 0.024], ANTIQUE_BRASS, 6),
  ];
  return translateMesh(mesh, x, 0, 0);
}

/** Ornate Victorian turret clock mounted in a brass bezel with porcelain dial & wrought-iron hands. */
function clock(face: number): Mesh {
  const y = face * 0.222;
  const backA = Math.min(y - face * 0.055, y + face * 0.004);
  const backB = Math.max(y - face * 0.055, y + face * 0.004);
  const handY = y + face * 0.048;
  const out: Mesh = [
    // Carved timber clock dormer housing recessed cleanly behind the dial
    ...box([-0.105, backA, 0.895], [0.105, backB, 1.055], OAK_TIMBER),
    // Turned brass outer clock bezel projecting proudly from the dormer
    ...translateMesh(
      rotateX(cylinder(0, 0, -0.018, 0.018, 0.092, 0.092, 16, ANTIQUE_BRASS), Math.PI / 2, 0, 0),
      0,
      y + face * 0.018,
      0.985,
    ),
    // Crisp warm-cream porcelain clock face proud of the brass bezel
    ...translateMesh(
      rotateX(cylinder(0, 0, -0.022, 0.022, 0.072, 0.072, 16, WARM_CREAM), Math.PI / 2, 0, 0),
      0,
      y + face * 0.024,
      0.985,
    ),
    // Crisp wrought-iron clock hands (10:10 classic display angle) & center brass pin
    ...beam([0, handY, 0.985], [-0.028, handY, 1.03], 0.015, DARK_HAND),
    ...beam([0, handY, 0.985], [0.044, handY, 1.014], 0.014, DARK_HAND),
    ...box([-0.013, handY - 0.01, 0.972], [0.013, handY + 0.01, 0.998], ANTIQUE_BRASS),
  ];
  return out;
}

/**
 * Grand Victorian Park Entrance Gatehouse: flanking brick-and-ashlar ticket turrets with copper
 * shingled roofs & carriage lanterns, 13-voussoir stone archway with wrought-iron fanlight,
 * carved crimson-and-brass WELCOME marquee, twin turret clocks, and brushed-steel/brass turnstiles.
 */
export function parkEntranceMesh(frame: number): Mesh {
  const lanternGlow = frame % 2 === 0 ? LANTERN_GLOW : WARM_CREAM;
  const mesh: Mesh = [
    ...ticketBooth(-0.375),
    ...ticketBooth(0.375),
    ...arch(),
    // Upper brick-and-ashlar attic frieze bridging between the twin turrets
    ...box([-0.285, -0.188, 0.818], [0.285, 0.188, 0.905], BRICK_MASONRY),
    ...box([-0.3, -0.204, 0.888], [0.3, 0.204, 0.916], ASHLAR_STONE),
    // Grand central copper-shingled pavilion roof with ridge cresting & tall spire finial
    ...gateRoof(0.648, 0.436, 0.912, 1.175, true),
    ...clock(-1),
    ...clock(1),
    ...cylinder(0, 0, 1.17, 1.255, 0.018, 0.006, 8, ANTIQUE_BRASS),
    ...ellipsoid([0, 0, 1.265], [0.032, 0.032, 0.036], ANTIQUE_BRASS, 8),
  ];

  // Carved crimson-enamel & antique-brass WELCOME signboards + wrought-iron carriage lanterns on both faces
  for (const face of [-1, 1]) {
    const y = face * 0.204;
    mesh.push(
      // Moulded brass signboard frame & deep crimson enamel plaque
      ...box([-0.236, y - 0.022, 0.804], [0.236, y + 0.022, 0.896], ANTIQUE_BRASS),
      ...box([-0.212, y - 0.028, 0.818], [0.212, y + 0.028, 0.882], CRIMSON_ENAMEL),
      // Decorative brass corner rosettes on signboard
      ...[-0.218, 0.218].flatMap((rx) =>
        [0.816, 0.884].flatMap((rz) =>
          box(
            [rx - 0.012, y - 0.032, rz - 0.012],
            [rx + 0.012, y + 0.032, rz + 0.012],
            ANTIQUE_BRASS,
          ),
        ),
      ),
    );
    // Warm-lit raised lettering bars across the welcome plaque
    for (const x of [-0.156, -0.094, -0.032, 0.032, 0.094, 0.156]) {
      mesh.push(...box([x - 0.015, y - 0.033, 0.832], [x + 0.015, y + 0.033, 0.868], WARM_CREAM));
    }
    // Hanging Victorian wrought-iron bracket carriage lanterns on both ticket gatehouses
    for (const x of [-0.375, 0.375]) {
      const ly = face * 0.278;
      mesh.push(
        ...beam([x, face * 0.19, 0.535], [x, ly, 0.535], 0.02, WROUGHT_IRON),
        ...beam([x, face * 0.19, 0.475], [x, face * 0.255, 0.535], 0.015, WROUGHT_IRON),
        ...cylinder(x, ly, 0.455, 0.508, 0.026, 0.034, 6, lanternGlow),
        ...cylinder(x, ly, 0.508, 0.532, 0.04, 0.01, 6, WROUGHT_IRON),
        ...cylinder(x, ly, 0.444, 0.458, 0.012, 0.026, 6, ANTIQUE_BRASS),
      );
    }
  }

  // Brushed-steel & antique-brass entry turnstiles with ticket-reader caps & low wrought-iron dividers
  for (const x of [-0.198, 0.198]) {
    mesh.push(
      ...cylinder(x, 0.04, 0, 0.035, 0.046, 0.042, 8, WROUGHT_IRON, { capBottom: true }),
      ...cylinder(x, 0.04, 0.035, 0.215, 0.036, 0.032, 8, BRUSHED_STEEL),
      ...cylinder(x, 0.04, 0.215, 0.238, 0.042, 0.034, 8, ANTIQUE_BRASS),
      // Low wrought-iron rail connecting turnstile housing to gatehouse wall
      ...beam([x, 0.04, 0.18], [Math.sign(x) * 0.275, 0.04, 0.18], 0.018, WROUGHT_IRON),
    );
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.35;
      mesh.push(
        ...beam(
          [x, 0.04, 0.205],
          [x + Math.cos(a) * 0.106, 0.04 + Math.sin(a) * 0.106, 0.198],
          0.022,
          ANTIQUE_BRASS,
        ),
      );
    }
  }

  return mesh;
}
