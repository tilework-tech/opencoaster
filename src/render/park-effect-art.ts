import { BALLOON_COLOR_COUNT } from '../sim/guests/balloon-releases';
import {
  DROWNING_GUEST_FRAMES,
  DROWNING_GUEST_TINTS,
  paintDrowningGuest,
  paintExplosionFire,
  paintExplosionSmoke,
} from './chaos-effect-art';
import type { CompositeFrame } from './depth-composite';
import { BALLOON_POP_COLORS } from './people-art';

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
  BalloonPop = Debit + CASH_GLYPHS.length,
  ExplosionFire = BalloonPop + BALLOON_COLOR_COUNT * EFFECT_FRAMES,
  ExplosionSmoke = ExplosionFire + EFFECT_FRAMES,
  DrowningGuest = ExplosionSmoke + EFFECT_FRAMES,
  Count = DrowningGuest + DROWNING_GUEST_TINTS * DROWNING_GUEST_FRAMES,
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

function balloonPop(ctx: CanvasRenderingContext2D, colorIndex: number, at: number): void {
  const [primary, highlight, shade] = BALLOON_POP_COLORS[colorIndex % BALLOON_POP_COLORS.length]!;
  // Crisp white flash ring + shockwave star during the opening pop snap
  if (at < 0.42) {
    const flash = 1 - at / 0.42;
    const ringR = 6 + at * 34;
    ctx.save();
    ctx.globalAlpha = flash * 0.92;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.2, 3.6 * flash);
    ellipse(ctx, 32, 30, ringR, ringR * 0.88);
    ctx.stroke();

    ctx.globalAlpha = flash * 0.55;
    ctx.fillStyle = '#ffffff';
    ellipse(ctx, 32, 30, 9 * flash, 8 * flash);
    ctx.fill();

    // Subtle colored starburst spikes right at burst center
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 1.8;
    ctx.globalAlpha = flash * 0.85;
    for (let ray = 0; ray < 8; ray++) {
      const a = (ray * Math.PI) / 4 + 0.2;
      const inner = 4 + at * 10;
      const outer = 11 + at * 22;
      ctx.beginPath();
      ctx.moveTo(32 + Math.cos(a) * inner, 30 + Math.sin(a) * inner);
      ctx.lineTo(32 + Math.cos(a) * outer, 30 + Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Snapping white string curling gently downward
  if (at < 0.72) {
    const strFade = 1 - at / 0.72;
    ctx.save();
    ctx.globalAlpha = strFade * 0.75;
    ctx.strokeStyle = '#f8f9fa';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(32, 34 + at * 10);
    ctx.quadraticCurveTo(35 - at * 6, 42 + at * 12, 30 + at * 4, 50 + at * 8);
    ctx.stroke();
    ctx.restore();
  }

  // 12 radial curved latex confetti shards bursting outward & fluttering down
  const shards = 12;
  const gravity = at * at * 14;
  for (let i = 0; i < shards; i++) {
    const angle = (i * Math.PI * 2) / shards + ((i % 3) - 1) * 0.14;
    const speed = 17 + ((i * 7) % 5) * 2.8;
    const spread = Math.sin(Math.min(1, at * 1.15) * Math.PI * 0.5) * speed;
    const sx = 32 + Math.cos(angle) * (4 + spread);
    const sy = 30 + Math.sin(angle) * (3.5 + spread * 0.88) + gravity;
    const size = (i % 3 === 0 ? 4.4 : i % 3 === 1 ? 3.4 : 2.6) * (1 - at * 0.42);
    const rot = angle + at * (i % 2 ? 3.2 : -2.8);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, (1 - at * 0.82) * 1.25));
    ctx.fillStyle = i % 4 === 0 ? highlight : i % 4 === 3 ? shade : primary;
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.45);
    ctx.quadraticCurveTo(0, -size * 0.95, size, -size * 0.25);
    ctx.lineTo(size * 0.65, size * 0.55);
    ctx.quadraticCurveTo(-size * 0.2, size * 0.3, -size * 0.85, size * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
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
  if (frame >= EffectArt.DrowningGuest) {
    const local = frame - EffectArt.DrowningGuest;
    const colorIndex = Math.floor(local / DROWNING_GUEST_FRAMES);
    const step = local % DROWNING_GUEST_FRAMES;
    paintDrowningGuest(ctx, colorIndex, step);
  } else if (frame >= EffectArt.ExplosionSmoke) {
    paintExplosionSmoke(ctx, frame - EffectArt.ExplosionSmoke);
  } else if (frame >= EffectArt.ExplosionFire) {
    paintExplosionFire(ctx, frame - EffectArt.ExplosionFire);
  } else if (frame >= EffectArt.BalloonPop) {
    const local = frame - EffectArt.BalloonPop;
    const colorIndex = Math.floor(local / EFFECT_FRAMES);
    const step = local % EFFECT_FRAMES;
    balloonPop(ctx, colorIndex, step / (EFFECT_FRAMES - 1));
  } else if (frame >= EffectArt.Credit) {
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
