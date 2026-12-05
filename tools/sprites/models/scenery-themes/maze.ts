import { beam, box, material, PHYSICAL_Z } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';

/**
 * Clean-room original sculpted 3D wall models for the interactive Hedge Maze's four classic
 * wall styles: Green Hedges, Brick Walls, Ice Blocks, and Wooden Fences.
 *
 * Authored in physical tile units along the +x tile edge (`x ≈ 0.45`, `y ∈ [-0.52, +0.52]`)
 * so perpendicular corner walls join cleanly with zero gaps. Wall height (~0.38 physical units,
 * just over one guest height) evokes classic ~6-foot labyrinth corridors while still letting
 * guests remain clearly visible as they wander inside.
 */

const STONE = material(ramp('stone'));
const STONE_LIGHT = material(ramp('stone'), { levelBias: 1 });
const STONE_DARK = material(ramp('stone'), { levelBias: -1 });
const LEAF_RAMP = ramp('green');
const SUNLIT_LEAF_RAMP = ramp('grass');
const BRICK_RAMP = ramp('brick');
const MORTAR_RAMP = ramp('asphalt');
const ICE_RAMP = ramp('blue');
const FROST_RAMP = ramp('foam');
const SNOW_RAMP = ramp('white');
const WOOD = material(ramp('wood'));
const TIMBER = material(ramp('timber'));
const TIMBER_DARK = material(ramp('wood'), { levelBias: -1 });
const IRON = material(ramp('steel'), { levelBias: -1 });

/** Procedural clipped-foliage shader with clumped sunlit highlights and deep leaf shadows. */
function topiaryFoliage(seed: number, sunlitBias = 0): Material {
  return material(LEAF_RAMP, {
    levelBias: sunlitBias,
    shader: (p: Vec3, level: number) => {
      const cx = Math.floor(p[0] * 24);
      const cy = Math.floor(p[1] * 24);
      const cz = Math.floor(p[2] * 38);
      const r = hash2(cx * 29 + cz, cy * 19 - cz, seed);
      const clump = hash2(cx >> 1, (cy >> 1) + (cz >> 1) * 5, seed + 13);
      const shifted = level + (r < 0.22 ? -1 : r > 0.78 ? 1 : 0) + (clump > 0.68 ? 1 : 0);
      const lit = Math.max(0, Math.min(4, shifted));
      if (lit >= 3 && r > 0.45) return SUNLIT_LEAF_RAMP[Math.min(4, lit)]!;
      return LEAF_RAMP[lit]!;
    },
  });
}

/** Procedural weathered running-bond brick shader with recessed dark mortar joints. */
function weatheredBrick(seed: number): Material {
  const courseZ = 0.056 * PHYSICAL_Z;
  return material(BRICK_RAMP, {
    shader: (p: Vec3, level: number) => {
      const course = Math.floor(p[2] / courseZ + 1e-6);
      const along = (p[0] + p[1]) * 5.2 + (course & 1 ? 0.5 : 0);
      const brick = Math.floor(along);
      const inCourse = p[2] / courseZ - course;
      if (inCourse < 0.14 || along - brick < 0.08) return MORTAR_RAMP[Math.min(2, level)]!;
      const r = hash2(brick * 17, course * 11, seed);
      const delta = r < 0.25 ? -1 : r > 0.78 ? 1 : 0;
      return BRICK_RAMP[Math.max(0, Math.min(4, level + delta))]!;
    },
  });
}

/** Procedural frosted crystalline ice-block shader with bright frost seams and icy sheen. */
function frostedIce(seed: number): Material {
  const courseZ = 0.088 * PHYSICAL_Z;
  return material(FROST_RAMP, {
    finish: 'glass',
    shader: (p: Vec3, level: number) => {
      const course = Math.floor(p[2] / courseZ + 1e-6);
      const along = (p[0] + p[1]) * 3.4 + (course & 1 ? 0.5 : 0);
      const block = Math.floor(along);
      const inCourse = p[2] / courseZ - course;
      // Sparkling frosty white seams between carved ice blocks
      if (inCourse < 0.11 || along - block < 0.07) return SNOW_RAMP[Math.min(4, level + 1)]!;
      const r = hash2(block * 23, course * 13, seed);
      // Mix translucent glacial cyan (foam ramp) with deeper blue ice facets
      if (r < 0.32) return ICE_RAMP[Math.max(1, Math.min(4, level + 1))]!;
      return FROST_RAMP[Math.max(0, Math.min(4, level + (r > 0.75 ? 1 : 0)))]!;
    },
  });
}

