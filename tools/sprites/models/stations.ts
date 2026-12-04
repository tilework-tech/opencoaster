import { beam, box, material, PHYSICAL_Z, polygon, quad, rotateZ } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { RIDE_CATALOG } from '../../../src/sim/rides/ride-types';
import type { RideCategory } from '../../../src/sim/rides/ride-types';
import { hash2 } from '../noise';
import { ramp, worldRamp } from '../palette';

const STEEL = material(ramp('steel'));
const WOOD = material(ramp('wood'));
const TIMBER = material(ramp('timber'));
const BRICK = material(ramp('brick'));
const WHITE = material(ramp('white'));
const RED = material(ramp('red'));
const ORANGE = material(ramp('orange'));
const YELLOW = material(ramp('yellow'));
const BLUE = material(ramp('blue'));
const GREEN = material(ramp('green'));
const PURPLE = material(ramp('purple'));
const WATER = material(ramp('glass'), { finish: 'glass' });
const STONE = material(ramp('stone'), { finish: 'masonry' });
const GLOOM = material(ramp('gloom'), { fixedLevel: 2 });
const GOLD = material(ramp('yellow'), { fixedLevel: 4 });
const LETTER = material(ramp('white'), { fixedLevel: 4 });
const WINDOW = material(ramp('glass'), { fixedLevel: 2 });

const TILED_ROOFS = new Map<Material, Material>();
function tiledRoof(color: Material): Material {
  const cached = TILED_ROOFS.get(color);
  if (cached) return cached;
  const roof = material(color.ramp, {
    shader: ([x, y, z], level) => {
      const course = (z / PHYSICAL_Z - 0.57) * 15;
      const row = Math.floor(course);
      // The roof has a ridge along one axis, whichever way the hut faces.
      const tile = (x + y) * 8 + (row & 1) * 0.5;
      const seam = tile - Math.floor(tile);
      return masonryShade(color, level, tile, course, seam < 0.09);
    },
  });
  TILED_ROOFS.set(color, roof);
  return roof;
}

function masonryShade(color: Material, level: number, x: number, y: number, seam: boolean): number {
  const shades = worldRamp(color.ramp);
  const edge = y - Math.floor(y);
  const tone = hash2(Math.floor(x), Math.floor(y), 31);
  const relief = seam || edge < 0.13 ? -3 : edge < 0.26 ? 1 : 0;
  const shade = level * 2 - 1 + Math.round((tone - 0.5) * 3) + relief;
  return shades[Math.max(0, Math.min(shades.length - 1, shade))];
}

const WALL = material(BRICK.ramp, {
  shader: ([x, y, z], level) => {
    const course = (z / PHYSICAL_Z) * 13;
    const brick = (x + y) * 6 + (Math.floor(course) & 1) * 0.5;
    return masonryShade(BRICK, level, brick, course, brick - Math.floor(brick) < 0.1);
  },
});

