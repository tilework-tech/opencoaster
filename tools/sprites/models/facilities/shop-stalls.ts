import {
  beam,
  box,
  cylinder,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateMesh,
  rotatePoint,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { ellipsoid } from '../scenery-themes/landmark-mesh';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, gabledRoof, oval, stripedCanopy } from './common';

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Antique brushed brass for rooftop collar mounts, buckles & counter fittings. */
const BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 19) - 0.5) * 14;
    return [clampByte(196 + brush), clampByte(158 + brush * 0.9), clampByte(68 + brush * 0.6)];
  },
});

const DARK_OAK: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 36), Math.floor(z * 24), 23) - 0.5) * 14;
    return [clampByte(92 + grain), clampByte(58 + grain * 0.85), clampByte(40 + grain * 0.7)];
  },
});

/** Warm heritage cream (replaces glaring plastic white on cartons, scoops & collars). */
const WARM_CREAM: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 29) - 0.5) * 12;
    return [clampByte(210 + grain), clampByte(198 + grain * 0.96), clampByte(174 + grain * 0.9)];
  },
});

/** Crisp golden waffle-cone grid shader for the Ice Cream Stall cone. */
const WAFFLE_CONE: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const a = Math.atan2(y, x) * 6;
    const h = (z / PHYSICAL_Z) * 26;
    const u = (((a + h) % 1) + 1) % 1;
    const v = (((a - h) % 1) + 1) % 1;
    const ridge = u < 0.22 || v < 0.22 ? 16 : -14;
    const toast = (hash2(Math.floor(a * 4), Math.floor(h * 4), 37) - 0.5) * 18;
    const d = ridge + toast;
    return [clampByte(188 + d), clampByte(132 + d * 0.85), clampByte(72 + d * 0.6)];
  },
});

/** Creamy vanilla-bean & berry-swirl soft serve shading. */
const SOFT_SERVE_VANILLA: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const swirl = Math.sin(Math.atan2(y, x) * 4 + (z / PHYSICAL_Z) * 18) * 10;
    const speck = hash2(Math.floor(x * 64), Math.floor((y + z) * 64), 41) > 0.92 ? -35 : 0;
    return [
      clampByte(226 + swirl + speck),
      clampByte(216 + swirl + speck),
      clampByte(196 + swirl + speck),
    ];
  },
});

const SOFT_SERVE_BERRY: Material = material(ramp('pink'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const swirl = Math.sin(Math.atan2(y, x) * 5 + (z / PHYSICAL_Z) * 16) * 12;
    return [clampByte(206 + swirl), clampByte(124 + swirl * 0.8), clampByte(142 + swirl * 0.8)];
  },
});

/** Spun-sugar wispy cotton-candy cloud shader. */
function spunSugar(r: number, g: number, b: number, rampName: string): Material {
  return material(ramp(rampName), {
    rgbShader: ([x, y, z]) => {
      const wisp = Math.sin((x + y) * 32 + Math.sin(z * 24)) * 12;
      const fluff = (hash2(Math.floor(x * 54), Math.floor((y + z) * 54), 53) - 0.5) * 18;
      const d = wisp + fluff;
      return [clampByte(r + d), clampByte(g + d * 0.9), clampByte(b + d * 0.95)];
    },
  });
}

const FLOSS_ROSE = spunSugar(226, 146, 168, 'pink');
const FLOSS_LAVENDER = spunSugar(172, 142, 202, 'purple');

/** Glossy weathered vintage carnival latex balloon shader with soft specular sheen. */
function balloonMat(r: number, g: number, b: number, rampName: string): Material {
  return material(ramp(rampName), {
    finish: 'glass',
    rgbShader: ([x, y, z]) => {
      const sheen = (hash2(Math.floor(x * 36), Math.floor((y + z) * 36), 61) - 0.5) * 10;
      return [clampByte(r + sheen), clampByte(g + sheen), clampByte(b + sheen)];
    },
  });
}

