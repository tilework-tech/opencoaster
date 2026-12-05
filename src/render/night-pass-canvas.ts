import {
  LAMP_HEAD_COLOUR,
  LAMP_HEAD_HALO,
  LAMP_LIGHT_COLOUR,
  LIGHT_STRIDE,
  POOL_RADIUS_X,
  POOL_RADIUS_Y,
} from './night-lighting';
import type { Atmosphere, ParkLightBuffer } from './night-lighting';

function glowSprite(
  width: number,
  height: number,
  colour: readonly [number, number, number],
  strength: number,
  coreColour = colour,
): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = width;
  sprite.height = height;
  const ctx = sprite.getContext('2d')!;
  ctx.setTransform(width / 2, 0, 0, height / 2, width / 2, height / 2);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  gradient.addColorStop(0, `rgba(${coreColour.join(',')},${strength})`);
  const rgb = colour.join(',');
  for (const radius of [0.25, 0.5, 0.75, 1])
    gradient.addColorStop(radius, `rgba(${rgb},${strength * (1 - radius) ** 2})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  return sprite;
}

/** Multiplies the world by its ambient tint, then adds soft, warm glow sprites. */
export class CanvasNightPass {
  private pool: HTMLCanvasElement | null = null;
  private halo: HTMLCanvasElement | null = null;

  draw(
    ctx: CanvasRenderingContext2D,
    atmosphere: Atmosphere,
    lights: ParkLightBuffer,
    count: number,
    zoom: number,
    dpr: number,
  ): void {
    const [r, g, b] = atmosphere.tint;
    const tinted = r < 255 || g < 255 || b < 255;
    if (!tinted && count === 0) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (tinted) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, 0, ctx.canvas.width / dpr, ctx.canvas.height / dpr);
    }
    if (count > 0) this.drawLights(ctx, lights, count, zoom, atmosphere.light);
    ctx.restore();
  }

  private drawLights(
    ctx: CanvasRenderingContext2D,
    lights: ParkLightBuffer,
    count: number,
    zoom: number,
    strength: number,
  ): void {
    this.pool ??= glowSprite(2 * POOL_RADIUS_X, 2 * POOL_RADIUS_Y, LAMP_LIGHT_COLOUR, 0.55);
    this.halo ??= glowSprite(
      2 * LAMP_HEAD_HALO,
      2 * LAMP_HEAD_HALO,
      LAMP_LIGHT_COLOUR,
      1,
      LAMP_HEAD_COLOUR,
    );
    const rx = POOL_RADIUS_X * zoom;
    const ry = POOL_RADIUS_Y * zoom;
    const halo = LAMP_HEAD_HALO * zoom;
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const at = i * LIGHT_STRIDE;
      const x = lights.data[at]!;
      const y = lights.data[at + 1]!;
      const lift = lights.data[at + 2]! * zoom;
      ctx.globalAlpha = strength * lights.data[at + 3]!;
      ctx.drawImage(this.pool, x - rx, y - ry, rx * 2, ry * 2);
      ctx.drawImage(this.halo, x - halo, y - lift - halo, halo * 2, halo * 2);
    }
  }
}
