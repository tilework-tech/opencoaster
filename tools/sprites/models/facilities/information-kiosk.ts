import { beam, box, cylinder, material, polygon, rotateZ } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';
import { ellipsoid, glow, line, paint, turn } from '../scenery-themes/landmark-mesh';
import type { FacilityModel } from './common';
import { facilityMaterials as m } from './common';

const STONE_DARK = material(ramp('stone'), { finish: 'masonry', levelBias: -1 });
const STONE = material(ramp('stone'), { finish: 'masonry' });
const WOOD_DARK = material(ramp('wood'), { finish: 'wood', levelBias: -1 });
const TIMBER = material(ramp('timber'), { finish: 'wood' });
const IRON = material(ramp('steel'), { finish: 'metal', levelBias: -2 });
const BRASS = material(ramp('yellow'), { finish: 'metal' });
const WARM_GLOW = glow('yellow');
const ROYAL_BLUE = paint('blue', 0);
const DEEP_BLUE = paint('blue', -1);
const CREAM = paint('animal-ivory', 1);
const GLASS = material(ramp('glass'), { finish: 'glass' });
const PALE_GLASS = material(ramp('foam'), { finish: 'glass', levelBias: 1 });
const RED = paint('red', 0);
const GREEN = paint('green', 0);
const ORANGE = paint('orange', 1);

/**
 * Illustrated park map board hung on the kiosk's diagonal/side panels with brass frame,
 * miniature park trail/lake graphics, and a subtly pulsing "YOU ARE HERE" beacon pin.
 */
function hangingMapBoard(angle: number, frame: number): Mesh {
  const r = 0.365;
  const local: Mesh = [
    // Brass hanging brackets & outer ornate gilded frame
    ...box([-0.085, r - 0.015, 0.39], [-0.068, r + 0.022, 0.43], BRASS),
    ...box([0.068, r - 0.015, 0.39], [0.085, r + 0.022, 0.43], BRASS),
    ...box([-0.122, r - 0.01, 0.145], [0.122, r + 0.022, 0.395], BRASS),
    // Parchment map backdrop
    ...box([-0.104, r + 0.018, 0.165], [0.104, r + 0.028, 0.375], CREAM),
    // Illustrated green parklands, blue lake, orange coaster loop, and pulsing beacon pin
    ...box([-0.09, r + 0.026, 0.182], [-0.005, r + 0.034, 0.258], GREEN),
    ...box([0.015, r + 0.026, 0.235], [0.09, r + 0.034, 0.348], ROYAL_BLUE),
    ...box([-0.082, r + 0.028, 0.275], [0.072, r + 0.036, 0.305], ORANGE),
    ...box(
      [-0.018, r + 0.032, 0.268],
      [0.024, r + 0.044, 0.312],
      frame % 2 === 0 ? WARM_GLOW : RED,
    ),
  ];
  return rotateZ(local, angle);
}

/** Arched open Victorian serving counter bay with scrolled golden spandrels and counter props. */
function cardinalCounterBay(angle: number, frame: number): Mesh {
  const r = 0.345;
  const local: Mesh = [
    // Wide overhanging hardwood serving counter shelf with brass front lip
    ...box([-0.19, r - 0.08, 0.215], [0.19, r + 0.075, 0.248], TIMBER),
    ...box([-0.192, r + 0.068, 0.222], [0.192, r + 0.082, 0.246], BRASS),
    // Rolled park maps & folded colourful umbrellas perched on the serving counter
    ...cylinder(-0.11, r + 0.028, 0.248, 0.295, 0.014, 0.014, 6, CREAM),
    ...cylinder(-0.075, r + 0.032, 0.248, 0.29, 0.014, 0.014, 6, ORANGE),
    ...beam([0.055, r + 0.025, 0.254], [0.135, r + 0.035, 0.272], 0.02, RED),
    ...beam([0.055, r + 0.01, 0.254], [0.13, r + 0.018, 0.268], 0.018, ROYAL_BLUE),
    // Arched Victorian transom fascia with golden scrolled spandrel brackets
    ...box([-0.185, r - 0.025, 0.435], [0.185, r + 0.028, 0.478], ROYAL_BLUE),
    ...beam([-0.155, r + 0.01, 0.385], [-0.085, r + 0.01, 0.44], 0.02, BRASS),
    ...beam([0.155, r + 0.01, 0.385], [0.085, r + 0.01, 0.44], 0.02, BRASS),
    // Illuminated miniature "i" info crest medallion centered over every counter window
    ...box([-0.044, r + 0.024, 0.426], [0.044, r + 0.04, 0.486], BRASS),
    ...box([-0.032, r + 0.036, 0.438], [0.032, r + 0.046, 0.474], DEEP_BLUE),
    ...box(
      [-0.01, r + 0.042, 0.442],
      [0.01, r + 0.052, 0.462],
      frame % 4 === 0 ? WARM_GLOW : CREAM,
    ),
    ...box([-0.01, r + 0.042, 0.466], [0.01, r + 0.052, 0.474], WARM_GLOW),
  ];
  return rotateZ(local, angle);
}

