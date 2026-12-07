const PATCH_WIDTH = 12;
const PATCH_HEIGHT = 20;
const MIN_ALPHA = 250;

export interface RgbaImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/** How earth-like a pixel is: brown and red channels lead green, green leads blue. */
function earthiness(data: Uint8Array, offset: number): number {
  return data[offset]! - data[offset + 1]! + (data[offset + 1]! - data[offset + 2]!) * 0.5;
}

/**
 * Cuts the most earth-coloured fully opaque rectangle out of a cube-shaped terrain sprite so a
 * vertical cliff wall can be textured without the cube's transparent silhouette or grass top.
 */
export function earthWallPatch(source: RgbaImage): RgbaImage {
  let best = { x: -1, y: -1, score: -Infinity };
  for (let y = 0; y + PATCH_HEIGHT <= source.height; y++) {
    for (let x = 0; x + PATCH_WIDTH <= source.width; x++) {
      let score = 0;
      let opaque = true;
      for (let py = 0; py < PATCH_HEIGHT && opaque; py += 2)
        for (let px = 0; px < PATCH_WIDTH; px += 2) {
          const offset = ((y + py) * source.width + x + px) * 4;
          if (source.data[offset + 3]! < MIN_ALPHA) {
            opaque = false;
            break;
          }
          score += earthiness(source.data, offset);
        }
      if (opaque && score > best.score) best = { x, y, score };
    }
  }
  if (best.x < 0) throw new Error('Terrain sprite has no opaque earth region for a cliff wall');
  const data = new Uint8Array(PATCH_WIDTH * PATCH_HEIGHT * 4);
  for (let py = 0; py < PATCH_HEIGHT; py++)
    for (let px = 0; px < PATCH_WIDTH; px++) {
      const from = ((best.y + py) * source.width + best.x + px) * 4;
      data.set(source.data.subarray(from, from + 4), (py * PATCH_WIDTH + px) * 4);
    }
  return { data, width: PATCH_WIDTH, height: PATCH_HEIGHT };
}

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Richly layered geological cliff strata with tactile ledges, dark crevice shadows, directional
 * sunlit/cool-shadow lighting, crisp vertical seam framing, and scalloped turf/snow overhang lips.
 */
