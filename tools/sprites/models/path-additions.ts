import {
  beam,
  box,
  cylinder,
  mapMesh,
  material,
  PHYSICAL_Z,
  polygon,
  quad,
  rotateMesh,
} from '../mesh';
import type { Material, Mesh } from '../mesh';
import { hash2 } from '../noise';
import { ramp } from '../palette';
import { ellipsoid, glow, line, turn } from './scenery-themes/landmark-mesh';
import { donationBoxModel, infoSignModel } from './scenery-themes/zoo-viewing';

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Oiled warm cedar/oak planks with horizontal wood-grain streaks & shadow grooves. */
const WOOD: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 42), Math.floor(z * 26), 17) - 0.5) * 18;
    const plank = Math.abs(((z / PHYSICAL_Z) * 16) % 1) < 0.12 ? -18 : 0;
    const d = grain + plank;
    return [clampByte(126 + d), clampByte(78 + d * 0.88), clampByte(48 + d * 0.72)];
  },
});

const WOOD_DARK: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 38), Math.floor(z * 24), 23) - 0.5) * 16;
    const lap = Math.abs(((z / PHYSICAL_Z) * 18) % 1) < 0.14 ? -22 : 0;
    const d = grain + lap;
    return [clampByte(88 + d), clampByte(56 + d * 0.85), clampByte(38 + d * 0.72)];
  },
});

const TIMBER: Material = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 44), Math.floor(z * 28), 31) - 0.5) * 18;
    return [clampByte(162 + grain), clampByte(122 + grain * 0.9), clampByte(78 + grain * 0.75)];
  },
});

/** Hammered Victorian dark wrought-iron patina. */
const IRON: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const pit = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 11) - 0.5) * 14;
    return [clampByte(50 + pit), clampByte(56 + pit), clampByte(66 + pit)];
  },
});

const STEEL: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const streak = (hash2(Math.floor((x + y) * 42), Math.floor(z * 32), 41) - 0.5) * 16;
    return [clampByte(106 + streak), clampByte(116 + streak), clampByte(130 + streak)];
  },
});

const BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 46), Math.floor(z * 46), 53) - 0.5) * 14;
    return [clampByte(192 + brush), clampByte(154 + brush * 0.9), clampByte(66 + brush * 0.6)];
  },
});

const GOLD_GLOW: Material = glow('yellow');

/** Dressed granite/ashlar stone plinth texture. */
const STONE: Material = material(ramp('stone'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const grit = (hash2(Math.floor((x + y) * 40), Math.floor(z * 40), 67) - 0.5) * 20;
    const joint = Math.abs(((x + 0.5) * 4) % 1) < 0.08 ? -16 : 0;
    const d = grit + joint;
    return [clampByte(150 + d), clampByte(146 + d * 0.98), clampByte(138 + d * 0.94)];
  },
});

/** Harmonized woven burgundy-crimson shelter awning canvas with concave fold shading. */
const AWNING_RED: Material = material(ramp('red'), {
  rgbShader: ([x, y, z]) => {
    const stripe = ((x + 0.5) * 8) % 1;
    const s = stripe < 0 ? stripe + 1 : stripe;
    const fold = Math.sin(s * Math.PI) * 14 - 7;
    const seam = s < 0.08 || s > 0.92 ? -20 : 0;
    const weave = (hash2(Math.floor(x * 52), Math.floor((y + z) * 52), 79) - 0.5) * 10;
    const d = fold + seam + weave;
    return [clampByte(148 + d), clampByte(44 + d * 0.6), clampByte(42 + d * 0.6)];
  },
});

/** Harmonized warm heritage-cream woven shelter awning canvas (never glaring plastic white). */
const AWNING_CREAM: Material = material(ramp('animal-ivory'), {
  rgbShader: ([x, y, z]) => {
    const stripe = ((x + 0.5) * 8) % 1;
    const s = stripe < 0 ? stripe + 1 : stripe;
    const fold = Math.sin(s * Math.PI) * 14 - 7;
    const seam = s < 0.08 || s > 0.92 ? -20 : 0;
    const weave = (hash2(Math.floor(x * 52), Math.floor((y + z) * 52), 83) - 0.5) * 10;
    const d = fold + seam + weave;
    return [clampByte(192 + d), clampByte(180 + d * 0.96), clampByte(156 + d * 0.9)];
  },
});

