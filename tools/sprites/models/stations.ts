import { beam, box, cylinder, material, PHYSICAL_Z, polygon, quad, rotateZ } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { RIDE_CATALOG } from '../../../src/sim/rides/ride-types';
import type { RideCategory } from '../../../src/sim/rides/ride-types';
import { hash2 } from '../noise';
import { ramp, worldRamp } from '../palette';
import { ellipsoid, glow, paint, turn } from './scenery-themes/landmark-mesh';

const STEEL = material(ramp('steel'), { finish: 'metal' });
const IRON = material(ramp('steel'), { finish: 'metal', levelBias: -2 });
const WOOD = material(ramp('wood'), { finish: 'wood' });
const WOOD_DARK = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const TIMBER = material(ramp('timber'), { finish: 'wood' });
const BRICK = material(ramp('brick'), { finish: 'masonry' });
const WHITE = material(ramp('white'));
const CREAM = material(ramp('animal-ivory'));
const RED = material(ramp('red'));
const ORANGE = material(ramp('orange'));
const COPPER = material(ramp('orange'), { finish: 'metal' });
const VERDIGRIS = material(ramp('signal'), { finish: 'metal', levelBias: -1 });
const YELLOW = material(ramp('yellow'));
const BRASS = material(ramp('yellow'), { finish: 'metal' });
const BLUE = material(ramp('blue'));
const GREEN = material(ramp('green'));
const PURPLE = material(ramp('purple'));
const WATER = material(ramp('glass'), { finish: 'glass' });
const PALE_GLASS = material(ramp('foam'), { finish: 'glass', levelBias: 1 });
const STONE = material(ramp('stone'), { finish: 'masonry' });
const STONE_DARK = material(ramp('stone'), { finish: 'masonry', levelBias: -1 });
const GLOOM = material(ramp('gloom'), { fixedLevel: 1 });
const GOLD = glow('yellow');
const LETTER = material(ramp('white'), { fixedLevel: 4 });
const WINDOW = material(ramp('glass'), { fixedLevel: 2 });
const GREEN_GLOW = material(ramp('green'), { fixedLevel: 4 });

const TILED_ROOFS = new Map<Material, Material>();
function tiledRoof(color: Material): Material {
  const cached = TILED_ROOFS.get(color);
  if (cached) return cached;
  const roof = material(color.ramp, {
    shader: ([x, y, z], level) => {
      const course = (z / PHYSICAL_Z - 0.54) * 16;
      const row = Math.floor(course);
      const tile = (x + y) * 9 + (row & 1) * 0.5;
      const seam = tile - Math.floor(tile);
      return masonryShade(color, level, tile, course, seam < 0.1);
    },
  });
  TILED_ROOFS.set(color, roof);
  return roof;
}

function masonryShade(color: Material, level: number, x: number, y: number, seam: boolean): number {
  const shades = worldRamp(color.ramp);
  const edge = y - Math.floor(y);
  const tone = hash2(Math.floor(x), Math.floor(y), 31);
  const relief = seam || edge < 0.14 ? -3 : edge < 0.27 ? 1 : 0;
  const shade = level * 2 - 1 + Math.round((tone - 0.5) * 3) + relief;
  return shades[Math.max(0, Math.min(shades.length - 1, shade))]!;
}

const BRICK_WALL = material(BRICK.ramp, {
  finish: 'masonry',
  shader: ([x, y, z], level) => {
    const course = (z / PHYSICAL_Z) * 14;
    const brick = (x + y) * 6.5 + (Math.floor(course) & 1) * 0.5;
    return masonryShade(BRICK, level, brick, course, brick - Math.floor(brick) < 0.1);
  },
});

const TIMBER_WALL = material(WOOD.ramp, {
  finish: 'wood',
  shader: ([x, y, z], level) => {
    const shades = worldRamp(WOOD.ramp);
    const board = (x + y) * 10;
    const seam = board - Math.floor(board);
    const grain = hash2(Math.floor(board), Math.floor((z / PHYSICAL_Z) * 18), 47);
    const relief = seam < 0.12 ? -2.6 : seam < 0.22 ? 1.0 : 0;
    const idx = Math.round(level * 2 - 1 + relief + (grain - 0.5) * 2);
    return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
  },
});