const BALLOON_CRIMSON = balloonMat(176, 54, 52, 'red');
const BALLOON_OCHRE = balloonMat(208, 162, 54, 'yellow');
const BALLOON_SLATE = balloonMat(68, 108, 152, 'blue');
const BALLOON_SAGE = balloonMat(72, 134, 82, 'green');
const BALLOON_CORAL = balloonMat(206, 112, 124, 'pink');
const BALLOON_PLUM = balloonMat(122, 86, 154, 'purple');

/** Oven-blistered pizza dough crust & bubbly melted mozzarella-tomato shaders. */
const PIZZA_CRUST: Material = material(ramp('orange'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const blister = (hash2(Math.floor(x * 46), Math.floor((y + z) * 46), 71) - 0.5) * 28;
    const char = hash2(Math.floor(x * 34), Math.floor(z * 34), 73) > 0.84 ? -36 : 0;
    return [
      clampByte(192 + blister + char),
      clampByte(132 + blister * 0.8 + char),
      clampByte(72 + blister * 0.6 + char),
    ];
  },
});

const PIZZA_CHEESE: Material = material(ramp('yellow'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const bubble = (hash2(Math.floor(x * 42), Math.floor((y + z) * 42), 79) - 0.5) * 26;
    const saucePeek = hash2(Math.floor(x * 26), Math.floor(z * 26), 83) > 0.84 ? 1 : 0;
    if (saucePeek) return [168, 52, 40];
    return [clampByte(218 + bubble), clampByte(174 + bubble * 0.85), clampByte(74 + bubble * 0.5)];
  },
});

const PEPPERONI: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const crisp = (hash2(Math.floor(x * 58), Math.floor((y + z) * 58), 89) - 0.5) * 22;
    return [clampByte(154 + crisp), clampByte(40 + crisp * 0.6), clampByte(34 + crisp * 0.5)];
  },
});

const BASIL_LEAF: Material = material(ramp('green'), {
  finish: 'paint',
  rgbShader: () => [58, 114, 54],
});

/** Crispy golden toasted French fry shader with salt speckles. */
const CRISPY_FRY: Material = material(ramp('yellow'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const toast = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 97) - 0.5) * 24;
    const salt = hash2(Math.floor(x * 74), Math.floor((y + z) * 74), 101) > 0.93 ? 38 : 0;
    return [
      clampByte(212 + toast + salt),
      clampByte(162 + toast * 0.9 + salt),
      clampByte(66 + toast * 0.6 + salt),
    ];
  },
});

const CRISPY_FRY_DARK: Material = material(ramp('orange'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const toast = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 103) - 0.5) * 22;
    return [clampByte(196 + toast), clampByte(132 + toast * 0.85), clampByte(54 + toast * 0.6)];
  },
});

/** Vintage waxed carnival crimson paper for fry & popcorn cartons. */
const CARTON_RED: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor(x * 44), Math.floor((y + z) * 44), 107) - 0.5) * 14;
    return [clampByte(162 + grain), clampByte(44 + grain * 0.6), clampByte(42 + grain * 0.6)];
  },
});

/** Buttery popped popcorn kernel shader. */
const BUTTER_POPCORN: Material = material(ramp('yellow'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const n = hash2(Math.floor(x * 56), Math.floor((y + z) * 56), 109);
    const butter = n > 0.55 ? 1 : 0;
    return butter ? [226, 198, 108] : [228, 218, 194];
  },
});

/** Quilted Victorian plum-velvet top hat fabric shader (no flat neon purple plastic). */
const PLUM_VELVET: Material = material(ramp('purple'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const nap = (hash2(Math.floor((x + y) * 52), Math.floor(z * 52), 113) - 0.5) * 14;
    const sheen = Math.sin(Math.atan2(y, x) * 2) * 10;
    const d = nap + sheen;
    return [clampByte(94 + d), clampByte(60 + d * 0.8), clampByte(118 + d)];
  },
});

const SILK_CRIMSON: Material = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const sheen = Math.sin(Math.atan2(y, x) * 3 + z * 12) * 10;
    return [clampByte(148 + sheen), clampByte(38 + sheen * 0.5), clampByte(46 + sheen * 0.5)];
  },
});