/**
 * Style 0: Sculpted Green Topiary Hedge Wall.
 * Carved granite curb plinth + dense layered boxwood body + stepped organic crown tufts +
 * manicured corner bollards so maze corners look lush and continuous.
 */
function mazeHedgeMesh(): Mesh {
  const mesh: Mesh = [];
  const body = topiaryFoliage(17, -1);
  const crown = topiaryFoliage(31, 0);
  const cx = 0.455;

  // 1. Cut stone garden curb plinth along the entire wall edge
  mesh.push(
    ...box([cx - 0.115, -0.54, 0], [cx + 0.115, 0.54, 0.048], STONE_DARK),
    ...box([cx - 0.105, -0.53, 0.045], [cx + 0.105, 0.53, 0.068], STONE),
  );

  // 2. Sculpted multi-segment leafy hedge body & organic clipped topiary crown
  const segments = 10;
  for (let i = 0; i < segments; i++) {
    const y0 = -0.535 + (i / segments) * 1.07;
    const y1 = -0.535 + ((i + 1) / segments) * 1.07;
    const s = (i + 0.5) / segments;
    const wobble =
      0.014 * Math.sin(2 * Math.PI * 2 * s + 0.5) +
      0.009 * Math.sin(2 * Math.PI * 5 * s + 1.8) +
      (hash2(i, 7, 19) - 0.5) * 0.012;
    const halfBody = 0.098 + (i % 2 === 0 ? 0.006 : -0.004);
    const halfCrown = 0.082;
    mesh.push(
      ...box([cx - halfBody, y0, 0.064], [cx + halfBody, y1, 0.305 + wobble * 0.5], body),
      ...box(
        [cx - halfCrown, y0, 0.295 + wobble * 0.5],
        [cx + halfCrown, y1, 0.378 + wobble],
        crown,
      ),
    );
  }

  // 3. Sculpted topiary corner shrubs at both wall ends so L/T junctions read cleanly
  for (const ey of [-0.47, 0.47]) {
    mesh.push(
      ...box([cx - 0.11, ey - 0.09, 0.065], [cx + 0.11, ey + 0.09, 0.345], body),
      ...box([cx - 0.085, ey - 0.07, 0.34], [cx + 0.085, ey + 0.07, 0.422], crown),
    );
  }

  return mesh;
}

/**
 * Style 1: Weathered Terracotta Brick Maze Wall.
 * Dressed stone base plinth + staggered running-bond brick courses + brick end piers with
 * beveled limestone capstones and continuous stone coping rail.
 */
function mazeBrickMesh(): Mesh {
  const mesh: Mesh = [];
  const brick = weatheredBrick(41);
  const pierBrick = weatheredBrick(59);
  const cx = 0.455;

  // 1. Ashlar stone foundation plinth
  mesh.push(...box([cx - 0.095, -0.53, 0], [cx + 0.095, 0.53, 0.058], STONE_DARK));

  // 2. Main running-bond brick wall body
  mesh.push(...box([cx - 0.072, -0.52, 0.055], [cx + 0.072, 0.52, 0.345], brick));

  // 3. Beveled limestone coping rail capping the brick wall
  mesh.push(
    ...box([cx - 0.088, -0.525, 0.342], [cx + 0.088, 0.525, 0.368], STONE),
    ...box([cx - 0.068, -0.52, 0.366], [cx + 0.068, 0.52, 0.382], STONE_LIGHT),
  );

  // 4. Sturdy brick corner piers at both ends with stepped limestone finials
  for (const ey of [-0.47, 0.47]) {
    mesh.push(
      ...box([cx - 0.098, ey - 0.092, 0], [cx + 0.098, ey + 0.092, 0.062], STONE_DARK),
      ...box([cx - 0.088, ey - 0.082, 0.06], [cx + 0.088, ey + 0.082, 0.375], pierBrick),
      ...box([cx - 0.105, ey - 0.1, 0.372], [cx + 0.105, ey + 0.1, 0.398], STONE),
      ...box([cx - 0.075, ey - 0.072, 0.396], [cx + 0.075, ey + 0.072, 0.418], STONE_LIGHT),
    );
  }

  return mesh;
}

/**
 * Style 2: Frosted Crystalline Ice Block Maze Wall.
 * Stepped glacial base + stacked translucent-look ice blocks with snow-frost seams +
 * faceted sparkling crystal crown and corner ice pillars.
 */
