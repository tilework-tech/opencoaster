/** Procedural 64x64 cell painters for drowning guests and multi-stage coaster crash explosions. */

export const DROWNING_GUEST_TINTS = 8;
export const DROWNING_GUEST_FRAMES = 8;

const SHIRT_COLORS: readonly (readonly [primary: string, shade: string])[] = [
  ['#e63946', '#9e1c26'],
  ['#f1c40f', '#b38f05'],
  ['#2ecc71', '#1d8a4b'],
  ['#3498db', '#1f6291'],
  ['#9b59b6', '#66347a'],
  ['#ecf0f1', '#a6b3b8'],
  ['#e67e22', '#a1500c'],
  ['#1abc9c', '#0e7863'],
];

const HAIR_COLORS = [
  '#3b2618',
  '#5c3b20',
  '#221a16',
  '#8c5a2b',
  '#d4a13c',
  '#4f2d1b',
  '#2e231c',
  '#704224',
] as const;

const SKIN = '#f6c8a0';
const SKIN_SHADE = '#d49a70';
const OUTLINE = '#1b1d24';
const FOAM = '#ffffff';
const WATER_RING = '#9ae9ff';
const WATER_DEEP = '#4bc4e8';

function ellipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
}

/**
 * Animated drowning guest (64x64): bobbing head at waterline with BOTH arms raised and flailing
 * alternately above the surface, ringed by animated choppy white water foam and splash droplets.
 */