const CLAPBOARD_WALL = material(WHITE.ramp, {
  shader: ([x, y, z], level) => {
    const shades = worldRamp(WHITE.ramp);
    const course = (z / PHYSICAL_Z) * 16;
    const frac = course - Math.floor(course);
    const grain = hash2(Math.floor((x + y) * 14), Math.floor(course), 17);
    const lap = frac < 0.16 ? -2.2 : frac > 0.8 ? 0.8 : 0;
    const idx = Math.round(level * 2 - 1 + lap + (grain - 0.5) * 1.4);
    return shades[Math.max(0, Math.min(shades.length - 1, idx))]!;
  },
});

const STONE_WALL = material(STONE.ramp, {
  finish: 'masonry',
  shader: ([x, y, z], level) => {
    const course = (z / PHYSICAL_Z) * 11;
    const block = (x + y) * 5 + (Math.floor(course) & 1) * 0.5;
    return masonryShade(STONE, level, block, course, block - Math.floor(block) < 0.09);
  },
});

interface CategorySpec {
  wall: Material;
  post: Material;
  trim: Material;
  roof: Material;
  sign: Material;
  styleKind: 'victorian' | 'industrial' | 'timber' | 'railway' | 'nautical';
}

const CATEGORY_STYLE: Record<string, CategorySpec> = {
  gentle: {
    wall: BRICK_WALL,
    post: CREAM,
    trim: STONE,
    roof: RED,
    sign: YELLOW,
    styleKind: 'victorian',
  },
  thrill: {
    wall: STONE_WALL,
    post: IRON,
    trim: STEEL,
    roof: ORANGE,
    sign: PURPLE,
    styleKind: 'industrial',
  },
  coaster: {
    wall: TIMBER_WALL,
    post: TIMBER,
    trim: WOOD_DARK,
    roof: WOOD,
    sign: YELLOW,
    styleKind: 'timber',
  },
  transport: {
    wall: BRICK_WALL,
    post: CREAM,
    trim: STONE,
    roof: BLUE,
    sign: WHITE,
    styleKind: 'railway',
  },
  water: {
    wall: CLAPBOARD_WALL,
    post: WHITE,
    trim: TIMBER,
    roof: BLUE,
    sign: WATER,
    styleKind: 'nautical',
  },
};

export const STATION_CATEGORIES = Array.from(
  new Set(
    Object.values(RIDE_CATALOG)
      .map((ride) => ride.category)
      .filter((category) => !['shop', 'stall', 'facility'].includes(category)),
  ),
) as RideCategory[];

function arch(x: number, y: number, spring: number, radius: number): Vec3[] {
  return Array.from({ length: 9 }, (_, i) => {
    const a = (i * Math.PI) / 8;
    return [x + Math.cos(a) * radius, y, spring + Math.sin(a) * radius];
  });
}

function archedWindow(y: number, frameMat: Material, shutterMat?: Material): Mesh {
  const spring = 0.36;
  const rim = arch(0, y, spring, 0.115);
  const pane = arch(0, y + 0.005, spring, 0.085);
  const out: Mesh = [
    ...polygon([[0.115, y, 0.24], ...rim, [-0.115, y, 0.24]], frameMat),
    ...polygon([[0.085, y + 0.005, 0.262], ...pane, [-0.085, y + 0.005, 0.262]], WINDOW),
    // Projecting stone window sill
    ...box([-0.132, y - 0.016, 0.232], [0.132, y + 0.026, 0.262], frameMat),
    // Crisp muntin crossbars & glass specular reflection
    ...box([-0.008, y + 0.002, 0.26], [0.008, y + 0.014, 0.442], WHITE),
    ...box([-0.084, y + 0.002, 0.335], [0.084, y + 0.014, 0.35], WHITE),
    ...box([-0.062, y + 0.005, 0.368], [-0.024, y + 0.013, 0.408], PALE_GLASS),
  ];
  if (shutterMat) {
    // Decorative side shutters & tiny window flower box
    out.push(
      ...box([-0.165, y - 0.005, 0.26], [-0.116, y + 0.015, 0.425], shutterMat),
      ...box([0.116, y - 0.005, 0.26], [0.165, y + 0.015, 0.425], shutterMat),
      ...box([-0.11, y + 0.012, 0.195], [0.11, y + 0.042, 0.235], WOOD_DARK),
      ...box([-0.095, y + 0.016, 0.235], [0.095, y + 0.04, 0.258], GREEN),
      ...box([-0.075, y + 0.02, 0.255], [-0.045, y + 0.038, 0.275], RED),
      ...box([0.045, y + 0.02, 0.255], [0.075, y + 0.038, 0.275], YELLOW),
    );
  }
  return out;
}