function mazeIceMesh(): Mesh {
  const mesh: Mesh = [];
  const iceBody = frostedIce(73);
  const iceCrown = material(SNOW_RAMP, { finish: 'glass' });
  const iceCore = material(ICE_RAMP, { finish: 'glass', levelBias: 1 });
  const cx = 0.455;

  // 1. Snow-packed frost sill base
  mesh.push(...box([cx - 0.105, -0.535, 0], [cx + 0.105, 0.535, 0.05], iceCrown));

  // 2. Stacked carved glacial ice blocks with subtle step variation along the length
  const blocks = 4;
  for (let i = 0; i < blocks; i++) {
    const y0 = -0.52 + (i / blocks) * 1.04;
    const y1 = -0.52 + ((i + 1) / blocks) * 1.04;
    const stepH = 0.345 + (i % 2 === 0 ? 0.022 : -0.008);
    mesh.push(
      ...box([cx - 0.085, y0, 0.048], [cx + 0.085, y1, stepH], iceBody),
      // Faceted crystalline bevel top catching specular highlight
      ...box(
        [cx - 0.064, y0 + 0.015, stepH - 0.004],
        [cx + 0.064, y1 - 0.015, stepH + 0.028],
        iceCrown,
      ),
    );
  }

  // 3. Faceted corner crystal pillars for clean frozen corners
  for (const ey of [-0.47, 0.47]) {
    mesh.push(
      ...box([cx - 0.098, ey - 0.09, 0.045], [cx + 0.098, ey + 0.09, 0.375], iceCore),
      ...box([cx - 0.078, ey - 0.072, 0.37], [cx + 0.078, ey + 0.072, 0.405], iceCrown),
      ...box([cx - 0.048, ey - 0.044, 0.402], [cx + 0.048, ey + 0.044, 0.426], iceCrown),
    );
  }

  return mesh;
}

/**
 * Style 3: Rustic Timber Palisade Maze Fence.
 * Dark weathered timber sill + vertical staggered cedar planks with chamfered tops +
 * heavy horizontal rails with iron bolts + notched square corner posts.
 */
function mazeWoodMesh(): Mesh {
  const mesh: Mesh = [];
  const cx = 0.455;

  // 1. Weathered timber ground sill
  mesh.push(...box([cx - 0.068, -0.525, 0], [cx + 0.068, 0.525, 0.038], TIMBER_DARK));

  // 2. Vertical rustic cedar palisade planks with slight organic height variation
  const planks = 8;
  for (let i = 0; i < planks; i++) {
    const y0 = -0.455 + (i / planks) * 0.91;
    const y1 = -0.455 + ((i + 1) / planks) * 0.91 - 0.014;
    const h = 0.348 + ((i * 5 + 3) % 3) * 0.014;
    const mat = i % 2 === 0 ? TIMBER : WOOD;
    mesh.push(
      ...box([cx - 0.032, y0, 0.035], [cx + 0.032, y1, h], mat),
      // Chamfered plank tip
      ...box([cx - 0.022, y0 + 0.012, h - 0.002], [cx + 0.022, y1 - 0.012, h + 0.024], mat),
    );
  }

  // 3. Heavy horizontal cross-braces on both sides + iron strap brackets
  for (const rz of [0.115, 0.265]) {
    mesh.push(
      ...beam([cx - 0.046, -0.49, rz], [cx - 0.046, 0.49, rz], 0.036, TIMBER_DARK),
      ...beam([cx + 0.046, -0.49, rz], [cx + 0.046, 0.49, rz], 0.036, TIMBER_DARK),
    );
    for (const by of [-0.36, 0, 0.36]) {
      mesh.push(
        ...box([cx - 0.056, by - 0.018, rz - 0.018], [cx + 0.056, by + 0.018, rz + 0.018], IRON),
      );
    }
  }

  // 4. Sturdy notched square corner posts with beveled timber caps
  for (const ey of [-0.475, 0.475]) {
    mesh.push(
      ...box([cx - 0.068, ey - 0.068, 0], [cx + 0.068, ey + 0.068, 0.39], WOOD),
      ...box([cx - 0.078, ey - 0.078, 0.386], [cx + 0.078, ey + 0.078, 0.408], TIMBER_DARK),
      ...box([cx - 0.052, ey - 0.052, 0.406], [cx + 0.052, ey + 0.052, 0.422], TIMBER),
    );
  }

  return mesh;
}

export const MAZE_MODELS: Readonly<Record<string, () => Mesh>> = {
  'maze-hedge': mazeHedgeMesh,
  'maze-brick': mazeBrickMesh,
  'maze-ice': mazeIceMesh,
  'maze-wood': mazeWoodMesh,
};
