/**
 * Scenery colour palette packed into `TileMap.pathStyle` for `SmallScenery` and `LargeScenery`
 * elements (low nibble = primary, high nibble = secondary; 0 = original sprite artwork).
 * Zero save schema bump: `TileMap.pathStyle` is already persisted per element in Save v59.
 */
export const SCENERY_COLOURS = [
  { name: 'Original', rgb: 0 },
  { name: 'Crimson', rgb: 0xe24751 },
  { name: 'Lagoon', rgb: 0x32bbcf },
  { name: 'Gold', rgb: 0xefbb49 },
  { name: 'Forest', rgb: 0x53ae76 },
  { name: 'Orchid', rgb: 0xb477de },
  { name: 'Cobalt', rgb: 0x647be3 },
  { name: 'Copper', rgb: 0xe2834d },
  { name: 'Ivory', rgb: 0xe9e1cf },
  { name: 'Terracotta', rgb: 0xc86446 },
  { name: 'Slate', rgb: 0x6a788a },
  { name: 'Rose', rgb: 0xd96b96 },
] as const;

export const MAX_SCENERY_COLOUR = SCENERY_COLOURS.length - 1;

export function validSceneryColour(index: unknown): index is number {
  return (
    typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index <= MAX_SCENERY_COLOUR
  );
}

export function clampSceneryColour(index: number | undefined): number {
  if (typeof index !== 'number' || !Number.isInteger(index)) return 0;
  return index >= 0 && index <= MAX_SCENERY_COLOUR ? index : 0;
}

export function packSceneryColours(primary = 0, secondary = 0): number {
  return (clampSceneryColour(primary) & 0x0f) | ((clampSceneryColour(secondary) & 0x0f) << 4);
}

export function unpackSceneryPrimary(packed: number): number {
  return clampSceneryColour(packed & 0x0f);
}

export function unpackScenerySecondary(packed: number): number {
  return clampSceneryColour((packed >>> 4) & 0x0f);
}

/**
 * Computes the effective 24-bit RGB tint for a scenery piece. Returns `0` when both channels are
 * Original (0) so sprites render untouched. When both primary and secondary are set, blends 70%
 * primary + 30% secondary so both swatches visibly contribute in WebGL2 and Canvas2D.
 */
export function sceneryColourRgb(primary: number, secondary = 0): number {
  const p = SCENERY_COLOURS[clampSceneryColour(primary)]?.rgb ?? 0;
  const s = SCENERY_COLOURS[clampSceneryColour(secondary)]?.rgb ?? 0;
  if (p === 0) return s;
  if (s === 0 || p === s) return p;
  const pr = (p >>> 16) & 255;
  const pg = (p >>> 8) & 255;
  const pb = p & 255;
  const sr = (s >>> 16) & 255;
  const sg = (s >>> 8) & 255;
  const sb = s & 255;
  const r = Math.round(pr * 0.7 + sr * 0.3);
  const g = Math.round(pg * 0.7 + sg * 0.3);
  const b = Math.round(pb * 0.7 + sb * 0.3);
  return (r << 16) | (g << 8) | b;
}

export function packedSceneryColourRgb(packed: number): number {
  if (!packed) return 0;
  return sceneryColourRgb(unpackSceneryPrimary(packed), unpackScenerySecondary(packed));
}
