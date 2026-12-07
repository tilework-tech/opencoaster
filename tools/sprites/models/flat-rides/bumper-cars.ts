import { beam, box, cylinder, material, PHYSICAL_Z, rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { PALETTE, ramp } from '../../palette';
import { M, TAU, post, sculptedRider, torusRing } from './parts';

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/** Ribbed vulcanized charcoal rubber bumper skirt with subtle tread scuffs. */
const RUBBER_BUMPER: Material = material(ramp('gloom'), {
  finish: 'masonry',
  rgbShader: ([x, y, z]) => {
    const rib = Math.sin((z / PHYSICAL_Z) * 90) * 8;
    const scuff = (hash2(Math.floor(x * 58), Math.floor(y * 58), 19) - 0.5) * 14;
    const d = rib + scuff;
    return [clampByte(34 + d), clampByte(36 + d), clampByte(42 + d)];
  },
});

const CHROME_TRIM: Material = material(ramp('white'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const sheen = (hash2(Math.floor((x + y) * 48), Math.floor(z * 48), 29) - 0.5) * 14;
    return [clampByte(196 + sheen), clampByte(202 + sheen), clampByte(210 + sheen)];
  },
});

const LEATHER_SEAT: Material = material(ramp('red'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const tuft = Math.abs((y * 18) % 1) < 0.15 ? -18 : 0;
    const grain = (hash2(Math.floor(x * 52), Math.floor((y + z) * 52), 37) - 0.5) * 12;
    const d = tuft + grain;
    return [clampByte(118 + d), clampByte(38 + d * 0.6), clampByte(38 + d * 0.6)];
  },
});

const WINDSCREEN_GLASS: Material = material(ramp('glass'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const glint = Math.abs(((x + y) * 6 + (z / PHYSICAL_Z) * 5) % 1) < 0.16 ? 56 : 0;
    return [clampByte(38 + glint), clampByte(58 + glint), clampByte(82 + glint * 1.1)];
  },
});

/** Glossy vintage automotive lacquer body shader with subtle twin cream racing stripe. */
function lacquerBody(baseMat: Material): Material {
  const idx = baseMat.ramp[Math.min(baseMat.ramp.length - 1, 2)] ?? baseMat.ramp[0]!;
  const rgb = PALETTE[idx]!;
  return material(baseMat.ramp, {
    finish: 'metal',
    rgbShader: ([x, y, z]) => {
      // Classic vintage twin cream hood/deck pinstripe along centerline
      const stripe = Math.abs(Math.abs(y) - 0.022) < 0.011 && x > -0.02;
      if (stripe) return [218, 208, 184];
      const flake = (hash2(Math.floor(x * 54), Math.floor((y + z) * 54), 53) - 0.5) * 12;
      return [
        clampByte(rgb[0] * 0.92 + flake),
        clampByte(rgb[1] * 0.92 + flake),
        clampByte(rgb[2] * 0.92 + flake),
      ];
    },
  });
}

/**
 * Positions of `count` cars on an arena `half` tiles from the centre to its fence. Idle cars wait in
 * two neat rows along the -y side; operating cars weave and gently bump on paths that never repeat
 * within eight frames while staying comfortably inside the perimeter bumper rails.
 */
export function bumperCarPositions(
  frame: number,
  count: number,
  half: number,
): Array<{ at: Vec3; heading: number }> {
  const margin = 0.42;
  const span = Math.max(0.5, half - margin);
  return Array.from({ length: count }, (_, k) => {
    if (frame < 0) {
      const cols = Math.min(6, count);
      const col = k % cols;
      const row = Math.floor(k / cols);
      const x = -span + (cols === 1 ? span : (col / (cols - 1)) * (2 * span));
      const y = -span + 0.08 + row * 0.48;
      return { at: [x, y, 0] as Vec3, heading: Math.PI / 2 };
    }
    const t = ((frame + k * 0.41) / 8) * TAU;
    const ax = span * (0.48 + (0.46 * ((k * 7 + 1) % 5)) / 4);
    const ay = span * (0.46 + (0.48 * ((k * 3 + 2) % 4)) / 3);
    const p = 1 + (k % 3);
    const q = 1 + ((k + 1) % 2);
    const phaseX = k * 1.15;
    const phaseY = k * 1.85 + 0.4;
    const x = ax * Math.sin(p * t + phaseX);
    const y = ay * Math.sin(q * t + phaseY);
    const dx = ax * p * Math.cos(p * t + phaseX);
    const dy = ay * q * Math.cos(q * t + phaseY);
    return { at: [x, y, 0] as Vec3, heading: Math.atan2(dy, dx) };
  });
}