/** Hammered heritage park-green cast-iron bin enamel. */
const GREEN: Material = material(ramp('green'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const hammer = (hash2(Math.floor((x + y) * 52), Math.floor(z * 52), 91) - 0.5) * 16;
    return [clampByte(42 + hammer * 0.7), clampByte(82 + hammer), clampByte(54 + hammer * 0.8)];
  },
});

const GREEN_TRIM: Material = material(ramp('green'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const hammer = (hash2(Math.floor((x + y) * 48), Math.floor(z * 48), 97) - 0.5) * 14;
    return [clampByte(56 + hammer * 0.7), clampByte(102 + hammer), clampByte(66 + hammer * 0.8)];
  },
});

/** Weathered verdigris copper cap for park streetlamps. */
const COPPER_CAP: Material = material(ramp('green'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const pat = (hash2(Math.floor((x + y) * 56), Math.floor(z * 56), 101) - 0.5) * 18;
    return [clampByte(68 + pat * 0.7), clampByte(118 + pat), clampByte(98 + pat * 0.9)];
  },
});

/** Warm glowing frosted-glass streetlamp diffuser with bright inner filament gradient. */
const LAMP_DIFFUSER: Material = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([, , z]) => {
    const t = Math.max(0, Math.min(1, (z / PHYSICAL_Z - 0.44) / 0.055));
    const core = 1 - Math.abs(t - 0.52) * 1.4;
    return [clampByte(242 + core * 13), clampByte(206 + core * 36), clampByte(120 + core * 68)];
  },
});

const GLASS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const diag = Math.abs(((x + y) * 5 + z * 4) % 1);
    const glint = diag < 0.16 ? 48 : 0;
    return [clampByte(38 + glint), clampByte(56 + glint), clampByte(78 + glint * 1.1)];
  },
});

const GLOOM: Material = material(ramp('gloom'), { fixedLevel: 1 });
const PAPER_LITTER: Material = material(ramp('animal-ivory'), { levelBias: -0.2 });

const TV_CASING: Material = material(ramp('asphalt'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 48), Math.floor(z * 48), 107) - 0.5) * 12;
    return [clampByte(56 + grain), clampByte(62 + grain), clampByte(72 + grain)];
  },
});

/** Harmonized backlit CRT queue-TV glass screen with subtle scanlines, park map graphics & sky reflection. */
const TV_CRT_SCREEN: Material = material(ramp('glass'), {
  fixedLevel: 4,
  rgbShader: ([, y, z]) => {
    const u = (y + 0.102) / 0.204; // 0..1 across screen width
    const v = (z / PHYSICAL_Z - 0.388) / 0.13; // 0..1 bottom..top
    const scanline = Math.sin(v * 28 * Math.PI) * 6;
    const diag = u * 0.7 + v * 0.6;
    const glint = diag > 0.78 && diag < 0.9 ? 36 : 0;
    // Top navy-slate header bar
    if (v > 0.78) {
      return [clampByte(48 + glint), clampByte(88 + glint), clampByte(138 + glint)];
    }
    // Bottom ticker strip
    if (v < 0.16) {
      return [clampByte(42 + glint), clampByte(72 + glint), clampByte(112 + glint)];
    }
    // Left park-map graphic (lush green + coaster orange loop), right status card (warm amber)
    if (u < 0.52) {
      const loop = Math.abs(Math.hypot(u - 0.26, v - 0.48) - 0.12) < 0.035;
      if (loop)
        return [clampByte(220 + scanline), clampByte(142 + scanline), clampByte(68 + scanline)];
      return [
        clampByte(68 + scanline + glint),
        clampByte(128 + scanline + glint),
        clampByte(84 + scanline + glint),
      ];
    }
    if (v > 0.48) {
      return [
        clampByte(192 + scanline + glint),
        clampByte(78 + scanline + glint),
        clampByte(64 + scanline + glint),
      ];
    }
    return [
      clampByte(216 + scanline + glint),
      clampByte(178 + scanline + glint),
      clampByte(96 + scanline + glint),
    ];
  },
});

const TV_GOLD: Material = material(ramp('yellow'), { fixedLevel: 4 });
const TV_LED_GREEN: Material = material(ramp('green'), { fixedLevel: 3 });

