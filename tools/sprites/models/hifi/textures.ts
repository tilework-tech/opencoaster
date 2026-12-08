/**
 * Procedural surface materials for detailed sprite models. Every material samples the model's
 * object-space texture point (`Material.objectSpace`), so patterns stay fixed to the model across
 * animation frames and the four camera views. Colours are linear-ish albedo in 0..255; the world
 * rasterizer adds sun, sky fill, specular (per `finish`) and baked occlusion on top.
 *
 * Patterns are sized for the 2x sprite bake, where one tile edge is about 90 screen pixels: a
 * feature smaller than ~0.012 tile disappears, so grain, seams and joints are drawn at 0.02-0.1
 * tile scale and kept low-contrast to match the earthy, crisp classic isometric look.
 */
import { material } from '../../mesh';
import type { Material, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { PALETTE, ramp } from '../../palette';

export type Rgb = readonly [number, number, number];

function hash3(x: number, y: number, z: number, seed: number): number {
  return hash2(x * 7919 + z * 104729, y * 31337 - z * 15485863, seed);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Smooth trilinear value noise in [0, 1). */
export function vnoise(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const zf = smooth(z - zi);
  const c = (dx: number, dy: number, dz: number): number => hash3(xi + dx, yi + dy, zi + dz, seed);
  const x00 = c(0, 0, 0) + (c(1, 0, 0) - c(0, 0, 0)) * xf;
  const x10 = c(0, 1, 0) + (c(1, 1, 0) - c(0, 1, 0)) * xf;
  const x01 = c(0, 0, 1) + (c(1, 0, 1) - c(0, 0, 1)) * xf;
  const x11 = c(0, 1, 1) + (c(1, 1, 1) - c(0, 1, 1)) * xf;
  const y0 = x00 + (x10 - x00) * yf;
  const y1 = x01 + (x11 - x01) * yf;
  return y0 + (y1 - y0) * zf;
}

/** Three-octave fractal value noise in [0, 1). */
export function fbm(x: number, y: number, z: number, seed = 0): number {
  return (
    vnoise(x, y, z, seed) * 0.55 +
    vnoise(x * 2.03, y * 2.03, z * 2.03, seed + 1) * 0.3 +
    vnoise(x * 4.11, y * 4.11, z * 4.11, seed + 2) * 0.15
  );
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

export function tone(c: Rgb, k: number): [number, number, number] {
  return [clamp(c[0] * k), clamp(c[1] * k), clamp(c[2] * k)];
}

export function mix(a: Rgb, b: Rgb, t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Surface frame for planar patterns: `u` runs horizontally along a wall (or along x on roofs and
 * decks), `v` runs up the wall (or along y). `vertical` is true for wall-like faces.
 */
export function surfaceUv(p: Vec3, n: Vec3): { u: number; v: number; vertical: boolean } {
  const az = Math.abs(n[2]);
  if (az > 0.72) return { u: p[0], v: p[1], vertical: false };
  const h = Math.hypot(n[0], n[1]) || 1;
  // Horizontal tangent, made sign-stable so mirrored windings give the same pattern.
  let tx = -n[1] / h;
  let ty = n[0] / h;
  if (tx < -1e-6 || (Math.abs(tx) <= 1e-6 && ty < 0)) {
    tx = -tx;
    ty = -ty;
  }
  return { u: p[0] * tx + p[1] * ty, v: p[2], vertical: true };
}

type Finish = NonNullable<Material['finish']>;

/** Shared exposure and saturation grade so detailed models sit at the brightness of the park art. */
const EXPOSURE = 1.14;
const SATURATION = 1.22;

function grade(c: readonly [number, number, number]): [number, number, number] {
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return [
    clamp((l + (c[0] - l) * SATURATION) * EXPOSURE),
    clamp((l + (c[1] - l) * SATURATION) * EXPOSURE),
    clamp((l + (c[2] - l) * SATURATION) * EXPOSURE),
  ];
}

const RAMP_CHOICES = [
  'asphalt',
  'paving',
  'dirt',
  'brick',
  'stone',
  'steel',
  'white',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
  'wood',
  'timber',
  'glass',
  'skin',
  'animal-gold',
  'animal-chestnut',
  'animal-slate',
  'signal',
  'animal-ivory',
] as const;

/**
 * Palette ramp whose upper-middle shade is nearest `rgb`. Consumers that colour by ramp instead of
 * running `rgbShader` (the indexed sprite fallback and the 3D POV) then see the material's real hue.
 */
export function nearestRamp(rgb: Rgb): string {
  let best: string = 'white';
  let bestD = Infinity;
  for (const name of RAMP_CHOICES) {
    const indices = ramp(name);
    for (const level of [2, 3]) {
      const c = PALETTE[indices[level]!]!;
      const d = (c[0] - rgb[0]) ** 2 * 0.8 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2 * 0.7;
      if (d < bestD) {
        bestD = d;
        best = name;
      }
    }
  }
  return best;
}

function make(
  _rampHint: string,
  finish: Finish,
  shade: (p: Vec3, n: Vec3) => readonly [number, number, number],
  levelBias?: number,
): Material {
  const sample = grade(shade([0.31, 0.27, 0.23], [0.6, 0.6, 0.53]));
  return material(ramp(nearestRamp(sample)), {
    finish,
    objectSpace: true,
    ...(levelBias !== undefined ? { levelBias } : {}),
    rgbShader: (p, n) => grade(shade(p, n)),
  });
}

export interface PaintOptions {
  seed?: number;
  /** Fraction of the surface with chipped paint showing `under`. */
  wear?: number;
  /** Darkening of lower surfaces by rain streaks and dirt (0..1). */
  grime?: number;
  /** Colour revealed by chips (primer, bare steel or wood). */
  under?: Rgb;
  /** Height (tile units) below which grime builds up. */
  grimeHeight?: number;
  finish?: Finish;
  ramp?: string;
}

/** Enamel or gloss paint over metal or wood, with mottling, edge chips and rain streaks. */
export function paint(base: Rgb, options: PaintOptions = {}): Material {
  const seed = options.seed ?? 11;
  const wear = options.wear ?? 0.06;
  const grime = options.grime ?? 0.25;
  const under = options.under ?? tone(base, 0.55);
  const gh = options.grimeHeight ?? 0.5;
  return make(options.ramp ?? 'white', options.finish ?? 'paint', (p) => {
    const mottle = (fbm(p[0] * 9, p[1] * 9, p[2] * 9, seed) - 0.5) * 0.09;
    const chips = wear > 0 ? vnoise(p[0] * 38, p[1] * 38, p[2] * 38, seed + 9) : 0;
    let c: [number, number, number] =
      wear > 0 && chips > 1 - wear ? mix(base, under, 0.85) : tone(base, 1 + mottle);
    const streak = vnoise(p[0] * 26, p[1] * 26, p[2] * 2.2, seed + 4);
    const low = Math.max(0, 1 - p[2] / gh);
    const dirt = grime * (low * 0.22 + (streak - 0.5) * 0.08);
    c = tone(c, 1 - Math.max(-0.04, dirt));
    return c;
  });
}

/** Bare or galvanised metal: brushed streaks, slight oxidation. */
export function metal(
  base: Rgb,
  options: { seed?: number; rust?: number; polish?: boolean } = {},
): Material {
  const seed = options.seed ?? 23;
  const rust = options.rust ?? 0;
  const RUST: Rgb = [122, 72, 46];
  return make(options.polish ? 'yellow' : 'steel', 'metal', (p) => {
    const brushed = (vnoise(p[0] * 4, p[1] * 4, p[2] * 60, seed) - 0.5) * 0.1;
    const blotch = fbm(p[0] * 7, p[1] * 7, p[2] * 7, seed + 3);
    let c = tone(base, 1 + brushed);
    if (rust > 0 && blotch > 1 - rust)
      c = mix(c, RUST, Math.min(1, (blotch - (1 - rust)) * 4) * 0.7);
    return c;
  });
}

/** Polished brass or gilt leaf: warm metal with soft tarnish in recesses. */
export function brass(base: Rgb = [196, 152, 72], seed = 31): Material {
  return make('animal-gold', 'metal', (p) => {
    const tarnish = fbm(p[0] * 14, p[1] * 14, p[2] * 14, seed);
    return mix(tone(base, 1.04), [112, 92, 52], Math.max(0, tarnish - 0.62) * 1.4);
  });
}

export interface WoodOptions {
  seed?: number;
  /** Board width across the grain (tile units). */
  board?: number;
  /** Grain axis on horizontal faces: boards run along x or y. On walls boards run horizontally. */
  axis?: 'x' | 'y';
  /** Vertical boards (board-and-batten) on walls instead of horizontal siding. */
  verticalBoards?: boolean;
  /** Weathering towards silver-grey (0..1). */
  weather?: number;
  /** Fully painted boards (keeps seams and faint grain). */
  painted?: Rgb;
}

/** Sawn timber boards: per-board tone, long fibre grain, dark seams, occasional knots. */
export function wood(base: Rgb, options: WoodOptions = {}): Material {
  const seed = options.seed ?? 41;
  const board = options.board ?? 0.06;
  const weather = options.weather ?? 0;
  const GREY: Rgb = [138, 132, 120];
  return make('wood', options.painted ? 'paint' : 'wood', (p, n) => {
    const { u, v, vertical } = surfaceUv(p, n);
    let along: number;
    let across: number;
    if (vertical) {
      if (options.verticalBoards) {
        along = v;
        across = u;
      } else {
        along = u;
        across = v;
      }
    } else if (options.axis === 'y') {
      along = p[1];
      across = p[0];
    } else {
      along = p[0];
      across = p[1];
    }
    const row = Math.floor(across / board);
    const f = across / board - row;
    // Stagger butt joints every ~0.6 tile.
    const joint = (along + hash2(row, 3, seed) * 0.6) / 0.62;
    const jf = joint - Math.floor(joint);
    const boardTone = (hash2(row, Math.floor(joint), seed) - 0.5) * 0.2;
    const grain = (vnoise(along * 6, across * 90, row, seed + 5) - 0.5) * 0.22;
    const fibre = (vnoise(along * 30, across * 260, row, seed + 6) - 0.5) * 0.1;
    const knot = vnoise(along * 9, across * 9, row * 3, seed + 8) > 0.86 ? -0.16 : 0;
    const seam = f < 0.09 ? -0.38 : f > 0.92 ? 0.08 : 0;
    const butt = jf < 0.025 ? -0.3 : 0;
    const k = 1 + boardTone + grain + fibre + knot + seam + butt;
    let c: [number, number, number] = options.painted
      ? tone(options.painted, 1 + (k - 1) * 0.35)
      : tone(base, k);
    if (weather > 0)
      c = mix(c, tone(GREY, k), weather * (0.6 + 0.4 * vnoise(along * 3, across * 3, 0, seed + 9)));
    return c;
  });
}

export interface MasonryOptions {
  seed?: number;
  /** Course height (tile units). */
  course?: number;
  /** Block length (tile units). */
  length?: number;
  mortar?: Rgb;
  /** Tone variation between blocks (0..1). */
  variation?: number;
  /** Moss and damp near the ground (0..1). */
  damp?: number;
  /** Tooled rough face texture strength. */
  rough?: number;
}

/** Coursed ashlar or brick in running bond with recessed mortar and block-face tooling. */
export function masonry(base: Rgb, options: MasonryOptions = {}): Material {
  const seed = options.seed ?? 53;
  const course = options.course ?? 0.07;
  const len = options.length ?? 0.14;
  const mortar = options.mortar ?? tone(base, 0.62);
  const variation = options.variation ?? 0.16;
  const damp = options.damp ?? 0;
  const rough = options.rough ?? 0.1;
  const MOSS: Rgb = [92, 104, 64];
  return make('stone', 'masonry', (p, n) => {
    const { u, v, vertical } = surfaceUv(p, n);
    const a = vertical ? u : p[0];
    const b = vertical ? v : p[1];
    const row = Math.floor(b / course);
    const fb = b / course - row;
    const shift = row & 1 ? 0.5 : 0;
    const col = Math.floor(a / len + shift);
    const fa = a / len + shift - col;
    const jointA = 0.06 * (0.14 / len);
    const jointB = 0.11 * (0.07 / course);
    if (fb < jointB || fa < jointA)
      return tone(mortar, 0.92 + vnoise(a * 40, b * 40, 0, seed) * 0.16);
    const id = hash2(col, row, seed);
    const face = (fbm(a * 34, b * 34, id * 9, seed + 2) - 0.5) * rough * 2;
    // Upper arris catches light, lower edge falls into shadow.
    const arris = fb > 0.86 ? 0.08 : fb < jointB + 0.12 ? -0.08 : 0;
    let c = tone(base, 1 + (id - 0.5) * variation * 2 + face + arris);
    if (damp > 0 && vertical) {
      const m = Math.max(0, 1 - p[2] / 0.22) * damp * (0.5 + vnoise(a * 12, b * 12, 0, seed + 4));
      c = mix(c, MOSS, Math.min(0.7, m));
    }
    return c;
  });
}

/** Overlapping roof shingles or slates in staggered rows, each with a shadowed butt edge. */
export function shingles(
  base: Rgb,
  options: {
    seed?: number;
    row?: number;
    width?: number;
    variation?: number;
    scallop?: boolean;
    finish?: Finish;
  } = {},
): Material {
  const seed = options.seed ?? 61;
  const rowH = options.row ?? 0.045;
  const width = options.width ?? 0.06;
  const variation = options.variation ?? 0.12;
  return make('animal-slate', options.finish ?? 'masonry', (p, n) => {
    // Rows follow height on any sloped face; the horizontal tangent runs along each row.
    const h = Math.hypot(n[0], n[1]);
    let u: number;
    if (h < 1e-3) u = p[0];
    else {
      let tx = -n[1] / h;
      let ty = n[0] / h;
      if (tx < -1e-6 || (Math.abs(tx) <= 1e-6 && ty < 0)) {
        tx = -tx;
        ty = -ty;
      }
      u = p[0] * tx + p[1] * ty;
    }
    // Distance along the slope, so rows keep their spacing on steep and shallow roofs alike.
    const slope = h < 1e-3 ? 1 : Math.max(0.2, h);
    const s = p[2] / slope;
    const row = Math.floor(s / rowH);
    const fr = s / rowH - row;
    const shift = row & 1 ? 0.5 : 0;
    const col = Math.floor(u / width + shift);
    const fc = u / width + shift - col;
    const id = hash2(col, row, seed);
    let edge = fr;
    if (options.scallop) edge = fr - 0.35 * Math.sin(fc * Math.PI);
    // The lower butt edge of each course shades the course beneath it.
    const butt = edge < 0.16 ? -0.32 : edge < 0.3 ? -0.1 : 0;
    const gap = fc < 0.05 ? -0.22 : 0;
    const grain = (vnoise(u * 50, s * 140, id * 7, seed + 3) - 0.5) * 0.1;
    return tone(base, 1 + (id - 0.5) * variation * 2 + butt + gap + grain);
  });
}

/** Striped awning or tent canvas: soft weave, stripe colour from `stripe(p)`, faint soiling. */
export function canvas(stripe: (p: Vec3) => Rgb, seed = 71): Material {
  return make('white', 'paint', (p) => {
    const c = stripe(p);
    const weave =
      (Math.floor(p[0] * 160) + Math.floor(p[1] * 160) + Math.floor(p[2] * 160)) & 1
        ? 0.025
        : -0.025;
    const soil = (fbm(p[0] * 6, p[1] * 6, p[2] * 6, seed) - 0.5) * 0.1;
    return tone(c, 1 + weave + soil);
  });
}

/** Window glass: dark interior with a sky reflection that brightens towards the top of each pane. */
export function glass(tint: Rgb = [58, 78, 98], seed = 81): Material {
  return make('glass', 'glass', (p, n) => {
    const { u, v } = surfaceUv(p, n);
    const streak = (((u * 2.6 + v * 1.9) % 0.5) + 0.5) % 0.5;
    const glint = streak > 0.08 && streak < 0.14 ? 0.35 : 0;
    const sky = Math.max(0, Math.min(1, (v * 8) % 1)) * 0.12;
    const d = (vnoise(u * 20, v * 20, 0, seed) - 0.5) * 0.06;
    return tone(tint, 1 + glint + sky + d);
  });
}

/** Warm interior glow seen through glass (self-lit, ignores the sun). */
export function glow(color: Rgb, seed = 91): Material {
  return material(ramp('yellow'), {
    fixedLevel: 4,
    objectSpace: true,
    rgbShader: (p) => tone(color, 0.92 + vnoise(p[0] * 30, p[1] * 30, p[2] * 30, seed) * 0.16),
  });
}

/** Matte black rubber (tyres, bumpers, seat pads). */
export function rubber(base: Rgb = [46, 44, 48], seed = 97): Material {
  return make(
    'steel',
    'paint',
    (p) => tone(base, 1 + (vnoise(p[0] * 40, p[1] * 40, p[2] * 40, seed) - 0.5) * 0.12),
    -0.4,
  );
}

/** Corrugated sheet metal (sheds, porch roofs): ribs as alternating light bands. */
export function corrugated(
  base: Rgb,
  options: { seed?: number; pitch?: number; rust?: number } = {},
): Material {
  const seed = options.seed ?? 101;
  const pitch = options.pitch ?? 0.03;
  const rust = options.rust ?? 0.1;
  const RUST: Rgb = [128, 76, 48];
  return make('steel', 'metal', (p, n) => {
    const { u } = surfaceUv(p, n);
    const az = Math.abs(n[2]);
    const across = az > 0.72 ? p[0] : u;
    const rib = Math.sin((across / pitch) * Math.PI * 2);
    let c = tone(base, 1 + rib * 0.1);
    const r = fbm(p[0] * 8, p[1] * 8, p[2] * 8, seed);
    if (r > 1 - rust) c = mix(c, RUST, Math.min(0.75, (r - (1 - rust)) * 5));
    return c;
  });
}

/** Self-lit bulb or lamp. */
export function lamp(color: Rgb = [255, 226, 150]): Material {
  return material(ramp('yellow'), { fixedLevel: 4, rgbShader: () => color });
}

/** Plain colour with gentle mottling (for small parts where a pattern would alias). */
export function plain(base: Rgb, finish: Finish = 'paint', seed = 7, rampName = 'white'): Material {
  return make(rampName, finish, (p) =>
    tone(base, 1 + (vnoise(p[0] * 18, p[1] * 18, p[2] * 18, seed) - 0.5) * 0.08),
  );
}

/** Concrete or terrazzo slab with aggregate speckle and expansion joints every `joint` tiles. */
export function concrete(base: Rgb, options: { seed?: number; joint?: number } = {}): Material {
  const seed = options.seed ?? 111;
  const joint = options.joint ?? 0.5;
  return make('stone', 'masonry', (p, n) => {
    const { u, v, vertical } = surfaceUv(p, n);
    const a = vertical ? u : p[0];
    const b = vertical ? v : p[1];
    const ja = (((a / joint) % 1) + 1) % 1;
    const jb = (((b / joint) % 1) + 1) % 1;
    const seam = !vertical && (ja < 0.02 || jb < 0.02) ? -0.18 : 0;
    const speck = hash2(Math.floor(a * 120), Math.floor(b * 120), seed) > 0.9 ? -0.08 : 0;
    const blotch = (fbm(a * 5, b * 5, p[2] * 5, seed + 1) - 0.5) * 0.12;
    return tone(base, 1 + seam + speck + blotch);
  });
}
