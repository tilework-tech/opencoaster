import type { CompositeFrame } from './depth-composite';

export const EFFECT_CELL = 64;
export const EFFECT_FRAMES = 8;
export const CASH_GLYPHS = '0123456789+-$,.';
export enum EffectArt {
  Spray = 0,
  Ripple = Spray + EFFECT_FRAMES,
  Cascade = Ripple + EFFECT_FRAMES,
  CascadeMirror = Cascade + EFFECT_FRAMES,
  Shore = CascadeMirror + EFFECT_FRAMES,
  ShoreMirror = Shore + EFFECT_FRAMES,
  Shimmer = ShoreMirror + EFFECT_FRAMES,
  Fire = Shimmer + EFFECT_FRAMES,
  Fountain = Fire + EFFECT_FRAMES,
  Sparkle = Fountain + EFFECT_FRAMES,
  Credit = Sparkle + EFFECT_FRAMES,
  Debit = Credit + CASH_GLYPHS.length,
  Count = Debit + CASH_GLYPHS.length,
}

const FOAM = '#e9ffff';
const BLUE = '#a4e4f5';

function ellipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
  halo.addColorStop(0, '#ffb14970');
  halo.addColorStop(0.5, '#f382292e');
  halo.addColorStop(1, '#ee641300');
  ctx.fillStyle = halo;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function spray(ctx: CanvasRenderingContext2D, at: number): void {
  for (let i = 0; i < 19; i++) {
    const fan = ((i * 11) % 19) / 9 - 1;
    const strength = 0.4 + ((i * 7) % 13) / 20;
    const t = Math.min(1, at * (0.76 + strength * 0.32));
    const rise = Math.sin(Math.PI * t) * 54 * strength;
    const x = 32 + fan * (3 + 27 * t);
    const y = 51 - rise - t * 3 + (i % 3);
    ctx.fillStyle = i % 3 === 0 ? BLUE : FOAM;
    ctx.globalAlpha = (1 - t * 0.7) * strength;
    ellipse(ctx, x, y, 1.1 + (i % 4) * (1 - t), 1.3 + (i % 4) * 2 * (1 - t));
    ctx.fill();
  }
}

function ripple(ctx: CanvasRenderingContext2D, at: number): void {
  for (let ring = 0; ring < 3; ring++) {
    const t = at - ring * 0.16;
    if (t < 0) continue;
    ctx.globalAlpha = (1 - Math.min(1, t)) * (0.74 - ring * 0.13);
    ctx.strokeStyle = ring === 0 ? FOAM : BLUE;
    ctx.lineWidth = 3;
    ellipse(ctx, 32, 32, 5 + 24 * t, 5 + 24 * t);
    ctx.stroke();
  }
}

/** The diagonal upper edge tracks the tile edge. Bright streaks travel from lip to basin. */
function cascade(ctx: CanvasRenderingContext2D, at: number): void {
  ctx.fillStyle = '#7ccbe194';
  ctx.beginPath();
  ctx.moveTo(2, 2);
  ctx.lineTo(62, 15);
  ctx.lineTo(58, 59);
  ctx.lineTo(5, 48);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 13; i++) {
    const x = 4 + i * 4.5;
    const lip = 2 + x * 0.21;
    const t = (at * 1.12 + i * 0.38) % 1;
    ctx.fillStyle = i % 3 ? '#defaffb5' : '#efffffe8';
    ctx.fillRect(x, lip + t * 42, i % 4 ? 1.5 : 2.4, Math.min(5 + (i % 4) * 2, (1 - t) * 42));
  }
  for (let i = 0; i < 7; i++) {
    const x = 5 + i * 9;
    const y = 47 + x * 0.2 - ((at * 12 + i * 4) % 10);
    ctx.fillStyle = i % 2 ? '#d9feff66' : '#e5ffffaa';
    ellipse(ctx, x, y, 3 + (i % 3), 2.5 + (i % 2));
    ctx.fill();
  }
}

function shore(ctx: CanvasRenderingContext2D, at: number): void {
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const x = 5 + ((i * 9 + at * 9) % 53);
    const y = 4 + x * 0.86;
    ctx.globalAlpha = 0.28 + ((i * 3 + 2) % 5) * 0.11;
    ctx.strokeStyle = i % 2 ? BLUE : FOAM;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4 + (i % 3), y + 3);
    ctx.stroke();
  }
}

function shimmer(ctx: CanvasRenderingContext2D, at: number): void {
  for (let i = 0; i < 4; i++) {
    const t = (at + i * 0.33) % 1;
    ctx.globalAlpha = Math.sin(t * Math.PI) * 0.72;
    ctx.fillStyle = i % 2 ? BLUE : FOAM;
    ellipse(ctx, 13 + i * 12 + t * 7, 16 + ((i * 19) % 31), 5 + 6 * t, 2.7);
    ctx.fill();
  }
}

