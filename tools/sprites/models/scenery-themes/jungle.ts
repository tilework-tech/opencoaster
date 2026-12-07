import {
  beam,
  box,
  cylinder,
  loft,
  mapMesh,
  material,
  polygon,
  quad,
  rotateY,
  rotateZ,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { hash2 } from '../../noise';
import { ramp } from '../../palette';
import { botanicalBarkMaterial, botanicalFoliageMaterial, leafCluster } from '../botanical-trees';
import { edge, square, turn } from './landmark-mesh';
import { arch } from './park-mesh';

type Rgb = readonly [number, number, number];

const LIGHT_LEN = Math.hypot(-0.35, 0.55, 0.75);
const LIGHT_X = -0.35 / LIGHT_LEN;
const LIGHT_Y = 0.55 / LIGHT_LEN;
const LIGHT_Z = 0.75 / LIGHT_LEN;

const INV_SQRT6 = 1 / Math.sqrt(6);
const HALF_LEN = Math.hypot(LIGHT_X + INV_SQRT6, LIGHT_Y + INV_SQRT6, LIGHT_Z + 2 * INV_SQRT6);
const HALF_X = (LIGHT_X + INV_SQRT6) / HALF_LEN;
const HALF_Y = (LIGHT_Y + INV_SQRT6) / HALF_LEN;
const HALF_Z = (LIGHT_Z + 2 * INV_SQRT6) / HALF_LEN;

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const h = (dx: number, dy: number, dz: number) =>
    hash2((ix + dx) * 37 + (iz + dz) * 17, (iy + dy) * 29 - (iz + dz) * 13, seed);
  const c00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * ux;
  const c10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * ux;
  const c01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * ux;
  const c11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * ux;
  const c0 = c00 + (c10 - c00) * uy;
  const c1 = c01 + (c11 - c01) * uy;
  return (c0 + (c1 - c0) * uz) * 2 - 1;
}

/** Clamps every vertex cleanly inside the placement envelope for `[width, depth]` tiles. */
function clampXY(mesh: Mesh, width = 1, depth = 1): Mesh {
  const maxX = width - 0.505;
  const maxY = depth - 0.505;
  return mapMesh(mesh, ([x, y, z]) => [
    x < -0.495 ? -0.495 : x > maxX ? maxX : x,
    y < -0.495 ? -0.495 : y > maxY ? maxY : y,
    z < 0 ? 0 : z,
  ]);
}

// ---------------------------------------------------------------------------
// Custom 24-bit rgbShader materials for the Jungle (fern-observatory) pack
// ---------------------------------------------------------------------------

/** Weathered mossy Mesoamerican carved sandstone/limestone temple blocks. */
function makeTempleStone(fallback: string, mossBias: number, levelBias = 0): Material {
  const stoneShadow: Rgb = [118, 108, 86];
  const stoneMid: Rgb = [164, 150, 118];
  const stoneSun: Rgb = [204, 188, 148];
  const mossDark: Rgb = [42, 68, 32];
  const mossBright: Rgb = [78, 114, 48];
  const crevice: Rgb = [68, 62, 50];
  return material(ramp(fallback), {
    finish: 'paint',
    levelBias,
    rgbShader: ([x, y, z], normal) => {
      const courseH = 0.42;
      const row = Math.floor(z / courseH);
      const rFrac = z / courseH - row;
      const horiz = (x + y * 0.85) * 2.1 + (row % 2) * 0.5;
      const col = Math.floor(horiz);
      const cFrac = horiz - col;
      const blockVar = hash2(col, row, 601);
      const grain =
        noise3(x * 11, y * 11, z * 9, 602) * 0.55 + noise3(x * 26, y * 26, z * 22, 603) * 0.45;
      let rgb =
        blockVar < 0.5
          ? mixRgb(stoneShadow, stoneMid, blockVar * 2)
          : mixRgb(stoneMid, stoneSun, (blockVar - 0.5) * 2);
      rgb = mixRgb(rgb, grain > 0 ? stoneSun : stoneShadow, Math.abs(grain) * 0.24);

      // Carved stone course joints & subtle Mesoamerican relief grooves
      const joint = rFrac < 0.085 || rFrac > 0.94 || (Math.abs(normal[2]) < 0.65 && cFrac < 0.065);
      if (joint) rgb = mixRgb(rgb, crevice, 0.58);

      // Dark weathered lichen cracks
      const crack = Math.abs(noise3(x * 7.5, y * 7.5, z * 6.5, 604));
      if (crack < 0.055) rgb = mixRgb(rgb, crevice, 0.46);

      // Creeping olive-emerald jungle moss on ledges and damp corners
      const mossNoise =
        noise3(x * 4.2, y * 4.2, z * 3.6, 605) * 0.62 +
        noise3(x * 11.5, y * 11.5, z * 9.5, 606) * 0.38;
      const ledgeBoost = normal[2] > 0.45 ? 0.34 : normal[2] > 0.1 ? 0.1 : -0.04;
      const mossAmt = mossNoise + ledgeBoost + mossBias;
      if (mossAmt > 0.14) {
        const k = Math.min(0.86, (mossAmt - 0.14) * 1.45);
        const mossColor = mixRgb(mossDark, mossBright, 0.5 + grain * 0.45);
        rgb = mixRgb(rgb, mossColor, k);
      }
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const templeStoneMat = makeTempleStone('paving', 0.0, 0);
const mossTempleStoneMat = makeTempleStone('stone', 0.24, -1);

/** Smooth carved porous volcanic basalt/limestone (ZERO brick mortar lines, ZERO faceting). */
function makeVolcanicStone(fallback: string, mossStrength: number): Material {
  const darkRock: Rgb = [68, 72, 64];
  const midRock: Rgb = [126, 128, 114];
  const lightRock: Rgb = [178, 174, 152];
  const mossDark: Rgb = [36, 64, 30];
  const mossLight: Rgb = [80, 120, 48];
  return material(ramp(fallback), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      // Smooth blended organic dome + face normal for sculpted volcanic stone
      const rLen = Math.hypot(x * 1.7, y * 1.7, (z - 1.8) * 0.6, 0.25);
      const sx = normal[0] * 0.62 + ((x * 1.7) / rLen) * 0.38;
      const sy = normal[1] * 0.62 + ((y * 1.7) / rLen) * 0.38;
      const sz = normal[2] * 0.62 + (((z - 1.8) * 0.6) / rLen) * 0.38;
      const sLen = Math.hypot(sx, sy, sz) || 1;
      const nx = sx / sLen;
      const ny = sy / sLen;
      const nz = sz / sLen;

      const pores =
        noise3(x * 14, y * 14, z * 11, 621) * 0.55 + noise3(x * 32, y * 32, z * 26, 622) * 0.45;
      const pit = hash2(Math.floor(x * 46 + z * 19), Math.floor(y * 46 - z * 17), 623);

      let base = mixRgb(midRock, pores > 0 ? lightRock : darkRock, Math.abs(pores) * 0.38);
      if (pit < 0.14) base = mixRgb(base, darkRock, 0.48);

      const mossField =
        noise3(x * 3.8, y * 3.8, z * 2.8, 624) * 0.6 +
        noise3(x * 10.5, y * 10.5, z * 8.5, 625) * 0.4;
      const upMoss = Math.max(0, nz) * 0.46 + (z > 2.2 ? (z - 2.2) * 0.18 : 0);
      const mossK = Math.max(0, Math.min(0.84, (mossField + upMoss + mossStrength - 0.18) * 1.35));
      if (mossK > 0) {
        base = mixRgb(base, mixRgb(mossDark, mossLight, 0.5 + pores * 0.4), mossK);
      }

      const ndotl = nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z;
      const wrap = Math.max(0, (ndotl + 0.42) / 1.42);
      const lambert = Math.max(0, ndotl);
      const sun = 0.52 * lambert + 0.48 * wrap;
      const sky = Math.max(0, nz) * 0.14;
      return [
        clampByte(base[0] * (0.42 + sun * 0.72 + sky * 0.22)),
        clampByte(base[1] * (0.46 + sun * 0.64 + sky * 0.28)),
        clampByte(base[2] * (0.56 + sun * 0.44 + sky * 0.38)),
      ];
    },
  });
}

const volcanicStoneMat = makeVolcanicStone('stone', 0.04);
const volcanicMossMat = makeVolcanicStone('paving', 0.36);

/** Polished imperial carved emerald-jade with marbling and warm sunlit sheen. */
function makeImperialJade(fallback: string, rosettes: boolean, shadeShift = 0): Material {
  const deepJade: Rgb = [14, 52, 40];
  const midJade: Rgb = [32, 114, 82];
  const brightJade: Rgb = [86, 174, 128];
  const veinPale: Rgb = [156, 218, 178];
  const rosetteDark: Rgb = [10, 42, 32];
  return material(ramp(fallback), {
    selfLitRgb: true,
    rgbShader: ([x, y, z], normal) => {
      const vein =
        noise3(x * 7.5, y * 7.5, z * 6.5, 641) * 0.62 + noise3(x * 16, y * 16, z * 14, 642) * 0.38;
      let base =
        vein < 0
          ? mixRgb(deepJade, midJade, 1 + vein * 0.75)
          : mixRgb(midJade, brightJade, vein * 0.85);
      if (Math.abs(vein - 0.22) < 0.065) {
        base = mixRgb(base, veinPale, 0.35);
      }

      if (rosettes) {
        // Subtle carved dark-jade jaguar rosette rings across flank & haunches
        const rx = x * 7.8;
        const ry = y * 7.8;
        const rz = z * 5.2;
        const gx = Math.floor(rx);
        const gy = Math.floor(ry);
        const gz = Math.floor(rz);
        let minD = 9;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const cx = gx + dx + 0.22 + 0.56 * hash2(gx + dx, gy + dy + gz * 7, 643);
            const cy = gy + dy + 0.22 + 0.56 * hash2(gx + dx + gz * 5, gy + dy, 644);
            const cz = gz + 0.25 + 0.5 * hash2(gx + dx, gz, 645);
            const d = Math.hypot(rx - cx, ry - cy, (rz - cz) * 0.85);
            if (d < minD) minD = d;
          }
        }
        // Dark ring with slightly warm jade dot inside
        if (minD > 0.16 && minD < 0.33) {
          base = mixRgb(base, rosetteDark, 0.56);
        } else if (minD <= 0.11) {
          base = mixRgb(base, rosetteDark, 0.32);
        }
      }

      const ndotl = normal[0] * LIGHT_X + normal[1] * LIGHT_Y + normal[2] * LIGHT_Z;
      const wrap = Math.max(0, (ndotl + 0.45) / 1.45);
      const lambert = Math.max(0, ndotl);
      const sun = Math.max(0, Math.min(1.18, 0.54 * lambert + 0.46 * wrap + shadeShift));
      const spec = Math.max(0, normal[0] * HALF_X + normal[1] * HALF_Y + normal[2] * HALF_Z) ** 24;
      const sky = Math.max(0, normal[2]) * 0.16;
      const rim = (1 - Math.abs(normal[0] + normal[1] + 2 * normal[2]) * INV_SQRT6) * 0.14;

      return [
        clampByte(base[0] * (0.4 + sun * 0.72 + sky * 0.2) + spec * 96 + rim * 24),
        clampByte(base[1] * (0.45 + sun * 0.68 + sky * 0.26) + spec * 116 + rim * 44),
        clampByte(base[2] * (0.52 + sun * 0.56 + sky * 0.32) + spec * 94 + rim * 34),
      ];
    },
  });
}

const imperialJadeMat = makeImperialJade('signal', false, 0.04);
const darkJadeMat = makeImperialJade('green', false, -0.14);
const jaguarJadeMat = makeImperialJade('signal', true, 0.06);