const GLASS_CASE: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const glint = Math.abs(((x + y) * 5 + z * 5) % 1) < 0.16 ? 52 : 0;
    return [clampByte(48 + glint), clampByte(68 + glint), clampByte(88 + glint)];
  },
});

type ShopStyle = {
  slug: string;
  wall: Material;
  roof: Material;
  stripes: readonly [Material, Material];
  display: (frame: number) => Mesh;
};

/** Carved rooftop oak-and-brass collar mount & fascia sign header shared by sculptural shop displays. */
function rooftopPlinth(accent: Material): Mesh {
  return [
    ...cylinder(0, 0, 0.44, 0.466, 0.305, 0.288, 16, DARK_OAK),
    ...cylinder(0, 0, 0.464, 0.48, 0.296, 0.284, 16, BRASS, { capTop: false }),
    ...box([-0.24, 0.315, 0.436], [0.24, 0.365, 0.502], DARK_OAK),
    ...box([-0.22, 0.358, 0.446], [0.22, 0.374, 0.492], BRASS),
    ...box([-0.19, 0.368, 0.454], [0.19, 0.38, 0.484], accent),
  ];
}

/** Tailored square oak-and-brass plinth frame for square carton rooftop displays (fries, popcorn). */
function squarePlinth(accent: Material): Mesh {
  return [
    ...box([-0.26, -0.26, 0.44], [0.26, 0.26, 0.468], DARK_OAK),
    ...box([-0.245, -0.245, 0.466], [0.245, 0.245, 0.482], BRASS),
    ...box([-0.24, 0.315, 0.436], [0.24, 0.365, 0.502], DARK_OAK),
    ...box([-0.22, 0.358, 0.446], [0.22, 0.374, 0.492], BRASS),
    ...box([-0.19, 0.368, 0.454], [0.19, 0.38, 0.484], accent),
  ];
}

function balloonBunch(frame: number): Mesh {
  const balloons: readonly [number, number, number, Material, number][] = [
    [-0.24, 0.06, 0.85, BALLOON_CRIMSON, 0.12],
    [0.24, -0.02, 0.86, BALLOON_OCHRE, 0.12],
    [0.03, -0.18, 1.03, BALLOON_SLATE, 0.125],
    [-0.14, -0.13, 0.98, BALLOON_SAGE, 0.118],
    [-0.01, 0.16, 0.92, BALLOON_CORAL, 0.122],
    [0.16, 0.13, 1.01, BALLOON_PLUM, 0.118],
    [0.0, 0.0, 1.08, BALLOON_CRIMSON, 0.115],
  ];
  const out: Mesh = [
    ...rooftopPlinth(BALLOON_CRIMSON),
    // Brass balloon-tether ring crown on roof
    ...cylinder(0, 0, 0.47, 0.52, 0.09, 0.075, 12, BRASS),
    // Brass helium cylinder tank standing on the counter ledge
    ...cylinder(-0.08, 0.305, 0.225, 0.325, 0.028, 0.026, 8, BALLOON_SLATE),
    ...cylinder(-0.08, 0.325, 0.325, 0.345, 0.014, 0.014, 6, BRASS),
  ];
  balloons.forEach(([x, y, z, color, r], i) => {
    const bob = 0.022 * Math.sin((frame / 4) * Math.PI * 2 + i * 0.9);
    const cz = z + bob;
    out.push(
      ...beam([0, 0, 0.5], [x * 0.92, y * 0.92, cz - r * 1.15], 0.012, WARM_CREAM),
      // Tied neck knot + smooth pear-shaped balloon profile
      ...cylinder(x, y, cz - r * 1.25, cz - r * 0.92, 0.022, 0.048, 8, color),
      ...ellipsoid([x, y, cz], [r, r, r * 1.24], color, 12),
    );
  });
  return out;
}

