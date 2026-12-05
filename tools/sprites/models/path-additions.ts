import { beam, box, cylinder, material, polygon, quad } from '../mesh';
import type { Mesh } from '../mesh';
import { ramp } from '../palette';
import { ellipsoid, glow, line, paint, turn } from './scenery-themes/landmark-mesh';

const WOOD = material(ramp('wood'), { finish: 'wood' });
const WOOD_DARK = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const TIMBER = material(ramp('timber'), { finish: 'wood' });
const IRON = material(ramp('steel'), { finish: 'metal', levelBias: -2 });
const STEEL = material(ramp('steel'), { finish: 'metal' });
const BRASS = material(ramp('yellow'), { finish: 'metal', levelBias: 0 });
const GOLD_GLOW = glow('yellow');
const STONE = material(ramp('stone'), { finish: 'masonry' });
const RED = paint('red', 0);
const CREAM = paint('white', 1);
const GREEN = paint('green', -1);
const GREEN_TRIM = paint('green', 1);
const GLASS = material(ramp('glass'), { finish: 'glass' });
const GLOOM = material(ramp('gloom'), { fixedLevel: 1 });
const TV_CASING = material(ramp('asphalt'), { finish: 'metal', levelBias: -1 });
const TV_SCREEN = material(ramp('foam'), { fixedLevel: 4 });
const TV_BLUE = material(ramp('blue'), { fixedLevel: 3 });
const TV_RED = material(ramp('red'), { fixedLevel: 3 });
const TV_GREEN = material(ramp('green'), { fixedLevel: 3 });
const TV_GOLD = material(ramp('yellow'), { fixedLevel: 4 });

/**
 * Victorian park rain shelter: stone plinths, chamfered timber posts with diagonal knee braces,
 * wainscoting rear wind-screen, slatted built-in bench, and scalloped striped pavilion canopy.
 */
export function shelterMesh(): Mesh {
  const out: Mesh = [];

  // Stone corner plinths and chamfered timber posts with diagonal knee braces.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * 0.37;
      const py = sy * 0.35;
      out.push(
        ...box([px - 0.055, py - 0.055, 0], [px + 0.055, py + 0.055, 0.09], STONE),
        ...box([px - 0.044, py - 0.044, 0.09], [px + 0.044, py + 0.044, 0.14], WOOD_DARK),
        ...box([px - 0.03, py - 0.03, 0.14], [px + 0.03, py + 0.03, 0.98], WOOD),
        ...box([px - 0.04, py - 0.04, 0.92], [px + 0.04, py + 0.04, 0.98], TIMBER),
        // Diagonal timber knee braces into the eaves beam.
        ...beam([px, py, 0.72], [px - sx * 0.17, py, 0.93], 0.026, WOOD_DARK),
        ...beam([px, py, 0.72], [px, py - sy * 0.16, 0.93], 0.026, WOOD_DARK),
      );
    }
  }

  // Timber deck sill & sheltered slatted bench with rear wainscoting wind-screen.
  out.push(
    ...box([-0.38, -0.34, 0], [0.38, 0.34, 0.04], STONE),
    // Wainscoting rear wall (along +y) with vertical timber stiles & rail.
    ...box([-0.35, 0.31, 0.08], [0.35, 0.36, 0.76], WOOD_DARK),
    ...box([-0.34, 0.3, 0.08], [0.34, 0.37, 0.13], TIMBER),
    ...box([-0.34, 0.3, 0.72], [0.34, 0.37, 0.77], TIMBER),
    ...box([-0.14, 0.295, 0.12], [-0.1, 0.365, 0.73], TIMBER),
    ...box([0.1, 0.295, 0.12], [0.14, 0.365, 0.73], TIMBER),
    // Bench iron legs & armrests inside the shelter.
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
    );
  }

  // Striped red-and-cream pitched pavilion awning with hanging scalloped valance.
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    const x0 = -0.5 + (i / stripes) * 1.0;
    const x1 = -0.5 + ((i + 1) / stripes) * 1.0;
    const mat = i % 2 === 0 ? RED : CREAM;
    // Front (-y) and rear (+y) roof slopes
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
    // Scalloped hanging valance flaps on front and back eaves.
    for (const sy of [-1, 1]) {
      const y = sy * 0.5;
      out.push(
        ...polygon(
          [
            [x0, y, 0.92],
            [x0 + 0.022, y, 0.85],
            [x1 - 0.022, y, 0.85],
            [x1, y, 0.92],
          ],
          mat,
        ),
      );
    }
  }

  // Ornate brass ridge beam, cresting spikes, and finial orbs.
  out.push(...beam([-0.51, 0, 1.365], [0.51, 0, 1.365], 0.038, BRASS));
  for (const sx of [-0.46, 0, 0.46]) {
    out.push(
      ...cylinder(sx, 0, 1.37, 1.46, 0.024, 0.012, 8, BRASS),
      ...ellipsoid([sx, 0, 1.47], [0.026, 0.026, 0.028], GOLD_GLOW, 6),
    );
  }
  return out;
}

