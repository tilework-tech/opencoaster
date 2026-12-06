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
  // Hue-shifted directional face lighting: warm sunlit side vs cool sky-shaded side.
  const dirShift: readonly [number, number, number] = shadedSide ? [-24, -17, -8] : [12, 9, 2];

  // Rich geological palette per family
  const strataBands: ReadonlyArray<readonly [number, number, number]> = hasSnowLip
    ? [
        [152, 206, 228],
        [124, 186, 214],
        [170, 220, 238],
        [106, 166, 198],
      ]
    : isRock
      ? [
          [topRgb[0]! * 0.96, topRgb[1]! * 0.97, topRgb[2]! * 1.02],
          [topRgb[0]! * 0.82, topRgb[1]! * 0.84, topRgb[2]! * 0.91],
          [topRgb[0]! * 1.04, topRgb[1]! * 1.04, topRgb[2]! * 1.07],
          [topRgb[0]! * 0.74, topRgb[1]! * 0.77, topRgb[2]! * 0.85],
        ]
      : isSandstone
        ? material === 'rose-sand'
          ? [
              [198, 102, 66],
              [174, 82, 52],
              [216, 124, 80],
              [148, 66, 44],
            ]
          : [
              [206, 152, 88],
              [184, 128, 70],
              [220, 172, 106],
              [162, 108, 58],
            ]
        : [
            // Warm terracotta / golden-ochre / rich sienna earth strata
            [184, 118, 68],
            [156, 94, 52],
            [198, 138, 82],
            [134, 78, 44],
          ];

  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

  for (let x = 0; x < width; x++) {
    const lx = x / scale;
    // Organic scalloped overhanging turf/snow lip depth
    const lipPx =
      (hasTurfLip || hasSnowLip
        ? 4.6 +
          1.45 * Math.sin(lx * 0.36 + direction * 1.3) +
          0.9 * Math.sin(lx * 0.82 - direction * 0.7) +
          0.45 * Math.cos(lx * 1.45)
        : 0) * scale;
    // Crisp subtle vertical corner seam framing on left & right boundaries
    const seamDark = x < 2 || x >= width - 2 ? -14 : x === 2 || x === width - 3 ? -5 : 0;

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

      // Crisp geological ledge: dark undercut crevice at top of band, bright sunlit lip right below
      let ledgeShade: number;
      if (bandLocal < 0.13) ledgeShade = -30;
      else if (bandLocal < 0.25) ledgeShade = 16;
      else if (bandLocal < 0.55) ledgeShade = 4;
      else if (bandLocal > 0.88) ledgeShade = -14;
      else ledgeShade = -4;

      // Vertical rock/earth joints & stepped chiseled fractures staggered per stratum
      const colWidth = isRock ? 9 : 13;
      const colPos = (lx + bandIndex * 5.7 + direction * 3.1) % colWidth;
      const isCrack = colPos < 0.85 && bandLocal > 0.14 && bandLocal < 0.92;
      const crackBevel = !isCrack && colPos >= 0.85 && colPos < 1.55 ? 8 : 0;
      const fractureShade = isCrack ? -22 : crackBevel;

      // Tactile micro-grain & embedded sediment pebbles
      const pebbleNoise = hash(Math.floor(lx * 0.9), Math.floor(ly * 1.1), 17 + direction);
      const grain = (hash(x, y, 41) - 0.5) * 14;
      const pebble = pebbleNoise > 0.92 ? 12 : pebbleNoise < 0.06 ? -14 : 0;
      // Gentle depth-from-top grounding gradient
      const depthGrad = -ly * 0.22;

      const from =
        (Math.floor((y * source.height) / height) * source.width +
          Math.floor((x * source.width) / width)) *
        4;

      if (hasTurfLip && y < lipPx) {
        // Vibrant overhanging turf lip: sunlit grass crest curling down into deeper emerald blades
        const t = y / Math.max(1, lipPx);
        const blade = Math.sin(lx * 2.1 + y * 0.12) * 8 + (hash(x, y, 73) - 0.5) * 12;
        const rimBoost = t < 0.28 ? 14 : t > 0.72 ? -18 : 0;
        const lipDir = shadedSide ? 0.86 : 1.04;
        data[offset] = clamp(topRgb[0]! * lipDir + blade * 0.8 + rimBoost * 0.85 + seamDark * 0.6);
        data[offset + 1] = clamp(
          topRgb[1]! * lipDir + blade * 1.05 + rimBoost * 1.0 + seamDark * 0.6,
        );
        data[offset + 2] = clamp(
          topRgb[2]! * (shadedSide ? 0.94 : 0.98) + blade * 0.45 + rimBoost * 0.4 + seamDark * 0.4,
        );
      } else if (hasSnowLip && y < lipPx) {
        // Crisp sunlit overhanging snow cornice with icy underside
        const t = y / Math.max(1, lipPx);
        const shade = (t < 0.45 ? 12 : -14) + (hash(x, y, 67) - 0.5) * 8;
        data[offset] = clamp(topRgb[0]! + shade + dirShift[0] * 0.5 + seamDark * 0.5);
        data[offset + 1] = clamp(topRgb[1]! + shade + dirShift[1] * 0.4 + seamDark * 0.5);
        data[offset + 2] = clamp(topRgb[2]! + shade * 0.6 + dirShift[2] * 0.2 + seamDark * 0.3);
      } else {
        // Cast shadow directly beneath overhanging turf/snow lip
        const underLipDist = y - lipPx;
        const underLipShadow =
          (hasTurfLip || hasSnowLip) && underLipDist >= 0 && underLipDist < 3.2 * scale
            ? -34 * (1 - underLipDist / (3.2 * scale))
            : 0;
        const totalShade =
          ledgeShade + fractureShade + grain + pebble + depthGrad + underLipShadow + seamDark;
        for (let c = 0; c < 3; c++) {
          // Blend subtle organic variation from source patch with our rich geological strata palette
          const wallBase = bandColor[c]! * 0.82 + source.data[from + c]! * 0.18;
          // Cool crevices slightly so deep shadows never look muddy
          const coolCrevice = totalShade < -18 && c === 2 ? 7 : 0;
          data[offset + c] = clamp(wallBase + totalShade + dirShift[c]! + coolCrevice);
        }
      }
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}