/** Circular brass-rimmed nautical porthole window for water ride stations. */
function portholeWindow(y: number): Mesh {
  const out: Mesh = [];
  const cx = 0;
  const cz = 0.34;
  const outer = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return [cx + Math.cos(a) * 0.11, y + 0.005, cz + Math.sin(a) * 0.11] as Vec3;
  });
  const inner = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return [cx + Math.cos(a) * 0.078, y + 0.01, cz + Math.sin(a) * 0.078] as Vec3;
  });
  out.push(
    ...polygon(outer, BRASS),
    ...polygon(inner, WINDOW),
    ...box([-0.075, y + 0.008, cz - 0.008], [0.075, y + 0.016, cz + 0.008], BRASS),
    ...box([-0.008, y + 0.008, cz - 0.075], [0.008, y + 0.016, cz + 0.075], BRASS),
    ...box([-0.045, y + 0.011, cz + 0.02], [-0.015, y + 0.016, cz + 0.052], PALE_GLASS),
  );
  return out;
}

/** Compact wall-mounted Victorian station lantern sconce. */
function wallLantern(x: number, y: number, z: number, glowMat: Material): Mesh {
  return [
    ...box([x - 0.012, y - 0.014, z - 0.02], [x + 0.012, y + 0.024, z], IRON),
    ...cylinder(x, y + 0.024, z - 0.01, z + 0.042, 0.018, 0.022, 6, glowMat),
    ...cylinder(x, y + 0.024, z + 0.042, z + 0.062, 0.028, 0.006, 6, IRON),
  ];
}

/** Air-gate / turnstile entry bars inside the station archway threshold. */
function stationAirGate(part: 'entrance' | 'exit', railMat: Material): Mesh {
  const out: Mesh = [];
  // Two brass/iron turnstile stanchions framing the walk-through deck
  for (const sx of [-1, 1]) {
    const px = sx * 0.145;
    out.push(
      ...box([px - 0.016, -0.04, 0.06], [px + 0.016, 0.04, 0.25], IRON),
      ...box([px - 0.02, -0.02, 0.25], [px + 0.02, 0.02, 0.27], BRASS),
    );
  }
  if (part === 'entrance') {
    // Classic rotary turnstile arms welcoming boarding guests
    out.push(
      ...beam([-0.135, 0, 0.19], [0.06, 0.05, 0.19], 0.014, railMat),
      ...beam([-0.135, 0, 0.19], [0.05, -0.06, 0.19], 0.014, railMat),
      ...beam([0.135, 0, 0.2], [0.04, 0.02, 0.2], 0.014, railMat),
    );
  } else {
    // Twin one-way swinging exit half-gates
    out.push(
      ...box([-0.13, -0.012, 0.11], [-0.025, 0.012, 0.22], railMat),
      ...box([0.025, -0.012, 0.11], [0.13, 0.012, 0.22], railMat),
    );
  }
  return out;
}

const GLYPHS = {
  I: [7, 2, 2, 2, 7],
  N: [5, 7, 7, 7, 5],
  O: [7, 5, 5, 5, 7],
  U: [5, 5, 5, 5, 7],
  T: [7, 2, 2, 2, 2],
};

function marquee(part: 'entrance' | 'exit', color: Material, y = 0.362, zBottom = 0.51): Mesh {
  const spacing = 0.024;
  const text = part === 'entrance' ? (['I', 'N'] as const) : (['O', 'U', 'T'] as const);
  const width = text.length * 4 - 1;
  const zTop = zBottom + 0.156;
  const bulbMat = part === 'entrance' ? GOLD : GREEN_GLOW;
  const mesh: Mesh = [
    // Moulded outer signboard frame with upper & lower cornices
    ...box([-0.245, y - 0.008, zBottom - 0.012], [0.245, y + 0.046, zBottom], BRASS),
    ...box([-0.245, y - 0.008, zTop], [0.245, y + 0.046, zTop + 0.014], BRASS),
    ...box([-0.242, y, zBottom], [0.242, y + 0.042, zTop], color),
    // Recessed dark placard face
    ...box([-0.224, y + 0.041, zBottom + 0.014], [0.224, y + 0.048, zTop - 0.014], GLOOM),
  ];
  // Warm marquee chase bulbs framing left & right ends
  for (const x of [-0.195, 0.195]) {
    for (const dz of [0.036, 0.078, 0.12]) {
      mesh.push(
        ...box(
          [x - 0.014, y + 0.047, zBottom + dz - 0.012],
          [x + 0.014, y + 0.056, zBottom + dz + 0.012],
          bulbMat,
        ),
      );
    }
  }
  text.forEach((letter, i) => {
    GLYPHS[letter].forEach((mask, row) => {
      for (let col = 0; col < 3; col++) {
        if (!(mask & (1 << (2 - col)))) continue;
        const x = (i * 4 + col - width / 2) * spacing;
        const z = zBottom + 0.106 - row * 0.017;
        mesh.push(...box([x, y + 0.047, z], [x + spacing, y + 0.055, z + 0.017], LETTER));
      }
    });
  });
  return mesh;
}