/**
 * Path additions are authored for the edge of tile (0, 0) facing +x: the open path edge is toward
 * +x, so a bench puts its backrest on +x and its seat faces -x, into the path. Each view rotates
 * the model about the vertical axis, so every rotation is the same object turned.
 *
 * Sizes are fractions of a guest (0.373 tall in these units): a bench is about 0.6 of a guest
 * with its backrest and spans half the tile edge, a bin about 0.45, a lamp about 1.4. The
 * vandalised variants reach the same height as the intact ones.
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
    // Under-seat curved iron stretcher bar
    ...beam([-0.052, y, 0.058], [0.048, y, 0.058], 0.014, IRON),
    ...beam([-0.055, y, BENCH_SEAT_Z], [0.055, y, BENCH_SEAT_Z], 0.016, IRON),
    // Reclined backrest iron stay rising to the crest
    ...beam([0.044, y, BENCH_SEAT_Z], [0.068, y, BENCH_TOP_Z - 0.008], 0.018, IRON),
  ];
  if (withArmrest) {
    // Curved Victorian cast-iron armrest scroll from front seat to backrest upright.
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

/** Ornate Victorian park bench with curved cast-iron standards, armrests, and contoured timber slats. */
export function benchMesh(): Mesh {
  const out: Mesh = [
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
    // Subtle brass fastener studs along the iron standards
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
  return out;
}

/** Vandalised Victorian bench: snapped seat & backrest planks and scattered splinters, same height. */
export function brokenBenchMesh(): Mesh {
  return [
    ...victorianBenchStandard(-BENCH_HALF_LENGTH + 0.025, true),
    ...victorianBenchStandard(0, false),
    ...victorianBenchStandard(BENCH_HALF_LENGTH - 0.025, true),
    // Intact rear seat slat, snapped front slat with hanging broken piece on the path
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
    // Fallen splintered seat plank resting diagonally on the ground
    ...beam([-0.09, 0.04, 0.015], [-0.03, 0.21, 0.028], 0.028, TIMBER),
    // Broken backrest slats (left half intact to preserve height, right half torn off)
    ...box([0.046, -BENCH_HALF_LENGTH, 0.145], [0.066, BENCH_HALF_LENGTH, 0.168], WOOD_DARK),
    ...box([0.052, -BENCH_HALF_LENGTH, 0.175], [0.072, 0.05, 0.198], TIMBER),
    ...box([0.057, -BENCH_HALF_LENGTH, 0.204], [0.077, -0.04, BENCH_TOP_Z], TIMBER),
  ];
}

const BIN_TOP_Z = 0.172;

/** Classic hooded park litter bin: cast-iron plinth, ribbed dark-green body with brass bands, hooded dome lid. */
export function binMesh(): Mesh {
  const out: Mesh = [
    // Heavy octagonal cast-iron plinth base & lower trim collar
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
    // Brass waist band and upper collar accent
    ...cylinder(0, 0, 0.068, 0.078, 0.054, 0.054, 8, BRASS, { capTop: false }),
    // Vertical cast-iron reinforcing ribs around the bin cylinder
    ...[0, 1, 2, 3].flatMap((k) => {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      return beam(
        [Math.cos(a) * 0.051, Math.sin(a) * 0.051, 0.022],
        [Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0.126],
        0.012,
        IRON,
      );
    }),
    // Recessed dark throw-in throat & hooded dome cap facing -x (into the path)
    ...box([-0.048, -0.036, 0.128], [0.025, 0.036, 0.156], GLOOM),
    ...box([0.008, -0.052, 0.128], [0.054, 0.052, 0.162], GREEN_TRIM),
    // Arched metal hood roof & finial knob
    ...box([-0.056, -0.054, 0.154], [0.056, 0.054, 0.165], IRON),
    ...cylinder(0, 0, 0.164, BIN_TOP_Z, 0.024, 0.014, 8, BRASS),
  ];
  return out;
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
    // Open dark rim & jagged remaining back half of the hood reaching full height
    ...box([-0.045, -0.045, 0.122], [0.045, 0.045, 0.132], GLOOM),
    ...box([0.008, -0.052, 0.124], [0.054, 0.004, 0.162], GREEN_TRIM),
    ...box([-0.012, -0.052, 0.154], [0.056, 0.006, BIN_TOP_Z], IRON),
    // Knocked-off hood lid & crumpled litter beside the bin
    ...box([-0.115, 0.01, 0], [-0.062, 0.064, 0.022], IRON),
    ...box([-0.088, -0.045, 0], [-0.065, -0.02, 0.016], CREAM),
  ];
}

