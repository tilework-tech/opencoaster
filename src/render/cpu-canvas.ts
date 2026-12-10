/**
 * Returns a CPU-backed copy of a baked pattern tile, made once. The Canvas2D world canvas is
 * CPU-backed (`willReadFrequently`) for its per-pixel depth composite, and filling it with a
 * pattern made from an ordinary, GPU-backed canvas reads the tile back from the GPU on every fill
 * (about 20x slower per fill under SwiftShader). The copy goes through `getImageData`, so it
 * holds exactly the pixels those fills used to read back; baking straight into a CPU-backed
 * canvas would premultiply translucent texels differently.
 */
export function cpuBackedCopy<T extends HTMLCanvasElement | null>(source: T): T {
  if (!source || typeof document === 'undefined') return source;
  const read = source.getContext('2d');
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  const write = copy.getContext('2d', { willReadFrequently: true });
  if (!read || !write || typeof read.getImageData !== 'function') return source;
  write.putImageData(read.getImageData(0, 0, source.width, source.height), 0, 0);
  return copy as T;
}