/**
 * Victorian park rain shelter: dressed stone plinths, chamfered oiled-timber posts with diagonal
 * knee braces, paneled wainscoting rear wind-screen with glazed upper sidelight windows, slatted
 * built-in bench, woven burgundy-and-cream striped pavilion canopy, hanging brass lantern & finials.
 */
export function shelterMesh(): Mesh {
  const out: Mesh = [];

  // Stone corner plinths and chamfered timber posts with diagonal knee braces.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * 0.37;
      const py = sy * 0.35;
      out.push(
        ...box([px - 0.056, py - 0.056, 0], [px + 0.056, py + 0.056, 0.09], STONE),
        ...box([px - 0.045, py - 0.045, 0.09], [px + 0.045, py + 0.045, 0.14], WOOD_DARK),
        ...box([px - 0.03, py - 0.03, 0.14], [px + 0.03, py + 0.03, 0.98], WOOD),
        ...box([px - 0.042, py - 0.042, 0.915], [px + 0.042, py + 0.042, 0.98], TIMBER),
        // Diagonal timber knee braces into the eaves beam.
        ...beam([px, py, 0.72], [px - sx * 0.17, py, 0.93], 0.026, WOOD_DARK),
        ...beam([px, py, 0.72], [px, py - sy * 0.16, 0.93], 0.026, WOOD_DARK),
      );
    }
  }

  // Dressed stone floor sill & sheltered slatted bench with glazed-upper wainscoting wind-screen.
  out.push(
    ...box([-0.38, -0.34, 0], [0.38, 0.34, 0.042], STONE),
    // Lower solid paneled wainscoting rear wall (along +y) + upper glazed sidelight transom panes!
    ...box([-0.35, 0.312, 0.08], [0.35, 0.362, 0.56], WOOD_DARK),
    ...box([-0.34, 0.302, 0.08], [0.34, 0.372, 0.132], TIMBER),
    ...box([-0.34, 0.302, 0.535], [0.34, 0.372, 0.58], TIMBER),
    ...box([-0.34, 0.302, 0.765], [0.34, 0.372, 0.815], TIMBER),
    // Glazed transom window panels above the wainscot rail with mullions
    ...box([-0.33, 0.322, 0.58], [0.33, 0.352, 0.765], GLASS),
    ...box([-0.14, 0.298, 0.12], [-0.1, 0.368, 0.79], TIMBER),
    ...box([0.1, 0.298, 0.12], [0.14, 0.368, 0.79], TIMBER),
    // Bench cast-iron legs & curved armrests inside the shelter.
    ...box([-0.31, -0.18, 0.04], [-0.27, 0.28, 0.37], IRON),
    ...box([0.27, -0.18, 0.04], [0.31, 0.28, 0.37], IRON),
    ...box([-0.02, -0.14, 0.04], [0.02, 0.26, 0.37], IRON),
    ...box([-0.32, -0.16, 0.43], [-0.26, 0.26, 0.48], IRON),
    ...box([0.26, -0.16, 0.43], [0.32, 0.26, 0.48], IRON),
  );
  // Slatted hardwood seat & backrest.
  for (let i = 0; i < 3; i++) {
    const y0 = -0.17 + i * 0.135;
    out.push(...box([-0.32, y0, 0.37], [0.32, y0 + 0.105, 0.415], i === 1 ? WOOD : TIMBER));
  }
  for (let i = 0; i < 2; i++) {
    const z0 = 0.47 + i * 0.11;
    out.push(...box([-0.32, 0.22, z0], [0.32, 0.28, z0 + 0.08], TIMBER));
  }

  // Hanging warm Victorian brass shelter lantern suspended under the central ridge
  out.push(
    ...cylinder(0, 0.02, 0.99, 1.32, 0.01, 0.01, 6, IRON),
    ...cylinder(0, 0.02, 0.91, 0.985, 0.036, 0.046, 6, GOLD_GLOW),
    ...cylinder(0, 0.02, 0.98, 1.015, 0.056, 0.018, 6, BRASS),
  );

  // Timber eaves frame & gable end trusses.
  out.push(
    ...box([-0.5, -0.46, 0.91], [0.5, -0.4, 0.97], TIMBER),
    ...box([-0.5, 0.4, 0.91], [0.5, 0.46, 0.97], TIMBER),
    ...box([-0.46, -0.44, 0.91], [-0.4, 0.44, 0.97], TIMBER),
    ...box([0.4, -0.44, 0.91], [0.46, 0.44, 0.97], TIMBER),
  );
  for (const sx of [-1, 1]) {
    const x = sx * 0.42;
    out.push(
      ...polygon(
        [
          [x, -0.44, 0.96],
          [x, 0.44, 0.96],
          [x, 0, 1.33],
        ],
        WOOD_DARK,
      ),
      ...beam([x, -0.46, 0.95], [x, 0, 1.35], 0.036, TIMBER),
      ...beam([x, 0.46, 0.95], [x, 0, 1.35], 0.036, TIMBER),
      ...beam([x, 0, 0.96], [x, 0, 1.33], 0.03, TIMBER),
      ...beam([x, -0.22, 0.96], [x, 0, 1.15], 0.022, TIMBER),
      ...beam([x, 0.22, 0.96], [x, 0, 1.15], 0.022, TIMBER),
    );
  }

  // Striped burgundy-and-warm-cream woven canvas pitched pavilion awning with scalloped valance.
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    const x0 = -0.5 + (i / stripes) * 1.0;
    const x1 = -0.5 + ((i + 1) / stripes) * 1.0;
    const xm = (x0 + x1) * 0.5;
    const mat = i % 2 === 0 ? AWNING_RED : AWNING_CREAM;
    out.push(
      ...quad(
        [
          [x0, -0.5, 0.92],
          [x1, -0.5, 0.92],
          [x1, 0, 1.36],
          [x0, 0, 1.36],
        ],
        mat,
      ),
      ...quad(
        [
          [x0, 0.5, 0.92],
          [x1, 0.5, 0.92],
          [x1, 0, 1.36],
          [x0, 0, 1.36],
        ],
        mat,
      ),
    );
    // Scalloped hanging valance flaps on front and back eaves with subtle brass fringe tips.
    for (const sy of [-1, 1]) {
      const y = sy * 0.5;
      out.push(
        ...polygon(
          [
            [x0, y, 0.92],
            [x0 + 0.016, y, 0.865],
            [xm, y, 0.848],
            [x1 - 0.016, y, 0.865],
            [x1, y, 0.92],
          ],
          mat,
        ),
      );
    }
  }

  // Ornate brass ridge beam, delicate cresting & finial orbs (strictly within 3.2..4.2 GH).
  out.push(...beam([-0.51, 0, 1.365], [0.51, 0, 1.365], 0.038, BRASS));
  for (const sx of [-0.46, 0, 0.46]) {
    out.push(
      ...cylinder(sx, 0, 1.37, 1.46, 0.024, 0.012, 8, BRASS),
      ...ellipsoid([sx, 0, 1.47], [0.026, 0.026, 0.028], BRASS, 6),
    );
  }
  return out;
}

