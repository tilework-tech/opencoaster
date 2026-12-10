import {
  LAMP_HEAD_HALO,
  LIGHT_PALETTES,
  LIGHT_STRIDE,
  LightKind,
  POOL_RADIUS_X,
  POOL_RADIUS_Y,
} from './night-lighting';
import type { Atmosphere, LightPalette, ParkLightBuffer, Rgb } from './night-lighting';
import { cpuBackedCopy } from './cpu-canvas';

const HOT_FILAMENT: Rgb = [255, 247, 219];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function multiRingGlowSprite(
  width: number,
  height: number,
  palette: LightPalette,
  isPool: boolean,
  kind: number,
): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = width;
  sprite.height = height;
  const ctx = sprite.getContext('2d')!;
  ctx.setTransform(width / 2, 0, 0, height / 2, width / 2, height / 2);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  const stops = 16;
  const isAquariumPool = isPool && kind === LightKind.Aquarium;
  for (let i = 0; i <= stops; i++) {
    const r = i / stops;
    const inv = 1 - r;
    let col: Rgb;
    let alpha: number;
    if (isAquariumPool) {
      const col1 = mixRgb(palette.core, palette.mid, smoothstep(0, 0.52, r));
      col = mixRgb(col1, palette.outer, smoothstep(0.45, 1, r));
      alpha = Math.min(1, Math.pow(inv, 1.5) * 0.44);
    } else if (isPool) {
      const col1 = mixRgb(palette.core, palette.mid, smoothstep(0, 0.38, r));
      col = mixRgb(col1, palette.outer, smoothstep(0.32, 0.92, r));
      alpha = Math.min(1, Math.pow(inv, 2.25) * 0.48 + Math.exp(-r * r * 6.8) * inv * 0.36);
    } else {
      const hot = mixRgb(HOT_FILAMENT, palette.core, smoothstep(0, 0.32, r));
      const col1 = mixRgb(hot, palette.mid, smoothstep(0.24, 0.58, r));
      col = mixRgb(col1, palette.outer, smoothstep(0.52, 0.96, r));
      alpha = Math.min(1, Math.pow(inv, 2.2) * 0.78 + Math.exp(-r * r * 16.0) * inv * 0.58);
    }
    gradient.addColorStop(
      r,
      `rgba(${Math.round(col[0])},${Math.round(col[1])},${Math.round(col[2])},${alpha.toFixed(4)})`,
    );
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  return cpuBackedCopy(sprite);
}

/**
 * Canvas2D dusk/night pass matching WebGLNightPass: atmospheric multiply gradient + soft screen
 * glaze, followed by multi-color soft-screen light pools and incandescent halos.
 */
export class CanvasNightPass {
  private pools: (HTMLCanvasElement | null)[] | null = null;
  private halos: (HTMLCanvasElement | null)[] | null = null;

  draw(
    ctx: CanvasRenderingContext2D,
    atmosphere: Atmosphere,
    lights: ParkLightBuffer,
    count: number,
    zoom: number,
    dpr: number,
  ): void {
    const [r, g, b] = atmosphere.tint;
    const [rt, gt, bt] = atmosphere.tintTop ?? atmosphere.tint;
    const [lr, lg, lb] = atmosphere.lift ?? [0, 0, 0];
    const tinted = r < 255 || g < 255 || b < 255 || rt < 255 || gt < 255 || bt < 255;
    const lifted = lr > 0.01 || lg > 0.01 || lb > 0.01;
    if (!tinted && !lifted && count === 0) return;

    const width = ctx.canvas.width / dpr;
    const height = ctx.canvas.height / dpr;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (tinted) {
      ctx.globalCompositeOperation = 'multiply';
      const hasGradient =
        Math.abs(r - rt) > 0.5 || Math.abs(g - gt) > 0.5 || Math.abs(b - bt) > 0.5;
      if (hasGradient) {
        const grad = ctx.createLinearGradient(0, 0, 0, height);
        grad.addColorStop(0, `rgb(${Math.round(rt)},${Math.round(gt)},${Math.round(bt)})`);
        grad.addColorStop(
          0.42,
          `rgb(${Math.round(rt + (r - rt) * 0.52)},${Math.round(gt + (g - gt) * 0.52)},${Math.round(bt + (b - bt) * 0.52)})`,
        );
        grad.addColorStop(1, `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
      }
      ctx.fillRect(0, 0, width, height);
    }

    if (lifted) {
      ctx.globalCompositeOperation = 'screen';
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(
        0,
        `rgb(${Math.round(lr * 0.72)},${Math.round(lg * 0.72)},${Math.round(lb * 0.72)})`,
      );
      grad.addColorStop(1, `rgb(${Math.round(lr)},${Math.round(lg)},${Math.round(lb)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    if (count > 0) this.drawLights(ctx, lights, count, zoom, atmosphere.light);
    ctx.restore();
  }

  private ensureSprites(): void {
    if (this.pools && this.halos) return;
    this.pools = LIGHT_PALETTES.map(() => null);
    this.halos = LIGHT_PALETTES.map(() => null);
  }

  private poolSprite(kind: number): HTMLCanvasElement {
    this.ensureSprites();
    const idx = Math.max(0, Math.min(LIGHT_PALETTES.length - 1, Math.round(kind)));
    let sprite = this.pools![idx];
    if (!sprite) {
      sprite = multiRingGlowSprite(128, 64, LIGHT_PALETTES[idx]!, true, idx);
      this.pools![idx] = sprite;
    }
    return sprite;
  }

  private haloSprite(kind: number): HTMLCanvasElement {
    this.ensureSprites();
    const idx = Math.max(0, Math.min(LIGHT_PALETTES.length - 1, Math.round(kind)));
    let sprite = this.halos![idx];
    if (!sprite) {
      sprite = multiRingGlowSprite(48, 48, LIGHT_PALETTES[idx]!, false, idx);
      this.halos![idx] = sprite;
    }
    return sprite;
  }

  private drawLights(
    ctx: CanvasRenderingContext2D,
    lights: ParkLightBuffer,
    count: number,
    zoom: number,
    strength: number,
  ): void {
    const baseRx = POOL_RADIUS_X * zoom;
    const baseRy = POOL_RADIUS_Y * zoom;
    const baseHalo = LAMP_HEAD_HALO * zoom;
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'screen';

    for (let i = 0; i < count; i++) {
      const at = i * LIGHT_STRIDE;
      const x = lights.data[at]!;
      const y = lights.data[at + 1]!;
      const lift = lights.data[at + 2]! * zoom;
      const twinkle = lights.data[at + 3]!;
      const radiusScale = lights.data[at + 4]!;
      const haloScale = lights.data[at + 5]!;
      const kind = lights.data[at + 6]!;
      const poolScale = lights.data[at + 7]!;

      const poolAlpha = Math.min(1, strength * twinkle * poolScale);
      if (poolAlpha > 0.004 && radiusScale > 0.01) {
        const rx = baseRx * radiusScale;
        const ry = baseRy * radiusScale;
        ctx.globalAlpha = poolAlpha;
        ctx.drawImage(this.poolSprite(kind), x - rx, y - ry, rx * 2, ry * 2);
      }

      const haloAlpha = Math.min(1, strength * twinkle);
      if (haloAlpha > 0.004 && haloScale > 0.01) {
        const halo = baseHalo * haloScale;
        ctx.globalAlpha = haloAlpha;
        ctx.drawImage(this.haloSprite(kind), x - halo, y - lift - halo, halo * 2, halo * 2);
      }
    }
  }
}
