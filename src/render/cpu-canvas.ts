/**
 * Returns a CPU-backed copy of a small baked canvas (a pattern tile or sprite), made once.
 *
 * The Canvas2D world canvas is CPU-backed (`willReadFrequently`) for its per-pixel depth
 * composite. In Chrome, drawing an ordinary, GPU-backed canvas into it, even once, leaves every
 * later fill on the world canvas many times slower (about 45x under SwiftShader), and a pattern
 * made from one reads the tile back from the GPU on every fill. Baked canvases that the world
 * canvas draws must therefore be CPU-backed. The copy goes through `getImageData`, so it holds the
 * texels the GPU-backed canvas held.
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