/**
 * Path additions are authored for the edge of tile (0, 0) facing +x: the open path edge is toward
 * +x, so a bench puts its backrest on +x and its seat faces -x, into the path.
 */
const BENCH_HALF_LENGTH = 0.235;
const BENCH_SEAT_Z = 0.108;
const BENCH_TOP_Z = 0.228;

/** Ornate Victorian cast-iron bench side standard with scrolled feet, armrests, and curved back stay. */
function victorianBenchStandard(y: number, withArmrest: boolean): Mesh {
  const out: Mesh = [
    // Flared cast-iron front & rear feet
    ...box([-0.068, y - 0.014, 0], [-0.036, y + 0.014, 0.024], IRON),
    ...box([0.032, y - 0.014, 0], [0.066, y + 0.014, 0.024], IRON),
    // Sweeping front & rear legs
    ...beam([-0.054, y, 0.016], [-0.044, y, BENCH_SEAT_Z + 0.008], 0.018, IRON),
    ...beam([0.048, y, 0.016], [0.044, y, BENCH_SEAT_Z + 0.008], 0.018, IRON),
    // Under-seat curved iron stretcher bar & decorative brace
    ...beam([-0.052, y, 0.058], [0.048, y, 0.058], 0.014, IRON),
    ...beam([-0.055, y, BENCH_SEAT_Z], [0.055, y, BENCH_SEAT_Z], 0.016, IRON),
    // Reclined backrest iron stay rising to the crest
    ...beam([0.044, y, BENCH_SEAT_Z], [0.068, y, BENCH_TOP_Z - 0.008], 0.018, IRON),
  ];
  if (withArmrest) {
    out.push(
      ...line(
        [
          [-0.052, y, BENCH_SEAT_Z + 0.01],
          [-0.056, y, BENCH_SEAT_Z + 0.052],
          [-0.01, y, BENCH_SEAT_Z + 0.058],
          [0.052, y, BENCH_SEAT_Z + 0.052],
        ],
        0.015,
        IRON,
      ),
    );
  }
  return out;
}