export function stratifyCliff(
  source: RgbaImage,
  color: string,
  material: string,
  direction: number,
): RgbaImage {
  const width = 96;
  const height = 96;
  const scale = width / 48;
  const data = new Uint8Array(width * height * 4);

  const hasTurfLip =
    material === 'grass' ||
    material === 'meadow' ||
    material === 'savanna-grass' ||
    material === 'rainforest-floor';
  const hasSnowLip = material === 'tundra-snow' || material === 'frost';
  const isSandstone = material === 'sand' || material === 'desert-sand' || material === 'rose-sand';
  const isRock =
    material === 'rock' || material === 'basalt' || material === 'grid' || material === 'checker';

  const topRgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  // Upper-left sun lights left-facing (odd) cliff faces and shades right-facing (even) faces.
  const shadedSide = (direction & 1) === 0;
  // Hue-shifted directional face lighting: warm sunlit side vs deep cool sky-shaded side.
  const dirShift: readonly [number, number, number] = shadedSide ? [-30, -22, -13] : [13, 9, 2];

  // Rich geological palette per family
  const strataBands: ReadonlyArray<readonly [number, number, number]> = hasSnowLip
    ? [
        [140, 188, 208],
        [114, 168, 194],
        [156, 202, 220],
        [98, 150, 178],
      ]
    : isRock
      ? [
          [topRgb[0]! * 0.96, topRgb[1]! * 0.97, topRgb[2]! * 1.02],
          [topRgb[0]! * 0.8, topRgb[1]! * 0.82, topRgb[2]! * 0.89],
          [topRgb[0]! * 1.04, topRgb[1]! * 1.04, topRgb[2]! * 1.07],
          [topRgb[0]! * 0.72, topRgb[1]! * 0.75, topRgb[2]! * 0.83],
        ]
      : isSandstone
        ? material === 'rose-sand'
          ? [
              [176, 92, 60],
              [154, 74, 48],
              [192, 110, 72],
              [132, 60, 40],
            ]
          : [
              [184, 136, 80],
              [162, 114, 64],
              [198, 152, 94],
              [142, 96, 52],
            ]
        : [
            // Grounded warm terracotta / ochre / umber-sienna earth strata matching OpenRCT2 Ref #2
            [156, 102, 62],
            [130, 80, 48],
            [170, 118, 74],
            [110, 66, 40],
          ];

  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

  for (let x = 0; x < width; x++) {
    const lx = x / scale;
    // Crisp, restrained 2-3px natural sod/snow rim smoothly meeting earth strata (zero dripping frosting)
    const lipPx =
      (hasTurfLip || hasSnowLip
        ? 1.9 +
          0.26 * Math.sin(lx * 0.45 + direction * 1.3) +
          0.14 * Math.cos(lx * 1.15 - direction * 0.7)
        : 0) * scale;
    const rootBlendPx = hasTurfLip ? 0.85 * scale : 0;
    // Restrained 1px corner edge framing so sheer-cliff corners read crisply without heavy vertical bars
    const seamDark = x < 1 || x >= width - 1 ? -8 : x === 1 || x === width - 2 ? -3 : 0;

    for (let y = 0; y < height; y++) {
      const ly = y / scale;
      const offset = (y * width + x) * 4;

      // Undulating geological layer coordinate
      const undulation =
        Math.sin(lx * 0.19 + ly * 0.06 + direction * 0.9) * 1.25 +
        Math.sin(lx * 0.08 - direction * 0.5) * 1.6;
      const layer = ly + undulation;
      const bandPeriod = isRock ? 9 : 10;
      const bandIndex = Math.floor((layer + 24) / bandPeriod);
      const bandLocal = ((layer + 24) % bandPeriod) / bandPeriod;
      const bandColor =
        strataBands[((bandIndex % strataBands.length) + strataBands.length) % strataBands.length]!;

      // Crisp geological ledge: subtle undercut crevice at top of band, warm lit lip right below
      let ledgeShade: number;
      if (bandLocal < 0.12) ledgeShade = -22;
      else if (bandLocal < 0.24) ledgeShade = 12;
      else if (bandLocal < 0.55) ledgeShade = 3;
      else if (bandLocal > 0.88) ledgeShade = -10;
      else ledgeShade = -3;

      // Vertical rock/earth joints & stepped chiseled fractures staggered per stratum
      const colWidth = isRock ? 9 : 13;
      const colPos = (lx + bandIndex * 5.7 + direction * 3.1) % colWidth;
      const isCrack = colPos < 0.8 && bandLocal > 0.14 && bandLocal < 0.92;
      const crackBevel = !isCrack && colPos >= 0.8 && colPos < 1.5 ? 6 : 0;
      const fractureShade = isCrack ? -18 : crackBevel;

      // Crisp tactile 1px pixel-art micro-grain & embedded sediment pebbles
      const pebbleNoise = hash(Math.floor(lx * 0.9), Math.floor(ly * 1.1), 17 + direction);
      const grain = (hash(x, y, 41) - 0.5) * 24;
      const pebble = pebbleNoise > 0.9 ? 14 : pebbleNoise < 0.08 ? -15 : 0;
      // Gentle depth-from-top grounding gradient
      const depthGrad = -ly * 0.24;

      const from =
        (Math.floor((y * source.height) / height) * source.width +
          Math.floor((x * source.width) / width)) *
        4;

      if (hasTurfLip && y < lipPx) {
        // Restrained natural sod edge smoothly darkening toward the root line
        const t = y / Math.max(1, lipPx);
        const blade = (hash(x, y, 73) - 0.5) * 9;
        const sodShade = t < 0.35 ? 6 : t > 0.72 ? -14 : -2;
        const lipDir = shadedSide ? 0.84 : 1.0;
        data[offset] = clamp(topRgb[0]! * lipDir + blade * 0.8 + sodShade * 0.85 + seamDark * 0.6);
        data[offset + 1] = clamp(
          topRgb[1]! * lipDir + blade * 0.95 + sodShade * 0.95 + seamDark * 0.6,
        );
        data[offset + 2] = clamp(
          topRgb[2]! * (shadedSide ? 0.9 : 0.96) + blade * 0.5 + sodShade * 0.5 + seamDark * 0.4,
        );
      } else if (hasSnowLip && y < lipPx) {
        // Clean restrained snow cornice edge
        const t = y / Math.max(1, lipPx);
        const shade = (t < 0.45 ? 8 : -10) + (hash(x, y, 67) - 0.5) * 6;
        data[offset] = clamp(topRgb[0]! + shade + dirShift[0] * 0.45 + seamDark * 0.5);
        data[offset + 1] = clamp(topRgb[1]! + shade + dirShift[1] * 0.4 + seamDark * 0.5);
        data[offset + 2] = clamp(topRgb[2]! + shade * 0.6 + dirShift[2] * 0.2 + seamDark * 0.3);
      } else {
        // Subtle organic dark topsoil/root transition & soft contact shadow directly under sod rim
        const underLipDist = y - lipPx;
        const rootFrac =
          rootBlendPx > 0 && underLipDist >= 0 && underLipDist < rootBlendPx
            ? 1 - underLipDist / rootBlendPx
            : 0;
        const underLipShadow =
          (hasTurfLip || hasSnowLip) && underLipDist >= 0 && underLipDist < 1.8 * scale
            ? -14 * (1 - underLipDist / (1.8 * scale))
            : 0;
        const totalShade =
          ledgeShade + fractureShade + grain + pebble + depthGrad + underLipShadow + seamDark;
        for (let c = 0; c < 3; c++) {
          // Blend subtle organic variation from source patch with our rich geological strata palette
          let wallBase = bandColor[c]! * 0.84 + source.data[from + c]! * 0.16;
          // Crisp warm sienna-umber root line directly beneath the 2-3px sod edge
          if (rootFrac > 0) {
            const topsoil = c === 0 ? 124 : c === 1 ? 80 : 46;
            wallBase = wallBase * (1 - rootFrac * 0.48) + topsoil * (rootFrac * 0.48);
          }
          // Cool crevices slightly so deep shadows never look muddy
          const coolCrevice = totalShade < -16 && c === 2 ? 6 : 0;
          data[offset + c] = clamp(wallBase + totalShade + dirShift[c]! + coolCrevice);
        }
      }
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}
