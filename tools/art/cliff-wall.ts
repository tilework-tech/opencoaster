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

/** Low sediment ledges and fractures across the vertical face, plus a turf lip on grassy tops. */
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
  const turf = material === 'grass' || material === 'meadow' || material === 'savanna-grass';
  const rock =
    material === 'rock' ||
    material === 'basalt' ||
    material === 'frost' ||
    material === 'tundra-snow' ||
    material === 'grid' ||
    material === 'checker';
  const top = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let x = 0; x < width; x++) {
    const lx = x / scale;
    const lip = (4 + Math.round(1.1 * Math.sin(lx * 0.28) + Math.sin(lx * 0.63))) * scale;
    for (let y = 0; y < height; y++) {
      const ly = y / scale;
      const layer = ly + Math.sin(lx * 0.21 + ly * 0.08) * 1.4 + Math.sin(lx * 0.07) * 2;
      const ledge = Math.floor(layer + 12) % 11;
      const stratum = ledge === 0 ? -23 : ledge === 1 ? 11 : ledge < 5 ? 3 : -5;
      const fracture =
        (Math.floor(lx) + Math.floor(ly / 5) + Math.floor(layer / 11) * 5) % 17 === 0;
      const shade = stratum - (fracture ? 11 : 0) - ly * 0.29 - (direction & 1 ? 10 : 0);
      const from =
        (Math.floor((y * source.height) / height) * source.width +
          Math.floor((x * source.width) / width)) *
        4;
      const offset = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const mineral = rock ? top[channel]! : [130, 104, 75][channel]!;
        const wall = source.data[from + channel]! * 0.45 + mineral * 0.55;
        const rgb =
          turf && y < lip
            ? top[channel]! * (ly < 2 ? 1.04 : 0.81) + shade * 0.35
            : wall + shade - (turf && y < lip + 2 * scale ? 22 : 0);
        data[offset + channel] = Math.max(0, Math.min(255, Math.round(rgb)));
      }
      data[offset + 3] = 255;
    }
  }
  return { data, width, height };
}
