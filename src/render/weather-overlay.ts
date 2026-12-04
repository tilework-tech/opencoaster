import { WeatherKind } from '../sim/weather/weather';
import { lightningAt } from './night-lighting';

const MAX_STREAKS = 500;

function seededFraction(index: number, salt: number): number {
  let hash = index + salt;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

const STREAKS = Array.from({ length: MAX_STREAKS }, (_, i) => ({
  x: seededFraction(i, 0x1f123bb5),
  y: seededFraction(i, 0x6c1e4b27),
  length: 7 + 9 * seededFraction(i, 0x5bd1e995),
}));

/** Screen-space rain shared by both world renderers. Weather tint lives below the world lights. */
export class WeatherOverlay {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d');
  private readonly motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  private weather = WeatherKind.Sunny;
  private staticFrame = false;
  private stormStart = 0;

  constructor(parent: HTMLElement) {
    this.canvas.className = 'weather-overlay';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    parent.append(this.canvas);
  }

  draw(weather: number, now: number, width: number, height: number, dpr: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (weather < WeatherKind.Rain || width <= 0 || height <= 0) {
      if (this.weather >= WeatherKind.Rain) {
        this.canvas.hidden = true;
        this.staticFrame = false;
      }
      this.weather = weather;
      return;
    }
    if (weather === WeatherKind.Storm && this.weather !== WeatherKind.Storm) this.stormStart = now;
    const changed = this.weather !== weather;
    this.weather = weather;
    this.canvas.hidden = false;

    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    const resized = this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight;
    if (resized) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }

    const reducedMotion = this.motion?.matches ?? false;
    if (reducedMotion && this.staticFrame && !resized && !changed) return;
    this.staticFrame = reducedMotion;
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const storm = weather === WeatherKind.Storm;
    const flash = storm ? lightningAt(now - this.stormStart, reducedMotion) : 0;
    if (flash > 0) {
      ctx.fillStyle = `rgba(208, 224, 255, ${flash})`;
      ctx.fillRect(0, 0, width, height);
    }
    this.drawStreaks(ctx, width, height, reducedMotion ? 0 : now, storm);
  }

  private drawStreaks(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
    storm: boolean,
  ): void {
    const count = Math.min(MAX_STREAKS, Math.ceil((width * height) / (storm ? 2600 : 4900)));
    const travel = height + 40;
    const span = width + 40;
    for (let layer = 0; layer < 2; layer++) {
      ctx.strokeStyle = layer === 0 ? 'rgba(174, 209, 239, 0.36)' : 'rgba(221, 241, 255, 0.66)';
      ctx.lineWidth = layer === 0 ? 1 : 1.25;
      ctx.beginPath();
      const fall = now * (storm ? 1.05 : 0.74) * (layer === 0 ? 0.7 : 1);
      const lean = storm ? 0.36 : 0.24;
      for (let i = layer; i < count; i += 2) {
        const drop = STREAKS[i]!;
        const y = (drop.y * travel + fall) % travel;
        const x = (drop.x * span + lean * (travel - y)) % span;
        const length = drop.length * (layer === 0 ? 1 : 1.65);
        ctx.moveTo(x - 20, y - 30);
        ctx.lineTo(x - 20 - length * lean, y - 30 + length);
      }
      ctx.stroke();
    }
  }

  dispose(): void {
    this.canvas.remove();
  }
}