export function paintDrowningGuest(
  ctx: CanvasRenderingContext2D,
  colorIndex: number,
  frame: number,
): void {
  const palette =
    ((colorIndex % DROWNING_GUEST_TINTS) + DROWNING_GUEST_TINTS) % DROWNING_GUEST_TINTS;
  const [shirt, shirtShade] = SHIRT_COLORS[palette]!;
  const hair = HAIR_COLORS[palette]!;
  const phase = (frame % DROWNING_GUEST_FRAMES) / DROWNING_GUEST_FRAMES;
  const tau = phase * Math.PI * 2;
  const bob = Math.sin(tau) * 3.5;
  const waterY = 44;

  // Back expanding turquoise-white water ripple ring
  const ringExpand = ((phase + 0.15) % 1) * 14;
  ctx.save();
  ctx.globalAlpha = Math.max(0.25, 0.85 - (ringExpand / 14) * 0.55);
  ctx.strokeStyle = WATER_RING;
  ctx.lineWidth = 2.6;
  ellipse(ctx, 32, waterY + 2, 14 + ringExpand, 6.5 + ringExpand * 0.45);
  ctx.stroke();

  // Inner choppy splash ring
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = WATER_DEEP;
  ellipse(ctx, 32, waterY + 2, 16, 7.5);
  ctx.fill();
  ctx.strokeStyle = FOAM;
  ctx.lineWidth = 2.4;
  ellipse(ctx, 32, waterY + 1, 15 + Math.sin(tau) * 1.5, 6.8 + Math.cos(tau) * 0.8);
  ctx.stroke();
  ctx.restore();

  // Alternating frantically flailing arms raised HIGH above the waterline
  const leftSwing = Math.sin(tau);
  const rightSwing = Math.sin(tau + Math.PI);
  const leftHandX = 11 + leftSwing * 5;
  const leftHandY = 12 - leftSwing * 7 + bob * 0.5;
  const rightHandX = 53 - rightSwing * 5;
  const rightHandY = 12 - rightSwing * 7 + bob * 0.5;

  const drawArm = (
    shoulderX: number,
    shoulderY: number,
    handX: number,
    handY: number,
    bendX: number,
  ) => {
    // Dark outline pass
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.quadraticCurveTo(bendX, (shoulderY + handY) * 0.52, handX, handY);
    ctx.stroke();
    // Sleeve upper arm
    ctx.strokeStyle = shirt;
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.quadraticCurveTo(
      bendX,
      (shoulderY + handY) * 0.52,
      (shoulderX + handX) * 0.5,
      (shoulderY + handY) * 0.5,
    );
    ctx.stroke();
    // Skin forearm
    ctx.strokeStyle = SKIN;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo((shoulderX + handX) * 0.5, (shoulderY + handY) * 0.5);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    // Open flailing hand
    ctx.fillStyle = SKIN;
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ellipse(ctx, handX, handY, 3.6, 3.3);
    ctx.fill();
    ctx.stroke();
  };

  const shoulderY = 39 + bob * 0.8;
  drawArm(23, shoulderY, leftHandX, leftHandY, 15);
  drawArm(41, shoulderY, rightHandX, rightHandY, 49);

  // Upper shoulders / shirt peeking above the waterline
  ctx.save();
  ctx.fillStyle = shirt;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ellipse(ctx, 32, 41 + bob * 0.8, 10.5, 7.2);
  ctx.fill();
  ctx.stroke();
  // Subtle shirt shade
  ctx.fillStyle = shirtShade;
  ellipse(ctx, 34, 43 + bob * 0.8, 7.5, 3.8);
  ctx.fill();
  ctx.restore();

  // Bobbing head
  const headY = 29 + bob;
  ctx.save();
  ctx.fillStyle = SKIN;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ellipse(ctx, 32, headY, 8.2, 8.6);
  ctx.fill();
  ctx.stroke();

  // Cheek shadow
  ctx.fillStyle = SKIN_SHADE;
  ellipse(ctx, 34.5, headY + 2.5, 4.2, 3.4);
  ctx.fill();

  // Hair cap
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.arc(32, headY - 1.5, 8.3, Math.PI * 1.05, Math.PI * 1.95);
  ctx.quadraticCurveTo(32, headY - 4.5, 24, headY - 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Panicked wide eyes + open gasping O-mouth
  ctx.fillStyle = '#ffffff';
  ellipse(ctx, 29.2, headY + 0.5, 2.0, 2.2);
  ctx.fill();
  ellipse(ctx, 34.8, headY + 0.5, 2.0, 2.2);
  ctx.fill();
  ctx.fillStyle = OUTLINE;
  ellipse(ctx, 29.2, headY + 0.6, 1.0, 1.1);
  ctx.fill();
  ellipse(ctx, 34.8, headY + 0.6, 1.0, 1.1);
  ctx.fill();
  ctx.fillStyle = '#4a1820';
  ellipse(ctx, 32, headY + 4.4, 2.1, 2.5);
  ctx.fill();
  ctx.restore();

  // Front animated white foam collar & splashing water arcs overlapping the waterline
  ctx.save();
  for (let i = 0; i < 7; i++) {
    const fx = 16 + i * 5.3 + Math.sin(tau + i * 1.4) * 1.8;
    const fy = waterY + 2 + Math.cos(tau * 2 + i * 1.7) * 2.2;
    const r = 3.2 + (i % 3) * 1.1;
    ctx.fillStyle = i % 2 === 0 ? FOAM : WATER_RING;
    ctx.globalAlpha = 0.92;
    ellipse(ctx, fx, fy, r, r * 0.62);
    ctx.fill();
  }
  // Flying splash droplets kicked up by flailing hands
  for (let d = 0; d < 8; d++) {
    const dt = (phase + d / 8) % 1;
    const side = d % 2 === 0 ? -1 : 1;
    const dx = 32 + side * (12 + dt * 17 + (d % 3) * 2);
    const dy = waterY - Math.sin(dt * Math.PI) * (20 + (d % 3) * 5);
    ctx.globalAlpha = Math.sin(dt * Math.PI) * 0.95;
    ctx.fillStyle = d % 3 === 0 ? WATER_RING : FOAM;
    ellipse(ctx, dx, dy, 2.0, 2.3);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Stage 1 explosion (64x64, 8 frames): blinding white-yellow core flash, expanding orange-red
 * fireball rings/lobes, and radiating fiery debris sparks.
 */
export function paintExplosionFire(ctx: CanvasRenderingContext2D, frame: number): void {
  const t = frame / 7;

  // Radiant heat halo kept strictly inside 64x64 cell so edges never clip
  const haloR = Math.min(28, 12 + t * 18);
  const halo = ctx.createRadialGradient(32, 32, 2, 32, 32, haloR);
  halo.addColorStop(0, t < 0.45 ? '#fffff0ee' : '#ffd15cdd');
  halo.addColorStop(0.48, '#ff7718aa');
  halo.addColorStop(0.82, '#cc220044');
  halo.addColorStop(1, '#55080000');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 64, 64);

  // Expanding bright shockwave ring in early frames
  if (t < 0.65) {
    const ringT = t / 0.65;
    ctx.save();
    ctx.globalAlpha = (1 - ringT) * 0.95;
    ctx.strokeStyle = ringT < 0.3 ? '#ffffff' : '#ffcf5c';
    ctx.lineWidth = Math.max(1.2, 4.2 * (1 - ringT));
    ellipse(ctx, 32, 32, 7 + ringT * 19, 6 + ringT * 16);
    ctx.stroke();
    ctx.restore();
  }

  // Dark ember outer fringe on late frames
  if (t > 0.35) {
    const smokeT = (t - 0.35) / 0.65;
    ctx.save();
    ctx.globalAlpha = smokeT * 0.72;
    ctx.fillStyle = '#32221e';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.35;
      const dist = 6 + smokeT * 11;
      ellipse(ctx, 32 + Math.cos(a) * dist, 32 + Math.sin(a) * dist * 0.85 - smokeT * 4, 6.8, 6.2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Expanding multi-lobe orange-red fireball body (all lobes bounded within 4..60)
  const fireFade = Math.max(0, 1 - Math.max(0, t - 0.42) / 0.58);
  if (fireFade > 0.02) {
    const lobeCount = 9;
    for (let i = 0; i < lobeCount; i++) {
      const angle = (i * Math.PI * 2) / lobeCount + (i % 2 ? 0.18 : -0.14);
      const reach = (3 + t * 13.5) * (0.76 + ((i * 5) % 4) * 0.1);
      const lx = 32 + Math.cos(angle) * reach;
      const ly = 32 + Math.sin(angle) * reach * 0.85 - t * 3.5;
      const lr = (6.8 + Math.sin(Math.min(1, t * 1.4) * Math.PI) * 4.4) * (0.65 + fireFade * 0.35);
      ctx.save();
      ctx.globalAlpha = fireFade * (i % 3 === 0 ? 0.96 : 0.88);
      ctx.fillStyle = i % 3 === 0 ? '#ff3b10' : i % 3 === 1 ? '#ff7d14' : '#ffb82e';
      ellipse(ctx, lx, ly, lr, lr * 0.92);
      ctx.fill();
      ctx.restore();
    }
  }

  // Blinding white-yellow core flash + starburst spikes
  if (t < 0.72) {
    const coreFade = 1 - t / 0.72;
    const coreR = (12 - t * 5.5) * (0.6 + coreFade * 0.52);
    ctx.save();
    ctx.globalAlpha = Math.min(1, coreFade * 1.25);
    ctx.fillStyle = t < 0.25 ? '#ffffff' : '#fff5a8';
    ellipse(ctx, 32, 32 - t * 2.5, coreR, coreR * 0.9);
    ctx.fill();

    // Jagged starburst flash rays on opening frames
    if (t < 0.45) {
      const rayFade = 1 - t / 0.45;
      ctx.strokeStyle = '#fff9cc';
      ctx.lineWidth = 2.4 * rayFade;
      ctx.globalAlpha = rayFade;
      for (let r = 0; r < 10; r++) {
        const a = (r * Math.PI * 2) / 10 + 0.1;
        const inner = 5 + t * 7;
        const outer = 16 + t * 11 + (r % 2) * 4;
        ctx.beginPath();
        ctx.moveTo(32 + Math.cos(a) * inner, 32 + Math.sin(a) * inner);
        ctx.lineTo(32 + Math.cos(a) * outer, 32 + Math.sin(a) * outer);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Radiating fiery debris sparks with streaks (kept inside 3..61)
  const sparkCount = 14;
  for (let i = 0; i < sparkCount; i++) {
    const angle = (i * Math.PI * 2) / sparkCount + ((i * 7) % 5) * 0.08;
    const speed = 13 + ((i * 11) % 7) * 1.9;
    const dist = 5 + Math.pow(t, 0.72) * speed;
    const drop = t * t * 7;
    const sx = 32 + Math.cos(angle) * dist;
    const sy = 32 + Math.sin(angle) * dist * 0.85 + drop - t * 4;
    const prevDist = Math.max(2, dist - 4.5);
    const px = 32 + Math.cos(angle) * prevDist;
    const py = 32 + Math.sin(angle) * prevDist * 0.85 + drop * 0.7 - t * 3.5;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - t * 0.86);
    ctx.strokeStyle = i % 3 === 0 ? '#fff6b0' : i % 3 === 1 ? '#ff9d2e' : '#ff4d14';
    ctx.lineWidth = i % 2 === 0 ? 2.2 : 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ellipse(ctx, sx, sy, 1.3, 1.3);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Stage 2 explosion (64x64, 8 frames): billowing dark charcoal/black smoke plume rising and
 * dissipating upward, with warm orange under-lighting from the dying fireball on early frames.
 */
export function paintExplosionSmoke(ctx: CanvasRenderingContext2D, frame: number): void {
  const t = frame / 7;
  const puffCount = 9;
  const baseAlpha = Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5) * (1 - t * 0.65);

  for (let i = 0; i < puffCount; i++) {
    const angle = (i * Math.PI * 2) / puffCount + t * 0.35;
    const spread = (3.5 + t * 11.5) * (0.62 + ((i * 3) % 4) * 0.13);
    const px = 32 + Math.cos(angle) * spread;
    const py = 36 - t * 11 + Math.sin(angle) * spread * 0.72 - (i % 3) * 2.5;
    const pr = (7.2 + t * 4.8) * (0.76 + (i % 3) * 0.14);

    ctx.save();
    ctx.globalAlpha = Math.max(0.12, baseAlpha * (i % 2 === 0 ? 0.96 : 0.86));
    // Rich dark soot-black to charcoal-grey smoke puffs
    ctx.fillStyle = i % 3 === 0 ? '#141519' : i % 3 === 1 ? '#282b33' : '#404550';
    ellipse(ctx, px, py, pr, pr * 0.88);
    ctx.fill();

    // Soft highlight rim on top edge of each smoke puff
    ctx.globalAlpha = Math.max(0.05, baseAlpha * 0.34);
    ctx.fillStyle = '#6c7280';
    ellipse(ctx, px - pr * 0.18, py - pr * 0.24, pr * 0.52, pr * 0.42);
    ctx.fill();
    ctx.restore();
  }

  // Warm orange ember glow lighting the underside of the rising smoke column on early frames
  if (t < 0.5) {
    const glowFade = 1 - t / 0.5;
    ctx.save();
    ctx.globalAlpha = glowFade * 0.58;
    const under = ctx.createRadialGradient(32, 43 - t * 6, 2, 32, 41 - t * 6, 15);
    under.addColorStop(0, '#ff8822');
    under.addColorStop(0.55, '#c4340888');
    under.addColorStop(1, '#20080000');
    ctx.fillStyle = under;
    ellipse(ctx, 32, 41 - t * 6, 15, 10);
    ctx.fill();
    ctx.restore();
  }
}