function fire(ctx: CanvasRenderingContext2D, at: number): void {
  const sway = Math.sin(at * Math.PI * 2);
  glow(ctx, 32, 40, 23);
  for (let i = 0; i < 3; i++) {
    const x = 23 + i * 9;
    const high = 17 + ((i * 9 + Math.floor(at * 8) * 13) % 13);
    ctx.beginPath();
    ctx.moveTo(x - 5, 47);
    ctx.quadraticCurveTo(x - 10, 34, x + 3 + sway * 5, high);
    ctx.quadraticCurveTo(x + 1, 33, x + 7, 39);
    ctx.quadraticCurveTo(x + 10, 48, x - 5, 47);
    ctx.fillStyle = i === 1 ? '#ffe194' : '#ff9c43dd';
    ctx.fill();
  }
  for (let i = 0; i < 4; i++) {
    const t = (at + i * 0.31) % 1;
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = i & 1 ? '#ffb870' : '#ff803e';
    ctx.fillRect(25 + i * 5 + t * 6 * sway, 31 - t * 26, 2.8, 3);
  }
}

function fountain(ctx: CanvasRenderingContext2D, at: number): void {
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#c8f6ff75';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(32, 43);
    ctx.quadraticCurveTo(32 + side * 9, 3, 32 + side * 25, 49);
    ctx.stroke();
    for (let drop = 0; drop < 5; drop++) {
      const t = (at + drop / 5) % 1;
      ctx.fillStyle = drop & 1 ? FOAM : BLUE;
      ellipse(ctx, 32 + side * (18 * t + 7 * t * t), 43 - 80 * t + 86 * t * t, 1.7, 2.6);
      ctx.fill();
    }
  }
}

function sparkle(ctx: CanvasRenderingContext2D, at: number): void {
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const x = 32 + Math.cos(angle) * (6 + 19 * at);
    const y = 34 + Math.sin(angle) * (4 + 15 * at) - 6 * at;
    const radius = (i % 2 ? 4 : 5) * (1 - at * 0.5);
    ctx.fillStyle = ['#ffdc75', '#fff1ae', '#b8e5b4'][i % 3]!;
    ctx.beginPath();
    for (let ray = 0; ray < 8; ray++) {
      const a = (ray * Math.PI) / 4;
      const reach = ray % 2 ? radius * 0.3 : radius;
      ctx.lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach);
    }
    ctx.closePath();
    ctx.fill();
  }
}

/** Original procedural frames, baked once into the GPU fallback atlas or Canvas depth frames. */
export function paintEffectCell(
  ctx: CanvasRenderingContext2D,
  frame: number,
  x: number,
  y: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  if (frame >= EffectArt.Credit) {
    const debit = frame >= EffectArt.Debit;
    const glyph = CASH_GLYPHS[frame - (debit ? EffectArt.Debit : EffectArt.Credit)]!;
    ctx.font = '900 58px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = debit ? '#3f211d' : '#26311b';
    ctx.fillStyle = debit ? '#ffaea0' : '#eef6a4';
    ctx.strokeText(glyph, 32, 51);
    ctx.fillText(glyph, 32, 51);
  } else {
    const at = (frame % EFFECT_FRAMES) / EFFECT_FRAMES;
    const type = frame - (frame % EFFECT_FRAMES);
    if (type === EffectArt.CascadeMirror || type === EffectArt.ShoreMirror) {
      ctx.translate(EFFECT_CELL, 0);
      ctx.scale(-1, 1);
    }
    switch (type) {
      case EffectArt.Spray:
        spray(ctx, 0.12 + at * 0.88);
        break;
      case EffectArt.Ripple:
        ripple(ctx, 0.14 + at * 0.86);
        break;
      case EffectArt.Cascade:
      case EffectArt.CascadeMirror:
        cascade(ctx, at);
        break;
      case EffectArt.Shore:
      case EffectArt.ShoreMirror:
        shore(ctx, at);
        break;
      case EffectArt.Shimmer:
        shimmer(ctx, at);
        break;
      case EffectArt.Fire:
        fire(ctx, at);
        break;
      case EffectArt.Fountain:
        fountain(ctx, at);
        break;
      case EffectArt.Sparkle:
        sparkle(ctx, at);
        break;
    }
  }
  ctx.restore();
}

let canvas: HTMLCanvasElement | undefined;
const pixels = new Map<number, CompositeFrame>();

export function canvasEffectFrame(index: number): CompositeFrame {
  const cached = pixels.get(index);
  if (cached) return cached;
  canvas ??= document.createElement('canvas');
  canvas.width = canvas.height = EFFECT_CELL;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  paintEffectCell(ctx, index, 0, 0);
  const image = ctx.getImageData(0, 0, EFFECT_CELL, EFFECT_CELL);
  const count = EFFECT_CELL * EFFECT_CELL;
  const heights = new Float32Array(count);
  for (let i = 0; i < count; i++)
    heights[i] = image.data[i * 4 + 3]
      ? 0.5 - (Math.floor(i / EFFECT_CELL) + 0.5) / EFFECT_CELL
      : NaN;
  const result = {
    width: EFFECT_CELL,
    height: EFFECT_CELL,
    heights,
    colour: new Uint32Array(image.data.buffer),
  };
  pixels.set(index, result);
  return result;
}