/** Segmented golden-green & warm bamboo culms with crisp nodal rings. */
function makeBamboo(fallback: string, warm: boolean): Material {
  const darkNode: Rgb = warm ? [86, 66, 34] : [36, 58, 28];
  const midCulm: Rgb = warm ? [168, 140, 74] : [92, 128, 56];
  const lightCulm: Rgb = warm ? [210, 184, 108] : [142, 174, 82];
  const lipPale: Rgb = warm ? [226, 206, 144] : [178, 198, 122];
  return material(ramp(fallback), {
    finish: 'wood',
    rgbShader: ([x, y, z]) => {
      const fiber = noise3(x * 26, y * 26, z * 4, 651);
      let rgb = mixRgb(midCulm, lightCulm, 0.5 + fiber * 0.45);
      const seg = (z * 2.4 + x * 0.35) % 1;
      const frac = seg < 0 ? seg + 1 : seg;
      if (frac < 0.11) rgb = mixRgb(rgb, darkNode, 0.78);
      else if (frac < 0.19) rgb = mixRgb(rgb, lipPale, 0.45);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const bambooMat = makeBamboo('timber', true);
const greenBambooMat = makeBamboo('grass', false);

/** Weathered jungle mahogany/cedar timber & totem wood (using botanicalBarkMaterial). */
const cedarMat = botanicalBarkMaterial('wood', [52, 30, 20], [96, 56, 34], [136, 86, 52], {
  seed: 661,
});
const banyanBarkMat = botanicalBarkMaterial('dirt', [54, 46, 36], [98, 86, 68], [138, 124, 98], {
  seed: 662,
});
const palmBarkMat = botanicalBarkMaterial('timber', [56, 38, 26], [108, 78, 52], [148, 114, 78], {
  seed: 663,
  cherryBands: true,
});

/** Individual weathered timber bridge slats with plank-to-plank variation. */
const plankCedarMat = material(ramp('wood'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const slat = Math.floor(x * 7.8);
    const v = hash2(slat, 13, 664);
    const grain = noise3(x * 6, y * 24, z * 12, 665);
    const dark: Rgb = [68, 42, 26];
    const mid: Rgb = [118, 76, 46];
    const light: Rgb = [156, 108, 66];
    let rgb = v < 0.5 ? mixRgb(dark, mid, v * 2) : mixRgb(mid, light, (v - 0.5) * 2);
    rgb = mixRgb(rgb, grain > 0 ? light : dark, Math.abs(grain) * 0.25);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Braided hemp rope with diagonal twisted twine fibers. */
const hempRopeMat = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const twist = Math.sin((x + y + z) * 44);
    const dark: Rgb = [112, 86, 48];
    const light: Rgb = [196, 164, 104];
    const rgb = mixRgb(dark, light, 0.5 + twist * 0.42);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Layered golden-palm & reed thatch with overlapping horizontal courses and fibers. */
const thatchMat = material(ramp('timber'), {
  finish: 'wood',
  rgbShader: ([x, y, z]) => {
    const reed =
      hash2(Math.floor((y + x * 0.15) * 62), Math.floor(z * 14), 671) * 0.65 +
      noise3(x * 22, y * 36, z * 10, 672) * 0.35;
    const course = (z * 6.5) % 1;
    const shadowStep = course < 0.18 ? 0.52 : 0;
    const darkStraw: Rgb = [96, 72, 34];
    const goldStraw: Rgb = [182, 146, 68];
    const brightStraw: Rgb = [222, 190, 102];
    let rgb =
      reed < 0.5
        ? mixRgb(darkStraw, goldStraw, reed * 2)
        : mixRgb(goldStraw, brightStraw, (reed - 0.5) * 2);
    if (shadowStep > 0) rgb = mixRgb(rgb, darkStraw, shadowStep);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Burnished hammered Mesoamerican gold. */
const goldMat = material(ramp('yellow'), {
  finish: 'metal',
  rgbShader: ([x, y, z]) => {
    const hammer = noise3(x * 18, y * 18, z * 16, 681);
    const deep: Rgb = [156, 112, 28];
    const bright: Rgb = [234, 192, 74];
    const rgb = mixRgb(deep, bright, 0.56 + hammer * 0.32);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Crackle-glazed jungle ceramic celadon-jade urn finish. */
const ceramicJadeMat = material(ramp('signal'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const pool = noise3(x * 7, y * 7, z * 6, 685);
    const crackle = Math.abs(noise3(x * 19, y * 19, z * 16, 686));
    const darkGlaze: Rgb = [24, 86, 76];
    const midGlaze: Rgb = [46, 136, 112];
    const paleGlaze: Rgb = [108, 186, 158];
    const crackColor: Rgb = [20, 44, 38];
    let rgb =
      pool < 0 ? mixRgb(darkGlaze, midGlaze, 1 + pool) : mixRgb(midGlaze, paleGlaze, pool * 0.85);
    if (crackle < 0.06) rgb = mixRgb(rgb, crackColor, 0.65);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Kiln-fired Mesoamerican terracotta clay with carved band speckles. */
const terracottaMat = material(ramp('brick'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 16, y * 16, z * 14, 688);
    const dark: Rgb = [122, 56, 36];
    const mid: Rgb = [174, 84, 52];
    const light: Rgb = [208, 114, 72];
    const rgb = n < 0 ? mixRgb(dark, mid, 1 + n) : mixRgb(mid, light, n);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Velvety tropical hibiscus scarlet blossom. */
const scarletMat = material(ramp('red'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 18, y * 18, z * 14, 691);
    const deep: Rgb = [164, 24, 32];
    const bright: Rgb = [238, 72, 54];
    const rgb = mixRgb(deep, bright, 0.55 + n * 0.35);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Warm cinnabar/vermilion mineral paint for tribal totem accents. */
const tribalRedMat = material(ramp('orange'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 15, y * 15, z * 14, 693);
    const rgb = mixRgb([166, 48, 24], [228, 92, 40], 0.55 + n * 0.35);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Deep shadowed jungle sanctuary interior, eyes, and dark iron accents. */
const darkRecessMat = material(ramp('gloom'), {
  finish: 'paint',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 14, y * 14, z * 14, 695);
    return [clampByte(24 + n * 8), clampByte(26 + n * 8), clampByte(28 + n * 8)];
  },
});

const darkIronMat = material(ramp('steel'), {
  finish: 'metal',
  levelBias: -1,
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 18, y * 18, z * 18, 696);
    const rgb = mixRgb([44, 48, 52], [86, 84, 78], 0.45 + n * 0.35);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Rich jungle humus earth mound. */
const earthMoundMat = material(ramp('dirt'), {
  finish: 'paint',
  rgbShader: ([x, y]) => {
    const n = hash2(Math.floor(x * 36), Math.floor(y * 36), 697);
    return [clampByte(68 + n * 24), clampByte(56 + n * 20), clampByte(36 + n * 14)];
  },
});

/** Glowing red-hot brazier coals, flickering amber-orange outer flame, and golden fire core. */
const emberCoalsMat = material(ramp('red'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 24, y * 24, z * 22, 701);
    if (n < -0.25) return [42, 24, 20];
    const rgb = mixRgb([196, 48, 18], [255, 148, 36], Math.min(1, (n + 0.25) * 1.1));
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

const flameOuterMat = material(ramp('orange'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const flicker = noise3(x * 18, y * 18, z * 9, 702);
    const rgb = mixRgb([238, 92, 22], [255, 194, 52], 0.5 + flicker * 0.42);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

const flameInnerMat = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const flicker = noise3(x * 22, y * 22, z * 11, 703);
    const rgb = mixRgb([255, 198, 64], [255, 248, 186], 0.52 + flicker * 0.4);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Glowing inlaid amber-gold eyes for Sunmask Totem and Jade Jaguar. */
const amberEyeMat = material(ramp('yellow'), {
  fixedLevel: 4,
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 24, y * 24, z * 24, 704);
    const rgb = mixRgb([224, 152, 26], [255, 236, 114], 0.6 + n * 0.3);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Shimmering emerald-turquoise jungle spring water with animated ripples. */
function makePoolWater(phase: number): Material {
  const phaseShift = (phase / 8) * Math.PI * 2;
  return material(ramp('glass'), {
    finish: 'glass',
    rgbShader: ([x, y]) => {
      const r = Math.hypot(x, y);
      const ripple = Math.sin(r * 44 - phaseShift);
      const caustic = noise3(x * 16 + phase * 0.2, y * 16 - phase * 0.15, 0.5, 707);
      const deep: Rgb = [26, 108, 110];
      const mid: Rgb = [52, 162, 162];
      const glint: Rgb = [164, 232, 234];
      let rgb = mixRgb(deep, mid, 0.5 + caustic * 0.42);
      if (ripple > 0.55) rgb = mixRgb(rgb, glint, (ripple - 0.55) * 1.45);
      return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
    },
  });
}

const waterStreamMat = material(ramp('foam'), {
  finish: 'glass',
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 22, y * 22, z * 16, 708);
    const rgb = mixRgb([112, 206, 224], [224, 250, 255], 0.52 + n * 0.4);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

const waterFoamMat = material(ramp('white'), {
  levelBias: 1,
  rgbShader: ([x, y, z]) => {
    const n = noise3(x * 28, y * 28, z * 24, 709);
    const rgb = mixRgb([188, 238, 246], [252, 255, 255], 0.58 + n * 0.35);
    return [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])];
  },
});

/** Lush tropical jungle foliage bundle powered by `botanicalFoliageMaterial`. */
interface JungleFoliageSet {
  deep: Material;
  mid: Material;
  bright: Material;
}

function makeJungleFoliage(
  zMin: number,
  zMax: number,
  seed: number,
  canopyR = 0.68,
  shadeShift = 0,
): JungleFoliageSet {
  return {
    deep: botanicalFoliageMaterial('green', [14, 34, 18], [28, 62, 30], [54, 100, 44], {
      seed,
      zMin,
      zMax,
      freq: 17.5,
      canopyR,
      fringe: 0.36,
      shadeShift: shadeShift - 0.16,
    }),
    mid: botanicalFoliageMaterial('green', [18, 44, 22], [46, 94, 40], [94, 152, 60], {
      seed: seed + 1,
      zMin,
      zMax,
      freq: 18.2,
      canopyR,
      fringe: 0.48,
      shadeShift,
    }),
    bright: botanicalFoliageMaterial('grass', [28, 60, 24], [66, 122, 48], [130, 184, 76], {
      seed: seed + 2,
      zMin,
      zMax,
      freq: 18.8,
      canopyR,
      fringe: 0.52,
      shadeShift: shadeShift + 0.08,
    }),
  };
}

// ---------------------------------------------------------------------------
// Reusable sculptural & botanical geometry helpers
// ---------------------------------------------------------------------------

/** High-segment smooth ellipsoid with configurable longitude & latitude bands. */
function smoothEllipsoid(
  [cx, cy, cz]: Vec3,
  [rx, ry, rz]: Vec3,
  mat: Material,
  segments = 12,
  bands = 7,
): Mesh {
  const rings: Vec3[][] = [];
  for (let b = 1; b < bands; b++) {
    const phi = (b / bands) * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    rings.push(
      Array.from({ length: segments }, (_, i) => {
        const theta = (i / segments) * Math.PI * 2;
        return [cx + Math.cos(theta) * sinP * rx, cy + Math.sin(theta) * sinP * ry, cz - cosP * rz];
      }),
    );
  }
  const south: Vec3 = [cx, cy, cz - rz];
  const north: Vec3 = [cx, cy, cz + rz];
  const out: Mesh = [];
  const first = rings[0]!;
  const last = rings[rings.length - 1]!;
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push({ v: [first[j]!, first[i]!, south], material: mat });
  }
  for (let b = 0; b + 1 < rings.length; b++) {
    const lo = rings[b]!;
    const hi = rings[b + 1]!;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    out.push({ v: [last[i]!, last[j]!, north], material: mat });
  }
  return out;
}

/** Smooth circular tube lofted along arbitrary 3D curve stations (for palm trunks, roots, serpents, tails). */
function tube(
  stations: readonly { at: Vec3; r: number }[],
  segments: number,
  mat: Material,
  capEnds = false,
): Mesh {
  if (stations.length < 2) return [];
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const norm = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const rings: Vec3[][] = [];
  let prevU: Vec3 | null = null;
  for (let k = 0; k < stations.length; k++) {
    const prev = stations[Math.max(0, k - 1)]!.at;
    const next = stations[Math.min(stations.length - 1, k + 1)]!.at;
    const t = norm([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]]);
    let u: Vec3;
    if (prevU) {
      const dot = prevU[0] * t[0] + prevU[1] * t[1] + prevU[2] * t[2];
      const proj: Vec3 = [prevU[0] - t[0] * dot, prevU[1] - t[1] * dot, prevU[2] - t[2] * dot];
      u =
        Math.hypot(proj[0], proj[1], proj[2]) > 1e-4
          ? norm(proj)
          : norm(cross(t, Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    } else {
      u = norm(cross(t, Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    }
    prevU = u;
    const v = norm(cross(t, u));
    const { at, r } = stations[k]!;
    rings.push(
      Array.from({ length: segments }, (_, i) => {
        const a = (i / segments) * Math.PI * 2;
        const ca = Math.cos(a) * r;
        const sa = Math.sin(a) * r;
        return [
          at[0] + u[0] * ca + v[0] * sa,
          at[1] + u[1] * ca + v[1] * sa,
          at[2] + u[2] * ca + v[2] * sa,
        ];
      }),
    );
  }
  const out: Mesh = [];
  for (let k = 0; k + 1 < rings.length; k++) {
    const lo = rings[k]!;
    const hi = rings[k + 1]!;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      out.push(...quad([lo[i]!, lo[j]!, hi[j]!, hi[i]!], mat));
    }
  }
  if (capEnds) {
    out.push(...polygon([...rings[0]!].reverse(), mat), ...polygon(rings[rings.length - 1]!, mat));
  }
  return out;
}

/** Graceful multi-segment arching tropical fern / palm frond using botanicalFoliageMaterial. */
function sculptedFrond(
  origin: Vec3,
  dirAngle: number,
  length: number,
  archHeight: number,
  droop: number,
  maxWidth: number,
  topMat: Material,
  underMat: Material,
  segs = 4,
): Mesh {
  const dx = Math.cos(dirAngle);
  const dy = Math.sin(dirAngle);
  const px = -dy;
  const py = dx;
  const spine: Vec3[] = [];
  const leftEdge: Vec3[] = [];
  const rightEdge: Vec3[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const dist = t * length;
    const zOff = Math.sin(t * Math.PI * 0.88) * archHeight - t * t * droop;
    const cx = origin[0] + dx * dist;
    const cy = origin[1] + dy * dist;
    const cz = origin[2] + zOff;
    spine.push([cx, cy, cz]);

    // Natural broad tapering frond envelope
    const w = maxWidth * Math.sin(Math.pow(t, 0.72) * Math.PI);
    const fold = w * 0.42;
    leftEdge.push([cx + px * w, cy + py * w, cz - fold]);
    rightEdge.push([cx - px * w, cy - py * w, cz - fold]);
  }

  const out: Mesh = [];
  for (let i = 0; i < segs; i++) {
    if (i === 0) {
      out.push(
        { v: [spine[0]!, leftEdge[1]!, spine[1]!], material: topMat },
        { v: [spine[0]!, spine[1]!, rightEdge[1]!], material: underMat },
      );
    } else if (i === segs - 1) {
      out.push(
        { v: [spine[i]!, leftEdge[i]!, spine[i + 1]!], material: topMat },
        { v: [spine[i]!, spine[i + 1]!, rightEdge[i]!], material: underMat },
      );
    } else {
      out.push(
        ...quad([spine[i]!, leftEdge[i]!, leftEdge[i + 1]!, spine[i + 1]!], topMat),
        ...quad([spine[i]!, spine[i + 1]!, rightEdge[i + 1]!, rightEdge[i]!], underMat),
      );
    }
  }
  return out;
}

/** Curled uncoiling fern fiddlehead crosier. */
function fiddlehead(
  base: Vec3,
  angle: number,
  height: number,
  mat: Material,
  tipMat: Material,
): Mesh {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const stations: { at: Vec3; r: number }[] = [
    { at: base, r: 0.022 },
    { at: [base[0] + dx * 0.02, base[1] + dy * 0.02, base[2] + height * 0.42], r: 0.02 },
    { at: [base[0] + dx * 0.05, base[1] + dy * 0.05, base[2] + height * 0.76], r: 0.018 },
    { at: [base[0] + dx * 0.095, base[1] + dy * 0.095, base[2] + height * 0.96], r: 0.018 },
    { at: [base[0] + dx * 0.13, base[1] + dy * 0.13, base[2] + height * 0.87], r: 0.017 },
    { at: [base[0] + dx * 0.1, base[1] + dy * 0.1, base[2] + height * 0.78], r: 0.016 },
  ];
  return [
    ...tube(stations, 6, mat, true),
    ...smoothEllipsoid(
      [base[0] + dx * 0.095, base[1] + dy * 0.095, base[2] + height * 0.84],
      [0.032, 0.032, 0.032],
      tipMat,
      7,
      5,
    ),
  ];
}

/** Sculpted 5-petal tropical scarlet hibiscus with golden stamen column. */
function hibiscus(
  x: number,
  y: number,
  z: number,
  radius: number,
  petalMat: Material,
  goldCenter: Material,
): Mesh {
  const out: Mesh = [];
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + 0.2;
    const aL = a - 0.52;
    const aR = a + 0.52;
    const pMid: Vec3 = [x + Math.cos(a) * radius, y + Math.sin(a) * radius, z + radius * 0.36];
    const pL: Vec3 = [
      x + Math.cos(aL) * radius * 0.72,
      y + Math.sin(aL) * radius * 0.72,
      z + radius * 0.16,
    ];
    const pR: Vec3 = [
      x + Math.cos(aR) * radius * 0.72,
      y + Math.sin(aR) * radius * 0.72,
      z + radius * 0.16,
    ];
    const center: Vec3 = [x, y, z - radius * 0.08];
    out.push(...quad([center, pL, pMid, pR], petalMat));
  }
  out.push(
    ...cylinder(x, y, z, z + radius * 0.58, radius * 0.14, radius * 0.08, 6, goldCenter),
    ...smoothEllipsoid(
      [x, y, z + radius * 0.62],
      [radius * 0.18, radius * 0.18, radius * 0.14],
      goldCenter,
      6,
      4,
    ),
  );
  return out;
}

/** Stepped weathered Mesoamerican stone plinth. */
function templePlinth(x: number, y: number, rx: number, ry: number, h = 0.2): Mesh {
  return [
    ...box([x - rx, y - ry, 0], [x + rx, y + ry, h * 0.52], mossTempleStoneMat),
    ...box(
      [x - rx * 0.91, y - ry * 0.91, h * 0.52],
      [x + rx * 0.91, y + ry * 0.91, h],
      templeStoneMat,
    ),
  ];
}

// ---------------------------------------------------------------------------
// 1. Fiddlehead Urn (`fern-observatory-small`, 1x1, height 2)
// ---------------------------------------------------------------------------
function urn(): Mesh {
  const fol = makeJungleFoliage(0.72, 1.8, 711, 0.54);
  const out: Mesh = [
    // High-segment 18-seg crackle-glazed jade & terracotta Mesoamerican urn with carved gold collar
    ...turn(
      0,
      0,
      [
        [0, 0.24, mossTempleStoneMat],
        [0.055, 0.22, templeStoneMat],
        [0.085, 0.175, terracottaMat],
        [0.19, 0.255, terracottaMat],
        [0.33, 0.285, ceramicJadeMat],
        [0.44, 0.255, ceramicJadeMat],
        [0.485, 0.215, goldMat],
        [0.525, 0.262, goldMat],
        [0.56, 0.25, terracottaMat],
      ],
      18,
    ),
    // Dark humus soil bed inside rim
    ...cylinder(0, 0, 0.52, 0.555, 0.21, 0.18, 12, earthMoundMat),
    // Lush botanical undergrowth clusters
    ...leafCluster([0.02, 0.01, 0.6], [0.19, 0.18, 0.11], fol.mid, fol.deep, 712, 7),
    ...leafCluster([-0.1, 0.09, 0.62], [0.13, 0.12, 0.09], fol.bright, fol.deep, 713, 7),
    ...leafCluster([0.09, -0.08, 0.59], [0.12, 0.12, 0.08], fol.mid, fol.deep, 714, 7),
    // Two iconic uncurling fern fiddleheads rising asymmetrically
    ...fiddlehead([-0.03, 0.01, 0.55], 0.45, 0.36, fol.mid, fol.bright),
    ...fiddlehead([0.05, 0.05, 0.55], 2.15, 0.29, fol.deep, fol.bright),
    // Vibrant sculpted scarlet-and-gold tropical hibiscus on front-right rim
    ...hibiscus(0.17, -0.13, 0.62, 0.092, scarletMat, goldMat),
    ...smoothEllipsoid([-0.16, 0.11, 0.59], [0.036, 0.028, 0.044], scarletMat, 6, 4),
  ];

  // 7 lush arching botanical fern fronds spilling gracefully over the urn rim
  const frondSpecs: readonly [number, number, number, number, number][] = [
    [0.15, 0.39, 0.18, 0.19, 0.085],
    [1.05, 0.36, 0.21, 0.17, 0.08],
    [1.92, 0.42, 0.19, 0.22, 0.09],
    [2.78, 0.34, 0.17, 0.16, 0.075],
    [3.68, 0.41, 0.2, 0.21, 0.088],
    [4.56, 0.37, 0.18, 0.18, 0.08],
    [5.48, 0.33, 0.15, 0.14, 0.072],
  ];
  frondSpecs.forEach(([ang, len, archH, droop, w], idx) => {
    out.push(
      ...sculptedFrond(
        [Math.cos(ang) * 0.04, Math.sin(ang) * 0.04, 0.56],
        ang,
        len,
        archH,
        droop,
        w,
        idx % 2 === 0 ? fol.bright : fol.mid,
        fol.deep,
        4,
      ),
    );
  });

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 2. Fernarium Bridge (`fern-observatory-large`, 2x1, height 3)
// ---------------------------------------------------------------------------
function bridge(): Mesh {
  const fol = makeJungleFoliage(0.05, 1.4, 721, 1.45, 0.04);
  const stations = Array.from({ length: 15 }, (_, i) => {
    const t = i / 14;
    const x = -0.37 + t * 1.74;
    const sag = 0.21 * Math.sin(t * Math.PI);
    return { x, z: 0.4 - sag, t };
  });

  const out: Mesh = [];

  // Mossy carved stone abutment piers & lashed cedar/bamboo anchor posts
  for (const px of [-0.39, 1.39]) {
    out.push(
      ...box([px - 0.09, -0.37, 0], [px + 0.09, 0.37, 0.19], mossTempleStoneMat),
      ...box([px - 0.08, -0.34, 0.19], [px + 0.08, 0.34, 0.34], templeStoneMat),
    );
    for (const py of [-0.26, 0.26]) {
      out.push(
        ...cylinder(px, py, 0.26, 0.96, 0.056, 0.044, 8, cedarMat),
        // Bamboo collar & braided hemp lashing wraps near post top and midpoint
        ...cylinder(px, py, 0.77, 0.85, 0.064, 0.064, 8, hempRopeMat),
        ...cylinder(px, py, 0.44, 0.5, 0.064, 0.064, 8, hempRopeMat),
        // Carved bamboo & gold post cap finial
        ...cylinder(px, py, 0.95, 1.01, 0.058, 0.032, 8, goldMat),
      );
    }
  }
  // Lashed entry cross-beam arch on the left bank only (authentic jungle gate + 90-deg asymmetry)
  out.push(
    ...beam([-0.39, -0.29, 0.93], [-0.39, 0.29, 0.93], 0.045, bambooMat),
    ...beam([-0.39, -0.27, 0.86], [-0.39, -0.14, 0.93], 0.026, hempRopeMat),
    ...beam([-0.39, 0.27, 0.86], [-0.39, 0.14, 0.93], 0.026, hempRopeMat),
  );

  // Gracefully sagging individual weathered timber bridge slats
  stations.forEach(({ x, z }, i) => {
    const jitter = (((i * 7) % 3) - 1) * 0.008;
    const thick = 0.042 + (i % 2) * 0.009;
    out.push(
      ...box(
        [x - 0.047, -0.235 + jitter, z],
        [x + 0.047, 0.235 + jitter, z + thick],
        i % 4 === 0 ? bambooMat : plankCedarMat,
      ),
    );
    // Vertical braided hemp suspension ropes every other slat
    if (i % 2 === 1 && i > 0 && i < 14) {
      const railZ = z + 0.42 - 0.03 * Math.sin((i / 14) * Math.PI);
      for (const py of [-0.25, 0.25]) {
        out.push(...beam([x, py, z + 0.02], [x, py, railZ], 0.022, hempRopeMat));
      }
    }
  });

  // Catenary braided hemp rope handrails & lower deck stringer cables
  for (const py of [-0.255, 0.255]) {
    const upperCable = [
      { at: [-0.39, py, 0.81] as Vec3, r: 0.026 },
      ...stations.map(({ x, z, t }) => ({
        at: [x, py, z + 0.42 - 0.03 * Math.sin(t * Math.PI)] as Vec3,
        r: 0.023,
      })),
      { at: [1.39, py, 0.81] as Vec3, r: 0.026 },
    ];
    const lowerCable = stations.map(({ x, z }) => ({
      at: [x, py, z + 0.025] as Vec3,
      r: 0.018,
    }));
    out.push(...tube(upperCable, 6, hempRopeMat), ...tube(lowerCable, 5, cedarMat));
  }

  // Lush cascading jungle ferns & broad-leaf clusters framing both bridge piers asymmetrically
  const bedClusters: readonly [Vec3, Vec3, number][] = [
    [[-0.31, 0.36, 0.19], [0.17, 0.14, 0.14], 722],
    [[-0.24, -0.36, 0.17], [0.15, 0.13, 0.12], 723],
    [[1.31, -0.35, 0.2], [0.18, 0.15, 0.15], 724],
    [[1.25, 0.35, 0.16], [0.15, 0.13, 0.12], 725],
    [[-0.35, 0.25, 0.34], [0.11, 0.1, 0.09], 726],
    [[1.34, -0.22, 0.35], [0.12, 0.1, 0.09], 727],
  ];
  bedClusters.forEach(([c, r, s], idx) => {
    out.push(...leafCluster(c, r, idx % 2 === 0 ? fol.bright : fol.mid, fol.deep, s, 7));
  });

  // Arching botanical fern fronds spilling out from the pier beds + hibiscus accent
  const bankFronds: readonly [Vec3, number, number][] = [
    [[-0.31, 0.33, 0.22], 1.15, 0.26],
    [[-0.29, 0.33, 0.24], 2.25, 0.24],
    [[-0.24, -0.33, 0.2], -1.1, 0.25],
    [[-0.24, -0.33, 0.2], -2.15, 0.23],
    [[1.31, -0.32, 0.23], -0.95, 0.28],
    [[1.3, -0.32, 0.24], -2.05, 0.25],
    [[1.27, 0.32, 0.2], 0.9, 0.24],
    [[1.27, 0.32, 0.2], 2.05, 0.22],
  ];
  bankFronds.forEach(([o, a, l], i) => {
    out.push(
      ...sculptedFrond(o, a, l, 0.13, 0.11, 0.068, i % 2 ? fol.bright : fol.mid, fol.deep, 4),
    );
  });
  out.push(...hibiscus(1.24, -0.34, 0.33, 0.068, scarletMat, goldMat));

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 3. Fernery Trellis (`fern-observatory-wall`, edgeWall, height 2)
// ---------------------------------------------------------------------------
function vineWall(): Mesh {
  const fol = makeJungleFoliage(0.1, 1.75, 731, 0.78, 0.04);
  const out: Mesh = [
    // Mossy stone sill curb along wall base
    ...box([0.36, -0.48, 0], [0.485, 0.48, 0.11], mossTempleStoneMat),
    // Horizontal weathered cedar trellis rails (bottom, mid, top)
    ...edge(-0.48, 0.48, 0.11, 0.18, cedarMat),
    ...edge(-0.48, 0.48, 0.5, 0.555, cedarMat),
    ...edge(-0.48, 0.48, 0.86, 0.94, cedarMat),
  ];

  // 5 vertical jointed golden-green bamboo posts with hemp lashings
  const postYs = [-0.43, -0.22, 0, 0.22, 0.43];
  for (const py of postYs) {
    out.push(
      ...cylinder(0.425, py, 0.08, 1.0, 0.044, 0.038, 8, bambooMat),
      ...cylinder(0.425, py, 0.85, 0.92, 0.052, 0.052, 7, hempRopeMat),
      ...cylinder(0.425, py, 0.49, 0.54, 0.05, 0.05, 7, hempRopeMat),
    );
  }

  // Crisscross diagonal green-bamboo lattice slats between posts
  for (let i = 0; i < postYs.length - 1; i++) {
    const y0 = postYs[i]!;
    const y1 = postYs[i + 1]!;
    out.push(
      ...beam([0.42, y0 + 0.02, 0.17], [0.42, y1 - 0.02, 0.87], 0.024, greenBambooMat),
      ...beam([0.42, y1 - 0.02, 0.17], [0.42, y0 + 0.02, 0.87], 0.024, greenBambooMat),
    );
  }

  // Winding woody jungle vine stems draping over the trellis
  const vines: readonly { at: Vec3; r: number }[][] = [
    [
      { at: [0.44, -0.39, 0.12], r: 0.017 },
      { at: [0.465, -0.26, 0.42], r: 0.016 },
      { at: [0.46, -0.08, 0.78], r: 0.015 },
      { at: [0.45, 0.16, 0.93], r: 0.014 },
      { at: [0.465, 0.34, 0.68], r: 0.013 },
    ],
    [
      { at: [0.445, 0.4, 0.12], r: 0.016 },
      { at: [0.468, 0.22, 0.46], r: 0.015 },
      { at: [0.46, -0.02, 0.58], r: 0.014 },
      { at: [0.465, -0.24, 0.3], r: 0.012 },
    ],
  ];
  for (const v of vines) out.push(...tube(v, 5, banyanBarkMat));

  // Lush overlapping botanical leafCluster drapes cascading across both faces of the lattice
  const clusters: readonly [Vec3, Vec3, number][] = [
    [[0.43, -0.34, 0.84], [0.06, 0.15, 0.13], 732],
    [[0.44, -0.11, 0.89], [0.06, 0.17, 0.12], 733],
    [[0.43, 0.16, 0.85], [0.06, 0.16, 0.13], 734],
    [[0.44, 0.36, 0.72], [0.058, 0.12, 0.14], 735],
    [[0.44, -0.24, 0.52], [0.058, 0.14, 0.15], 736],
    [[0.44, 0.06, 0.48], [0.056, 0.15, 0.14], 737],
    [[0.43, 0.28, 0.3], [0.058, 0.14, 0.13], 738],
  ];
  clusters.forEach(([c, r, s], i) => {
    out.push(...leafCluster(c, r, i % 2 === 0 ? fol.bright : fol.mid, fol.deep, s, 7));
  });

  // Trailing mini fern fronds & bright tropical orange-red blossoms
  out.push(
    ...sculptedFrond([0.45, -0.3, 0.76], 1.2, 0.18, 0.06, 0.12, 0.045, fol.bright, fol.deep, 3),
    ...sculptedFrond([0.45, 0.08, 0.84], -1.1, 0.19, 0.07, 0.13, 0.046, fol.mid, fol.deep, 3),
    ...sculptedFrond([0.45, 0.32, 0.64], -1.35, 0.17, 0.05, 0.12, 0.042, fol.bright, fol.deep, 3),
    ...sculptedFrond([0.39, -0.12, 0.64], 2.5, 0.16, 0.05, 0.11, 0.042, fol.mid, fol.deep, 3),
    ...hibiscus(0.465, -0.22, 0.66, 0.055, scarletMat, goldMat),
    ...hibiscus(0.465, 0.14, 0.8, 0.058, tribalRedMat, goldMat),
    ...hibiscus(0.465, 0.3, 0.42, 0.05, scarletMat, goldMat),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 4. Fernery Hip Roof (`fern-observatory-roof`, roof, height 1)
// ---------------------------------------------------------------------------
function thatch(): Mesh {
  const fol = makeJungleFoliage(0.42, 0.82, 741, 0.56);
  const out: Mesh = [];

  // 3 thick stepped overlapping golden-palm thatch hip/gable roof tiers
  const courses: readonly [halfX: number, halfY: number, zLow: number, zHigh: number][] = [
    [0.475, 0.475, 0.06, 0.25],
    [0.34, 0.44, 0.21, 0.42],
    [0.195, 0.4, 0.38, 0.59],
  ];
  for (const [hx, hy, z0, z1] of courses) {
    const topX = Math.max(0.025, hx - 0.16);
    const topY = Math.max(0.28, hy - 0.05);
    const bot: Vec3[] = [
      [-hx, -hy, z0],
      [hx, -hy, z0],
      [hx, hy, z0],
      [-hx, hy, z0],
      [-hx, -hy, z0],
    ];
    const top: Vec3[] = [
      [-topX, -topY, z1],
      [topX, -topY, z1],
      [topX, topY, z1],
      [-topX, topY, z1],
      [-topX, -topY, z1],
    ];
    out.push(...loft(bot, top, thatchMat));
    // Thick soft thatch overhang lip underside
    const inner: Vec3[] = [
      [-hx + 0.06, -hy + 0.05, z0 - 0.02],
      [hx - 0.06, -hy + 0.05, z0 - 0.02],
      [hx - 0.06, hy - 0.05, z0 - 0.02],
      [-hx + 0.06, hy - 0.05, z0 - 0.02],
      [-hx + 0.06, -hy + 0.05, z0 - 0.02],
    ];
    out.push(...loft(inner, bot, cedarMat));
  }
  // Roof cap along ridge
  out.push(...box([-0.045, -0.36, 0.55], [0.045, 0.36, 0.625], thatchMat));

  // Protruding weathered bamboo rafter tails poking cleanly beneath both eaves
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const y = -0.36 + i * 0.144;
      out.push(
        ...beam(
          [side * 0.26, y, 0.24],
          [side * 0.485, y, 0.035],
          0.028,
          i % 2 === 0 ? bambooMat : cedarMat,
        ),
      );
    }
  }

  // Lashed cedar ridge beam & crossed decorative bamboo ridge-fork poles
  out.push(...beam([0, -0.45, 0.62], [0, 0.45, 0.62], 0.048, cedarMat));
  for (const ry of [-0.34, -0.11, 0.11, 0.34]) {
    out.push(
      ...beam([-0.085, ry, 0.56], [0.075, ry, 0.71], 0.022, bambooMat),
      ...beam([0.085, ry, 0.56], [-0.075, ry, 0.71], 0.022, bambooMat),
      ...cylinder(0, ry, 0.605, 0.65, 0.036, 0.036, 6, hempRopeMat),
    );
  }

  // Asymmetric mossy jungle fern tufts & cushions growing along one ridge flank
  out.push(
    ...leafCluster([0.05, -0.22, 0.63], [0.1, 0.11, 0.065], fol.bright, fol.deep, 742, 7),
    ...leafCluster([-0.07, 0.2, 0.61], [0.095, 0.12, 0.06], fol.mid, fol.deep, 743, 7),
    ...leafCluster([0.24, 0.12, 0.36], [0.11, 0.11, 0.06], fol.bright, fol.deep, 744, 7),
    ...leafCluster([-0.26, -0.18, 0.34], [0.1, 0.1, 0.055], fol.mid, fol.deep, 745, 7),
    ...sculptedFrond([0.04, -0.22, 0.65], 0.4, 0.2, 0.08, 0.09, 0.052, fol.bright, fol.deep, 3),
    ...sculptedFrond([0.04, -0.22, 0.65], -0.9, 0.18, 0.07, 0.08, 0.048, fol.mid, fol.deep, 3),
    ...sculptedFrond([-0.06, 0.2, 0.63], 2.5, 0.19, 0.07, 0.09, 0.05, fol.bright, fol.deep, 3),
    ...hibiscus(0.26, 0.14, 0.41, 0.052, scarletMat, goldMat),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 5. Canopy Step Temple (`fern-observatory-temple`, 3x2, height 8)
// ---------------------------------------------------------------------------
function temple(): Mesh {
  const fol = makeJungleFoliage(0.35, 6.4, 751, 2.2, 0.08);
  const out: Mesh = [
    // Broad weathered mossy stone plaza plinth
    ...templePlinth(1.0, 0.5, 1.46, 0.96, 0.2),
  ];

  // 5 monumental carved-limestone stepped terraces with mossy cornice ledges & relief panels
  for (let i = 0; i < 5; i++) {
    const insetX = i * 0.15;
    const insetY = i * 0.085;
    const z0 = 0.2 + i * 0.26;
    const xMin = -0.4 + insetX;
    const xMax = 2.4 - insetX;
    const yMin = -0.39 + insetY;
    const yMax = 1.39 - insetY;
    out.push(
      ...box([xMin, yMin, z0], [xMax, yMax, z0 + 0.225], templeStoneMat),
      // Projecting weathered mossy cornice band
      ...box(
        [xMin - 0.028, yMin - 0.022, z0 + 0.205],
        [xMax + 0.028, yMax + 0.022, z0 + 0.262],
        mossTempleStoneMat,
      ),
    );
    // Recessed carved Mesoamerican frieze relief blocks flanking the grand stairs
    const frontY = yMax + 0.015;
    const count = 4 - Math.floor(i / 2);
    for (let j = 0; j < count; j++) {
      const spanL = 0.62 - xMin;
      if (spanL > 0.22) {
        const bx = xMin + 0.06 + (j * (spanL - 0.12)) / Math.max(1, count);
        if (bx + 0.16 < 0.62) {
          out.push(
            ...box(
              [bx, frontY - 0.02, z0 + 0.045],
              [bx + 0.16, frontY + 0.018, z0 + 0.175],
              (i + j) % 2 ? templeStoneMat : mossTempleStoneMat,
            ),
          );
        }
        const rx = 2.0 - bx - 0.16;
        if (rx > 1.38 && rx + 0.16 < xMax) {
          out.push(
            ...box(
              [rx, frontY - 0.02, z0 + 0.045],
              [rx + 0.16, frontY + 0.018, z0 + 0.175],
              (i + j) % 2 ? mossTempleStoneMat : templeStoneMat,
            ),
          );
        }
      }
    }
  }

  // Prominent sweeping central grand staircase (12 crisp sunlit limestone steps)
  for (let i = 0; i < 12; i++) {
    const sy = 1.46 - i * 0.064;
    const sz = 0.12 + i * 0.118;
    out.push(
      ...box([0.7, sy - 0.095, Math.max(0, sz - 0.118)], [1.3, sy, sz], templeStoneMat),
      // Crisp sunlit limestone tread nosing lip so each individual step reads razor-sharp
      ...box(
        [0.71, sy - 0.024, sz - 0.028],
        [1.29, sy + 0.012, sz + 0.004],
        i % 4 === 0 ? mossTempleStoneMat : templeStoneMat,
      ),
    );
  }
  // Stepped stone stair balustrades (alfardas) + carved jade serpent-head plinth blocks at foot
  for (const sx of [0.64, 1.36]) {
    out.push(
      ...beam([sx, 1.44, 0.22], [sx, 0.78, 1.54], 0.12, templeStoneMat, 0.16),
      ...box([sx - 0.09, 1.34, 0.02], [sx + 0.09, 1.49, 0.28], mossTempleStoneMat),
      // Carved imperial-jade feathered serpent head guarding the stair base
      ...smoothEllipsoid([sx, 1.44, 0.34], [0.085, 0.095, 0.075], imperialJadeMat, 8, 5),
      ...box([sx - 0.055, 1.46, 0.28], [sx + 0.055, 1.49, 0.33], darkJadeMat),
      ...smoothEllipsoid([sx - 0.045, 1.48, 0.365], [0.02, 0.018, 0.02], amberEyeMat, 6, 4),
      ...smoothEllipsoid([sx + 0.045, 1.48, 0.365], [0.02, 0.018, 0.02], amberEyeMat, 6, 4),
    );
  }

  // Crowned summit sanctuary with recessed shadowed doorway, carved jade lintel & gilded sun-crown
  out.push(
    ...box([0.52, 0.12, 1.48], [1.48, 0.88, 2.28], templeStoneMat),
    // Corner pilasters & carved jade frieze lintel
    ...box([0.49, 0.1, 1.48], [0.64, 0.9, 2.28], mossTempleStoneMat),
    ...box([1.36, 0.1, 1.48], [1.51, 0.9, 2.28], mossTempleStoneMat),
    // Recessed shadowed sanctuary doorway
    ...box([0.82, 0.84, 1.5], [1.18, 0.905, 2.04], darkRecessMat),
    // Carved jade & hammered gold serpent lintel beam over doorway
    ...box([0.74, 0.85, 2.03], [1.26, 0.93, 2.16], imperialJadeMat),
    ...box([0.86, 0.88, 2.06], [1.14, 0.945, 2.13], goldMat),
    // Overhanging carved mossy temple cornice & jade trim
    ...box([0.46, 0.06, 2.24], [1.54, 0.94, 2.38], mossTempleStoneMat),
    ...box([0.54, 0.12, 2.36], [1.46, 0.88, 2.45], imperialJadeMat),
    // Stepped Mayan roof-comb & gleaming gilded sun-crown finial
    ...square(1.0, 0.5, 2.44, 2.74, 0.4, 0.25, templeStoneMat),
    ...square(1.0, 0.5, 2.72, 2.86, 0.27, 0.21, imperialJadeMat),
    ...cylinder(1.0, 0.5, 2.84, 2.94, 0.17, 0.11, 10, goldMat),
    ...smoothEllipsoid([1.0, 0.5, 3.01], [0.12, 0.12, 0.12], goldMat, 10, 6),
  );
  // Radiating gold sun-crown rays atop finial
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    out.push(
      ...beam(
        [1.0 + Math.cos(a) * 0.08, 0.5 + Math.sin(a) * 0.08, 3.01],
        [1.0 + Math.cos(a) * 0.18, 0.5 + Math.sin(a) * 0.18, 3.12],
        0.025,
        goldMat,
      ),
    );
  }

  // Dramatically reclaimed by the jungle: 4 gnarled banyan strangler-fig roots creeping down the stone tiers!
  const banyanRoots: readonly { at: Vec3; r: number }[][] = [
    [
      { at: [0.46, 0.72, 2.18], r: 0.062 },
      { at: [0.34, 0.88, 1.72], r: 0.056 },
      { at: [0.16, 1.05, 1.24], r: 0.054 },
      { at: [0.06, 1.18, 0.74], r: 0.052 },
      { at: [-0.08, 1.32, 0.34], r: 0.056 },
      { at: [-0.22, 1.4, 0.04], r: 0.065 },
    ],
    [
      { at: [0.32, 0.88, 1.66], r: 0.04 },
      { at: [0.42, 1.02, 1.14], r: 0.036 },
      { at: [0.38, 1.22, 0.58], r: 0.036 },
      { at: [0.46, 1.38, 0.08], r: 0.044 },
    ],
    [
      { at: [1.54, 0.68, 2.12], r: 0.058 },
      { at: [1.74, 0.84, 1.58], r: 0.052 },
      { at: [1.94, 0.98, 1.04], r: 0.048 },
      { at: [2.14, 1.14, 0.52], r: 0.05 },
      { at: [2.28, 1.32, 0.06], r: 0.058 },
    ],
    [
      { at: [1.46, 0.12, 2.02], r: 0.052 },
      { at: [1.72, -0.06, 1.42], r: 0.048 },
      { at: [2.0, -0.22, 0.78], r: 0.048 },
      { at: [2.24, -0.34, 0.1], r: 0.056 },
    ],
  ];
  for (const root of banyanRoots) out.push(...tube(root, 6, banyanBarkMat));

  // Rich lush jungle canopy clusters & tropical ferns spilling off the stone ledges
  const jungleDrifts: readonly [Vec3, Vec3, number][] = [
    [[0.42, 0.84, 2.26], [0.24, 0.22, 0.2], 752],
    [[0.18, 1.08, 1.46], [0.24, 0.2, 0.18], 753],
    [[-0.14, 1.26, 0.78], [0.26, 0.2, 0.2], 754],
    [[-0.32, 0.52, 0.52], [0.22, 0.24, 0.18], 755],
    [[1.58, 0.76, 2.16], [0.22, 0.2, 0.18], 756],
    [[1.88, 1.02, 1.32], [0.25, 0.22, 0.19], 757],
    [[2.18, 1.18, 0.68], [0.26, 0.22, 0.2], 758],
    [[2.26, 0.34, 0.54], [0.22, 0.24, 0.18], 759],
    [[1.56, 0.06, 1.84], [0.22, 0.2, 0.17], 760],
    [[0.22, -0.14, 1.02], [0.24, 0.2, 0.18], 761],
    [[0.44, 1.32, 0.36], [0.18, 0.15, 0.14], 762],
    [[1.64, 1.28, 0.38], [0.19, 0.16, 0.15], 763],
  ];
  jungleDrifts.forEach(([c, r, s], i) => {
    out.push(...leafCluster(c, r, i % 2 === 0 ? fol.bright : fol.mid, fol.deep, s, 7));
  });

  // Arching tropical fern fronds spilling off the terraces
  const templeFronds: readonly [Vec3, number, number][] = [
    [[0.36, 0.9, 2.22], 2.1, 0.36],
    [[-0.08, 1.24, 0.78], 1.85, 0.38],
    [[-0.16, 1.24, 0.78], 2.65, 0.34],
    [[1.92, 1.04, 1.28], 0.95, 0.36],
    [[2.18, 1.18, 0.68], 0.65, 0.38],
    [[2.18, 1.18, 0.68], 1.45, 0.34],
    [[0.42, 1.3, 0.36], 2.1, 0.3],
    [[1.62, 1.26, 0.38], 0.9, 0.32],
  ];
  templeFronds.forEach(([o, a, l], i) => {
    out.push(
      ...sculptedFrond(o, a, l, 0.15, 0.16, 0.085, i % 2 ? fol.bright : fol.mid, fol.deep, 4),
    );
  });

  return clampXY(out, 3, 2);
}

// ---------------------------------------------------------------------------
// 6. Sunmask Totem (`fern-observatory-idol`, 1x1, height 4)
// ---------------------------------------------------------------------------
function idol(): Mesh {
  const fol = makeJungleFoliage(0.0, 0.95, 771, 0.52);
  const out: Mesh = [
    // Mossy stepped carved temple plinth + base fern clusters
    ...templePlinth(0, 0, 0.38, 0.35, 0.22),
    ...leafCluster([-0.26, 0.22, 0.22], [0.11, 0.1, 0.08], fol.mid, fol.deep, 772, 7),
    ...leafCluster([0.27, -0.2, 0.21], [0.1, 0.1, 0.08], fol.bright, fol.deep, 773, 7),

    // Sculpted weathered-cedar totem pole shaft with carved drum waists & collars
    ...turn(
      0,
      0,
      [
        [0.19, 0.24, cedarMat],
        [0.34, 0.215, cedarMat],
        [0.44, 0.235, goldMat],
        [0.48, 0.21, cedarMat],
        [0.74, 0.22, cedarMat],
        [0.82, 0.195, darkJadeMat],
        [0.92, 0.235, cedarMat],
        [1.26, 0.245, cedarMat],
        [1.38, 0.215, cedarMat],
      ],
      14,
    ),

    // Carved geometric tribal torso breastplate (imperial jade + hammered gold medallions + vermilion bands)
    ...box([-0.175, 0.17, 0.5], [0.175, 0.255, 0.72], imperialJadeMat),
    ...box([-0.145, 0.22, 0.54], [0.145, 0.27, 0.68], goldMat),
    ...box([-0.085, 0.24, 0.56], [0.085, 0.285, 0.66], tribalRedMat),
    ...smoothEllipsoid([0, 0.28, 0.61], [0.044, 0.022, 0.044], goldMat, 8, 5),
    ...box([-0.18, 0.19, 0.35], [0.18, 0.245, 0.42], tribalRedMat),

    // Layered sculpted tribal bird-mask facing +y: carved cheek plates & heavy arched brow
    ...box([-0.21, 0.17, 1.22], [0.21, 0.28, 1.32], cedarMat),
    ...box([-0.18, 0.23, 1.24], [0.18, 0.295, 1.3], goldMat),
    ...smoothEllipsoid([0, 0.19, 1.07], [0.225, 0.13, 0.21], cedarMat, 12, 6),
  ];

  // Glowing inlaid amber-gold eyes with dark pupils + vermilion cheek paint + sweeping multi-feathered sun-wings
  for (const side of [-1, 1]) {
    out.push(
      // Orbital socket & glowing amber eye
      ...smoothEllipsoid([side * 0.11, 0.245, 1.15], [0.072, 0.036, 0.068], darkJadeMat, 8, 5),
      ...smoothEllipsoid([side * 0.11, 0.268, 1.15], [0.056, 0.028, 0.054], amberEyeMat, 8, 5),
      ...smoothEllipsoid([side * 0.108, 0.29, 1.15], [0.022, 0.015, 0.026], darkRecessMat, 6, 4),
      // Tribal vermilion cheek chevron
      ...beam([side * 0.18, 0.23, 0.99], [side * 0.09, 0.265, 0.93], 0.036, tribalRedMat),
      ...beam([side * 0.17, 0.225, 0.92], [side * 0.1, 0.255, 0.87], 0.028, goldMat),
    );

    // Sweeping multi-feathered turquoise-jade & gold sun-wings (5 layered feather blades per side)
    const feathers: readonly [
      dx0: number,
      z0: number,
      dx1: number,
      z1: number,
      w: number,
      mat: Material,
    ][] = [
      [0.18, 1.2, 0.47, 1.48, 0.085, imperialJadeMat],
      [0.19, 1.12, 0.46, 1.3, 0.078, goldMat],
      [0.19, 1.03, 0.43, 1.12, 0.075, imperialJadeMat],
      [0.18, 0.94, 0.38, 0.95, 0.068, scarletMat],
      [0.17, 0.86, 0.31, 0.81, 0.062, darkJadeMat],
    ];
    for (const [dx0, z0, dx1, z1, w, fMat] of feathers) {
      out.push(...beam([side * dx0, 0.04, z0], [side * dx1, 0.07, z1], w * 0.42, fMat, w));
    }
  }

  // Sculpted curved scarlet-and-vermilion hooked eagle beak
  out.push(
    ...tube(
      [
        { at: [0, 0.24, 1.1], r: 0.082 },
        { at: [0, 0.34, 1.04], r: 0.062 },
        { at: [0, 0.4, 0.93], r: 0.038 },
        { at: [0, 0.38, 0.83], r: 0.015 },
      ],
      7,
      tribalRedMat,
      true,
    ),
    ...beam([0, 0.28, 1.08], [0, 0.39, 0.94], 0.035, scarletMat),
  );

  // Tiered feathered imperial-jade & hammered gold sun headdress
  out.push(
    ...turn(
      0,
      0,
      [
        [1.32, 0.23, goldMat],
        [1.4, 0.275, imperialJadeMat],
        [1.52, 0.22, imperialJadeMat],
        [1.58, 0.16, goldMat],
      ],
      14,
    ),
    // Central gold sun disc on crown front
    ...smoothEllipsoid([0, 0.23, 1.46], [0.085, 0.032, 0.085], goldMat, 10, 5),
    ...smoothEllipsoid([0, 0.255, 1.46], [0.04, 0.018, 0.04], scarletMat, 8, 4),
  );
  // 7 radiating feathered crown plumes
  for (let i = 0; i < 7; i++) {
    const t = (i - 3) / 3;
    const xTip = t * 0.33;
    const zTip = 1.78 - t * t * 0.14;
    out.push(
      ...beam(
        [t * 0.1, 0.02, 1.54],
        [xTip, 0.04, zTip],
        0.048,
        i % 3 === 0 ? goldMat : i % 2 === 0 ? scarletMat : imperialJadeMat,
        0.026,
      ),
    );
  }

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 7. Mossbrow Stone Head (`fern-observatory-head`, 1x1, height 4)
// ---------------------------------------------------------------------------
function stoneHead(): Mesh {
  const fol = makeJungleFoliage(1.85, 3.8, 781, 0.56);
  const baseFol = makeJungleFoliage(0.0, 0.9, 785, 0.56);
  const out: Mesh = [
    // Mossy stepped stone pedestal & base jungle accents
    ...templePlinth(0, 0, 0.44, 0.41, 0.24),
    ...smoothEllipsoid([-0.34, 0.28, 0.26], [0.09, 0.08, 0.06], volcanicMossMat, 7, 4),
    ...leafCluster([0.31, 0.25, 0.24], [0.12, 0.11, 0.09], baseFol.mid, baseFol.deep, 786, 7),
    ...leafCluster([-0.3, -0.26, 0.23], [0.11, 0.1, 0.08], baseFol.bright, baseFol.deep, 787, 7),

    // Smoothly sculpted high-segment ovoid weathered volcanic stone cranium (ZERO brick lines!)
    ...smoothEllipsoid([0, 0, 0.92], [0.39, 0.35, 0.67], volcanicStoneMat, 16, 9),
    // Subtle carved Olmec helmet-band across upper cranium + imperial jade brow medallion
    ...turn(
      0,
      0,
      [
        [1.19, 0.365, volcanicMossMat],
        [1.27, 0.375, volcanicMossMat],
        [1.36, 0.33, volcanicMossMat],
      ],
      16,
    ),
    ...smoothEllipsoid([0, 0.345, 1.26], [0.078, 0.042, 0.064], imperialJadeMat, 8, 5),

    // Prominent sculpted Olmec cheekbones & solid rounded chin/jaw
    ...smoothEllipsoid([0, 0.16, 0.54], [0.29, 0.24, 0.23], volcanicStoneMat, 12, 6),
    ...smoothEllipsoid([0, 0.27, 0.46], [0.17, 0.12, 0.1], volcanicStoneMat, 10, 5),

    // Broad sculpted Olmec flared nose bridge & wide rounded nostrils
    ...tube(
      [
        { at: [0, 0.32, 1.08], r: 0.068 },
        { at: [0, 0.385, 0.92], r: 0.076 },
        { at: [0, 0.41, 0.78], r: 0.086 },
      ],
      8,
      volcanicStoneMat,
      true,
    ),
    ...smoothEllipsoid([-0.072, 0.37, 0.77], [0.062, 0.052, 0.05], volcanicStoneMat, 8, 5),
    ...smoothEllipsoid([0.072, 0.37, 0.77], [0.062, 0.052, 0.05], volcanicStoneMat, 8, 5),

    // Full carved downturned stone lips with deep mouth shadow line
    ...smoothEllipsoid([0, 0.355, 0.64], [0.165, 0.068, 0.044], volcanicStoneMat, 10, 5),
    ...smoothEllipsoid([0, 0.35, 0.565], [0.145, 0.062, 0.042], volcanicStoneMat, 10, 5),
    ...box([-0.125, 0.365, 0.592], [0.125, 0.405, 0.614], darkRecessMat),
  ];

  // Heavy furrowed mossy brow ridge, deep-set carved almond eyes with stone lids, and carved ear-spools
  for (const s of [-1, 1]) {
    out.push(
      // Heavy mossy furrowed brow arch
      ...tube(
        [
          { at: [s * 0.03, 0.34, 1.09], r: 0.055 },
          { at: [s * 0.15, 0.335, 1.135], r: 0.062 },
          { at: [s * 0.28, 0.25, 1.11], r: 0.055 },
        ],
        7,
        volcanicMossMat,
        true,
      ),
      // Deep-set almond eye socket shadow + carved stone upper eyelid + rounded eye
      ...smoothEllipsoid([s * 0.155, 0.315, 0.99], [0.084, 0.046, 0.046], darkRecessMat, 8, 5),
      ...smoothEllipsoid([s * 0.155, 0.332, 0.985], [0.068, 0.035, 0.032], volcanicStoneMat, 8, 5),
      ...smoothEllipsoid([s * 0.155, 0.338, 1.015], [0.076, 0.036, 0.022], volcanicMossMat, 8, 4),
      // Sculpted cheekbones
      ...smoothEllipsoid([s * 0.21, 0.275, 0.8], [0.105, 0.09, 0.09], volcanicStoneMat, 8, 5),
      // Large circular carved stone & jade ear-spools
      ...smoothEllipsoid([s * 0.375, 0.04, 0.84], [0.055, 0.095, 0.105], volcanicStoneMat, 8, 5),
      ...smoothEllipsoid([s * 0.405, 0.04, 0.84], [0.03, 0.055, 0.062], imperialJadeMat, 8, 4),
    );
  }

  // Lush cascading crown of botanical jungle ferns & trailing vines spilling over the brow
  const crownClusters: readonly [Vec3, Vec3, number][] = [
    [[0.02, 0.02, 1.54], [0.27, 0.25, 0.15], 782],
    [[-0.19, 0.14, 1.46], [0.18, 0.17, 0.13], 783],
    [[0.21, 0.09, 1.44], [0.17, 0.16, 0.12], 784],
    [[-0.12, -0.18, 1.48], [0.19, 0.17, 0.13], 788],
    [[0.16, -0.16, 1.45], [0.17, 0.16, 0.12], 789],
    [[-0.28, 0.22, 1.24], [0.11, 0.11, 0.11], 790],
  ];
  crownClusters.forEach(([c, r, s], i) => {
    out.push(...leafCluster(c, r, i % 2 === 0 ? fol.bright : fol.mid, fol.deep, s, 7));
  });

  // Trailing vines hanging down the left temple & arching fern fronds crowning the head
  out.push(
    ...tube(
      [
        { at: [-0.26, 0.24, 1.42], r: 0.02 },
        { at: [-0.34, 0.22, 1.14], r: 0.017 },
        { at: [-0.37, 0.18, 0.86], r: 0.014 },
      ],
      5,
      banyanBarkMat,
    ),
    ...tube(
      [
        { at: [0.26, 0.22, 1.38], r: 0.018 },
        { at: [0.33, 0.24, 1.12], r: 0.015 },
      ],
      5,
      banyanBarkMat,
    ),
  );
  const headFronds: readonly [number, number, number][] = [
    [0.35, 0.36, 0.16],
    [1.15, 0.34, 0.18],
    [2.05, 0.4, 0.17],
    [2.9, 0.36, 0.15],
    [3.85, 0.38, 0.17],
    [4.75, 0.34, 0.15],
    [5.6, 0.35, 0.16],
  ];
  headFronds.forEach(([a, l, h], i) => {
    out.push(
      ...sculptedFrond(
        [Math.cos(a) * 0.06, Math.sin(a) * 0.06, 1.54],
        a,
        l,
        h,
        0.19,
        0.088,
        i % 2 === 0 ? fol.bright : fol.mid,
        fol.deep,
        4,
      ),
    );
  });

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 8. Embervine Torch (`fern-observatory-torch`, 1x1, height 3)
// ---------------------------------------------------------------------------
function torch(): Mesh {
  const fol = makeJungleFoliage(0.12, 2.0, 791, 0.52);
  const out: Mesh = [
    // Carved circular mossy stone pedestal with beveled tiers
    ...turn(
      0,
      0,
      [
        [0, 0.27, mossTempleStoneMat],
        [0.08, 0.25, mossTempleStoneMat],
        [0.14, 0.21, templeStoneMat],
        [0.2, 0.15, templeStoneMat],
        [0.23, 0.11, mossTempleStoneMat],
      ],
      14,
    ),
    // Asymmetric mossy boulder & fern cluster at base (strong 90-deg directional character!)
    ...smoothEllipsoid([-0.2, 0.16, 0.09], [0.1, 0.085, 0.075], volcanicMossMat, 7, 4),
    ...leafCluster([0.19, 0.15, 0.16], [0.12, 0.11, 0.09], fol.bright, fol.deep, 792, 7),
    ...sculptedFrond([0.16, 0.14, 0.17], 0.75, 0.24, 0.1, 0.1, 0.062, fol.bright, fol.deep, 3),

    // Jointed knotted bamboo pole with raised bamboo nodal collars & hemp lashings
    ...turn(
      0,
      0,
      [
        [0.18, 0.064, bambooMat],
        [0.42, 0.056, bambooMat],
        [0.44, 0.066, hempRopeMat],
        [0.47, 0.055, bambooMat],
        [0.7, 0.053, bambooMat],
        [0.72, 0.064, hempRopeMat],
        [0.75, 0.052, bambooMat],
        [0.95, 0.054, bambooMat],
      ],
      10,
    ),
  ];

  // Spiraling botanical jungle vine climbing up the bamboo pole with lush leaf clusters
  const vineStations = Array.from({ length: 10 }, (_, i) => {
    const t = i / 9;
    const a = t * Math.PI * 3.2 + 0.4;
    const r = 0.068;
    return { at: [Math.cos(a) * r, Math.sin(a) * r, 0.2 + t * 0.72] as Vec3, r: 0.015 };
  });
  out.push(...tube(vineStations, 5, banyanBarkMat));
  const vineLeaves: readonly [Vec3, number][] = [
    [[0.09, 0.04, 0.34], 793],
    [[-0.08, 0.06, 0.54], 794],
    [[0.05, -0.09, 0.72], 795],
    [[-0.07, -0.06, 0.85], 796],
  ];
  vineLeaves.forEach(([c, s], i) => {
    out.push(...leafCluster(c, [0.065, 0.06, 0.05], i % 2 ? fol.bright : fol.mid, fol.deep, s, 6));
  });

  // Flared woven cedar/bamboo & dark-iron brazier basket
  out.push(
    ...turn(
      0,
      0,
      [
        [0.88, 0.068, darkIronMat],
        [0.97, 0.145, cedarMat],
        [1.06, 0.175, darkIronMat],
        [1.09, 0.155, darkIronMat],
      ],
      12,
    ),
    // Upper iron retaining ring
    ...turn(
      0,
      0,
      [
        [1.17, 0.185, darkIronMat],
        [1.2, 0.188, darkIronMat],
        [1.22, 0.175, darkIronMat],
      ],
      12,
    ),
  );
  // 8 flared bamboo/iron brazier ribs
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.push(
      ...beam(
        [ca * 0.085, sa * 0.085, 0.92],
        [ca * 0.188, sa * 0.188, 1.24],
        0.022,
        i % 2 === 0 ? bambooMat : darkIronMat,
      ),
    );
  }

  // Glowing red-hot coal bed packed inside the brazier
  out.push(...smoothEllipsoid([0, 0, 1.09], [0.145, 0.145, 0.075], emberCoalsMat, 10, 5));

  // Gracefully tapered dancing flame tongues curling upward from the glowing coal bed!
  out.push(
    // Primary swirling amber-orange outer flame teardrop curving gently to the right
    ...tube(
      [
        { at: [0.0, 0.0, 1.09], r: 0.12 },
        { at: [0.01, 0.0, 1.19], r: 0.115 },
        { at: [0.03, 0.01, 1.3], r: 0.082 },
        { at: [0.055, 0.015, 1.41], r: 0.044 },
        { at: [0.075, 0.02, 1.52], r: 0.012 },
      ],
      10,
      flameOuterMat,
    ),
    // Secondary curling side flame lick leaning left for lively organic fire motion
    ...tube(
      [
        { at: [-0.045, 0.04, 1.12], r: 0.068 },
        { at: [-0.07, 0.05, 1.23], r: 0.052 },
        { at: [-0.095, 0.055, 1.34], r: 0.024 },
        { at: [-0.11, 0.058, 1.41], r: 0.008 },
      ],
      8,
      flameOuterMat,
    ),
    // Incandescent bright golden-yellow inner flame core leaping through the center
    ...tube(
      [
        { at: [0.015, -0.01, 1.13], r: 0.082 },
        { at: [0.03, -0.005, 1.25], r: 0.064 },
        { at: [0.052, 0.005, 1.38], r: 0.036 },
        { at: [0.072, 0.012, 1.49], r: 0.01 },
      ],
      9,
      flameInnerMat,
    ),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 9. Serpentlintel Arch (`fern-observatory-arch`, 2x1 passThrough, height 5)
// ---------------------------------------------------------------------------
function templeArch(): Mesh {
  const fol = makeJungleFoliage(1.6, 4.8, 801, 1.45, 0.05);
  const out: Mesh = [];

  // Twin battered mossy carved temple-stone piers at x = -0.32 and x = 1.32
  for (const [pierIdx, px] of ([-0.32, 1.32] as const).entries()) {
    const innerSign = pierIdx === 0 ? 1 : -1;
    out.push(
      ...templePlinth(px, 0, 0.17, 0.34, 0.2),
      // 5 tapering stepped carved stone pier courses
      ...Array.from({ length: 5 }, (_, i) => {
        const taper = i * 0.008;
        const z0 = 0.2 + i * 0.162;
        return box(
          [px - 0.145 + taper, -0.245 + taper, z0],
          [px + 0.145 - taper, 0.245 - taper, z0 + 0.155],
          i % 2 === 0 ? templeStoneMat : mossTempleStoneMat,
        );
      }).flat(),
      // Projecting carved stone impost capital at springline
      ...box([px - 0.16, -0.275, 0.99], [px + 0.16, 0.275, 1.09], mossTempleStoneMat),
      ...box([px - 0.14, -0.255, 1.07], [px + 0.14, 0.255, 1.13], imperialJadeMat),
    );

    // Sinuous sculpted jade-and-gold feathered serpent coiling up the front face of each pier!
    const serpentPts = Array.from({ length: 8 }, (_, i) => {
      const t = i / 7;
      const sx = px + Math.sin(t * Math.PI * 2.5 + pierIdx * Math.PI) * 0.075;
      const sy = 0.255 + Math.cos(t * Math.PI * 1.5) * 0.018;
      const sz = 0.22 + t * 0.84;
      return { at: [sx, sy, sz] as Vec3, r: 0.036 + (1 - Math.abs(t - 0.5)) * 0.016 };
    });
    out.push(
      ...tube(serpentPts, 7, imperialJadeMat, true),
      // Gold spine ridge medallions along serpent coils
      ...serpentPts
        .slice(1, 7)
        .filter((_, idx) => idx % 2 === 0)
        .flatMap(({ at }) =>
          smoothEllipsoid([at[0], at[1] + 0.03, at[2]], [0.022, 0.014, 0.024], goldMat, 6, 4),
        ),
      // Sculpted feathered serpent head peering inward near arch springline
      ...smoothEllipsoid(
        [px + innerSign * 0.06, 0.275, 1.08],
        [0.072, 0.056, 0.062],
        imperialJadeMat,
        8,
        5,
      ),
      ...smoothEllipsoid(
        [px + innerSign * 0.08, 0.315, 1.1],
        [0.022, 0.016, 0.022],
        amberEyeMat,
        6,
        4,
      ),
      // Feathered gold crest & scarlet forked tongue
      ...beam(
        [px + innerSign * 0.02, 0.27, 1.12],
        [px - innerSign * 0.04, 0.27, 1.19],
        0.028,
        goldMat,
      ),
      ...beam(
        [px + innerSign * 0.1, 0.28, 1.05],
        [px + innerSign * 0.16, 0.295, 1.01],
        0.014,
        scarletMat,
      ),
    );
  }

  // Carved trapezoidal stone voussoir arch spanning cleanly over the passage (y passThrough clear!)
  out.push(...arch(0.5, 0, 1.04, 0.67, 0.175, 0.42, templeStoneMat, mossTempleStoneMat));

  // Overhanging carved imperial-jade & hammered gold serpent-sun keystone medallion
  out.push(
    ...box([0.3, 0.18, 1.72], [0.7, 0.27, 1.96], imperialJadeMat),
    ...box([0.34, 0.23, 1.76], [0.66, 0.29, 1.92], goldMat),
    ...smoothEllipsoid([0.5, 0.29, 1.84], [0.095, 0.032, 0.092], goldMat, 10, 5),
    ...smoothEllipsoid([0.5, 0.315, 1.84], [0.048, 0.02, 0.048], darkJadeMat, 8, 4),
    // Stepped mossy temple crest blocks crowning the arch top
    ...box([0.14, -0.18, 1.84], [0.86, 0.18, 1.95], mossTempleStoneMat),
  );

  // Lush draping jungle vines & botanical leafCluster ferns hanging asymmetrically from the arch
  const archClusters: readonly [Vec3, Vec3, number][] = [
    [[-0.22, 0.18, 1.54], [0.16, 0.15, 0.14], 802],
    [[0.12, -0.14, 1.84], [0.18, 0.16, 0.14], 803],
    [[0.78, 0.16, 1.88], [0.19, 0.16, 0.14], 804],
    [[1.18, 0.19, 1.58], [0.17, 0.15, 0.14], 805],
    [[1.31, -0.18, 1.18], [0.14, 0.14, 0.12], 806],
    [[-0.31, -0.21, 1.15], [0.14, 0.13, 0.12], 807],
  ];
  archClusters.forEach(([c, r, s], i) => {
    out.push(...leafCluster(c, r, i % 2 === 0 ? fol.bright : fol.mid, fol.deep, s, 7));
  });

  // Trailing hanging vine tendrils & arching crest fronds
  out.push(
    ...tube(
      [
        { at: [0.86, 0.22, 1.82], r: 0.018 },
        { at: [0.96, 0.24, 1.52], r: 0.015 },
        { at: [1.02, 0.24, 1.24], r: 0.012 },
      ],
      5,
      banyanBarkMat,
    ),
    ...tube(
      [
        { at: [0.06, 0.22, 1.76], r: 0.016 },
        { at: [-0.04, 0.24, 1.48], r: 0.013 },
      ],
      5,
      banyanBarkMat,
    ),
    ...sculptedFrond([0.82, 0.14, 1.9], 0.45, 0.34, 0.15, 0.16, 0.082, fol.bright, fol.deep, 4),
    ...sculptedFrond([0.78, 0.14, 1.9], 1.4, 0.3, 0.13, 0.15, 0.075, fol.mid, fol.deep, 4),
    ...sculptedFrond([0.1, -0.12, 1.86], 2.4, 0.32, 0.14, 0.16, 0.078, fol.bright, fol.deep, 4),
    ...sculptedFrond([-0.22, 0.16, 1.56], 2.0, 0.28, 0.11, 0.15, 0.07, fol.mid, fol.deep, 4),
    ...sculptedFrond([1.2, 0.18, 1.6], 0.85, 0.3, 0.12, 0.15, 0.074, fol.bright, fol.deep, 4),
  );

  return clampXY(out, 2, 1);
}

// ---------------------------------------------------------------------------
// 10. Jade Jaguar (`fern-observatory-jaguar`, 1x1, height 3)
// ---------------------------------------------------------------------------
function jaguar(): Mesh {
  const fol = makeJungleFoliage(0.0, 0.85, 811, 0.54);
  const out: Mesh = [
    // Carved mossy Mesoamerican stepped temple plinth with jade-and-gold front inlay
    ...templePlinth(0, 0, 0.46, 0.37, 0.22),
    ...box([0.39, -0.22, 0.07], [0.445, 0.22, 0.16], imperialJadeMat),
    ...box([0.41, -0.14, 0.095], [0.455, 0.14, 0.135], goldMat),
    ...leafCluster([-0.34, -0.25, 0.22], [0.11, 0.1, 0.08], fol.mid, fol.deep, 812, 7),
    ...leafCluster([0.33, 0.24, 0.21], [0.095, 0.09, 0.075], fol.bright, fol.deep, 813, 7),

    // Muscular crouching carved-jade feline torso: deep chest, taut waist, coiled hindquarters
    ...rotateY(
      smoothEllipsoid([0.07, 0, 0.51], [0.22, 0.155, 0.15], jaguarJadeMat, 14, 8),
      -0.14,
      0.07,
      0.51,
    ),
    ...smoothEllipsoid([-0.08, 0, 0.47], [0.17, 0.128, 0.125], jaguarJadeMat, 12, 7),
    ...rotateY(
      smoothEllipsoid([-0.22, 0, 0.45], [0.185, 0.152, 0.16], jaguarJadeMat, 14, 8),
      0.22,
      -0.22,
      0.45,
    ),

    // Powerful arched feline neck & sculpted angular feline skull
    ...tube(
      [
        { at: [0.14, 0, 0.56], r: 0.112 },
        { at: [0.22, 0, 0.65], r: 0.096 },
        { at: [0.28, 0, 0.72], r: 0.092 },
      ],
      10,
      jaguarJadeMat,
    ),
    ...smoothEllipsoid([0.295, 0, 0.745], [0.132, 0.118, 0.108], jaguarJadeMat, 14, 8),
    // Defined projecting feline muzzle/snout, lower jaw & carved dark-jade nose pad
    ...smoothEllipsoid([0.405, 0, 0.715], [0.078, 0.068, 0.056], jaguarJadeMat, 10, 6),
    ...smoothEllipsoid([0.39, 0, 0.662], [0.064, 0.052, 0.032], darkJadeMat, 8, 5),
    ...smoothEllipsoid([0.468, 0, 0.735], [0.024, 0.032, 0.022], darkRecessMat, 7, 4),
    // Subtle carved gold ceremonial collar around the jaguar's neck
    ...rotateY(cylinder(0.18, 0, 0.56, 0.61, 0.12, 0.112, 12, goldMat), 0.62, 0.18, 0.585),
  ];

  // Symmetric feline anatomy: cheek ruffs, pointed triangular ears, glowing gold eyes, crouched forelegs & tucked haunches
  for (const s of [-1, 1]) {
    out.push(
      // Cheek ruffs & brow ridges
      ...smoothEllipsoid([0.275, s * 0.095, 0.71], [0.068, 0.048, 0.052], jaguarJadeMat, 8, 5),
      // Pointed triangular feline ears (NOT round teddy-bear spheres!)
      ...polygon(
        [
          [0.23, s * 0.075, 0.82],
          [0.3, s * 0.095, 0.82],
          [0.255, s * 0.115, 0.92],
        ],
        jaguarJadeMat,
      ),
      ...polygon(
        [
          [0.23, s * 0.075, 0.82],
          [0.255, s * 0.115, 0.92],
          [0.245, s * 0.05, 0.835],
        ],
        darkJadeMat,
      ),
      ...polygon(
        [
          [0.3, s * 0.095, 0.82],
          [0.245, s * 0.05, 0.835],
          [0.255, s * 0.115, 0.92],
        ],
        imperialJadeMat,
      ),
      // Gleaming inlaid glowing gold feline eyes with dark vertical slit pupils
      ...smoothEllipsoid([0.365, s * 0.072, 0.772], [0.03, 0.024, 0.028], amberEyeMat, 8, 5),
      ...smoothEllipsoid([0.386, s * 0.078, 0.772], [0.012, 0.01, 0.02], darkRecessMat, 6, 4),

      // Crouched muscular forelegs extending forward onto carved paws gripping plinth
      ...tube(
        [
          { at: [0.14, s * 0.12, 0.48], r: 0.066 },
          { at: [0.22, s * 0.125, 0.34], r: 0.052 },
          { at: [0.32, s * 0.115, 0.255], r: 0.048 },
        ],
        8,
        jaguarJadeMat,
        true,
      ),
      ...smoothEllipsoid([0.365, s * 0.112, 0.25], [0.068, 0.052, 0.038], imperialJadeMat, 8, 5),

      // Coiled muscular rear haunches & tucked hind paws
      ...smoothEllipsoid([-0.24, s * 0.135, 0.41], [0.115, 0.068, 0.11], jaguarJadeMat, 10, 6),
      ...tube(
        [
          { at: [-0.26, s * 0.14, 0.34], r: 0.054 },
          { at: [-0.18, s * 0.138, 0.26], r: 0.046 },
        ],
        7,
        jaguarJadeMat,
        true,
      ),
      ...smoothEllipsoid([-0.12, s * 0.135, 0.245], [0.064, 0.048, 0.035], imperialJadeMat, 8, 4),
    );
  }

  // Graceful S-curled muscular jaguar tail sweeping back and curling upward around the flank
  out.push(
    ...tube(
      [
        { at: [-0.34, 0, 0.46], r: 0.046 },
        { at: [-0.43, 0.07, 0.42], r: 0.041 },
        { at: [-0.45, 0.19, 0.48], r: 0.037 },
        { at: [-0.39, 0.28, 0.59], r: 0.033 },
        { at: [-0.29, 0.29, 0.69], r: 0.029 },
        { at: [-0.21, 0.24, 0.75], r: 0.024 },
      ],
      8,
      jaguarJadeMat,
      true,
    ),
  );

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 11. High Canopy Palms (`fern-observatory-palms`, 1x1, height 5)
// ---------------------------------------------------------------------------
function palms(): Mesh {
  const groundFol = makeJungleFoliage(0.0, 1.35, 821, 0.58);
  const crownFol = makeJungleFoliage(2.0, 4.8, 825, 0.68, 0.04);

  const out: Mesh = [
    // Lush mossy earth-and-rock mound
    ...cylinder(0, 0, 0, 0.065, 0.42, 0.34, 12, earthMoundMat, { capBottom: true }),
    ...smoothEllipsoid([0.02, -0.02, 0.08], [0.34, 0.32, 0.09], earthMoundMat, 10, 5),
    ...smoothEllipsoid([-0.24, 0.18, 0.1], [0.12, 0.1, 0.075], volcanicMossMat, 8, 5),
    ...smoothEllipsoid([0.24, -0.16, 0.09], [0.1, 0.09, 0.065], volcanicMossMat, 8, 5),

    // Lush fern undergrowth puffs & arching ground ferns
    ...leafCluster([-0.14, 0.21, 0.17], [0.16, 0.14, 0.11], groundFol.mid, groundFol.deep, 822, 7),
    ...leafCluster([0.18, 0.17, 0.16], [0.15, 0.14, 0.1], groundFol.bright, groundFol.deep, 823, 7),
    ...leafCluster([-0.19, -0.18, 0.15], [0.15, 0.13, 0.1], groundFol.mid, groundFol.deep, 824, 7),
    ...leafCluster(
      [0.11, -0.22, 0.15],
      [0.14, 0.13, 0.095],
      groundFol.bright,
      groundFol.deep,
      829,
      7,
    ),
    ...sculptedFrond(
      [-0.12, 0.18, 0.17],
      2.1,
      0.3,
      0.14,
      0.13,
      0.075,
      groundFol.bright,
      groundFol.deep,
      4,
    ),
    ...sculptedFrond(
      [0.15, 0.15, 0.16],
      0.65,
      0.28,
      0.13,
      0.12,
      0.072,
      groundFol.mid,
      groundFol.deep,
      4,
    ),
    ...sculptedFrond(
      [-0.16, -0.16, 0.15],
      -2.35,
      0.29,
      0.13,
      0.12,
      0.072,
      groundFol.bright,
      groundFol.deep,
      4,
    ),
    ...sculptedFrond(
      [0.1, -0.2, 0.15],
      -1.15,
      0.26,
      0.12,
      0.11,
      0.068,
      groundFol.mid,
      groundFol.deep,
      4,
    ),
  ];

  // Helper for a gracefully curved, tapering ringed tropical palm with coconuts & multi-layered crown
  const buildPalm = (
    base: readonly [number, number],
    lean: readonly [number, number],
    height: number,
    baseR: number,
    frondRadius: number,
    frondCount: number,
    seed: number,
  ): void => {
    const stations = Array.from({ length: 8 }, (_, i) => {
      const t = i / 7;
      // S-graceful tropical lean with slight upward crown recovery
      const curve = Math.pow(t, 1.45) - 0.16 * Math.sin(t * Math.PI);
      return {
        at: [base[0] + lean[0] * curve, base[1] + lean[1] * curve, 0.04 + height * t] as Vec3,
        r: baseR * (1.15 * Math.pow(1 - t, 0.55) + 0.36 * t),
      };
    });
    const top = stations[stations.length - 1]!.at;
    out.push(...tube(stations, 9, palmBarkMat));

    // Crownshaft collar & clustered brown coconuts tucked snugly under the fronds
    out.push(
      ...cylinder(
        top[0],
        top[1],
        top[2] - 0.04,
        top[2] + 0.05,
        baseR * 0.58,
        baseR * 0.72,
        8,
        groundFol.deep,
      ),
    );
    for (let c = 0; c < 4; c++) {
      const ca = (c * Math.PI) / 2 + seed * 0.7;
      out.push(
        ...smoothEllipsoid(
          [top[0] + Math.cos(ca) * 0.055, top[1] + Math.sin(ca) * 0.055, top[2] - 0.025],
          [0.036, 0.036, 0.044],
          cedarMat,
          6,
          4,
        ),
      );
    }

    // Lush botanical crown core cluster for rich natural canopy depth
    out.push(
      ...leafCluster(
        [top[0], top[1], top[2] + 0.08],
        [frondRadius * 0.42, frondRadius * 0.42, 0.14],
        crownFol.mid,
        crownFol.deep,
        seed,
        8,
      ),
    );

    // Multi-layered sweeping arching tropical palm fronds (upper sunlit crown + lower drooping skirt)
    for (let i = 0; i < frondCount; i++) {
      const a = (i / frondCount) * Math.PI * 2 + seed * 0.43;
      const upper = i % 2 === 0;
      const len = frondRadius * (upper ? 0.94 : 1.06);
      const archH = upper ? 0.24 : 0.14;
      const droop = upper ? 0.22 : 0.32;
      const width = frondRadius * (upper ? 0.23 : 0.25);
      out.push(
        ...sculptedFrond(
          [top[0], top[1], top[2] + (upper ? 0.06 : 0.02)],
          a,
          len,
          archH,
          droop,
          width,
          upper ? crownFol.bright : crownFol.mid,
          crownFol.deep,
          4,
        ),
      );
    }
  };

  // Three gracefully curving palms at varied heights & sweeps
  buildPalm([-0.13, -0.06], [0.17, 0.09], 1.72, 0.056, 0.44, 9, 826);
  buildPalm([0.14, 0.08], [-0.15, 0.11], 1.36, 0.048, 0.37, 8, 827);
  buildPalm([0.08, -0.14], [0.16, -0.1], 1.02, 0.042, 0.33, 7, 828);

  return clampXY(out, 1, 1);
}

// ---------------------------------------------------------------------------
// 12. Fernspring Fountain (`fern-observatory-fountain`, 1x1, height 2, 8 frames)
// ---------------------------------------------------------------------------
export function jungleFountain(phase: number): Mesh {
  const step = ((phase % 8) + 8) % 8;
  const phaseFrac = step / 8;
  const fol = makeJungleFoliage(0.05, 0.98, 831, 0.56);
  const poolMat = makePoolWater(step);

  const out: Mesh = [
    // Sculpted circular mossy temple-stone basin (18-seg) with beveled wall & overhanging rim
    ...turn(
      0,
      0,
      [
        [0, 0.445, mossTempleStoneMat],
        [0.05, 0.42, mossTempleStoneMat],
        [0.145, 0.395, templeStoneMat],
        [0.185, 0.435, templeStoneMat],
        [0.215, 0.425, mossTempleStoneMat],
        [0.205, 0.365, mossTempleStoneMat],
      ],
      18,
    ),
    // Recessed pool basin water surface
    ...cylinder(0, 0, 0.155, 0.18, 0.365, 0.365, 18, poolMat),
  ];

  // 2 animated expanding concentric water ripple rings on the emerald pool
  for (let rIdx = 0; rIdx < 2; rIdx++) {
    const rt = (phaseFrac + rIdx * 0.5) % 1;
    const rad = 0.11 + rt * 0.23;
    const rMat = rt < 0.5 ? waterFoamMat : waterStreamMat;
    out.push(
      ...turn(
        0,
        0,
        [
          [0.18, rad - 0.012, rMat],
          [0.192, rad, rMat],
          [0.18, rad + 0.012, rMat],
        ],
        16,
      ),
    );
  }

  // Sculpted carved-jade lotus central spout with flared lotus petals & hammered gold lip
  out.push(
    ...turn(
      0,
      0,
      [
        [0.15, 0.135, mossTempleStoneMat],
        [0.21, 0.115, darkJadeMat],
        [0.28, 0.095, imperialJadeMat],
        [0.34, 0.115, imperialJadeMat],
        [0.37, 0.088, goldMat],
        [0.385, 0.072, goldMat],
      ],
      14,
    ),
  );
  // 6 carved jade lotus petals ringing the central pedestal
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + 0.25;
    out.push(
      ...rotateZ(
        smoothEllipsoid([0.115, 0, 0.24], [0.048, 0.036, 0.07], imperialJadeMat, 6, 4),
        a,
        0,
        0,
      ),
    );
  }

  // Asymmetric mossy river boulders, lush botanical ferns & scarlet hibiscus nestled around basin rim
  const boulders: readonly [Vec3, Vec3][] = [
    [
      [-0.36, 0.23, 0.16],
      [0.095, 0.08, 0.068],
    ],
    [
      [-0.25, 0.35, 0.18],
      [0.075, 0.068, 0.056],
    ],
    [
      [0.34, -0.25, 0.17],
      [0.088, 0.078, 0.062],
    ],
    [
      [0.22, -0.37, 0.15],
      [0.07, 0.065, 0.052],
    ],
    [
      [-0.32, -0.28, 0.14],
      [0.072, 0.068, 0.052],
    ],
  ];
  for (const [c, r] of boulders) {
    out.push(...smoothEllipsoid(c, r, volcanicMossMat, 7, 4));
  }
  out.push(
    ...leafCluster([-0.33, 0.29, 0.24], [0.13, 0.12, 0.09], fol.bright, fol.deep, 832, 7),
    ...leafCluster([0.32, -0.3, 0.23], [0.12, 0.11, 0.085], fol.mid, fol.deep, 833, 7),
    ...leafCluster([-0.34, -0.24, 0.2], [0.1, 0.1, 0.075], fol.bright, fol.deep, 834, 7),
    ...sculptedFrond([-0.31, 0.27, 0.25], 2.25, 0.24, 0.11, 0.11, 0.062, fol.bright, fol.deep, 3),
    ...sculptedFrond([-0.3, 0.28, 0.25], 1.35, 0.22, 0.1, 0.1, 0.058, fol.mid, fol.deep, 3),
    ...sculptedFrond([0.3, -0.28, 0.24], -0.8, 0.23, 0.1, 0.11, 0.06, fol.bright, fol.deep, 3),
    ...sculptedFrond([0.3, -0.28, 0.24], -1.75, 0.21, 0.09, 0.1, 0.056, fol.mid, fol.deep, 3),
    ...hibiscus(-0.24, 0.34, 0.27, 0.064, scarletMat, goldMat),
  );

  // Constant peak crown mist bead at z = 0.72 so `fitHeight` keeps basin height rock-solid across all 8 frames!
  const crownJitX = Math.cos(phaseFrac * Math.PI * 2) * 0.022;
  const crownJitY = Math.sin(phaseFrac * Math.PI * 2) * 0.022;
  out.push(
    ...smoothEllipsoid([crownJitX, crownJitY, 0.69], [0.044, 0.044, 0.03], waterFoamMat, 6, 4),
  );

  // Animated rising central frothy water plume (5 beads climbing from spout to crown)
  for (let b = 0; b < 5; b++) {
    const t = (b + phaseFrac) / 5;
    const z = 0.37 + t * 0.31;
    const r = 0.046 * (1 - t * 0.35);
    const sway = Math.sin(t * Math.PI * 2 + phaseFrac * Math.PI * 2) * 0.015;
    out.push(
      ...smoothEllipsoid(
        [sway, -sway * 0.7, z],
        [r, r, 0.048],
        b % 2 === 0 ? waterFoamMat : waterStreamMat,
        6,
        4,
      ),
    );
  }

  // 4 graceful leaping parabolic crystal-blue & frothy-foam water streams + animated splash puffs
  for (let jet = 0; jet < 4; jet++) {
    const theta = (jet * Math.PI) / 2 + Math.PI / 4;
    const ca = Math.cos(theta);
    const sa = Math.sin(theta);
    const jetOffset = ((step + jet * 2) % 8) / 8;

    for (let bead = 0; bead < 7; bead++) {
      const t = (bead + jetOffset) / 7;
      const rad = 0.055 + t * 0.265;
      const z = 0.37 + 1.18 * t * (1 - t) - 0.18 * t;
      const r = 0.026 + Math.sin(t * Math.PI) * 0.012;
      const mat =
        bead === 0 || bead === 6 || (bead + step) % 3 === 0 ? waterFoamMat : waterStreamMat;
      out.push(...smoothEllipsoid([ca * rad, sa * rad, z], [r, r, r * 1.15], mat, 5, 4));
    }

    // Pulsing frothy splash puff where each arc strikes the pool
    const pulse = 0.75 + 0.35 * Math.sin(jetOffset * Math.PI * 2);
    out.push(
      ...smoothEllipsoid(
        [ca * 0.31, sa * 0.31, 0.195],
        [0.048 * pulse, 0.048 * pulse, 0.028 * pulse],
        waterFoamMat,
        6,
        4,
      ),
    );
  }

  return clampXY(out, 1, 1);
}

export const JUNGLE_MODELS: Readonly<Record<string, () => Mesh>> = {
  'fern-observatory-small': urn,
  'fern-observatory-large': bridge,
  'fern-observatory-wall': vineWall,
  'fern-observatory-roof': thatch,
  'fern-observatory-temple': temple,
  'fern-observatory-idol': idol,
  'fern-observatory-head': stoneHead,
  'fern-observatory-torch': torch,
  'fern-observatory-arch': templeArch,
  'fern-observatory-jaguar': jaguar,
  'fern-observatory-palms': palms,
};
