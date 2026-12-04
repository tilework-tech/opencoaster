import { OUTLINE, ramp } from './palette';
import { TRANSPARENT } from './raster';
import type { Sprite } from './raster';

export const ICON_SIZE = 24;
export const ink = OUTLINE;
export const colors = {
  brass: ramp('yellow'),
  bark: ramp('wood'),
  bronze: ramp('orange'),
  cobalt: ramp('blue'),
  cream: ramp('animal-ivory'),
  earth: ramp('dirt'),
  foliage: ramp('grass'),
  glass: ramp('foam'),
  green: ramp('green'),
  leather: ramp('animal-chestnut'),
  linen: ramp('white'),
  mauve: ramp('purple'),
  rose: ramp('pink'),
  scarlet: ramp('red'),
  skin: ramp('skin'),
  steel: ramp('steel'),
  stone: ramp('stone'),
  timber: ramp('timber'),
};

export type Point = readonly [x: number, y: number];

export class IconCanvas {
  private readonly sprite: Sprite = {
    width: ICON_SIZE,
    height: ICON_SIZE,
    anchor: { x: 12, y: 12 },
    pixels: new Uint8Array(ICON_SIZE ** 2).fill(TRANSPARENT),
  };

  pixel(x: number, y: number, color: number): void {
    if (x > 0 && x < ICON_SIZE - 1 && y > 0 && y < ICON_SIZE - 1)
      this.sprite.pixels[y * ICON_SIZE + x] = color;
  }

  rect(x: number, y: number, w: number, h: number, color: number): void {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) this.pixel(x + dx, y + dy, color);
  }

  plate(x: number, y: number, w: number, h: number, ramp: number[]): void {
    this.rect(x - 1, y - 1, w + 2, h + 2, ink);
    this.rect(x, y, w, h, ramp[3]);
    this.rect(x, y, w, 1, ramp[4]);
    this.rect(x, y + h - 1, w, 1, ramp[1]);
  }

  line(points: readonly Point[], color: number, width = 1): void {
    for (let index = 1; index < points.length; index++) {
      const [x, y] = points[index - 1];
      const [endX, endY] = points[index];
      const steps = Math.max(1, Math.abs(endX - x), Math.abs(endY - y));
      for (let i = 0; i <= steps; i++)
        this.rect(
          Math.round(x + ((endX - x) * i) / steps),
          Math.round(y + ((endY - y) * i) / steps),
          width,
          width,
          color,
        );
    }
  }

  stroke(points: readonly Point[], ramp: number[], width = 2): void {
    this.line(
      points.map(([x, y]) => [x - 1, y - 1]),
      ink,
      width + 2,
    );
    this.line(points, ramp[2], width);
    this.line(points, ramp[4]);
  }

  ellipse(x: number, y: number, rx: number, ry: number, color: number): void {
    for (let dy = -ry; dy <= ry; dy++)
      for (let dx = -rx; dx <= rx; dx++)
        if ((dx / rx) ** 2 + (dy / ry) ** 2 <= 1) this.pixel(x + dx, y + dy, color);
  }

  oval(x: number, y: number, rx: number, ry: number, ramp: number[]): void {
    this.ellipse(x, y, rx, ry, ink);
    this.ellipse(x, y, rx - 1, ry - 1, ramp[1]);
    this.ellipse(x, y - 1, rx - 2, ry - 2, ramp[3]);
    this.pixel(x - 1, y - 2, ramp[4]);
  }

  fill(points: readonly Point[], color: number): void {
    for (let y = 1; y < ICON_SIZE - 1; y++) {
      const crossings: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i];
        const [x1, y1] = points[(i + 1) % points.length];
        const sample = y + 0.5;
        if ((sample >= y0 && sample < y1) || (sample >= y1 && sample < y0))
          crossings.push(x0 + ((sample - y0) * (x1 - x0)) / (y1 - y0));
      }
      crossings.sort((a, b) => a - b);
      for (let i = 1; i < crossings.length; i += 2) {
        const left = Math.ceil(crossings[i - 1] - 0.5);
        const right = Math.ceil(crossings[i] - 0.5);
        this.rect(left, y, right - left, 1, color);
      }
    }
  }

  shape(points: readonly Point[], color: number): void {
    this.fill(points, color);
    this.line([...points, points[0]], ink);
  }

  finish(mirror = false): Sprite {
    if (!mirror) return this.sprite;
    const { pixels } = this.sprite;
    for (let y = 0; y < ICON_SIZE; y++)
      pixels.subarray(y * ICON_SIZE, (y + 1) * ICON_SIZE).reverse();
    return this.sprite;
  }
}