const CATEGORY_STYLE: Record<string, { post: typeof WOOD; roof: typeof RED; sign: typeof BLUE }> = {
  gentle: { post: WHITE, roof: RED, sign: YELLOW },
  thrill: { post: STEEL, roof: ORANGE, sign: PURPLE },
  coaster: { post: TIMBER, roof: WOOD, sign: YELLOW },
  transport: { post: STEEL, roof: BLUE, sign: WHITE },
  water: { post: WHITE, roof: BLUE, sign: WATER },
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

function archedWindow(y: number): Mesh {
  const spring = 0.375;
  const rim = arch(0, y, spring, 0.115);
  const pane = arch(0, y + 0.004, spring, 0.085);
  return [
    ...polygon([[0.115, y, 0.255], ...rim, [-0.115, y, 0.255]], STONE),
    ...polygon([[0.085, y + 0.004, 0.276], ...pane, [-0.085, y + 0.004, 0.276]], WINDOW),
    ...box([-0.123, y - 0.016, 0.247], [0.123, y + 0.022, 0.273], STONE),
    ...box([-0.008, y, 0.273], [0.008, y + 0.012, 0.45], WHITE),
    ...box([-0.084, y, 0.344], [0.084, y + 0.012, 0.357], WHITE),
    ...box([-0.062, y + 0.004, 0.382], [-0.029, y + 0.012, 0.42], WATER),
  ];
}

const GLYPHS = {
  I: [7, 2, 2, 2, 7],
  N: [5, 7, 7, 7, 5],
  O: [7, 5, 5, 5, 7],
  U: [5, 5, 5, 5, 7],
  T: [7, 2, 2, 2, 2],
};

function marquee(part: 'entrance' | 'exit', color: Material): Mesh {
  const y = 0.364;
  const spacing = 0.025;
  const text = part === 'entrance' ? (['I', 'N'] as const) : (['O', 'U', 'T'] as const);
  const width = text.length * 4 - 1;
  const mesh: Mesh = [
    ...box([-0.24, y, 0.524], [0.24, y + 0.045, 0.682], color),
    ...box([-0.231, y + 0.044, 0.537], [0.231, y + 0.051, 0.669], GLOOM),
  ];
  for (const x of [-0.19, 0.19])
    mesh.push(...box([x - 0.018, y + 0.05, 0.59], [x + 0.018, y + 0.057, 0.617], GOLD));
  text.forEach((letter, i) => {
    GLYPHS[letter].forEach((mask, row) => {
      for (let col = 0; col < 3; col++) {
        if (!(mask & (1 << (2 - col)))) continue;
        const x = (i * 4 + col - width / 2) * spacing;
        const z = 0.632 - row * 0.018;
        mesh.push(...box([x, y + 0.05, z], [x + spacing, y + 0.057, z + 0.018], LETTER));
      }
    });
  });
  return mesh;
}

export function stationHutMesh(category: RideCategory, part: 'entrance' | 'exit'): Mesh {
  const style = CATEGORY_STYLE[category] ?? CATEGORY_STYLE.gentle;
  const roof = tiledRoof(part === 'exit' ? GREEN : style.roof);
  const sign = marquee(part, part === 'exit' ? WHITE : style.sign);
  const mesh: Mesh = [
    ...box([-0.4, -0.39, 0], [0.4, 0.39, 0.05], STONE),
    ...box([-0.32, -0.27, 0.05], [0.32, 0.27, 0.06], GLOOM),
    ...box([-0.35, -0.34, 0.05], [-0.18, 0.34, 0.58], WALL),
    ...box([0.18, -0.34, 0.05], [0.35, 0.34, 0.58], WALL),
    ...box([-0.36, -0.34, 0.08], [-0.34, 0.34, 0.113], STONE),
    ...box([0.34, -0.34, 0.08], [0.36, 0.34, 0.113], STONE),
    ...rotateZ(archedWindow(0.351), Math.PI / 2),
    ...rotateZ(archedWindow(0.351), -Math.PI / 2),
    ...sign,
    ...rotateZ(sign, Math.PI),
  ];
  for (const ySign of [-1, 1]) {
    const y = ySign * 0.341;
    const opening = arch(0, y, 0.344, 0.176);
    const trim = arch(0, ySign * 0.35, 0.344, 0.211);
    const inner = arch(0, ySign * 0.35, 0.344, 0.176);
    for (let i = 0; i < opening.length - 1; i++) {
      const [a, b] = [opening[i], opening[i + 1]];
      mesh.push(
        ...quad([a, b, [b[0], y, 0.58], [a[0], y, 0.58]], WALL),
        ...quad([inner[i], inner[i + 1], trim[i + 1], trim[i]], i === 3 || i === 4 ? WHITE : STONE),
      );
    }
    mesh.push(
      ...polygon(
        [
          [-0.35, y, 0.58],
          [0.35, y, 0.58],
          [0, y, 0.86],
        ],
        style.post,
      ),
    );
    for (const xSign of [-1, 1]) {
      const x = xSign * 0.194;
      mesh.push(...box([x - 0.02, y - 0.012, 0.05], [x + 0.02, y + 0.012, 0.35], STONE));
      for (let row = 0; row < 5; row++) {
        const z = 0.075 + row * 0.092;
        const reach = row % 2 === 0 ? 0.068 : 0.043;
        const x = xSign * (0.35 - reach / 2);
        mesh.push(
          ...box([x - reach / 2, y - 0.018, z], [x + reach / 2, y + 0.018, z + 0.076], STONE),
        );
      }
    }
  }
  for (const side of [-1, 1]) {
    const x = side * 0.44;
    mesh.push(
      ...quad(
        [
          [x, -0.42, 0.57],
          [x, 0.42, 0.57],
          [0, 0.42, 0.9],
          [0, -0.42, 0.9],
        ],
        roof,
      ),
      ...beam([x, -0.42, 0.57], [x, 0.42, 0.57], 0.032, style.post),
    );
    for (const y of [-0.422, 0.422])
      mesh.push(...beam([x, y, 0.57], [0, y, 0.9], 0.027, style.post));
  }
  mesh.push(...beam([0, -0.44, 0.9], [0, 0.44, 0.9], 0.042, style.roof));
  return mesh;
}

/** Different roofs and supports identify each themed boarding gate from either side. */
export function themedStationHutMesh(style: number, part: 'entrance' | 'exit'): Mesh {
  const frame = style === 1 ? BRICK : style === 2 ? STEEL : TIMBER;
  const roof = style === 1 ? ORANGE : style === 2 ? WATER : GREEN;
  const indicator = part === 'entrance' ? YELLOW : WHITE;
  const mesh: Mesh = [
    ...box([-0.39, -0.04, 0], [-0.26, 0.35, 0.49], frame),
    ...box([0.26, -0.04, 0], [0.39, 0.35, 0.49], frame),
    ...box([-0.22, 0.25, 0.37], [0.22, 0.37, 0.46], indicator),
  ];
  if (style === 1) {
    for (let i = 0; i < 3; i++) {
      const inset = i * 0.055;
      mesh.push(
        ...box(
          [-0.43 + inset, -0.12, 0.45 + i * 0.065],
          [0.43 - inset, 0.41, 0.52 + i * 0.065],
          roof,
        ),
      );
    }
  } else if (style === 2) {
    mesh.push(
      ...box([-0.44, -0.14, 0.49], [0.44, 0.42, 0.57], roof),
      ...beam([-0.43, -0.13, 0.58], [0.43, -0.13, 0.58], 0.035, WHITE),
      ...beam([-0.43, 0.41, 0.58], [0.43, 0.41, 0.58], 0.035, WHITE),
    );
  } else {
    mesh.push(
      ...quad(
        [
          [-0.45, -0.13, 0.45],
          [0, -0.13, 0.7],
          [0, 0.43, 0.7],
          [-0.45, 0.43, 0.45],
        ],
        roof,
      ),
      ...quad(
        [
          [0, -0.13, 0.7],
          [0.45, -0.13, 0.45],
          [0.45, 0.43, 0.45],
          [0, 0.43, 0.7],
        ],
        roof,
      ),
      ...beam([0, -0.14, 0.7], [0, 0.44, 0.7], 0.05, frame),
    );
  }
  return mesh;
}