function topHat(): Mesh {
  return [
    ...rooftopPlinth(PLUM_VELVET),
    // Sweeping Victorian curved velvet brim with golden edge piping
    ...cylinder(0, 0, 0.48, 0.525, 0.31, 0.405, 20, PLUM_VELVET),
    ...cylinder(0, 0, 0.525, 0.552, 0.405, 0.375, 20, BRASS),
    // Gently flared tailored stovepipe crown (slight Victorian hourglass flare at top)
    ...cylinder(0, 0, 0.548, 0.67, 0.242, 0.258, 20, PLUM_VELVET),
    ...cylinder(0, 0, 0.67, 0.875, 0.258, 0.302, 20, PLUM_VELVET),
    ...cylinder(0, 0, 0.865, 0.885, 0.302, 0.285, 20, PLUM_VELVET),
    // Crimson silk hatband & ornate antique brass buckle on +Y face
    ...cylinder(0, 0, 0.552, 0.642, 0.252, 0.264, 20, SILK_CRIMSON, { capTop: false }),
    ...box([-0.062, 0.252, 0.556], [0.062, 0.286, 0.638], BRASS),
    ...box([-0.032, 0.278, 0.574], [0.032, 0.292, 0.62], PLUM_VELVET),
    // Jaunty tucked crimson-and-gold feather plume rising off the side of the band
    ...beam([0.23, 0.08, 0.6], [0.34, 0.08, 0.85], 0.036, SILK_CRIMSON),
    ...beam([0.3, 0.08, 0.76], [0.36, 0.08, 0.89], 0.026, BRASS),
    // Miniature bowler & cap display stands on the counter ledge
    ...cylinder(-0.06, 0.305, 0.225, 0.275, 0.012, 0.01, 6, BRASS),
    ...cylinder(-0.06, 0.305, 0.272, 0.302, 0.048, 0.032, 8, PLUM_VELVET),
    ...cylinder(0.06, 0.305, 0.225, 0.268, 0.012, 0.01, 6, BRASS),
    ...cylinder(0.06, 0.305, 0.265, 0.292, 0.046, 0.028, 8, m.green),
  ];
}

function iceCreamCone(): Mesh {
  const mesh: Mesh = [
    ...rooftopPlinth(m.blue),
    // Scalloped brass cone-holder collar & waffle-grid textured cone
    ...cylinder(0, 0, 0.47, 0.515, 0.135, 0.115, 16, BRASS),
    ...cylinder(0, 0, 0.47, 0.745, 0.082, 0.248, 20, WAFFLE_CONE),
    ...cylinder(0, 0, 0.725, 0.768, 0.244, 0.262, 20, WAFFLE_CONE),
    // Creamy base scoop collar
    ...ellipsoid([0, 0, 0.785], [0.258, 0.258, 0.11], SOFT_SERVE_VANILLA, 16),
    // Miniature glass ice-cream freezer display on the counter ledge
    ...box([-0.14, 0.24, 0.225], [0.06, 0.355, 0.305], GLASS_CASE),
    ...box([-0.145, 0.235, 0.295], [0.065, 0.36, 0.312], BRASS),
  ];
  // Lush whipped spiral soft-serve swirl (28 smooth segments tapering to a curled tip!)
  for (let i = 0; i < 28; i++) {
    const t = i / 27;
    const angle = t * Math.PI * 5.0;
    const orbit = 0.185 * (1 - t);
    const radius = 0.088 - t * 0.056;
    mesh.push(
      ...oval(
        [Math.cos(angle) * orbit, Math.sin(angle) * orbit, 0.82 + t * 0.275],
        radius,
        radius * 0.92,
        i % 3 === 0 ? SOFT_SERVE_BERRY : SOFT_SERVE_VANILLA,
      ),
    );
  }
  // Crispy dark-chocolate wafer flake stick & glossy maraschino cherry crown!
  mesh.push(
    ...beam([0.08, -0.02, 0.88], [0.23, 0.04, 1.07], 0.044, DARK_OAK),
    ...ellipsoid([-0.03, 0.03, 1.11], [0.044, 0.044, 0.042], SILK_CRIMSON, 10),
  );
  return mesh;
}

