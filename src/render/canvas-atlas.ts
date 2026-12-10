import type { PageFrame, SpritePages } from './sprite-pages';
import { spriteAnchorScreenShift } from './ground-anchor';
import { cpuBackedCopy } from './cpu-canvas';

export type CanvasAtlas = SpritePages;

/** Resolves a key (`name` or `name#frame`) to its frame and page image, or null when either is missing. */
function resolveFrame(atlas: CanvasAtlas, key: string, frameIndex?: number) {
  const hash = key.lastIndexOf('#');
  const spriteName = hash < 0 ? key : key.slice(0, hash);
  const selectedFrame = frameIndex ?? (hash < 0 ? 0 : Number(key.slice(hash + 1)));
  const entry = atlas.resolve(spriteName);
  const frame = entry?.frames[selectedFrame] ?? entry?.frames[0];
  const image = frame && atlas.pageImage(frame.page);
  if (!entry || !frame || !image) return null;
  return { entry, frame, image };
}

/**
 * Draws a native-size sprite frame with its anchor pixel on (x, y) in the current transform.
 * A key ending in `#n` selects animation frame n.
 */
export function drawAnchoredSprite(
  ctx: CanvasRenderingContext2D,
  atlas: CanvasAtlas,
  key: string,
  x: number,
  y: number,
  frameIndex?: number,
): boolean {
  const found = resolveFrame(atlas, key, frameIndex);
  if (!found) return false;
  const { entry, frame, image } = found;
  const scale = entry.pixelScale ?? 1;
  const width = frame.width / scale;
  const height = frame.height / scale;
  const dx = scale === 1 ? Math.round(x - entry.anchor.x) : x - entry.anchor.x / scale;
  const dy = scale === 1 ? Math.round(y - entry.anchor.y) : y - entry.anchor.y / scale;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, frame.x, frame.y, frame.width, frame.height, dx, dy, width, height);
  ctx.restore();
  return true;
}

const GHOST_ALPHA = 0.55;
const REFUSED_TINT = 'rgba(232, 40, 32, 0.6)';
// The depth surface can replay canvas draws after the sprite list has been submitted.
const ghostFrames = new WeakMap<PageFrame, Partial<Record<'ok' | 'refused', HTMLCanvasElement>>>();

/**
 * Draws a native-size sprite as a translucent placement preview, anchored like drawAnchoredSprite.
 * A refused preview keeps the sprite's shape and is tinted red.
 */
export function drawGhostSprite(
  ctx: CanvasRenderingContext2D,
  atlas: CanvasAtlas,
  key: string,
  x: number,
  y: number,
  tone: 'ok' | 'refused',
  width?: number,
  height?: number,
): boolean {
  const found = resolveFrame(atlas, key);
  if (!found) return false;
  const { entry, frame, image } = found;
  const scale = entry.pixelScale ?? 1;
  const renderedWidth = width ?? frame.width / scale;
  const renderedHeight = height ?? frame.height / scale;
  let cached = ghostFrames.get(frame);
  if (!cached) ghostFrames.set(frame, (cached = {}));
  let pixels = cached[tone];
  if (!pixels) {
    pixels = document.createElement('canvas');
    pixels.width = frame.width;
    pixels.height = frame.height;
    const sprite = pixels.getContext('2d');
    if (!sprite) return false;
    sprite.drawImage(
      image,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      0,
      0,
      frame.width,
      frame.height,
    );
    if (tone === 'refused') {
      sprite.globalCompositeOperation = 'source-atop';
      sprite.fillStyle = REFUSED_TINT;
      sprite.fillRect(0, 0, frame.width, frame.height);
    }
    pixels = cpuBackedCopy(pixels);
    cached[tone] = pixels;
  }
  ctx.save();
  ctx.globalAlpha *= GHOST_ALPHA;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    pixels,
    0,
    0,
    frame.width,
    frame.height,
    x - renderedWidth / 2 + spriteAnchorScreenShift(frame.width, entry.anchor.x, renderedWidth),
    y - (entry.anchor.y / frame.height) * renderedHeight,
    renderedWidth,
    renderedHeight,
  );
  ctx.restore();
  return true;
}

/**
 * Fills the unit tile diamond with a square tile-space texture frame (u along +x, v along +y),
 * with the diamond's top vertex at (x, y) in the current transform.
 */
export function drawTileTexture(
  ctx: CanvasRenderingContext2D,
  atlas: CanvasAtlas,
  key: string,
  frameIndex: number,
  x: number,
  y: number,
  tileWidth: number,
  tileHeight: number,
  cornerLifts?: readonly [number, number, number, number],
): boolean {
  const entry = atlas.resolve(key);
  const frame = entry?.frames[frameIndex % (entry?.frames.length || 1)];
  const image = frame && atlas.pageImage(frame.page);
  if (!entry || !frame || !image) return false;
  drawTileFrame(ctx, image, frame, x, y, tileWidth, tileHeight, cornerLifts);
  return true;
}