/** Ornate Victorian park bench with curved cast-iron standards, armrests, and wood-grained timber slats. */
export function benchMesh(): Mesh {
  return [
    ...victorianBenchStandard(-BENCH_HALF_LENGTH + 0.025, true),
    ...victorianBenchStandard(0, false),
    ...victorianBenchStandard(BENCH_HALF_LENGTH - 0.025, true),
    // Three contoured hardwood seat slats with narrow shadow gaps
    ...box(
      [-0.066, -BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.002],
      [-0.03, BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.02],
      WOOD,
    ),
    ...box(
      [-0.022, -BENCH_HALF_LENGTH, BENCH_SEAT_Z],
      [0.014, BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.018],
      TIMBER,
    ),
    ...box(
      [0.022, -BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.004],
      [0.052, BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.022],
      WOOD,
    ),
    // Three slatted reclined backrest planks with curved upper crest slat
    ...box([0.046, -BENCH_HALF_LENGTH, 0.145], [0.066, BENCH_HALF_LENGTH, 0.168], WOOD),
    ...box([0.052, -BENCH_HALF_LENGTH, 0.175], [0.072, BENCH_HALF_LENGTH, 0.198], TIMBER),
    ...box([0.057, -BENCH_HALF_LENGTH, 0.204], [0.077, BENCH_HALF_LENGTH, BENCH_TOP_Z], TIMBER),
    // Subtle antique brass fastener studs along the iron standards
    ...box(
      [-0.056, -BENCH_HALF_LENGTH + 0.018, BENCH_SEAT_Z + 0.018],
      [-0.04, -BENCH_HALF_LENGTH + 0.032, BENCH_SEAT_Z + 0.025],
      BRASS,
    ),
    ...box(
      [-0.056, BENCH_HALF_LENGTH - 0.032, BENCH_SEAT_Z + 0.018],
      [-0.04, BENCH_HALF_LENGTH - 0.018, BENCH_SEAT_Z + 0.025],
      BRASS,
    ),
  ];
}

/** Vandalised Victorian bench: snapped seat & backrest planks and scattered splinters, same height. */
export function brokenBenchMesh(): Mesh {
  return [
    ...victorianBenchStandard(-BENCH_HALF_LENGTH + 0.025, true),
    ...victorianBenchStandard(0, false),
    ...victorianBenchStandard(BENCH_HALF_LENGTH - 0.025, true),
    ...box(
      [0.022, -BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.004],
      [0.052, BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.022],
      WOOD_DARK,
    ),
    ...box([-0.022, -BENCH_HALF_LENGTH, BENCH_SEAT_Z], [0.014, 0.03, BENCH_SEAT_Z + 0.018], TIMBER),
    ...box(
      [-0.066, -BENCH_HALF_LENGTH, BENCH_SEAT_Z + 0.002],
      [-0.03, -0.02, BENCH_SEAT_Z + 0.02],
      WOOD,
    ),
    ...beam([-0.09, 0.04, 0.015], [-0.03, 0.21, 0.028], 0.028, TIMBER),
    ...box([0.046, -BENCH_HALF_LENGTH, 0.145], [0.066, BENCH_HALF_LENGTH, 0.168], WOOD_DARK),
    ...box([0.052, -BENCH_HALF_LENGTH, 0.175], [0.072, 0.05, 0.198], TIMBER),
    ...box([0.057, -BENCH_HALF_LENGTH, 0.204], [0.077, -0.04, BENCH_TOP_Z], TIMBER),
  ];
}

