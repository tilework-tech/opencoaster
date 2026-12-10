import { DepthComposite, compositeFrame } from './depth-composite';
import type { CompositeFrame, PaintTexture } from './depth-composite';
import type { PaintTriangle } from './trench-paint';
import { FIRST_INSTANCE_OBJECT_ID, GROUND_OBJECT_ID, objectKind } from './object-kinds';
import type { OracleSprite, OracleTriangle } from './occlusion-oracle';
import type { PageImage, SpritePages } from './sprite-pages';

/** Canvas transform of world-screen pixels onto the backing buffer: uniform scale plus offset. */
export interface SurfaceTransform {
  scale: number;
  x: number;
  y: number;
}

/**
 * A Canvas2D context wrapper that orders world sprites per pixel by world height (docs.md,
 * "Occlusion model"). Outside `compose` it forwards everything to the real context. Inside,
 * every atlas `drawImage` is depth-composited at the current `anchorHeight` into the frame's
 * pixels, and any other drawing (procedural fallbacks, tinted previews) is replayed on top
 * after the composite is written back.
 */
export class DepthSurface {
  /** World height, in levels, of the ground pivot of the next sprite drawn. */
  anchorHeight = 0;
  /** Packed RGB palette for the next sprite; zero uses the atlas colours. */
  spriteTint = 0;
  readonly context: CanvasRenderingContext2D;
  private readonly target = new DepthComposite();
  private composing = false;
  private transform: SurfaceTransform = { scale: 1, x: 0, y: 0 };
  private alpha = 1;
  private readonly alphaStack: number[] = [];
  private deferred: (() => void)[] = [];
  private nextId = 0;
  private sprites: OracleSprite[] = [];
  private kinds = new Map<number, string>();
  private pageOf = new Map<PageImage, number>();
  private pageOfVersion = -1;
  /**
   * Decoded frames with the colour and height page images they were read from. A page load or
   * eviction elsewhere leaves these valid; an entry is read again only when its own page images
   * change.
   */
  private readonly frames = new Map<
    string,
    { page: number; frame: CompositeFrame | null; colour?: PageImage; heights?: PageImage }
  >();
  private readonly frameKeys = new Map<string, string>();
  private readonly framePixelScale = new Map<string, number>();
  private framesVersion = -1;
  private readonly scratch: HTMLCanvasElement | OffscreenCanvas | null;

  constructor(
    private readonly real: CanvasRenderingContext2D,
    private readonly pages: SpritePages,
  ) {
    this.scratch =
      typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(1, 1)
        : typeof document === 'object'
          ? document.createElement('canvas')
          : null;
    this.context = new Proxy(real, {
      get: (target, property) => {
        if (!this.composing) {
          const value = Reflect.get(target, property, target) as unknown;
          return typeof value === 'function' ? value.bind(target) : value;
        }
        return this.composingGet(property);
      },
      set: (target, property, value) => {
        if (!this.composing) return Reflect.set(target, property, value, target);
        if (property === 'globalAlpha') this.alpha = Number(value);
        this.deferred.push(() => Reflect.set(target, property, value, target));
        return true;
      },
    });
  }

  /** Whether the real context can be read back, which compositing needs. */
  get available(): boolean {
    return typeof this.real.getImageData === 'function' && this.scratch !== null;
  }

  /**
   * Starts compositing over what the real context already shows (the painted ground), with
   * `ground` giving that ground's height per pixel. Ground heights are reused while `groundKey`
   * (the view and map) is unchanged. With `recordIds`, ids are kept per pixel and every
   * composited sprite is recorded for the occlusion oracle.
   */
  compose(
    width: number,
    height: number,
    transform: SurfaceTransform,
    groundKey: string,
    ground: () => readonly OracleTriangle[],
    recordIds = false,
    paint?: () => readonly PaintTriangle[],
  ): void {
    const image = this.real.getImageData(0, 0, width, height);
    this.image = image;
    this.target.begin(width, height, image.data, recordIds);
    const key = `${groundKey}:${width}:${height}:${recordIds}`;
    if (this.savedGround && this.savedGroundKey === key)
      this.target.restoreGround(this.savedGround);
    else {
      this.target.ground(ground());
      this.savedGround = this.target.saveGround();
      this.savedGroundKey = key;
    }
    if (paint) {
      const triangles = paint();
      if (triangles.length > 0)
        this.target.paint(triangles, {
          floor: this.texture('terrain/trench/floor'),
          wall: this.texture('terrain/trench/wall'),
          arch: this.texture('terrain/trench/arch'),
        });
    }
    this.transform = transform;
    this.alpha = 1;
    this.spriteTint = 0;
    this.alphaStack.length = 0;
    this.deferred = [];
    this.nextId = recordIds ? FIRST_INSTANCE_OBJECT_ID : 0;
    this.sprites = [];
    this.kinds = new Map();
    this.composing = true;
  }