/** Draws a square frame onto the projected terrain tile. */
export function drawTileFrame(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  frame: PageFrame,
  x: number,
  y: number,
  tileWidth: number,
  tileHeight: number,
  cornerLifts?: readonly [number, number, number, number],
): void {
  if (cornerLifts) {
    const halfWidth = tileWidth / 2;
    const halfHeight = tileHeight / 2;
    const top = [x, y - cornerLifts[0]];
    const right = [x + halfWidth, y + halfHeight - cornerLifts[1]];
    const bottom = [x, y + tileHeight - cornerLifts[2]];
    const left = [x - halfWidth, y + halfHeight - cornerLifts[3]];
    const { width, height } = frame;
    drawTextureTriangle(
      ctx,
      image,
      frame,
      [
        [0, 0],
        [width, 0],
        [0, height],
      ],
      [top, right, left],
    );
    drawTextureTriangle(
      ctx,
      image,
      frame,
      [
        [width, 0],
        [width, height],
        [0, height],
      ],
      [right, bottom, left],
    );
    return;
  }
  ctx.save();
  ctx.transform(
    tileWidth / 2 / frame.width,
    tileHeight / 2 / frame.width,
    -tileWidth / 2 / frame.height,
    tileHeight / 2 / frame.height,
    x,
    y,
  );
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    0,
    0,
    frame.width,
    frame.height,
  );
  ctx.restore();
}

/** Affine-maps a triangle of the atlas frame into the current Canvas2D view. */
export function drawTextureTriangle(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  frame: PageFrame,
  source: readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ],
  target: readonly [ArrayLike<number>, ArrayLike<number>, ArrayLike<number>],
): void {
  const clip = new Path2D();
  clip.moveTo(target[0][0]!, target[0][1]!);
  clip.lineTo(target[1][0]!, target[1][1]!);
  clip.lineTo(target[2][0]!, target[2][1]!);
  clip.closePath();
  ctx.save();
  ctx.clip(clip);
  ctx.imageSmoothingEnabled = false;

  const [sourceOrigin, sourceX, sourceY] = source;
  const [targetOrigin, targetX, targetY] = target;
  const sourceDxX = sourceX[0] - sourceOrigin[0];
  const sourceDxY = sourceX[1] - sourceOrigin[1];
  const sourceDyX = sourceY[0] - sourceOrigin[0];
  const sourceDyY = sourceY[1] - sourceOrigin[1];
  const determinant = sourceDxX * sourceDyY - sourceDyX * sourceDxY;
  const targetDxX = targetX[0]! - targetOrigin[0]!;
  const targetDxY = targetX[1]! - targetOrigin[1]!;
  const targetDyX = targetY[0]! - targetOrigin[0]!;
  const targetDyY = targetY[1]! - targetOrigin[1]!;
  const a = (targetDxX * sourceDyY - targetDyX * sourceDxY) / determinant;
  const c = (sourceDxX * targetDyX - sourceDyX * targetDxX) / determinant;
  const b = (targetDxY * sourceDyY - targetDyY * sourceDxY) / determinant;
  const d = (sourceDxX * targetDyY - sourceDyX * targetDxY) / determinant;
  const e = targetOrigin[0]! - a * sourceOrigin[0] - c * sourceOrigin[1];
  const f = targetOrigin[1]! - b * sourceOrigin[0] - d * sourceOrigin[1];
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(
    image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    0,
    0,
    frame.width,
    frame.height,
  );
  ctx.restore();
}

/**
 * Draws one atlas frame stretched to `width` x `height`, horizontally centred on `x` with the
 * sprite's anchor row on `y`, matching how the WebGL renderer places boxed sprites.
 */
export function drawBoxedSprite(
  ctx: CanvasRenderingContext2D,
  atlas: CanvasAtlas,
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  const [key, frameText] = name.split('#');
  const entry = atlas.resolve(key);
  if (!entry || entry.frames.length === 0) return false;
  const count = entry.frames.length;
  const frame = entry.frames[(((Number(frameText ?? 0) % count) + count) % count) | 0];
  const image = atlas.pageImage(frame.page);
  if (!image) return false;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    image,
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    x - width / 2 + spriteAnchorScreenShift(frame.width, entry.anchor.x, width),
    y - (entry.anchor.y / frame.height) * height,
    width,
    height,
  );
  ctx.restore();
  return true;
}