const BIN_TOP_Z = 0.172;

/** Classic hooded park litter bin: cast-iron plinth, hammered heritage-green body with brass bands, hooded dome lid. */
export function binMesh(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.058, IRON],
        [0.016, 0.056, IRON],
        [0.024, 0.048, IRON],
        [0.122, 0.053, GREEN],
        [0.132, 0.058, IRON],
      ],
      8,
    ),
    ...cylinder(0, 0, 0.068, 0.078, 0.054, 0.054, 8, BRASS, { capTop: false }),
    ...[0, 1, 2, 3].flatMap((k) => {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      return beam(
        [Math.cos(a) * 0.051, Math.sin(a) * 0.051, 0.022],
        [Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0.126],
        0.012,
        IRON,
      );
    }),
    ...box([-0.048, -0.036, 0.128], [0.025, 0.036, 0.156], GLOOM),
    ...box([0.008, -0.052, 0.128], [0.054, 0.052, 0.162], GREEN_TRIM),
    ...box([-0.056, -0.054, 0.154], [0.056, 0.054, 0.165], IRON),
    ...cylinder(0, 0, 0.164, BIN_TOP_Z, 0.024, 0.014, 8, BRASS),
  ];
}

/** Vandalised park litter bin: dented body with smashed hood lid knocked onto the ground beside it. */
export function brokenBinMesh(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.058, IRON],
        [0.016, 0.056, IRON],
        [0.024, 0.048, IRON],
        [0.122, 0.053, GREEN],
      ],
      8,
    ),
    ...cylinder(0, 0, 0.068, 0.078, 0.054, 0.054, 8, BRASS, { capTop: false }),
    ...box([-0.045, -0.045, 0.122], [0.045, 0.045, 0.132], GLOOM),
    ...box([0.008, -0.052, 0.124], [0.054, 0.004, 0.162], GREEN_TRIM),
    ...box([-0.012, -0.052, 0.154], [0.056, 0.006, BIN_TOP_Z], IRON),
    ...box([-0.115, 0.01, 0], [-0.062, 0.064, 0.022], IRON),
    ...box([-0.088, -0.045, 0], [-0.065, -0.02, 0.016], PAPER_LITTER),
  ];
}

const LAMP_TOP_Z = 0.534;

/**
 * Ornate Victorian park streetlamp: stepped cast-iron plinth, fluted tapered post with brass collars,
 * warm frosted-glass globe lantern with wrought-iron cage ribs, verdigris copper hood & brass spire.
 * Kept slim so projected width stays 5-8px in every view.
 */
export function lampMesh(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.048, IRON],
        [0.028, 0.045, IRON],
        [0.062, 0.03, IRON],
        [0.12, 0.022, STEEL],
        [0.14, 0.029, BRASS],
        [0.156, 0.02, IRON],
        [0.37, 0.015, STEEL],
        [0.39, 0.027, IRON],
        [0.415, 0.02, IRON],
        [0.43, 0.046, IRON],
        [0.442, 0.04, BRASS],
      ],
      8,
    ),
    ...turn(
      0,
      0,
      [
        [0.442, 0.036, LAMP_DIFFUSER],
        [0.468, 0.046, LAMP_DIFFUSER],
        [0.494, 0.04, LAMP_DIFFUSER],
      ],
      8,
    ),
    ...[0, 1, 2, 3].flatMap((k) => {
      const a = (k / 4) * Math.PI * 2;
      return beam(
        [Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0.438],
        [Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.498],
        0.008,
        IRON,
      );
    }),
    ...turn(
      0,
      0,
      [
        [0.492, 0.056, IRON],
        [0.504, 0.042, COPPER_CAP],
        [0.518, 0.02, IRON],
        [LAMP_TOP_Z, 0.006, BRASS],
      ],
      8,
    ),
  ];
}