function candyflossCone(): Mesh {
  return [
    ...rooftopPlinth(FLOSS_ROSE),
    // Crisp tapered rolled-paper cones anchored into a brass display collar
    ...cylinder(0, 0, 0.47, 0.51, 0.2, 0.18, 14, BRASS),
    ...cylinder(-0.11, -0.01, 0.48, 0.78, 0.018, 0.044, 10, WARM_CREAM),
    ...cylinder(0.13, 0.03, 0.48, 0.74, 0.018, 0.042, 10, WARM_CREAM),
    // Multi-lobe billowy spun-sugar rose & lavender cotton-candy clouds
    ...ellipsoid([-0.12, -0.02, 0.89], [0.22, 0.21, 0.225], FLOSS_ROSE, 14),
    ...ellipsoid([-0.22, 0.04, 0.94], [0.12, 0.115, 0.12], FLOSS_ROSE, 10),
    ...ellipsoid([-0.03, 0.07, 0.96], [0.115, 0.105, 0.115], FLOSS_ROSE, 10),
    ...ellipsoid([-0.12, -0.02, 1.055], [0.115, 0.105, 0.105], FLOSS_ROSE, 10),
    ...ellipsoid([0.15, 0.05, 0.82], [0.19, 0.18, 0.195], FLOSS_LAVENDER, 14),
    ...ellipsoid([0.22, 0.12, 0.87], [0.11, 0.105, 0.105], FLOSS_LAVENDER, 10),
    ...ellipsoid([0.07, 0.11, 0.89], [0.1, 0.095, 0.095], FLOSS_ROSE, 10),
    // Spinning stainless candyfloss bowl & glass guard on counter ledge
    ...cylinder(-0.04, 0.295, 0.225, 0.275, 0.075, 0.088, 12, m.steel),
    ...cylinder(-0.04, 0.295, 0.275, 0.305, 0.086, 0.086, 12, GLASS_CASE, { capTop: false }),
  ];
}

function stripeCarton(bottom: number, top: number, z0: number, z1: number): Mesh {
  const mesh: Mesh = [];
  for (let side = 0; side < 4; side++) {
    for (let stripe = 0; stripe < 7; stripe++) {
      const panel = (t: number, size: number, z: number): Vec3 =>
        rotatePoint([(t - 0.5) * size, size / 2, z], side);
      const t0 = stripe / 7;
      const t1 = (stripe + 1) / 7;
      mesh.push(
        ...quad(
          [panel(t0, bottom, z0), panel(t1, bottom, z0), panel(t1, top, z1), panel(t0, top, z1)],
          stripe % 2 ? WARM_CREAM : CARTON_RED,
        ),
      );
    }
    mesh.push(
      ...rotateMesh(beam([-top / 2, top / 2, z1], [top / 2, top / 2, z1], 0.032, BRASS), side),
    );
  }
  mesh.push(
    ...box([-bottom / 2, -bottom / 2, z0], [bottom / 2, bottom / 2, z1 - 0.02], CARTON_RED),
  );
  return mesh;
}

function popcornTub(): Mesh {
  const mesh: Mesh = [
    ...squarePlinth(CARTON_RED),
    ...stripeCarton(0.42, 0.58, 0.47, 0.81),
    // Miniature brass-framed glass popcorn warmer cabinet on the counter ledge
    ...box([-0.14, 0.245, 0.225], [0.04, 0.355, 0.34], GLASS_CASE),
    ...box([-0.148, 0.24, 0.334], [0.048, 0.36, 0.352], CARTON_RED),
    ...box([-0.144, 0.242, 0.225], [0.044, 0.358, 0.246], BRASS),
  ];
  // Abundant overflowing mound of 22 buttery popped popcorn puffs!
  for (let i = 0; i < 22; i++) {
    const a = i * 2.39996;
    const r = 0.24 * Math.sqrt(i / 22);
    const h = 0.905 - r * 0.32 + (i % 3) * 0.02;
    mesh.push(
      ...oval(
        [Math.cos(a) * r, Math.sin(a) * r, h],
        0.072 + (i % 2) * 0.012,
        0.062,
        BUTTER_POPCORN,
      ),
    );
  }
  return mesh;
}