/**
 * Ornate Victorian octagonal Information Kiosk pavilion: two-tier stepped octagonal stone plinth,
 * paneled dark-wood & cream base with wrap-around serving counters on all 4 cardinal sides,
 * fluted corner columns, arched transoms, hanging brass-framed park map boards, scalloped
 * blue-and-gold cornice with glowing hanging corner lanterns, ribbed painted octagonal dome with
 * glass clerestory drum & 8 brass meridian ribs, and tall cupola finial spire.
 */
export const informationKiosk: FacilityModel = {
  key: 'facilities/information-kiosk',
  frames: 4,
  build(frame) {
    const phase = Math.PI / 8;
    const lanternGlow = frame % 2 === 0 ? WARM_GLOW : m.yellow;

    const out: Mesh = [
      // Two-tier stepped octagonal ashlar stone plinth base welcoming guests from every side
      ...cylinder(0, 0, 0, 0.042, 0.455, 0.445, 8, STONE_DARK, { phase, capBottom: true }),
      ...cylinder(0, 0, 0.042, 0.082, 0.415, 0.405, 8, STONE, { phase }),

      // Octagonal paneled lower wood-and-cream kiosk drum
      ...cylinder(0, 0, 0.082, 0.225, 0.365, 0.365, 8, WOOD_DARK, { phase }),
      ...cylinder(0, 0, 0.115, 0.195, 0.372, 0.372, 8, CREAM, { phase, capTop: false }),
      ...cylinder(0, 0, 0.205, 0.23, 0.382, 0.382, 8, BRASS, { phase }),

      // Shadowed recessed pavilion interior core with visible colorful umbrella/map kiosk column
      ...cylinder(0, 0, 0.225, 0.465, 0.22, 0.22, 8, m.dark, { phase }),
      ...cylinder(0, 0, 0.23, 0.45, 0.11, 0.11, 8, TIMBER, { phase }),
      ...box([-0.13, -0.05, 0.29], [0.13, 0.05, 0.38], WARM_GLOW),
    ];

    // Eight fluted dark-iron/wood corner columns at the octagon vertices + brass bases & capitals
    for (let i = 0; i < 8; i++) {
      const a = phase + (i / 8) * Math.PI * 2;
      const cx = Math.cos(a) * 0.362;
      const cy = Math.sin(a) * 0.362;
      out.push(
        ...turn(
          cx,
          cy,
          [
            [0.082, 0.036, WOOD_DARK],
            [0.235, 0.034, WOOD_DARK],
            [0.255, 0.04, BRASS],
            [0.445, 0.028, IRON],
            [0.478, 0.042, BRASS],
          ],
          8,
        ),
      );
    }

    // Four cardinal open arched serving counter bays (accessible from all 4 plaza sides!)
    for (let k = 0; k < 4; k++) {
      out.push(...cardinalCounterBay((k * Math.PI) / 2, frame));
    }

    // Four diagonal paneled walls carrying brass-framed hanging park map boards
    for (let k = 0; k < 4; k++) {
      const angle = Math.PI / 4 + (k * Math.PI) / 2;
      out.push(
        ...rotateZ(box([-0.145, 0.31, 0.23], [0.145, 0.355, 0.455], WOOD_DARK), angle),
        ...hangingMapBoard(angle, frame),
      );
    }

    // Moulded projecting octagonal cornice with scalloped blue-and-gold valance trim
    out.push(
      ...cylinder(0, 0, 0.468, 0.505, 0.435, 0.455, 8, DEEP_BLUE, { phase }),
      ...cylinder(0, 0, 0.505, 0.528, 0.462, 0.448, 8, BRASS, { phase }),
    );
    // Scalloped hanging valance pendants & 4 glowing hanging corner lanterns
    for (let i = 0; i < 8; i++) {
      const a0 = phase + (i / 8) * Math.PI * 2;
      const a1 = phase + ((i + 1) / 8) * Math.PI * 2;
      const am = (a0 + a1) * 0.5;
      const r = 0.445;
      out.push(
        ...polygon(
          [
            [Math.cos(a0) * r, Math.sin(a0) * r, 0.472],
            [Math.cos(am) * r, Math.sin(am) * r, 0.432],
            [Math.cos(a1) * r, Math.sin(a1) * r, 0.472],
          ],
          i % 2 === 0 ? ROYAL_BLUE : BRASS,
        ),
      );
      if (i % 2 === 0) {
        // Hanging Victorian brass-and-glow lantern under alternating eaves corners
        const lx = Math.cos(a0) * 0.432;
        const ly = Math.sin(a0) * 0.432;
        out.push(
          ...cylinder(lx, ly, 0.425, 0.47, 0.008, 0.008, 6, IRON),
          ...cylinder(lx, ly, 0.372, 0.422, 0.022, 0.028, 6, lanternGlow),
          ...cylinder(lx, ly, 0.42, 0.438, 0.032, 0.01, 6, BRASS),
        );
      }
    }

    // Ornate curved octagonal Victorian dome: lower royal-blue drum, shimmering glass clerestory band,
    // upper curved scalloped painted dome, and 8 bold protruding golden brass meridian ribs!
    const domeProfile: readonly [z: number, r: number, mat: typeof ROYAL_BLUE][] = [
      [0.526, 0.43, ROYAL_BLUE],
      [0.585, 0.405, DEEP_BLUE],
      [0.642, 0.365, GLASS],
      [0.685, 0.335, PALE_GLASS],
      [0.745, 0.265, ROYAL_BLUE],
      [0.798, 0.165, DEEP_BLUE],
      [0.832, 0.088, BRASS],
    ];
    for (let s = 0; s + 1 < domeProfile.length; s++) {
      const [z0, r0, mat] = domeProfile[s]!;
      const [z1, r1] = domeProfile[s + 1]!;
      out.push(
        ...cylinder(0, 0, z0, z1, r0, r1, 8, mat, {
          phase,
          capTop: s === domeProfile.length - 2,
        }),
      );
    }
    // Decorative gold ring bands framing the glass clerestory
    out.push(
      ...cylinder(0, 0, 0.58, 0.598, 0.412, 0.408, 8, BRASS, { phase, capTop: false }),
      ...cylinder(0, 0, 0.68, 0.698, 0.344, 0.336, 8, BRASS, { phase, capTop: false }),
    );
    // 8 protruding brass meridian ribs curving up the dome from eaves to cupola
    for (let i = 0; i < 8; i++) {
      const a = phase + (i / 8) * Math.PI * 2;
      const ribPts: Vec3[] = domeProfile.map(([z, r]) => [
        Math.cos(a) * (r + 0.012),
        Math.sin(a) * (r + 0.012),
        z,
      ]);
      out.push(...line(ribPts, 0.022, BRASS));
    }

    // Crown octagonal cupola lantern & tall ornate brass finial spire with glowing beacon orb
    out.push(
      ...cylinder(0, 0, 0.832, 0.895, 0.082, 0.072, 8, BRASS, { phase }),
      ...cylinder(0, 0, 0.848, 0.885, 0.086, 0.08, 8, lanternGlow, { phase, capTop: false }),
      ...cylinder(0, 0, 0.895, 0.945, 0.084, 0.022, 8, ROYAL_BLUE, { phase }),
      ...cylinder(0, 0, 0.945, 1.02, 0.018, 0.006, 8, BRASS),
      ...ellipsoid([0, 0, 1.028], [0.032, 0.032, 0.036], WARM_GLOW, 8),
    );

    return out;
  },
};
