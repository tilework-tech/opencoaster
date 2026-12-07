import { beam, box, cylinder, material, PHYSICAL_Z } from '../../mesh';
import type { Material, Mesh } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import type { FacilityModel } from './common';
import { counterBooth, facilityMaterials as m, oval, stripedCanopy, tubing } from './common';

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Fluted brushed-pewter artisanal dining cloche dome with subtle vertical flutes & warm specular sheen. */
const PEWTER_CLOCHE: Material = material(ramp('steel'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const angle = Math.atan2(y, x);
    const flute = Math.sin(angle * 16) * 10;
    const band = Math.abs(z / PHYSICAL_Z - 0.52) < 0.016 ? -24 : 0;
    const polish = (hash2(Math.floor(x * 48), Math.floor((y + z) * 48), 29) - 0.5) * 10;
    const d = flute + band + polish;
    return [clampByte(152 + d), clampByte(156 + d), clampByte(164 + d)];
  },
});

const ANTIQUE_BRASS: Material = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const brush = (hash2(Math.floor((x + y) * 44), Math.floor(z * 44), 41) - 0.5) * 14;
    return [clampByte(196 + brush), clampByte(158 + brush * 0.9), clampByte(66 + brush * 0.6)];
  },
});

const DARK_OAK: Material = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const grain = (hash2(Math.floor((x + y) * 38), Math.floor(z * 26), 19) - 0.5) * 14;
    return [clampByte(92 + grain), clampByte(58 + grain * 0.85), clampByte(40 + grain * 0.7)];
  },
});

const WARM_PORCELAIN: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  levelBias: -0.25,
});

const STEAM_WISP: Material = material(ramp('animal-ivory'), {
  finish: 'paint',
  levelBias: -0.1,
});

/**
 * Artisanal Park Bistro Food Stall: weathered timber clapboard counter booth with crimson awning,
 * carved rooftop bistro fascia plaque, scalloped brass serving platter pedestal, fluted brushed-pewter
 * cloche dome with turned brass handle crown, rising steam wisps, and porcelain counter plates.
 */
export const foodStall: FacilityModel = {
  key: 'facilities/food-stall',
  frames: 4,
  build(frame) {
    const sway = Math.sin((frame * Math.PI) / 2) * 0.025;
    const out: Mesh = [
      ...counterBooth(m.timber, m.red, frame),
      ...stripedCanopy(m.red, m.white),
      // Carved rooftop bistro fascia plaque with brass trim mounted cleanly above the front cornice
      ...box([-0.26, 0.315, 0.436], [0.26, 0.365, 0.515], DARK_OAK),
      ...box([-0.24, 0.358, 0.448], [0.24, 0.374, 0.502], ANTIQUE_BRASS),
      ...box([-0.21, 0.368, 0.456], [0.21, 0.38, 0.494], m.red),
      // Ornate scalloped brass serving platter pedestal base
      ...cylinder(0, 0, 0.44, 0.478, 0.375, 0.395, 20, ANTIQUE_BRASS),
      ...cylinder(0, 0, 0.478, 0.504, 0.392, 0.365, 20, WARM_PORCELAIN),
      // Smooth multi-ring fluted brushed-pewter dining cloche dome
      ...cylinder(0, 0, 0.504, 0.575, 0.356, 0.348, 20, PEWTER_CLOCHE),
      ...cylinder(0, 0, 0.575, 0.655, 0.348, 0.305, 20, PEWTER_CLOCHE),
      ...cylinder(0, 0, 0.655, 0.728, 0.305, 0.215, 20, PEWTER_CLOCHE),
      ...cylinder(0, 0, 0.728, 0.778, 0.215, 0.095, 20, PEWTER_CLOCHE),
      // Decorative brass waist molding band & sculpted arched brass cloche loop handle
      ...cylinder(0, 0, 0.558, 0.578, 0.356, 0.354, 20, ANTIQUE_BRASS, { capTop: false }),
      ...cylinder(0, 0, 0.774, 0.808, 0.076, 0.056, 12, ANTIQUE_BRASS),
      ...tubing(
        [
          [-0.064, 0, 0.802],
          [-0.074, 0, 0.865],
          [0, 0, 0.902],
          [0.074, 0, 0.865],
          [0.064, 0, 0.802],
        ],
        0.026,
        ANTIQUE_BRASS,
      ),
      ...oval([0, 0, 0.91], 0.036, 0.028, ANTIQUE_BRASS),
      // Subtle single centered warm steam curl drifting from above the bistro cloche
      ...tubing(
        [
          [0, 0, 0.935],
          [sway * 1.1, 0, 0.985],
          [-sway * 0.9, 0, 1.035],
        ],
        0.018,
        STEAM_WISP,
      ),
      // Miniature porcelain serving plates & brass condiment cruets on the front counter ledge
      ...cylinder(-0.04, 0.305, 0.225, 0.244, 0.058, 0.064, 10, WARM_PORCELAIN),
      ...cylinder(0.065, 0.31, 0.225, 0.268, 0.018, 0.014, 6, ANTIQUE_BRASS),
      ...cylinder(0.105, 0.31, 0.225, 0.262, 0.018, 0.014, 6, m.red),
    ];
    // Brass beaded studs around the platter rim
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      out.push(
        ...beam(
          [Math.cos(a) * 0.382, Math.sin(a) * 0.382, 0.455],
          [Math.cos(a) * 0.398, Math.sin(a) * 0.398, 0.472],
          0.02,
          ANTIQUE_BRASS,
        ),
      );
    }
    return out;
  },
};