function pizzaWedge(): Mesh {
  const a: Vec3 = [-0.36, -0.14, 0.94];
  const b: Vec3 = [0.34, -0.13, 0.94];
  const tip: Vec3 = [0.11, 0.32, 0.51];
  const pepperoni: Vec3[] = [
    [-0.175, -0.02, 0.848],
    [0.16, -0.02, 0.85],
    [-0.01, 0.05, 0.785],
    [0.08, 0.145, 0.695],
    [0.155, 0.165, 0.68],
    [-0.025, 0.14, 0.705],
  ];
  const basil: Vec3[] = [
    [-0.07, -0.04, 0.86],
    [0.12, 0.07, 0.76],
    [0.04, 0.21, 0.635],
  ];
  return [
    ...rooftopPlinth(m.green),
    // Brick pizzeria hearth chimney stack tucked cleanly at rear-left corner
    ...box([-0.34, -0.31, 0.44], [-0.18, -0.15, 0.74], m.brick),
    ...box([-0.36, -0.33, 0.74], [-0.16, -0.13, 0.775], m.stone),
    // Thick artisan tilted pizza slice with hand-tossed blistered crust & melted mozzarella
    ...polygon([a, b, tip], PIZZA_CHEESE),
    ...polygon(
      [
        [-0.36, -0.22, 0.895],
        [0.34, -0.21, 0.895],
        [0.11, 0.23, 0.465],
      ],
      PIZZA_CRUST,
    ),
    // Plump rolled hand-tossed golden crust rim along the back edge & tapered side crusts
    ...beam(a, b, 0.125, PIZZA_CRUST),
    ...beam(a, tip, 0.058, PIZZA_CRUST),
    ...beam(b, tip, 0.058, PIZZA_CRUST),
    // Cupped charred pepperoni slices & fresh basil leaves
    ...pepperoni.flatMap((pt) => oval(pt, 0.056, 0.024, PEPPERONI)),
    ...basil.flatMap((pt) => oval(pt, 0.036, 0.016, BASIL_LEAF)),
    // Wooden pizza peel & miniature pizza box on counter ledge
    ...box([-0.15, 0.25, 0.225], [0.02, 0.355, 0.244], WARM_CREAM),
    ...beam([-0.06, 0.3, 0.248], [0.08, 0.32, 0.256], 0.018, m.timber),
  ];
}

function friesCarton(): Mesh {
  const mesh: Mesh = [
    ...squarePlinth(CARTON_RED),
    ...stripeCarton(0.41, 0.6, 0.47, 0.775),
    // Brass salt shaker & vintage crimson ketchup bottle on the counter ledge
    ...cylinder(-0.09, 0.31, 0.225, 0.285, 0.022, 0.016, 8, CARTON_RED),
    ...cylinder(-0.09, 0.31, 0.285, 0.302, 0.012, 0.008, 8, WARM_CREAM),
    ...cylinder(-0.03, 0.31, 0.225, 0.272, 0.018, 0.018, 8, GLASS_CASE),
    ...cylinder(-0.03, 0.31, 0.272, 0.286, 0.018, 0.015, 8, BRASS),
  ];
  // 15 crisp golden-brown splayed French fries with varied heights & toasted hues
  for (let i = 0; i < 15; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = (col - 2) * 0.095 + (row - 1) * 0.018;
    const y = (row - 1) * 0.088;
    const topZ = 0.91 + ((i * 7 + row * 3) % 5) * 0.042;
    mesh.push(
      ...beam(
        [x, y, 0.7],
        [x * 1.24, y * 1.15 - 0.04, topZ],
        0.062,
        i % 3 === 0 ? CRISPY_FRY_DARK : CRISPY_FRY,
      ),
    );
  }
  return mesh;
}

