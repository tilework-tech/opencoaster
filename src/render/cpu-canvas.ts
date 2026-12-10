/**
 * The 2D context for a small baked canvas (a sprite or pattern tile) that the Canvas2D world
 * canvas draws or fills with. It is CPU-backed (`willReadFrequently`), like the world canvas.
 *
 * The world canvas is CPU-backed for its per-pixel depth composite. In Chrome, drawing an
 * ordinary, GPU-backed canvas into it, even once, leaves every later fill on it many times slower
 * (about 45x under SwiftShader), and a pattern made from one reads the tile back from the GPU on
 * every fill. Baking on the CPU from the start also avoids creating GPU canvases at all.
 */
export function cpuContext2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return canvas.getContext('2d', { willReadFrequently: true });
}
