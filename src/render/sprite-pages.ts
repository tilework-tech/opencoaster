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
const DEFAULT_MAX_CONCURRENT_LOADS = 8;
/** Max resident preview-only (non-world-park) lazy color ImageBitmaps before LRU eviction. */
const DEFAULT_MAX_LAZY_COLOR_PAGES = 16;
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
  /** `colour:<page>` or `heights:<page>`, so a queued load can be moved up. */
  key: string;
  run: () => Promise<void>;
}

/** Queue rank of pages a park draw is waiting for: ahead of eager pages nothing draws yet. */
const WORLD_DRAW_RANK = -1;

/**
 * Atlas pages shared by both renderers and 2D menu previews.
 *
 * - Eager categories load color pages at start; lazy categories load color pages on demand.
 * - Height (`.depth.webp`) pages are NEVER loaded by `requestCategory()` or a menu `resolve()`.
 *   They are fetched via `requestPageHeights(page)` when WebGL2 or Canvas2D draws that page in
 *   the park viewport, or alongside the colour page when a `worldDraw` first requests it. 2D menu
 *   previews never touch depth pages.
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
  private readonly colorRequested = new Set<number>();
  private readonly colorInFlight = new Map<number, Promise<void>>();
  private readonly colorRetryAfter = new Map<number, number>();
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
  /** Pages loaded in the current frame wave; protected until listeners draw and cache them. */
  private readonly pendingEvictProtectPages = new Set<number>();
  private evictedPages = 0;
  /** Nesting depth of `worldDraw` calls; colour pages requested inside also fetch their heights. */
  private worldDrawDepth = 0;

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
      for (const [page] of this.colorRetryAfter) {
        const info = this.manifest.pages[page];
        if (info && !this.manifest.categories[info.category]?.lazy) {
          this.requestPageColor(page, 'high');
        }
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
    this.requested.clear();
    this.retryAfter.clear();
    this.colorRequested.clear();
    this.colorInFlight.clear();
    this.colorRetryAfter.clear();
    this.pendingEvictProtectPages.clear();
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
      this.colorRequested.size > 0 ||
      this.heightRequested.size > 0 ||
      this.inFlightLoads > 0 ||
      this.loadQueue.length > 0
    );
  }

  /**
   * True while the park view still waits for art: the manifest or the eager `world` category
   * (terrain and ground art) is loading, or a colour or height page a park draw requested is
   * loading or queued. Pages only menus or previews asked for do not count.
   */
  hasPendingWorldLoads(): boolean {
    if (!this.manifest || !this.loaded.has('world')) return true;
    for (const page of this.worldPages) {
      if (this.colorRequested.has(page) || this.heightRequested.has(page)) return true;
    }
    return false;
  }

  /** Number of distinct categories currently having color pages fetched/decoded. */
  get inFlightCategoryCount(): number {
    if (this.colorRequested.size === 0) return this.requested.size;
    const categories = new Set(this.requested);
    for (const page of this.colorRequested) {
      const category = this.manifest?.pages[page]?.category;
      if (category) categories.add(category);
    }
    return categories.size;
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

  /**
   * Resolves once all currently queued/in-flight sprite page loads finish (or `timeoutMs` elapses).
   * Returns true if at least one pending load existed when called.
   */
  async waitForPendingLoads(timeoutMs = 2000): Promise<boolean> {
    if (this.inFlightLoads === 0 && this.loadQueue.length === 0) return false;
    const deadline = Date.now() + timeoutMs;
    while ((this.inFlightLoads > 0 || this.loadQueue.length > 0) && Date.now() < deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
    }
    return true;
  }

  /**
   * Runs one park-viewport draw. Colour pages first requested inside it are world pages: they are
   * pinned like drawn pages and their height pages are fetched in parallel instead of after the
   * colour page arrives and is drawn, so a viewport's art arrives in one wave.
   */
  worldDraw<T>(draw: () => T): T {
    this.worldDrawDepth++;
    try {
      return draw();
    } finally {
      this.worldDrawDepth--;
    }
  }

  /** Subscribes to page arrivals; returns the unsubscribe function. */
  onPagesLoaded(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Non-triggering lookup: returns the sprite entry only when all of its frame pages are already
   * loaded in memory, without starting any network fetches.
   */
  peek(name: string): SpriteEntry | undefined {
    const entry = this.manifest?.sprites[name];
    if (!entry) return undefined;
    for (const frame of entry.frames) {
      if (!this.images.has(frame.page)) return undefined;
    }
    return entry;
  }

  /**
   * Returns true if `name` is present in the loaded manifest (whether or not its page is loaded).
   */
  hasSprite(name: string): boolean {
    return this.manifest?.sprites[name] !== undefined;
  }

  /**
   * The sprite entry when all color pages referenced by `entry.frames` are loaded. Looking up a
   * sprite with unloaded frame pages starts loading ONLY those missing page(s) (deduplicated per
   * page) without waiting for unrelated pages in the same category, and returns undefined.
   */
  resolve(name: string, priority: 'high' | 'normal' = 'normal'): SpriteEntry | undefined {
    if (!this.manifest) this.start();
    const entry = this.manifest?.sprites[name];
    if (!entry) return undefined;
    let allPresent = true;
    for (const frame of entry.frames) {
      if (!this.images.has(frame.page)) {
        allPresent = false;
        this.requestPageColor(frame.page, priority);
      }
    }
    if (!allPresent) return undefined;
    const stamp = ++this.useClock;
    this.categoryUse.set(entry.category, stamp);
    for (const frame of entry.frames) {
      this.colorUse.set(frame.page, stamp);
    }
    return entry;
  }

  /**
   * Starts loading a single color page on demand (deduplicated per page).
   * Height pages are fetched here only inside `worldDraw`.
   */
  requestPageColor(page: number, priority: 'high' | 'normal' = 'normal'): void {
    void this.ensurePageColor(page, priority).catch(() => {});
  }

  /**
   * Starts loading all color pages of a category if they are not loaded or in flight.
   * Height pages are NOT fetched here (outside `worldDraw`) — call `requestPageHeights(page)` when a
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
    const effectivePriority: 'high' | 'normal' =
      priority === 'high' || !info.lazy ? 'high' : 'normal';
    void Promise.allSettled(info.pages.map((page) => this.ensurePageColor(page, effectivePriority)))
      .then((results) => {
        if (results.some((result) => result.status === 'rejected')) {
          this.retryAfter.set(category, Date.now() + RETRY_DELAY_MS);
        } else if (info.pages.every((page) => this.images.has(page))) {
          this.retryAfter.delete(category);
          this.loaded.add(category);
        }
      })
      .finally(() => this.requested.delete(category));
  }

  /**
   * Starts loading the depth/height page for `page` on demand.
   * Called only by world renderers (WebGL2Renderer / DepthSurface), never by 2D menu previews.
   */
  requestPageHeights(page: number): void {
    const info = this.manifest?.pages[page];
    const rank = this.worldDrawDepth > 0 ? WORLD_DRAW_RANK : 0;
    if (this.heightRequested.has(page)) {
      this.promoteLoad(`heights:${page}`, rank);
      return;
    }
    if (
      !info ||
      !info.depthFile ||
      this.heights.has(page) ||
      Date.now() < (this.heightRetryAfter.get(page) ?? 0)
    )
      return;
    this.heightRequested.add(page);
    const reload = this.heightRetryAfter.has(page);
    void this.enqueueImageLoad(rank, `heights:${page}`, async () => {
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
   * Evicts least-recently-used preview-only (non-world-pinned) lazy color pages via
   * `bitmap.close()` so memory stays strictly bounded without thrashing active park pages.
   */
  evictPreviewPages(protectPages?: ReadonlySet<number>): void {
    const manifest = this.manifest;
    if (!manifest) return;
    const candidates: Array<{ page: number; category: string; lastUse: number }> = [];
    for (const page of this.images.keys()) {
      if (!this.isLazyPage(page) || this.isWorldPinned(page)) continue;
      const category = manifest.pages[page]!.category;
      candidates.push({
        page,
        category,
        lastUse: this.colorUse.get(page) ?? this.categoryUse.get(category) ?? 0,
      });
    }
    if (candidates.length <= this.maxLazyColorPages) return;
    candidates.sort((a, b) => a.lastUse - b.lastUse);
    let excess = candidates.length - this.maxLazyColorPages;
    for (const { page, category } of candidates) {
      if (excess <= 0) break;
      if (
        this.colorRequested.has(page) ||
        this.requested.has(category) ||
        this.worldCategories.has(category) ||
        protectPages?.has(page)
      ) {
        continue;
      }
      const bitmap = this.images.get(page);
      if (bitmap) {
        bitmap.close();
        this.images.delete(page);
        this.colorUse.delete(page);
        this.evictedPages++;
        excess--;
      }
      const heightBitmap = this.heights.get(page);
      if (heightBitmap) {
        heightBitmap.close();
        this.heights.delete(page);
        this.heightUse.delete(page);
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

  /** Moves a queued load up to `priority` (lower runs sooner); in-flight loads are unaffected. */
  private promoteLoad(key: string, priority: number): void {
    const index = this.loadQueue.findIndex((entry) => entry.key === key);
    if (index < 0 || this.loadQueue[index]!.priority <= priority) return;
    const [entry] = this.loadQueue.splice(index, 1);
    entry!.priority = priority;
    this.insertQueued(entry!);
  }

  private insertQueued(entry: QueuedLoad): void {
    // Insert in priority order (lower number = higher priority; FIFO within same priority).
    let idx = this.loadQueue.length;
    while (idx > 0 && this.loadQueue[idx - 1]!.priority > entry.priority) idx--;
    this.loadQueue.splice(idx, 0, entry);
  }

  private enqueueImageLoad<T>(priority: number, key: string, task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const entry: QueuedLoad = {
        priority,
        key,
        run: async () => {
          try {
            resolve(await task());
          } catch (err) {
            reject(err);
          }
        },
      };
      this.insertQueued(entry);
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
      // Evict old preview-only pages AFTER listeners have drawn & cached their thumbnails.
      const protect = new Set(this.pendingEvictProtectPages);
      this.pendingEvictProtectPages.clear();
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

  private ensurePageColor(page: number, priority: 'high' | 'normal'): Promise<void> {
    const manifest = this.manifest;
    const info = manifest?.pages[page];
    if (!manifest || !info || this.images.has(page)) return Promise.resolve();
    const world = this.worldDrawDepth > 0;
    if (world) this.markWorldPage(page);
    const existing = this.colorInFlight.get(page);
    if (existing) {
      if (world) {
        this.promoteLoad(`colour:${page}`, WORLD_DRAW_RANK);
        this.requestPageHeights(page);
      }
      return existing;
    }
    if (Date.now() < (this.colorRetryAfter.get(page) ?? 0)) {
      return Promise.reject(new Error(`Sprite page backing off: ${info.file}`));
    }
    const category = info.category;
    const lazy = manifest.categories[category]?.lazy ?? false;
    const rank = world ? WORLD_DRAW_RANK : priority === 'high' || !lazy ? 0 : 1;
    const reload = this.colorRetryAfter.has(page) || this.retryAfter.has(category);
    this.colorRequested.add(page);
    const promise = this.enqueueImageLoad(rank, `colour:${page}`, async () => {
      const image = await this.source.image(`${this.baseUrl}${info.file}`, reload);
      if (image.width !== info.width || image.height !== info.height) {
        image.close();
        throw new Error(`Sprite page dimensions do not match the manifest: ${info.file}`);
      }
      const stamp = ++this.useClock;
      this.images.set(page, image);
      this.colorUse.set(page, stamp);
      this.categoryUse.set(category, stamp);
      this.colorRetryAfter.delete(page);
      const catInfo = manifest.categories[category];
      if (catInfo && catInfo.pages.every((p) => this.images.has(p))) {
        this.loaded.add(category);
        this.retryAfter.delete(category);
      }
      if (lazy) {
        if (this.listeners.size === 0) {
          this.evictPreviewPages(new Set([page]));
        } else {
          this.pendingEvictProtectPages.add(page);
        }
      }
      this.version++;
      this.scheduleNotify();
    })
      .catch((error) => {
        this.colorRetryAfter.set(page, Date.now() + RETRY_DELAY_MS);
        throw error;
      })
      .finally(() => {
        this.colorRequested.delete(page);
        this.colorInFlight.delete(page);
      });
    this.colorInFlight.set(page, promise);
    if (world) this.requestPageHeights(page);
    return promise;
  }
}

/** The shared page store used by the active renderer and by UI that wants to prefetch a category. */
export const spritePages = new SpritePages();