function souvenirPennants(): Mesh {
  const mesh: Mesh = [
    ...gabledRoof(0.8, 0.74, 0.44, 0.72, m.blue, BRASS),
    // Twin turned oak flagpole masts with gilded finial orbs
    ...beam([-0.33, 0.08, 0.46], [-0.3, 0.08, 0.92], 0.028, DARK_OAK),
    ...beam([0.33, 0.08, 0.46], [0.3, 0.08, 0.92], 0.028, DARK_OAK),
    ...ellipsoid([-0.3, 0.08, 0.935], [0.026, 0.026, 0.028], BRASS, 6),
    ...ellipsoid([0.3, 0.08, 0.935], [0.026, 0.026, 0.028], BRASS, 6),
    // Draped brass bunting cord with 5 fluttering park souvenir pennants
    ...beam([-0.3, 0.08, 0.88], [-0.15, 0.08, 0.81], 0.018, BRASS),
    ...beam([-0.15, 0.08, 0.81], [0, 0.08, 0.785], 0.018, BRASS),
    ...beam([0, 0.08, 0.785], [0.15, 0.08, 0.81], 0.018, BRASS),
    ...beam([0.15, 0.08, 0.81], [0.3, 0.08, 0.88], 0.018, BRASS),
    // Miniature snowglobe & folded souvenir map display on the counter ledge
    ...cylinder(-0.08, 0.305, 0.225, 0.248, 0.032, 0.03, 8, DARK_OAK),
    ...ellipsoid([-0.08, 0.305, 0.278], [0.034, 0.034, 0.034], GLASS_CASE, 8),
    ...box([0.02, 0.275, 0.225], [0.11, 0.34, 0.248], WARM_CREAM),
  ];
  const pennantColors = [
    BALLOON_CRIMSON,
    BALLOON_SAGE,
    BALLOON_OCHRE,
    BALLOON_CORAL,
    BALLOON_SLATE,
  ] as const;
  for (const [i, color] of pennantColors.entries()) {
    const x = -0.22 + i * 0.11;
    const z = 0.79 + x * x * 1.1;
    mesh.push(
      ...polygon(
        [
          [x - 0.048, 0.09, z + 0.014],
          [x + 0.048, 0.09, z - 0.014],
          [x, 0.125, z - 0.118],
        ],
        color,
      ),
    );
  }
  return mesh;
}

const STYLES: readonly ShopStyle[] = [
  {
    slug: 'chips-stall',
    wall: m.timber,
    roof: m.yellow,
    stripes: [m.yellow, m.white],
    display: friesCarton,
  },
  {
    slug: 'ice-cream-stall',
    wall: m.white,
    roof: m.blue,
    stripes: [m.blue, m.white],
    display: iceCreamCone,
  },
  {
    slug: 'candyfloss-stall',
    wall: m.purple,
    roof: m.red,
    stripes: [m.purple, m.white],
    display: candyflossCone,
  },
  {
    slug: 'balloon-stall',
    wall: m.blue,
    roof: m.red,
    stripes: [m.red, m.yellow],
    display: balloonBunch,
  },
  {
    slug: 'pizza-stall',
    wall: m.brick,
    roof: m.green,
    stripes: [m.green, m.white],
    display: pizzaWedge,
  },
  {
    slug: 'popcorn-stall',
    wall: m.red,
    roof: m.white,
    stripes: [m.red, m.white],
    display: popcornTub,
  },
  {
    slug: 'hat-stall',
    wall: m.green,
    roof: m.orange,
    stripes: [m.orange, m.white],
    display: topHat,
  },
  {
    slug: 'souvenir-stall',
    wall: m.stone,
    roof: m.blue,
    stripes: [m.blue, m.yellow],
    display: souvenirPennants,
  },
];

export const SHOP_STALL_MODELS: readonly FacilityModel[] = STYLES.map((style) => ({
  key: `facilities/${style.slug}`,
  frames: 4,
  build: (frame: number): Mesh => [
    ...counterBooth(style.wall, style.roof, frame),
    ...stripedCanopy(...style.stripes),
    ...style.display(frame),
  ],
}));
