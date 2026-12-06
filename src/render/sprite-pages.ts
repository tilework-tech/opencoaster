import { spriteAssetBase } from '../sprite-assets';

export interface PageFrame {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpriteEntry {
  category: string;
  frames: PageFrame[];
  anchor: { x: number; y: number };
  footprint: { width: number; height: number };
  /** Drawn at frame size (divided by `pixelScale`) with the anchor on the projected point. */
  native?: boolean;
  /** Baked pixel density relative to the 64x32 logical tile grid (default 1). */
  pixelScale?: number;
}

export interface SpritePageInfo {
  file: string;
  /** Height page laid out like `file` (see height-encoding.ts and docs.md "Occlusion model"). */
  depthFile: string;
  width: number;
  height: number;
  category: string;
}

export interface SpritePageManifest {
  pages: SpritePageInfo[];
  categories: Record<string, { lazy: boolean; pages: number[] }>;
  sprites: Record<string, SpriteEntry>;
}

export type PageImage = ImageBitmap;

export interface SpritePageSource {
  manifest(url: string, reload?: boolean): Promise<SpritePageManifest>;
  image(url: string, reload?: boolean): Promise<PageImage>;
}

export interface SpritePagesOptions {
  /** Max concurrent fetch + createImageBitmap decodes in flight. */
  maxConcurrentLoads?: number;
  /** Max resident lazy color atlas ImageBitmaps before LRU eviction calls bitmap.close(). */
  maxLazyColorPages?: number;
  /** Max resident lazy height atlas ImageBitmaps before LRU eviction calls bitmap.close(). */
  maxLazyHeightPages?: number;
}

export interface SpritePagesMemoryStats {
  colorPages: number;
  lazyColorPages: number;
  heightPages: number;
  lazyHeightPages: number;
  evictedPages: number;
  inFlightLoads: number;
  queuedLoads: number;
}

const RETRY_DELAY_MS = 2_000;
const DEFAULT_MAX_CONCURRENT_LOADS = 4;
/** Max resident preview-only (non-world-park) lazy color ImageBitmaps before category LRU eviction. */
const DEFAULT_MAX_LAZY_COLOR_PAGES = 8;
/** Max resident non-world lazy height ImageBitmaps before LRU eviction. */
const DEFAULT_MAX_LAZY_HEIGHT_PAGES = 16;

const browserSource: SpritePageSource = {
  async manifest(url, reload) {
    const response = await fetch(url, { cache: reload ? 'reload' : 'default' });
    if (!response.ok) throw new Error(`Sprite manifest request failed: ${response.status}`);
    return (await response.json()) as SpritePageManifest;
  },
  async image(url, reload) {
    const response = await fetch(url, { cache: reload ? 'reload' : 'default' });
    if (!response.ok) throw new Error(`Sprite page request failed: ${response.status}`);
    // Height pages hold packed integers: decode them byte-exact.
    return createImageBitmap(await response.blob(), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
  },
};

interface QueuedLoad {
  priority: number;
  run: () => Promise<void>;
}

/**
 * Atlas pages shared by both renderers and 2D menu previews.
 *
 * - Eager categories load color pages at start; lazy categories load color pages on demand.
 * - Height (`.depth.png`) pages are NEVER loaded by `requestCategory()` or `resolve()` — they
 *   are fetched lazily via `requestPageHeights(page)` only when WebGL2 or Canvas2D draws that
 *   page in the park viewport. 2D menu previews never touch depth pages.
 * - Loads are concurrency-limited and priority-queued, notifications are batched per animation
 *   frame, and unused lazy `ImageBitmap`s are evicted via LRU with `bitmap.close()`.
 */
export class SpritePages {
  private manifest: SpritePageManifest | null = null;
  private readonly images = new Map<number, PageImage>();
  private readonly heights = new Map<number, PageImage>();
  private readonly loaded = new Set<string>();
  private readonly requested = new Set<string>();
  private readonly retryAfter = new Map<string, number>();
  private readonly heightRequested = new Set<number>();
  private readonly heightRetryAfter = new Map<number, number>();
  private manifestRetryAfter = 0;
  private readonly listeners = new Set<() => void>();
  private started = false;
  /** Bumped whenever a color or height page arrives (or is evicted), so renderers re-sync. */
  version = 0;

  private readonly maxConcurrentLoads: number;
  private readonly maxLazyColorPages: number;
  private readonly maxLazyHeightPages: number;
  private inFlightLoads = 0;
  private readonly loadQueue: QueuedLoad[] = [];
  private notifyScheduled = false;

  /** Access sequence for LRU ordering (higher = more recently used). */
  private useClock = 0;
  private readonly colorUse = new Map<number, number>();
  private readonly heightUse = new Map<number, number>();
  private readonly categoryUse = new Map<string, number>();
  /** Pages and categories actively drawn by the live park viewport; never evicted by menus. */
  private readonly worldPages = new Set<number>();
  private readonly worldCategories = new Set<string>();
  /** Categories loaded in the current frame wave; protected until listeners draw and cache them. */
  private readonly pendingEvictProtect = new Set<string>();
  private evictedPages = 0;

  constructor(
    private readonly baseUrl: string = spriteAssetBase(),
    private readonly source: SpritePageSource = browserSource,
    options: SpritePagesOptions = {},
  ) {
    this.maxConcurrentLoads = options.maxConcurrentLoads ?? DEFAULT_MAX_CONCURRENT_LOADS;
    this.maxLazyColorPages = options.maxLazyColorPages ?? DEFAULT_MAX_LAZY_COLOR_PAGES;
    this.maxLazyHeightPages = options.maxLazyHeightPages ?? DEFAULT_MAX_LAZY_HEIGHT_PAGES;
  }

  /** Fetches the manifest and the eager categories; safe to call every frame. */
  start(): void {
    if (this.manifest) {
      for (const [category] of this.retryAfter) {
        if (!this.manifest.categories[category]?.lazy) this.requestCategory(category, 'high');
      }
      return;
    }
    if (this.started || Date.now() < this.manifestRetryAfter) return;
    this.started = true;
    void this.loadManifest().catch(() => {
      this.manifestRetryAfter = Date.now() + RETRY_DELAY_MS;
      this.started = false;
    });
  }

  /** Installs an already-fetched manifest and page images (used by the loader and tests). */
  install(
    manifest: SpritePageManifest,
    images: ReadonlyMap<number, PageImage>,
    heights: ReadonlyMap<number, PageImage> = new Map(),
  ): void {
    this.manifest = manifest;
    this.started = true;
    this.loaded.clear();
    this.images.clear();
    this.heights.clear();
    this.colorUse.clear();
    this.heightUse.clear();
    for (const [category, info] of Object.entries(manifest.categories)) {
      if (info.pages.every((page) => images.has(page))) this.loaded.add(category);
    }
    for (const [page, image] of images) {
      this.images.set(page, image);
      this.colorUse.set(page, ++this.useClock);
    }
    for (const [page, image] of heights) {
      this.heights.set(page, image);
      this.heightUse.set(page, ++this.useClock);
    }
    this.version++;
  }

  get pageInfos(): readonly SpritePageInfo[] {
    return this.manifest?.pages ?? [];
  }

  pageImage(page: number): PageImage | undefined {
    const image = this.images.get(page);
    if (image) this.colorUse.set(page, ++this.useClock);
    return image;
  }

  /** The height page of a loaded atlas page (loaded on demand via `requestPageHeights`). */
  pageHeights(page: number): PageImage | undefined {
    const image = this.heights.get(page);
    if (image) this.heightUse.set(page, ++this.useClock);
    return image;
  }

  /** Every sprite in the manifest, loaded or not. */
  get spriteEntries(): [string, SpriteEntry][] {
    return Object.entries(this.manifest?.sprites ?? {});
  }

  get loadedPages(): ReadonlyMap<number, PageImage> {
    return this.images;
  }

  isLoaded(category: string): boolean {
    return this.loaded.has(category);
  }

  /** True while the manifest or any color/height page request is still loading or queued. */
  hasPendingLoads(): boolean {
    return (
      (!this.manifest && this.started) ||
      this.requested.size > 0 ||
      this.heightRequested.size > 0 ||
      this.inFlightLoads > 0 ||
      this.loadQueue.length > 0
    );
  }

  /** Number of lazy categories currently being fetched/decoded. */
  get inFlightCategoryCount(): number {
    return this.requested.size;
  }

  /** Resets the active park's pinned world-page set when loading a new park/map. */
  resetWorldPages(): void {
    this.worldPages.clear();
    this.worldCategories.clear();
  }

  /** Marks an atlas page as actively drawn by the live park viewport (protected from preview LRU). */
  markWorldPage(page: number): void {
    this.worldPages.add(page);
    const category = this.manifest?.pages[page]?.category;
    if (category) {
      this.worldCategories.add(category);
      this.categoryUse.set(category, ++this.useClock);
    }
    if (this.images.has(page)) this.colorUse.set(page, ++this.useClock);
    if (this.heights.has(page)) this.heightUse.set(page, ++this.useClock);
  }

  /** Returns resident atlas page and eviction counters for telemetry and tests. */
  memoryStats(): SpritePagesMemoryStats {
    let lazyColorPages = 0;
    for (const page of this.images.keys()) {
      if (this.isLazyPage(page)) lazyColorPages++;
    }
    let lazyHeightPages = 0;
    for (const page of this.heights.keys()) {
      if (this.isLazyPage(page)) lazyHeightPages++;
    }
    return {
      colorPages: this.images.size,
      lazyColorPages,
      heightPages: this.heights.size,
      lazyHeightPages,
      evictedPages: this.evictedPages,
      inFlightLoads: this.inFlightLoads,
      queuedLoads: this.loadQueue.length,
    };
  }

  /** Subscribes to page arrivals; returns the unsubscribe function. */
  onPagesLoaded(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * The sprite entry when its category's color pages are loaded. Looking up a sprite of an
   * unloaded category starts loading that category's color pages and returns undefined.
   */
  resolve(name: string, priority: 'high' | 'normal' = 'normal'): SpriteEntry | undefined {
    if (!this.manifest) this.start();
    const entry = this.manifest?.sprites[name];
    if (!entry) return undefined;
    if (this.loaded.has(entry.category)) {
      const stamp = ++this.useClock;
      this.categoryUse.set(entry.category, stamp);
      for (const frame of entry.frames) {
        if (this.images.has(frame.page)) this.colorUse.set(frame.page, stamp);
      }
      return entry;
    }
    if (priority === 'high') this.requestCategory(entry.category, 'high');
    else this.requestCategory(entry.category);
    return undefined;
  }

  /**
   * Starts loading a category's color pages if they are not loaded or in flight.
   * Height (`.depth.png`) pages are NOT fetched here — call `requestPageHeights(page)` when a
   * world renderer actually needs depth occlusion for a page.
   */
  requestCategory(category: string, priority: 'high' | 'normal' = 'normal'): void {
    const info = this.manifest?.categories[category];
    if (
      !info ||
      this.loaded.has(category) ||
      this.requested.has(category) ||
      Date.now() < (this.retryAfter.get(category) ?? 0)
    )
      return;
    this.requested.add(category);
    const rank = priority === 'high' || !info.lazy ? 0 : 1;
    void this.loadCategoryColor(category, info.pages, rank)
      .catch(() => this.retryAfter.set(category, Date.now() + RETRY_DELAY_MS))
      .finally(() => this.requested.delete(category));
  }

  /**
   * Starts loading the depth/height page for `page` on demand.
   * Called only by world renderers (WebGL2Renderer / DepthSurface), never by 2D menu previews.
   */
  requestPageHeights(page: number): void {
    const info = this.manifest?.pages[page];
    if (
      !info ||
      !info.depthFile ||
      this.heights.has(page) ||
      this.heightRequested.has(page) ||
      Date.now() < (this.heightRetryAfter.get(page) ?? 0)
    )
      return;
    this.heightRequested.add(page);
    const reload = this.heightRetryAfter.has(page);
    void this.enqueueImageLoad(0, async () => {
      const image = await this.source.image(`${this.baseUrl}${info.depthFile}`, reload);
      if (image.width !== info.width || image.height !== info.height) {
        image.close();
        throw new Error(
          `Sprite height page dimensions do not match the manifest: ${info.depthFile}`,
        );
      }
      this.heights.set(page, image);
      this.heightUse.set(page, ++this.useClock);
      this.heightRetryAfter.delete(page);
      this.evictLazyHeightPages();
      this.version++;
      this.scheduleNotify();
    })
      .catch(() => this.heightRetryAfter.set(page, Date.now() + RETRY_DELAY_MS))
      .finally(() => this.heightRequested.delete(page));
  }

  private isLazyPage(page: number): boolean {
    const info = this.manifest?.pages[page];
    if (!info) return false;
    return this.manifest?.categories[info.category]?.lazy ?? false;
  }

  private isWorldPinned(page: number): boolean {
    if (this.worldPages.has(page)) return true;
    const category = this.manifest?.pages[page]?.category;
    return category !== undefined && this.worldCategories.has(category);
  }

  /**
   * Evicts whole least-recently-used preview-only (non-world-pinned) lazy categories via
   * `bitmap.close()` so browsing all 70+ rides stays strictly bounded in memory without ever
   * breaking a partial category or thrashing active park pages.
   */
  evictPreviewPages(protectCategories?: ReadonlySet<string>): void {
    const manifest = this.manifest;
    if (!manifest) return;
    let previewColorCount = 0;
    const categoryPages = new Map<string, number[]>();
    for (const page of this.images.keys()) {
      if (!this.isLazyPage(page) || this.isWorldPinned(page)) continue;
      const category = manifest.pages[page]!.category;
      previewColorCount++;
      let list = categoryPages.get(category);
      if (!list) {
        list = [];
        categoryPages.set(category, list);
      }
      list.push(page);
    }
    if (previewColorCount <= this.maxLazyColorPages) return;
    const candidates = [...categoryPages.entries()]
      .filter(
        ([category]) =>
          !this.requested.has(category) &&
          !this.worldCategories.has(category) &&
          !protectCategories?.has(category),
      )
      .map(([category, pages]) => ({
        category,
        pages,
        lastUse: this.categoryUse.get(category) ?? 0,
      }))
      .sort((a, b) => a.lastUse - b.lastUse);

    for (const { category, pages } of candidates) {
      if (previewColorCount <= this.maxLazyColorPages) break;
      for (const page of pages) {
        const bitmap = this.images.get(page);
        if (bitmap) {
          bitmap.close();
          this.images.delete(page);
          this.colorUse.delete(page);
          this.evictedPages++;
          previewColorCount--;
        }
        const heightBitmap = this.heights.get(page);
        if (heightBitmap) {
          heightBitmap.close();
          this.heights.delete(page);
          this.heightUse.delete(page);
        }
      }
      this.loaded.delete(category);
    }
  }

  private evictLazyHeightPages(protect?: ReadonlySet<number>): void {
    const candidates: Array<{ page: number; lastUse: number }> = [];
    for (const page of this.heights.keys()) {
      if (!this.isLazyPage(page) || this.isWorldPinned(page)) continue;
      candidates.push({ page, lastUse: this.heightUse.get(page) ?? 0 });
    }
    if (candidates.length <= this.maxLazyHeightPages) return;
    candidates.sort((a, b) => a.lastUse - b.lastUse);
    let excess = candidates.length - this.maxLazyHeightPages;
    for (const candidate of candidates) {
      if (excess <= 0) break;
      if (protect?.has(candidate.page)) continue;
      const bitmap = this.heights.get(candidate.page);
      if (bitmap) {
        bitmap.close();
        this.heights.delete(candidate.page);
        this.heightUse.delete(candidate.page);
        excess--;
      }
    }
  }

  private enqueueImageLoad<T>(priority: number, task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const entry: QueuedLoad = {
        priority,
        run: async () => {
          try {
            resolve(await task());
          } catch (err) {
            reject(err);
          }
        },
      };
      // Insert in priority order (lower number = higher priority; FIFO within same priority).
      let idx = this.loadQueue.length;
      while (idx > 0 && this.loadQueue[idx - 1]!.priority > priority) idx--;
      this.loadQueue.splice(idx, 0, entry);
      this.pumpQueue();
    });
  }

  private pumpQueue(): void {
    while (this.inFlightLoads < this.maxConcurrentLoads && this.loadQueue.length > 0) {
      const next = this.loadQueue.shift()!;
      this.inFlightLoads++;
      void next.run().finally(() => {
        this.inFlightLoads--;
        this.pumpQueue();
      });
    }
  }

  private scheduleNotify(): void {
    if (this.notifyScheduled) return;
    this.notifyScheduled = true;
    const flush = () => {
      this.notifyScheduled = false;
      for (const listener of this.listeners) listener();
      // Evict old preview-only categories AFTER listeners have drawn & cached their thumbnails.
      const protect = new Set(this.pendingEvictProtect);
      this.pendingEvictProtect.clear();
      this.evictPreviewPages(protect);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(flush);
    } else {
      queueMicrotask(flush);
    }
  }

  private async loadManifest(): Promise<void> {
    const manifest = await this.source.manifest(
      `${this.baseUrl}manifest.json`,
      this.manifestRetryAfter > 0,
    );
    const categories = Object.entries(manifest.categories);
    if (!Array.isArray(manifest.pages) || !manifest.sprites)
      throw new Error('Invalid sprite manifest');
    this.manifest = manifest;
    for (const [category, info] of categories) {
      if (!info.lazy) this.requestCategory(category, 'high');
    }
  }

  private async loadCategoryColor(
    category: string,
    pages: readonly number[],
    priority: number,
  ): Promise<void> {
    const manifest = this.manifest!;
    const reload = this.retryAfter.has(category);
    const missing = pages.filter((page) => !this.images.has(page));
    const downloads = missing.map((page) => {
      const info = manifest.pages[page]!;
      return this.enqueueImageLoad(priority, async () => {
        const image = await this.source.image(`${this.baseUrl}${info.file}`, reload);
        if (image.width !== info.width || image.height !== info.height) {
          image.close();
          throw new Error(`Sprite page dimensions do not match the manifest: ${info.file}`);
        }
        return { page, image };
      });
    });
    const results = await Promise.allSettled(downloads);
    const loadedEntries = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    if (loadedEntries.length !== downloads.length) {
      for (const { image } of loadedEntries) image.close();
      throw new Error(`Could not load sprite category: ${category}`);
    }
    const stamp = ++this.useClock;
    for (const { page, image } of loadedEntries) {
      this.images.set(page, image);
      this.colorUse.set(page, stamp);
    }
    this.categoryUse.set(category, stamp);
    this.retryAfter.delete(category);
    this.loaded.add(category);
    if (manifest.categories[category]?.lazy) {
      if (this.listeners.size === 0) {
        this.evictPreviewPages(new Set([category]));
      } else {
        this.pendingEvictProtect.add(category);
      }
    }
    this.version++;
    this.scheduleNotify();
  }
}

/** The shared page store used by the active renderer and by UI that wants to prefetch a category. */
export const spritePages = new SpritePages();