/**
 * Architectural station house for each ride category: stepped stone platform, timber deck,
 * air-gate turnstiles, textured masonry/timber walls, framed windows, warm lanterns, gable
 * trusses, tiled/ribbed pitched canopy roof, and illuminated IN/OUT marquee.
 * Carefully sized within RIDE_HUT_SPRITE_BOUNDS (width <= 64, anchor.y <= 48, bottom <= 16).
 */
export function stationHutMesh(category: RideCategory, part: 'entrance' | 'exit'): Mesh {
  const spec = CATEGORY_STYLE[category] ?? CATEGORY_STYLE.gentle;
  const roofBase = part === 'exit' ? GREEN : spec.roof;
  const roof = tiledRoof(roofBase);
  const sign = marquee(part, part === 'exit' ? WHITE : spec.sign);
  const lampGlow = part === 'entrance' ? GOLD : GREEN_GLOW;

  const mesh: Mesh = [
    // Stepped ashlar stone platform base + warm boarded timber walk-through deck
    ...box([-0.41, -0.4, 0], [0.41, 0.4, 0.032], STONE_DARK),
    ...box([-0.385, -0.375, 0.032], [0.385, 0.375, 0.058], STONE),
    ...box([-0.31, -0.35, 0.058], [0.31, 0.35, 0.068], WOOD_DARK),
    // Boarding threshold strips & air-gate turnstile inside the arch
    ...box([-0.18, -0.36, 0.058], [0.18, -0.31, 0.072], TIMBER),
    ...box([-0.18, 0.31, 0.058], [0.18, 0.36, 0.072], TIMBER),
    ...stationAirGate(part, spec.styleKind === 'industrial' ? STEEL : BRASS),

    // Main side walls flanking the walk-through tunnel
    ...box([-0.355, -0.34, 0.058], [-0.175, 0.34, 0.565], spec.wall),
    ...box([0.175, -0.34, 0.058], [0.355, 0.34, 0.565], spec.wall),

    // Moulded lower plinth wainscot & upper cornice belt along side walls
    ...box([-0.368, -0.35, 0.058], [-0.345, 0.35, 0.125], spec.trim),
    ...box([0.345, -0.35, 0.058], [0.368, 0.35, 0.125], spec.trim),
    ...box([-0.372, -0.355, 0.53], [-0.342, 0.355, 0.57], spec.post),
    ...box([0.342, -0.355, 0.53], [0.372, 0.355, 0.57], spec.post),

    // Side windows tailored to category character
    ...(spec.styleKind === 'nautical'
      ? [
          ...rotateZ(portholeWindow(0.355), Math.PI / 2),
          ...rotateZ(portholeWindow(0.355), -Math.PI / 2),
        ]
      : [
          ...rotateZ(
            archedWindow(0.355, spec.trim, spec.styleKind === 'victorian' ? roofBase : undefined),
            Math.PI / 2,
          ),
          ...rotateZ(
            archedWindow(0.355, spec.trim, spec.styleKind === 'victorian' ? roofBase : undefined),
            -Math.PI / 2,
          ),
        ]),

    // Illuminated IN / OUT marquees on both front and back gables
    ...sign,
    ...rotateZ(sign, Math.PI),
  ];

  // Front (+y) and back (-y) arched portals, corner quoins/pilasters, gable trusses, and lanterns.
  for (const ySign of [-1, 1]) {
    const y = ySign * 0.342;
    const opening = arch(0, y, 0.34, 0.175);
    const trimArch = arch(0, ySign * 0.354, 0.34, 0.214);
    const innerArch = arch(0, ySign * 0.354, 0.34, 0.175);

    // Spandrel wall above the arch + carved stone/timber voussoirs with keystone
    for (let i = 0; i < opening.length - 1; i++) {
      const [a, b] = [opening[i]!, opening[i + 1]!];
      const voussoirMat = i === 3 || i === 4 ? CREAM : i % 2 === 0 ? spec.trim : spec.post;
      mesh.push(
        ...quad([a, b, [b[0], y, 0.565], [a[0], y, 0.565]], spec.wall),
        ...quad([innerArch[i]!, innerArch[i + 1]!, trimArch[i + 1]!, trimArch[i]!], voussoirMat),
      );
    }

    // Gable pediment triangle + decorative exposed gable truss timbers
    mesh.push(
      ...polygon(
        [
          [-0.355, y, 0.565],
          [0.355, y, 0.565],
          [0, y, 0.855],
        ],
        spec.styleKind === 'timber' ? WOOD_DARK : spec.post,
      ),
      // Gable king-post and diagonal struts
      ...beam([0, ySign * 0.352, 0.67], [0, ySign * 0.352, 0.85], 0.024, spec.trim),
      ...beam([-0.24, ySign * 0.352, 0.57], [0, ySign * 0.352, 0.78], 0.02, spec.trim),
      ...beam([0.24, ySign * 0.352, 0.57], [0, ySign * 0.352, 0.78], 0.02, spec.trim),
    );

    // Railway depot gets a miniature classic station clock in the gable peak!
    if (spec.styleKind === 'railway') {
      const cy = ySign * 0.36;
      mesh.push(
        ...box([-0.052, cy - 0.008, 0.72], [0.052, cy + 0.008, 0.81], BRASS),
        ...box([-0.04, cy - 0.012, 0.732], [0.04, cy + 0.012, 0.798], WHITE),
        ...box([-0.006, cy - 0.015, 0.76], [0.006, cy + 0.015, 0.792], IRON),
        ...box([0, cy - 0.015, 0.76], [0.026, cy + 0.015, 0.77], IRON),
      );
    }

    // Arch jambs, corner pilasters/quoins, and twin glowing station lanterns
    for (const xSign of [-1, 1]) {
      const jambX = xSign * 0.194;
      mesh.push(
        ...box([jambX - 0.022, y - 0.015, 0.058], [jambX + 0.022, y + 0.015, 0.345], spec.trim),
      );

      if (spec.styleKind === 'industrial' || spec.styleKind === 'timber') {
        // Full-height riveted steel I-beam or heavy notched timber corner pilaster
        const cx = xSign * 0.345;
        mesh.push(
          ...box([cx - 0.032, y - 0.024, 0.058], [cx + 0.032, y + 0.024, 0.575], spec.post),
          ...beam([cx, ySign * 0.365, 0.44], [xSign * 0.42, ySign * 0.365, 0.56], 0.022, spec.trim),
        );
      } else {
        // Alternating dressed stone quoins up the corners
        for (let row = 0; row < 5; row++) {
          const z = 0.078 + row * 0.092;
          const reach = row % 2 === 0 ? 0.072 : 0.045;
          const qx = xSign * (0.355 - reach / 2);
          mesh.push(
            ...box([qx - reach / 2, y - 0.02, z], [qx + reach / 2, y + 0.02, z + 0.075], spec.trim),
          );
        }
      }

      // Twin glowing station sconces flanking the entry archway
      const lanternMesh = wallLantern(xSign * 0.275, 0.355, 0.39, lampGlow);
      mesh.push(...(ySign === 1 ? lanternMesh : rotateZ(lanternMesh, Math.PI)));
    }
  }

  // Deep overhanging pitched canopy roof with exposed rafter tails, bargeboards, and ridge cresting.
  for (const side of [-1, 1]) {
    const x = side * 0.438;
    mesh.push(
      ...quad(
        [
          [x, -0.425, 0.55],
          [x, 0.425, 0.55],
          [0, 0.425, 0.885],
          [0, -0.425, 0.885],
        ],
        roof,
      ),
      // Eaves gutter / fascia beam
      ...beam([x, -0.425, 0.545], [x, 0.425, 0.545], 0.034, spec.post),
    );
    // Exposed timber/steel roof ribs & rafter tails along the slope
    for (const ry of [-0.425, -0.145, 0.145, 0.425]) {
      const thickness = Math.abs(ry) > 0.3 ? 0.032 : 0.02;
      mesh.push(...beam([x, ry, 0.552], [0, ry, 0.885], thickness, spec.post));
    }
    // Scalloped eaves valance trim for Victorian gentle rides
    if (spec.styleKind === 'victorian') {
      for (let i = 0; i < 6; i++) {
        const y0 = -0.42 + i * 0.14;
        mesh.push(
          ...polygon(
            [
              [x, y0, 0.54],
              [x, y0 + 0.025, 0.495],
              [x, y0 + 0.115, 0.495],
              [x, y0 + 0.14, 0.54],
            ],
            i % 2 === 0 ? roofBase : CREAM,
          ),
        );
      }
    }
  }

  // Sculpted ridge cap beam & decorative brass finials at both gable ends (staying <= z=0.91 for bounds).
  mesh.push(
    ...beam(
      [0, -0.435, 0.885],
      [0, 0.435, 0.885],
      0.042,
      spec.styleKind === 'industrial' ? IRON : BRASS,
    ),
  );
  for (const sy of [-0.42, 0.42]) {
    mesh.push(...ellipsoid([0, sy, 0.9], [0.024, 0.024, 0.024], BRASS, 6));
  }

  return mesh;
}

