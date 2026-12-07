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
  Predation = DrowningGuest + DROWNING_GUEST_TINTS * DROWNING_GUEST_FRAMES,
  ButterflyGold = Predation + EFFECT_FRAMES,
  ButterflyBlue = ButterflyGold + EFFECT_FRAMES,
  SoaringBird = ButterflyBlue + EFFECT_FRAMES,
  SoaringBirdMirror = SoaringBird + EFFECT_FRAMES,
  WaterGlint = SoaringBirdMirror + EFFECT_FRAMES,
  AquariumBubbles = WaterGlint + EFFECT_FRAMES,
  Count = AquariumBubbles + EFFECT_FRAMES,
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
  for (let i = 0; i < 6; i++) {
    const phase = (at + i * 0.19) % 1;
    const x = 6 + ((i * 10.5 + phase * 6) % 50);
    const y = 5 + x * 0.84 + Math.sin(phase * Math.PI * 2 + i) * 1.4;
    ctx.globalAlpha = (0.18 + Math.sin(phase * Math.PI) * 0.24) * (i % 2 ? 0.85 : 1);
    ctx.strokeStyle = i % 2 ? '#b8d7df' : '#dceef2';
    ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 4.5 + (i % 3), y + 3.2);
    ctx.stroke();
  }
}

function shimmer(ctx: CanvasRenderingContext2D, at: number): void {
  for (let i = 0; i < 3; i++) {
    const t = (at + i * 0.37) % 1;
    const pulse = Math.sin(t * Math.PI);
    ctx.globalAlpha = pulse * pulse * 0.42;
    ctx.fillStyle = i % 2 ? '#9fc5d0' : '#cde4ea';
    ellipse(
      ctx,
      14 + i * 16 + Math.sin(t * Math.PI * 2 + i) * 3,
      20 + ((i * 17) % 24),
      7 + 4 * pulse,
      1.9,
    );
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

function predation(ctx: CanvasRenderingContext2D, at: number): void {
  const cx = 32;
  const cy = 34;
  const fade = at > 0.72 ? Math.max(0, 1 - (at - 0.72) / 0.28) : 1;

  // 1. Swirling cartoon dust / scuffle cloud puffs with bold comic-ink outlines
  const puffCount = 8;
  const swirl = at * Math.PI * 1.45;
  const expand = Math.sin(Math.min(1, at * 1.25) * Math.PI * 0.5);
  const puffColors = ['#f7ebd2', '#e8ca94', '#d4a668', '#f2dec0'];
  for (let i = 0; i < puffCount; i++) {
    const angle = (i * Math.PI * 2) / puffCount + swirl;
    const orbit = (7 + (i % 3) * 3.2) * (0.45 + 0.75 * expand);
    const px = cx + Math.cos(angle) * orbit;
    const py = cy + Math.sin(angle) * orbit * 0.78 - at * 3;
    const r = (8.8 - (i % 3) * 1.5) * (0.85 + 0.3 * Math.sin(at * Math.PI)) * (0.72 + 0.28 * fade);
    ctx.save();
    ctx.globalAlpha = fade * 0.94;
    ctx.fillStyle = puffColors[i % puffColors.length]!;
    ctx.strokeStyle = '#3b2010';
    ctx.lineWidth = 2.1;
    ellipse(ctx, px, py, r, r * 0.88);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 2. Bold jagged comic-book impact burst (crimson -> fiery orange -> bright yellow core)
  if (at < 0.78) {
    const burst = Math.sin(Math.min(1, (at + 0.08) / 0.78) * Math.PI);
    const outerR = 13 + burst * 12;
    const drawStar = (
      radius: number,
      points: number,
      rot: number,
      fill: string,
      stroke?: string,
    ) => {
      ctx.beginPath();
      for (let i = 0; i < points * 2; i++) {
        const a = (i * Math.PI) / points + rot;
        const r = i % 2 === 0 ? radius * (0.92 + ((i * 7) % 5) * 0.04) : radius * 0.44;
        const x = cx + Math.cos(a) * r;
        const y = cy - 2 + Math.sin(a) * r * 0.9;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    };
    ctx.save();
    ctx.globalAlpha = Math.min(1, burst * 1.4) * fade;
    drawStar(outerR, 10, at * 1.2, '#d62828', '#2b1108');
    drawStar(outerR * 0.72, 9, -at * 1.5 + 0.3, '#ff7b00');
    drawStar(outerR * 0.46, 8, at * 2.1, '#ffe44d');
    ctx.restore();
  }

  // 3. Snapping cartoon chomp jaws & teeth flash across early-mid frames
  if (at < 0.62) {
    const chompPhase = Math.sin((at / 0.62) * Math.PI);
    const gap = Math.max(1.5, 11 * (1 - chompPhase * 0.82));
    ctx.save();
    ctx.globalAlpha = Math.min(1, (1 - at / 0.62) * 2.2);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2b1108';
    ctx.lineWidth = 1.5;
    // Upper row of 4 sharp cartoon teeth
    for (let t = -1.5; t <= 1.5; t += 1) {
      const tx = cx + t * 5.2;
      const ty = cy - 2 - gap;
      ctx.beginPath();
      ctx.moveTo(tx - 2.4, ty - 2);
      ctx.lineTo(tx + 2.4, ty - 2);
      ctx.lineTo(tx, ty + 5.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Lower row of 3 sharp cartoon teeth
    for (let t = -1; t <= 1; t += 1) {
      const tx = cx + t * 5.6;
      const ty = cy - 1 + gap;
      ctx.beginPath();
      ctx.moveTo(tx - 2.5, ty + 2);
      ctx.lineTo(tx + 2.5, ty + 2);
      ctx.lineTo(tx, ty - 4.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Three sweeping claw-slash arcs
  if (at < 0.56) {
    const slashAlpha = Math.sin((at / 0.56) * Math.PI);
    ctx.save();
    ctx.globalAlpha = slashAlpha * 0.92;
    ctx.strokeStyle = '#fff9d6';
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s++) {
      ctx.lineWidth = s === 0 ? 2.8 : 2.1;
      const offset = s * 6.5;
      ctx.beginPath();
      ctx.moveTo(cx - 14 + offset * 0.4, cy - 14 + offset);
      ctx.quadraticCurveTo(
        cx + offset * 0.5,
        cy - 4 + offset * 0.4,
        cx + 15 + offset * 0.3,
        cy + 9 + offset * 0.6,
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Flying cartoon exclamation marks & chaos swirls bursting outward
  const marks: readonly [number, number, string][] = [
    [-0.95, 1, '#ff3b30'],
    [0.05, 1.15, '#ffe44d'],
    [0.92, 0.95, '#ff3b30'],
  ];
  for (let i = 0; i < marks.length; i++) {
    const [spreadX, liftScale, color] = marks[i]!;
    const dist = 12 + at * 18;
    const mx = cx + spreadX * dist;
    const my = cy - 10 - at * 16 * liftScale + Math.abs(spreadX) * 4;
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(spreadX * 0.42);
    ctx.globalAlpha = fade;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#2b1108';
    ctx.lineWidth = 1.6;
    // Exclamation bar
    ctx.beginPath();
    ctx.moveTo(-2.1, -6.5);
    ctx.lineTo(2.1, -6.5);
    ctx.lineTo(1.2, 1.2);
    ctx.lineTo(-1.2, 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Exclamation dot
    ellipse(ctx, 0, 4.2, 1.7, 1.7);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Two orbiting motion-swirl dust lines around the outer rim
  ctx.save();
  ctx.globalAlpha = fade * 0.82;
  ctx.strokeStyle = '#3b2010';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let s = 0; s < 2; s++) {
    const a = swirl + s * Math.PI + 0.4;
    const r = 20 + at * 7;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a, a + 0.95);
    ctx.stroke();
  }
  ctx.restore();
}

function butterfly(ctx: CanvasRenderingContext2D, variant: 0 | 1, at: number): void {
  const cx = 32;
  const cy = 34;
  const flap = Math.sin(at * Math.PI * 2);
  const spread = 0.32 + 0.68 * Math.abs(flap);
  const lift = -flap * 11;
  const main = variant === 0 ? '#ffb52e' : '#56c4ff';
  const hi = variant === 0 ? '#fff090' : '#d6f7ff';
  const rim = variant === 0 ? '#2b1b22' : '#1b223a';
  const dot = variant === 0 ? '#fff8d6' : '#ffe878';

  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(cx, cy);
    // Forewing
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.quadraticCurveTo(side * 15 * spread, -20 + lift, side * 24 * spread, -8 + lift * 0.85);
    ctx.quadraticCurveTo(side * 19 * spread, 4 + lift * 0.35, 0, 2);
    ctx.closePath();
    ctx.fillStyle = main;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = rim;
    ctx.stroke();

    // Sunlit inner wing sheen
    ctx.beginPath();
    ctx.moveTo(side * 3 * spread, -3);
    ctx.quadraticCurveTo(
      side * 13 * spread,
      -13 + lift * 0.78,
      side * 17 * spread,
      -6 + lift * 0.68,
    );
    ctx.quadraticCurveTo(side * 11 * spread, 0 + lift * 0.25, side * 3 * spread, -1);
    ctx.closePath();
    ctx.fillStyle = hi;
    ctx.fill();

    // Hindwing
    ctx.beginPath();
    ctx.moveTo(0, 1);
    ctx.quadraticCurveTo(side * 17 * spread, 4 + lift * 0.25, side * 14 * spread, 16 + lift * 0.2);
    ctx.quadraticCurveTo(side * 6 * spread, 17, 0, 7);
    ctx.closePath();
    ctx.fillStyle = main;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = rim;
    ctx.stroke();

    // Wingtip accent dot
    ctx.fillStyle = dot;
    ellipse(ctx, side * 16 * spread, -6 + lift * 0.7, 2.3 * spread, 2.1);
    ctx.fill();
    ctx.restore();
  }

  // Slender dark thorax & delicate curved antennae
  ctx.fillStyle = rim;
  ellipse(ctx, cx, cy + 2, 2.3, 8.5);
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 1, cy - 6);
  ctx.quadraticCurveTo(cx - 5, cy - 13, cx - 7, cy - 14);
  ctx.moveTo(cx + 1, cy - 6);
  ctx.quadraticCurveTo(cx + 5, cy - 13, cx + 7, cy - 14);
  ctx.stroke();
}

function soaringBird(ctx: CanvasRenderingContext2D, at: number): void {
  // Serene soaring glide for most of the cycle with one gentle wingbeat.
  const beatPhase = at > 0.625 ? (at - 0.625) / 0.375 : 0;
  const flap = beatPhase > 0 ? Math.sin(beatPhase * Math.PI * 2) * 11 : -2.5;
  const cx = 32;
  const cy = 34;

  // Far wing (slightly cool shaded)
  ctx.beginPath();
  ctx.moveTo(cx - 2, cy - 2);
  ctx.quadraticCurveTo(cx - 12, cy - 15 + flap * 0.85, cx - 26, cy - 10 + flap);
  ctx.quadraticCurveTo(cx - 14, cy - 4 + flap * 0.4, cx - 6, cy + 2);
  ctx.closePath();
  ctx.fillStyle = '#c8d2e2';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#252c3f';
  ctx.stroke();

  // Tapered slender body & forked swallow/gull tail
  ctx.beginPath();
  ctx.moveTo(cx - 13, cy + 6);
  ctx.lineTo(cx - 7, cy + 2);
  ctx.quadraticCurveTo(cx + 2, cy - 3, cx + 14, cy - 3);
  ctx.quadraticCurveTo(cx + 5, cy + 3, cx - 7, cy + 5);
  ctx.lineTo(cx - 11, cy + 9);
  ctx.closePath();
  ctx.fillStyle = '#f2efe6';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#252c3f';
  ctx.stroke();

  // Near sunlit wing with warm ivory top & crisp slate wingtip
  ctx.beginPath();
  ctx.moveTo(cx + 2, cy - 1);
  ctx.quadraticCurveTo(cx + 10, cy - 16 + flap * 0.9, cx + 27, cy - 9 + flap);
  ctx.quadraticCurveTo(cx + 15, cy - 1 + flap * 0.45, cx + 1, cy + 4);
  ctx.closePath();
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#252c3f';
  ctx.stroke();

  // Dark gull wingtip accent
  ctx.beginPath();
  ctx.moveTo(cx + 18, cy - 10 + flap * 0.85);
  ctx.lineTo(cx + 27, cy - 9 + flap);
  ctx.lineTo(cx + 20, cy - 4 + flap * 0.6);
  ctx.closePath();
  ctx.fillStyle = '#333d54';
  ctx.fill();
}

function waterGlint(ctx: CanvasRenderingContext2D, at: number): void {
  // Soft organic sunlit lake wave glints (non-grid irregular offsets & gentle twinkle)
  const glints: readonly [number, number, number, number][] = [
    [19, 25, 0.0, 1.0],
    [43, 33, 0.41, 0.85],
    [29, 43, 0.73, 0.9],
  ];
  for (const [gx, gy, phase, scale] of glints) {
    const t = (at + phase) % 1;
    const pulse = Math.sin(t * Math.PI);
    const intensity = pulse * pulse;
    if (intensity < 0.2) continue;
    const cx = gx + Math.sin(t * Math.PI * 2) * 1.8;
    const cy = gy;
    ctx.save();
    ctx.globalAlpha = intensity * 0.42;
    ctx.fillStyle = '#a8cdd8';
    ellipse(ctx, cx, cy, 4.2 * scale, 1.3 * scale);
    ctx.fill();
    ctx.globalAlpha = intensity * 0.76;
    ctx.fillStyle = '#e5f3f7';
    ellipse(ctx, cx, cy, 2.0 * scale, 0.85 * scale);
    ctx.fill();
    ctx.restore();
  }
}

function aquariumBubbles(ctx: CanvasRenderingContext2D, at: number): void {
  // Translucent rising diffuser bubble plume emitted from active Aquarium WaterFilter pumps
  const bubbles: readonly [number, number, number, number, number][] = [
    [-6.0, 0.0, 3.0, 3.0, 1.05],
    [2.8, 0.13, 2.3, -2.5, 0.92],
    [-1.4, 0.26, 3.6, 3.4, 1.12],
    [5.4, 0.39, 2.6, -2.2, 0.95],
    [-4.4, 0.52, 2.1, 2.7, 0.88],
    [1.2, 0.65, 3.2, -3.1, 1.08],
    [-2.8, 0.78, 2.4, 2.3, 0.95],
    [4.4, 0.89, 1.9, -1.9, 0.84],
    [0.0, 0.46, 2.8, 1.8, 1.0],
  ];
  for (const [baseX, phase, radius, swayAmp, alphaScale] of bubbles) {
    const t = (at + phase) % 1;
    // Fade in gently at diffuser nozzle and fade out softly near the waterline
    const fade = Math.min(1, t * 5.0) * Math.min(1, (1 - t) * 4.5);
    if (fade <= 0.02) continue;
    const bx =
      32 + baseX * (0.72 + t * 0.58) + Math.sin(t * Math.PI * 2 * 1.5 + phase * 9) * swayAmp;
    const by = 59 - t * 54;
    const r = radius * (0.88 + t * 0.36);
    ctx.save();
    // Translucent aqua interior
    ctx.globalAlpha = fade * 0.34 * alphaScale;
    ctx.fillStyle = '#cef2fa';
    ellipse(ctx, bx, by, r, r * 0.92);
    ctx.fill();
    // Crisp pearlescent rim
    ctx.globalAlpha = fade * 0.84 * alphaScale;
    ctx.strokeStyle = '#e8fbff';
    ctx.lineWidth = Math.max(1.0, r * 0.36);
    ellipse(ctx, bx, by, r, r * 0.92);
    ctx.stroke();
    // Upper-left specular highlight pinpoint
    ctx.globalAlpha = fade * 0.98 * alphaScale;
    ctx.fillStyle = '#ffffff';
    ellipse(ctx, bx - r * 0.32, by - r * 0.3, Math.max(0.8, r * 0.3), Math.max(0.68, r * 0.26));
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
  if (frame >= EffectArt.AquariumBubbles) {
    const step = frame - EffectArt.AquariumBubbles;
    aquariumBubbles(ctx, step / EFFECT_FRAMES);
  } else if (frame >= EffectArt.WaterGlint) {
    const step = frame - EffectArt.WaterGlint;
    waterGlint(ctx, step / EFFECT_FRAMES);
  } else if (frame >= EffectArt.SoaringBird) {
    const mirror = frame >= EffectArt.SoaringBirdMirror;
    const step = (frame - EffectArt.SoaringBird) % EFFECT_FRAMES;
    if (mirror) {
      ctx.translate(EFFECT_CELL, 0);
      ctx.scale(-1, 1);
    }
    soaringBird(ctx, step / EFFECT_FRAMES);
  } else if (frame >= EffectArt.ButterflyGold) {
    const variant: 0 | 1 = frame >= EffectArt.ButterflyBlue ? 1 : 0;
    const step = (frame - EffectArt.ButterflyGold) % EFFECT_FRAMES;
    butterfly(ctx, variant, step / EFFECT_FRAMES);
  } else if (frame >= EffectArt.Predation) {
    const step = frame - EffectArt.Predation;
    predation(ctx, step / (EFFECT_FRAMES - 1));
  } else if (frame >= EffectArt.DrowningGuest) {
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