/**
 * High-detail vintage fairground dodgem car oriented along +x at local origin, rotated by `heading`:
 * ribbed vulcanized rubber bumper ring, glossy pinstriped automotive lacquer body, Art-Deco chrome
 * radiator grille & side spears, glowing headlights, ruby taillights, tufted leather cockpit seat,
 * curved tinted windscreen, steering wheel, seated rider, and brass-shod contact pole with spark.
 */
export function sculptedBumperCar(
  x: number,
  y: number,
  floorZ: number,
  roofZ: number,
  heading: number,
  bodyColor: Material,
  riderColor: Material,
  withRider: boolean,
  spark: boolean,
): Mesh {
  const lacquer = lacquerBody(bodyColor);
  const local: Mesh = [
    // Ribbed vulcanized black rubber wrap-around bumper ring
    ...box([-0.19, -0.135, 0.004], [0.19, 0.135, 0.056], RUBBER_BUMPER),
    ...cylinder(0.145, 0, 0.004, 0.056, 0.135, 0.135, 10, RUBBER_BUMPER, { capBottom: true }),
    ...cylinder(-0.145, 0, 0.004, 0.056, 0.135, 0.135, 10, RUBBER_BUMPER, { capBottom: true }),
    // Gleaming chrome rub-rail beading hugging the bumper waist
    ...box([-0.196, -0.142, 0.052], [0.196, 0.142, 0.065], CHROME_TRIM),
    // Glossy pinstriped teardrop painted body shell
    ...box([-0.16, -0.11, 0.06], [0.14, 0.11, 0.142], lacquer),
    ...cylinder(0.125, 0, 0.06, 0.136, 0.11, 0.092, 10, lacquer),
    ...cylinder(-0.135, 0, 0.06, 0.158, 0.11, 0.098, 10, lacquer),
    // Chrome Art-Deco hood ornament spear & twin side speed-strips
    ...box([0.04, -0.02, 0.14], [0.188, 0.02, 0.156], CHROME_TRIM),
    ...box([-0.15, -0.118, 0.098], [0.12, -0.106, 0.116], CHROME_TRIM),
    ...box([-0.15, 0.106, 0.098], [0.12, 0.118, 0.116], CHROME_TRIM),
    // Art-Deco slatted chrome radiator grille & twin glowing round headlights
    ...box([0.19, -0.058, 0.068], [0.224, 0.058, 0.12], CHROME_TRIM),
    ...box([0.214, -0.046, 0.074], [0.228, 0.046, 0.112], M.darkSteel),
    ...box([0.175, -0.095, 0.088], [0.215, -0.056, 0.126], M.lit),
    ...box([0.175, 0.056, 0.088], [0.215, 0.095, 0.126], M.lit),
    // Rear chrome tailfin bumper & ruby taillights
    ...box([-0.226, -0.082, 0.078], [-0.196, -0.048, 0.118], M.redGlow),
    ...box([-0.226, 0.048, 0.078], [-0.196, 0.082, 0.118], M.redGlow),
    // Recessed tufted leather cockpit bench & padded backrest
    ...box([-0.12, -0.085, 0.11], [0.05, 0.085, 0.144], M.darkWood),
    ...box([-0.155, -0.09, 0.14], [-0.085, 0.09, 0.212], LEATHER_SEAT),
    // Tinted curved windscreen cowl with chrome frame & dashboard
    ...box([0.05, -0.086, 0.138], [0.095, 0.086, 0.196], WINDSCREEN_GLASS),
    ...box([0.048, -0.088, 0.19], [0.098, 0.088, 0.202], CHROME_TRIM),
    // Angled steering column & sculpted steering wheel ring
    ...beam([0.08, 0, 0.13], [0.035, 0, 0.195], 0.018, M.darkSteel),
    ...torusRing(0.032, 0, 0.198, 0.036, 0.014, 8, 'yz', RUBBER_BUMPER),
    // Rear contact pole brass spring collar & steel trolley mast reaching the overhead mesh
    ...cylinder(-0.16, 0, 0.14, 0.212, 0.028, 0.022, 6, M.gold),
    ...post(-0.16, 0, 0.2, roofZ - floorZ, 0.014, M.steel),
  ];

  // Animated crackling amber-white electric contact spark where pole touches the overhead spark mesh
  if (spark) {
    const sz = roofZ - floorZ - 0.01;
    local.push(
      ...box([-0.195, -0.035, sz - 0.025], [-0.125, 0.035, sz + 0.025], M.warmGlow),
      ...box([-0.18, -0.02, sz - 0.04], [-0.14, 0.02, sz + 0.04], M.lit),
    );
  }

  if (withRider) {
    local.push(...sculptedRider(-0.025, 0, 0.115, 0, riderColor, M.darkWood));
  }

  return translateMesh(rotateZ(local, heading), x, y, floorZ);
}