/**
 * Themed station boarding pavilions (1 = Copper Canopy, 2 = Glass Pavilion, 3 = Timber Depot).
 * Elevated from simple slabs into full architectural station houses matching stationHutMesh caliber.
 */
export function themedStationHutMesh(style: number, part: 'entrance' | 'exit'): Mesh {
  const lampGlow = part === 'entrance' ? GOLD : GREEN_GLOW;

  if (style === 1) {
    // STYLE 1: COPPER CANOPY — Ornate masonry & standing-seam stepped copper pagoda pavilion.
    const out: Mesh = [
      // Stepped stone platform & timber boarding deck
      ...box([-0.41, -0.4, 0], [0.41, 0.4, 0.034], STONE_DARK),
      ...box([-0.385, -0.375, 0.034], [0.385, 0.375, 0.06], STONE),
      ...box([-0.31, -0.35, 0.06], [0.31, 0.35, 0.07], WOOD_DARK),
      ...stationAirGate(part, BRASS),

      // Textured brick flanking piers with stone bases & capitals
      ...box([-0.36, -0.34, 0.06], [-0.185, 0.34, 0.52], BRICK_WALL),
      ...box([0.185, -0.34, 0.06], [0.36, 0.34, 0.52], BRICK_WALL),
      ...box([-0.375, -0.355, 0.06], [-0.175, 0.355, 0.13], STONE),
      ...box([0.175, -0.355, 0.06], [0.375, 0.355, 0.13], STONE),
      ...box([-0.38, -0.36, 0.47], [0.38, 0.36, 0.52], STONE),
      ...rotateZ(archedWindow(0.36, STONE), Math.PI / 2),
      ...rotateZ(archedWindow(0.36, STONE), -Math.PI / 2),
    ];

    // Arched entry portals on front & back with verdigris accents and glowing sconces
    for (const ySign of [-1, 1]) {
      const y = ySign * 0.345;
      const opening = arch(0, y, 0.32, 0.18);
      const trimArch = arch(0, ySign * 0.358, 0.32, 0.215);
      for (let i = 0; i < opening.length - 1; i++) {
        const [a, b] = [opening[i]!, opening[i + 1]!];
        out.push(
          ...quad([a, b, [b[0], y, 0.48], [a[0], y, 0.48]], BRICK_WALL),
          ...quad([a, b, trimArch[i + 1]!, trimArch[i]!], i === 3 || i === 4 ? BRASS : VERDIGRIS),
        );
      }
      for (const sx of [-1, 1]) {
        const l = wallLantern(sx * 0.275, 0.36, 0.36, lampGlow);
        out.push(...(ySign === 1 ? l : rotateZ(l, Math.PI)));
      }
    }

    // Multi-tiered standing-seam stepped copper mansard/pagoda canopy with verdigris trim ribs
    const tiers: readonly [inset: number, z0: number, z1: number, mat: Material][] = [
      [0, 0.51, 0.62, COPPER],
      [0.08, 0.62, 0.72, VERDIGRIS],
      [0.16, 0.72, 0.81, COPPER],
      [0.24, 0.81, 0.87, BRASS],
    ];
    for (const [inset, z0, z1, mat] of tiers) {
      const r0 = 0.435 - inset;
      const r1 = Math.max(0.06, r0 - 0.065);
      const lo: Vec3[] = [
        [-r0, -r0 * 0.96, z0],
        [r0, -r0 * 0.96, z0],
        [r0, r0 * 0.96, z0],
        [-r0, r0 * 0.96, z0],
      ];
      const hi: Vec3[] = [
        [-r1, -r1 * 0.96, z1],
        [r1, -r1 * 0.96, z1],
        [r1, r1 * 0.96, z1],
        [-r1, r1 * 0.96, z1],
      ];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
        out.push(...beam(lo[i]!, hi[i]!, 0.022, BRASS));
      }
      out.push(...polygon(hi, mat));
    }
    // Crown finial orb & illuminated IN/OUT marquee on both faces
    out.push(...ellipsoid([0, 0, 0.895], [0.036, 0.036, 0.032], BRASS, 8));
    const sign = marquee(part, part === 'entrance' ? COPPER : VERDIGRIS, 0.365, 0.485);
    out.push(...sign, ...rotateZ(sign, Math.PI));
    return out;
  }

  if (style === 2) {
    // STYLE 2: GLASS PAVILION — Ornate Victorian Crystal Palace iron-and-glass vaulted conservatory.
    const out: Mesh = [
      // Dressed stone plinth & dark slate deck
      ...box([-0.41, -0.4, 0], [0.41, 0.4, 0.034], STONE_DARK),
      ...box([-0.385, -0.375, 0.034], [0.385, 0.375, 0.06], STONE),
      ...box([-0.32, -0.35, 0.06], [0.32, 0.35, 0.07], STEEL),
      ...stationAirGate(part, STEEL),
      // Low paneled masonry dwarf walls on left & right sides below glass transoms
      ...box([-0.365, -0.34, 0.06], [-0.28, 0.34, 0.21], STONE),
      ...box([0.28, -0.34, 0.06], [0.365, 0.34, 0.21], STONE),
      // Shimmering glazed side panels framed by wrought iron mullions
      ...box([-0.34, -0.31, 0.21], [-0.305, 0.31, 0.54], WATER),
      ...box([0.305, -0.31, 0.21], [0.34, 0.31, 0.54], WATER),
    ];

    // Fluted dark wrought-iron columns along both sides with scrolled capitals & brackets
    for (const sx of [-1, 1]) {
      const cx = sx * 0.345;
      for (const cy of [-0.33, 0, 0.33]) {
        out.push(
          ...turn(
            cx,
            cy,
            [
              [0.06, 0.044, IRON],
              [0.14, 0.034, IRON],
              [0.5, 0.028, STEEL],
              [0.545, 0.044, IRON],
            ],
            8,
          ),
        );
      }
      // Iron cornice frieze beam & decorative diamond glazing lattice
      out.push(
        ...box([cx - 0.03, -0.37, 0.525], [cx + 0.03, 0.37, 0.565], IRON),
        ...beam([cx, -0.32, 0.22], [cx, 0, 0.52], 0.014, VERDIGRIS),
        ...beam([cx, 0, 0.22], [cx, -0.32, 0.52], 0.014, VERDIGRIS),
        ...beam([cx, 0, 0.22], [cx, 0.32, 0.52], 0.014, VERDIGRIS),
        ...beam([cx, 0.32, 0.22], [cx, 0, 0.52], 0.014, VERDIGRIS),
      );
    }

    // Arched iron-and-glass barrel vault roof with crisp structural ribs!
    const vaultRadius = 0.41;
    const springZ = 0.55;
    const rise = 0.31;
    const segs = 8;
    const bays = 3;
    const vaultPt = (i: number, y: number): Vec3 => {
      const a = (i / segs) * Math.PI;
      return [Math.cos(a) * vaultRadius, y, springZ + Math.sin(a) * rise];
    };
    const ys = Array.from({ length: bays + 1 }, (_, b) => -0.41 + (b / bays) * 0.82);
    for (let b = 0; b < bays; b++) {
      const y0 = ys[b]!;
      const y1 = ys[b + 1]!;
      for (let i = 0; i < segs; i++) {
        const p00 = vaultPt(i, y0);
        const p10 = vaultPt(i + 1, y0);
        const p11 = vaultPt(i + 1, y1);
        const p01 = vaultPt(i, y1);
        const glassMat = i === 3 || i === 4 ? PALE_GLASS : WATER;
        out.push(...quad([p00, p10, p11, p01], glassMat));
      }
    }
    // Arched iron glazing ribs & longitudinal purlins
    for (const y of ys) {
      for (let i = 0; i < segs; i++) {
        out.push(
          ...beam(vaultPt(i, y), vaultPt(i + 1, y), Math.abs(y) > 0.3 ? 0.026 : 0.018, IRON),
        );
      }
    }
    for (const i of [0, 2, 4, 6, 8]) {
      out.push(
        ...beam(
          vaultPt(i, -0.415),
          vaultPt(i, 0.415),
          i === 4 ? 0.032 : 0.018,
          i === 4 ? BRASS : IRON,
        ),
      );
    }
    // Glowing hanging lanterns at front & back arch corners + crisp IN/OUT marquee
    for (const ySign of [-1, 1]) {
      for (const sx of [-1, 1]) {
        const l = wallLantern(sx * 0.31, 0.35, 0.4, lampGlow);
        out.push(...(ySign === 1 ? l : rotateZ(l, Math.PI)));
      }
    }
    const sign = marquee(part, part === 'entrance' ? BLUE : GREEN, 0.365, 0.47);
    out.push(...sign, ...rotateZ(sign, Math.PI));
    return out;
  }

  // STYLE 3: TIMBER DEPOT — Rustic Alpine/Western timber lodge station with steep green shingled roof & trusses.
  const greenRoof = tiledRoof(GREEN);
  const out: Mesh = [
    // Heavy stone pier foundation & plank boarding deck
    ...box([-0.41, -0.4, 0], [0.41, 0.4, 0.035], STONE_DARK),
    ...box([-0.385, -0.375, 0.035], [0.385, 0.375, 0.062], STONE),
    ...box([-0.31, -0.35, 0.062], [0.31, 0.35, 0.074], TIMBER),
    ...stationAirGate(part, TIMBER),

    // Heavy stone corner footings & notched timber lodge side walls
    ...box([-0.36, -0.34, 0.062], [-0.21, 0.34, 0.54], TIMBER_WALL),
    ...box([0.21, -0.34, 0.062], [0.36, 0.34, 0.54], TIMBER_WALL),
    ...rotateZ(archedWindow(0.36, WOOD_DARK, GREEN), Math.PI / 2),
    ...rotateZ(archedWindow(0.36, WOOD_DARK, GREEN), -Math.PI / 2),
  ];

  // Sturdy log corner posts, diagonal knee braces, and open king-post gable trusses
  for (const sx of [-1, 1]) {
    const px = sx * 0.35;
    for (const sy of [-1, 1]) {
      const py = sy * 0.34;
      out.push(
        ...box([px - 0.044, py - 0.044, 0.062], [px + 0.044, py + 0.044, 0.14], STONE),
        ...box([px - 0.034, py - 0.034, 0.14], [px + 0.034, py + 0.034, 0.56], WOOD_DARK),
        // Diagonal timber knee braces under the deep eaves & portal header
        ...beam([px, py, 0.38], [px - sx * 0.14, py, 0.54], 0.028, TIMBER),
        ...beam([px, py, 0.4], [sx * 0.43, py, 0.53], 0.024, TIMBER),
      );
    }
  }
  for (const ySign of [-1, 1]) {
    const y = ySign * 0.345;
    out.push(
      // Timber portal header beam & gable infill with king-post truss
      ...box([-0.37, y - 0.024, 0.51], [0.37, y + 0.024, 0.565], WOOD_DARK),
      ...polygon(
        [
          [-0.36, y, 0.56],
          [0.36, y, 0.56],
          [0, y, 0.87],
        ],
        WOOD,
      ),
      ...beam([0, ySign * 0.355, 0.56], [0, ySign * 0.355, 0.87], 0.032, TIMBER),
      ...beam([-0.22, ySign * 0.355, 0.56], [0, ySign * 0.355, 0.74], 0.024, TIMBER),
      ...beam([0.22, ySign * 0.355, 0.56], [0, ySign * 0.355, 0.74], 0.024, TIMBER),
    );
    for (const sx of [-1, 1]) {
      const l = wallLantern(sx * 0.28, 0.36, 0.37, lampGlow);
      out.push(...(ySign === 1 ? l : rotateZ(l, Math.PI)));
    }
  }

  // Steep evergreen-shingled timber lodge gable roof with exposed rafters & log ridge beam
  for (const side of [-1, 1]) {
    const x = side * 0.445;
    out.push(
      ...quad(
        [
          [x, -0.43, 0.525],
          [x, 0.43, 0.525],
          [0, 0.43, 0.895],
          [0, -0.43, 0.895],
        ],
        greenRoof,
      ),
      ...beam([x, -0.43, 0.522], [x, 0.43, 0.522], 0.036, TIMBER),
    );
    for (const ry of [-0.43, -0.145, 0.145, 0.43]) {
      out.push(
        ...beam([x, ry, 0.525], [0, ry, 0.895], Math.abs(ry) > 0.3 ? 0.036 : 0.022, WOOD_DARK),
      );
    }
  }
  out.push(...beam([0, -0.445, 0.895], [0, 0.445, 0.895], 0.048, TIMBER));

  const sign = marquee(part, part === 'entrance' ? paint('timber') : GREEN, 0.365, 0.495);
  out.push(...sign, ...rotateZ(sign, Math.PI));
  return out;
}