  /** Composites a solid world quad using the same height test as ground and atlas sprites. */
  solidQuad(points: readonly OracleTriangle['a'][], rgb: number, alpha: number): void {
    const { scale, x, y } = this.transform;
    const [a, b, c, d] = points.map((p) => ({
      x: p.x * scale + x,
      y: p.y * scale + y,
      height: p.height,
    }));
    const id = GROUND_OBJECT_ID;
    const rgba = (255 << 24) | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16);
    this.target.ground(
      [
        { a, b, c: d, id },
        { a: b, b: c, c: d, id },
      ],
      rgba,
      alpha,
    );
  }

  /** Depth-tests a procedural translucent effect without adding a pickable object. */
  effectSprite(
    frame: CompositeFrame,
    sx: number,
    sy: number,
    width: number,
    height: number,
    anchorHeight: number,
    heightScale: number,
    alpha: number,
  ): void {
    const { scale, x, y } = this.transform;
    this.target.sprite(
      frame,
      {
        id: 0,
        left: (sx - width / 2) * scale + x,
        top: (sy - height / 2) * scale + y,
        width: width * scale,
        height: height * scale,
        anchorHeight,
        heightScale,
      },
      alpha,
    );
  }

  /** Writes the composite back to the canvas, then replays the drawing that could not join it. */
  finish(shadow?: (image: ImageData, heights: Float32Array) => void): void {
    if (!this.composing || !this.image) return;
    this.composing = false;
    shadow?.(this.image, this.target.heights);
    this.real.putImageData(this.image, 0, 0);
    this.real.save();
    this.real.setTransform(
      this.transform.scale,
      0,
      0,
      this.transform.scale,
      this.transform.x,
      this.transform.y,
    );
    for (const draw of this.deferred) draw();
    this.real.restore();
    this.deferred = [];
    this.image = null;
  }

  /** Ids, recorded sprites and kinds of the last composite started with `recordIds`. */
  capture(): { ids: Int32Array; sprites: OracleSprite[]; kinds: Map<number, string> } {
    return { ids: this.target.ids ?? new Int32Array(0), sprites: this.sprites, kinds: this.kinds };
  }

  private image: ImageData | null = null;
  private savedGround: ReturnType<DepthComposite['saveGround']> | null = null;
  private savedGroundKey = '';

  private composingGet(property: string | symbol): unknown {
    const real = this.real;
    switch (property) {
      case 'drawImage':
        return (...args: unknown[]) => {
          if (args.length === 9 && this.drawSprite(args)) return;
          this.deferred.push(() => (real.drawImage as (...a: unknown[]) => void).apply(real, args));
        };
      case 'save':
        return () => {
          this.alphaStack.push(this.alpha);
          this.deferred.push(() => real.save());
        };
      case 'restore':
        return () => {
          this.alpha = this.alphaStack.pop() ?? 1;
          this.deferred.push(() => real.restore());
        };
      case 'globalAlpha':
        return this.alpha;
    }
    const value = Reflect.get(real, property, real) as unknown;
    if (typeof value !== 'function') return value;
    return (...args: unknown[]) => {
      this.deferred.push(() => (value as (...a: unknown[]) => unknown).apply(real, args));
    };
  }

  private drawSprite(args: unknown[]): boolean {
    const [image, sx, sy, sw, sh, dx, dy, dw, dh] = args as [
      PageImage,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const page = this.pageIndex(image);
    if (page < 0) return false;
    const frame = this.frame(page, sx, sy, sw, sh);
    if (!frame) return false;
    const { scale, x, y } = this.transform;
    const id = this.target.ids ? this.nextId++ : 0;
    const pixelScale = this.framePixelScale.get(`${page}:${sx}:${sy}`) ?? 1;
    const placement = {
      id,
      left: dx * scale + x,
      top: dy * scale + y,
      width: dw * scale,
      height: dh * scale,
      anchorHeight: this.anchorHeight,
      heightScale: (dh * pixelScale) / sh,
    };
    this.target.sprite(frame, placement, this.alpha, this.spriteTint);
    if (this.target.ids && this.alpha >= 1) {
      this.sprites.push({
        ...placement,
        page,
        frame: { x: sx, y: sy, width: sw, height: sh },
      });
      this.kinds.set(id, objectKind(this.frameKeys.get(`${page}:${sx}:${sy}`) ?? ''));
    }
    return true;
  }

  private pageIndex(image: PageImage): number {
    if (this.pageOfVersion !== this.pages.version) {
      this.pageOf = new Map();
      for (const [page, loaded] of this.pages.loadedPages) this.pageOf.set(loaded, page);
      this.pageOfVersion = this.pages.version;
    }
    return this.pageOf.get(image) ?? -1;
  }

  /** The colour texels of the first frame of a sprite, or null until its page has loaded. */
  private texture(name: string): PaintTexture | null {
    if (this.texturesVersion !== this.pages.version) {
      this.textures.clear();
      this.texturesVersion = this.pages.version;
    }
    const cached = this.textures.get(name);
    if (cached !== undefined) return cached;
    const frame = this.pages.resolve(name)?.frames[0];
    const image = frame && this.pages.pageImage(frame.page);
    if (!frame || !image || !this.scratch) return null;
    const texels = this.readRegion(image, frame.x, frame.y, frame.width, frame.height);
    const texture = {
      width: frame.width,
      height: frame.height,
      colour: new Uint32Array(texels.buffer, texels.byteOffset, frame.width * frame.height),
    };
    this.textures.set(name, texture);
    return texture;
  }

  private readonly textures = new Map<string, PaintTexture | null>();
  private texturesVersion = -1;

  /** The decoded texels of one atlas frame, read once from its colour and height pages. */
  private frame(page: number, x: number, y: number, width: number, height: number) {
    if (this.framesVersion !== this.pages.version) this.indexFrames();
    this.pages.markWorldPage(page);
    const key = `${page}:${x}:${y}:${width}:${height}`;
    const colour = this.pages.pageImage(page);
    const heights = this.pages.pageHeights(page);
    const cached = this.frames.get(key);
    if (cached && cached.colour === colour && cached.heights === heights) return cached.frame;
    if (colour && !heights) {
      this.pages.requestPageHeights(page);
      return null;
    }
    let decoded: CompositeFrame | null = null;
    if (colour && heights && this.scratch) {
      decoded = compositeFrame(
        {
          width,
          height,
          colour: this.readRegion(colour, x, y, width, height),
          heights: this.readRegion(heights, x, y, width, height),
        },
        { x: 0, y: 0, width, height },
      );
    }
    this.frames.set(key, { page, frame: decoded, colour, heights });
    return decoded;
  }

  private readRegion(
    image: PageImage,
    x: number,
    y: number,
    width: number,
    height: number,
  ): Uint8ClampedArray {
    const canvas = this.scratch!;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d') as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    context.clearRect(0, 0, width, height);
    context.drawImage(image, x, y, width, height, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  }

  private indexFrames(): void {
    // Drop only frames whose pages were evicted or replaced, so memory follows resident pages.
    for (const [key, entry] of this.frames)
      if (
        entry.colour !== this.pages.pageImage(entry.page) ||
        entry.heights !== this.pages.pageHeights(entry.page)
      )
        this.frames.delete(key);
    this.frameKeys.clear();
    this.framePixelScale.clear();
    const manifest = this.pages.spriteEntries;
    for (const [name, entry] of manifest) {
      if (entry.category === 'ride-thumbs') continue;
      const pixelScale = entry.pixelScale ?? 1;
      entry.frames.forEach((frame, index) => {
        const key = `${frame.page}:${frame.x}:${frame.y}`;
        this.frameKeys.set(key, `${name}#${index}`);
        if (pixelScale !== 1) this.framePixelScale.set(key, pixelScale);
      });
    }
    this.framesVersion = this.pages.version;
  }
}