/** Vandalised streetlamp: shattered dark glass lantern and crooked half-missing copper hood at intact height. */
export function brokenLampMesh(): Mesh {
  return [
    ...turn(
      0,
      0,
      [
        [0, 0.048, IRON],
        [0.028, 0.045, IRON],
        [0.062, 0.03, IRON],
        [0.12, 0.022, STEEL],
        [0.14, 0.029, BRASS],
        [0.156, 0.02, IRON],
        [0.37, 0.015, STEEL],
        [0.39, 0.027, IRON],
        [0.415, 0.02, IRON],
        [0.43, 0.046, IRON],
      ],
      8,
    ),
    ...cylinder(0, 0, 0.44, 0.492, 0.031, 0.028, 8, GLASS),
    ...beam([-0.038, 0, 0.438], [-0.042, 0.01, 0.495], 0.008, IRON),
    ...beam([0.038, 0, 0.438], [0.034, -0.008, 0.495], 0.008, IRON),
    ...box([-0.048, -0.048, 0.494], [0.008, 0.048, 0.514], COPPER_CAP),
    ...beam([-0.012, 0, 0.51], [0.006, 0.004, LAMP_TOP_Z], 0.01, IRON),
  ];
}

/**
 * Crisp Queue-Line TV mounted on a bolted cast-iron pedestal & dual-arm cradle with weather hood
 * and harmonized two-sided backlit CRT park broadcast displays (no garish flat primary blocks).
 */
export function queueTvMesh(): Mesh {
  const out: Mesh = [
    ...turn(
      0,
      0,
      [
        [0, 0.048, IRON],
        [0.026, 0.044, IRON],
        [0.055, 0.028, STEEL],
        [0.072, 0.032, BRASS],
        [0.088, 0.02, STEEL],
        [0.32, 0.018, STEEL],
        [0.34, 0.028, IRON],
      ],
      8,
    ),
    // Y-shaped dual steel mounting cradle brackets holding the monitor housing
    ...beam([0, 0, 0.32], [0, -0.085, 0.37], 0.022, IRON),
    ...beam([0, 0, 0.32], [0, 0.085, 0.37], 0.022, IRON),
    ...box([-0.03, -0.095, 0.35], [0.03, 0.095, 0.37], IRON),
    // Beveled dark gunmetal weatherproof enclosure with brass accent trim & side speaker grilles
    ...box([-0.056, -0.126, 0.362], [0.056, 0.126, 0.542], TV_CASING),
    ...box([-0.048, -0.133, 0.382], [0.048, 0.133, 0.522], IRON),
    // Overhanging brushed-steel weather visor hood & brass beacon finial
    ...box([-0.07, -0.134, 0.538], [0.07, 0.134, 0.556], STEEL),
    ...box([-0.058, -0.12, 0.556], [0.058, 0.12, 0.568], IRON),
    ...box([-0.016, -0.016, 0.568], [0.016, 0.016, 0.582], TV_GOLD),
  ];

  // Double-sided recessed dark-bezel backlit CRT display screens
  for (const sx of [-1, 1]) {
    const face = sx * 0.056;
    const outer = sx * 0.062;
    const x0 = Math.min(face, outer);
    const x1 = Math.max(face, outer);
    out.push(
      ...box([x0, -0.108, 0.382], [x1, 0.108, 0.524], BRASS),
      ...box([x0 - 0.002, -0.102, 0.388], [x1 + 0.002, 0.102, 0.518], TV_CRT_SCREEN),
      ...box([x0, 0.086, 0.371], [x1, 0.104, 0.381], TV_LED_GREEN),
    );
  }

  return out;
}

/**
 * Path-addition scale for the zoo amenity models, which are authored at scenery size. The
 * horizontal scale keeps them about as wide as a bin to half a bench; the vertical scale stands
 * the Donation Box at about 0.8 guest heights and the Info Sign at about one.
 */
const ZOO_AMENITY_XY = 0.36;
const ZOO_AMENITY_Z = 0.19;

/** Scales a zoo amenity model to path-addition size and turns its face toward -x, the path side. */
function zooPathAmenity(model: Mesh): Mesh {
  return rotateMesh(
    mapMesh(model, ([x, y, z]) => [x * ZOO_AMENITY_XY, y * ZOO_AMENITY_XY, z * ZOO_AMENITY_Z]),
    3,
  );
}

/** Zoo Donation Box path addition: the exhibit donation box at path-prop size. */
export function pathDonationBoxMesh(): Mesh {
  return zooPathAmenity(donationBoxModel());
}

/** Exhibit Info Sign path addition: the exhibit sign scaled to path-prop size. */
export function pathInfoSignMesh(): Mesh {
  return zooPathAmenity(infoSignModel());
}