const LAMP_TOP_Z = 0.534;

/**
 * Ornate Victorian park streetlamp: stepped cast-iron plinth, fluted tapered post with collars,
 * scrolled lantern gallery, glowing warm-gold globe lantern, scalloped cupola hood, and brass spire.
 * Kept slim so projected width stays 7-8px in every view.
 */
export function lampMesh(): Mesh {
  return [
    // Stepped octagonal base, decorative mid-shaft collar, and tapered iron post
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
    // Glowing warm-gold Victorian lantern globe with octagonal profile
    ...turn(
      0,
      0,
      [
        [0.442, 0.036, GOLD_GLOW],
        [0.468, 0.046, GOLD_GLOW],
        [0.494, 0.04, GOLD_GLOW],
      ],
      8,
    ),
    // Slim dark wrought-iron lantern cage ribs framing the glowing globe
    ...[0, 1, 2, 3].flatMap((k) => {
      const a = (k / 4) * Math.PI * 2;
      return beam(
        [Math.cos(a) * 0.04, Math.sin(a) * 0.04, 0.438],
        [Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.498],
        0.008,
        IRON,
      );
    }),
    // Scalloped Victorian cupola hood & pointed brass finial spire
    ...turn(
      0,
      0,
      [
        [0.492, 0.056, IRON],
        [0.504, 0.042, RED],
        [0.518, 0.02, IRON],
        [LAMP_TOP_Z, 0.006, BRASS],
      ],
      8,
    ),
  ];
}

/** Vandalised streetlamp: shattered dark glass lantern and crooked half-missing hood at intact height. */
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
    // Dark unlit broken glass core & exposed bent cage ribs
    ...cylinder(0, 0, 0.44, 0.492, 0.031, 0.028, 8, GLASS),
    ...beam([-0.038, 0, 0.438], [-0.042, 0.01, 0.495], 0.008, IRON),
    ...beam([0.038, 0, 0.438], [0.034, -0.008, 0.495], 0.008, IRON),
    // Half-shattered hood tilted to one side, preserving full lamp height
    ...box([-0.048, -0.048, 0.494], [0.008, 0.048, 0.514], RED),
    ...beam([-0.012, 0, 0.51], [0.006, 0.004, LAMP_TOP_Z], 0.01, IRON),
  ];
}

/**
 * Crisp Queue-Line TV mounted on a bolted pedestal & dual-arm steel bracket with weather hood
 * and bright two-sided glowing display screens showing vibrant park ride-info graphics.
 */
export function queueTvMesh(): Mesh {
  const out: Mesh = [
    // Bolted cast-iron mounting base & collared steel mast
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

    // Beveled dark charcoal monitor enclosure with side speaker grilles
    ...box([-0.056, -0.125, 0.362], [0.056, 0.125, 0.542], TV_CASING),
    ...box([-0.048, -0.132, 0.382], [0.048, 0.132, 0.522], IRON),
    // Overhanging weather visor hood on top with status beacon
    ...box([-0.068, -0.132, 0.538], [0.068, 0.132, 0.556], STEEL),
    ...box([-0.058, -0.12, 0.556], [0.058, 0.12, 0.568], IRON),
    ...box([-0.016, -0.016, 0.568], [0.016, 0.016, 0.582], TV_GOLD),
  ];

  // Crisp glowing double-sided screens with colourful park broadcast graphics & glare highlight.
  for (const sx of [-1, 1]) {
    const face = sx * 0.056;
    const outer = sx * 0.061;
    const detail = sx * 0.064;
    const x0 = Math.min(face, outer);
    const x1 = Math.max(face, outer);
    const dx0 = Math.min(outer, detail);
    const dx1 = Math.max(outer, detail);
    out.push(
      // Glowing screen backdrop
      ...box([x0, -0.102, 0.388], [x1, 0.102, 0.518], TV_SCREEN),
      // Top blue broadcast header banner
      ...box([dx0, -0.098, 0.488], [dx1, 0.098, 0.514], TV_BLUE),
      // Vibrant on-screen coaster/park graphic tiles
      ...box([dx0, -0.09, 0.422], [dx1, -0.012, 0.478], TV_GREEN),
      ...box([dx0, 0.008, 0.445], [dx1, 0.088, 0.478], TV_RED),
      ...box([dx0, 0.008, 0.418], [dx1, 0.088, 0.438], TV_GOLD),
      // Lower info ticker bar & diagonal glass reflection glint
      ...box([dx0, -0.098, 0.392], [dx1, 0.098, 0.408], TV_BLUE),
      ...box([dx0, -0.088, 0.494], [dx1, -0.036, 0.508], GLASS),
      // Tiny green power LED in lower bezel
      ...box([x0, 0.086, 0.371], [x1, 0.104, 0.381], TV_GREEN),
    );
  }

  return out;
}
