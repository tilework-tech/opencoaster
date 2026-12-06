import './title-bg.css';

export const TITLE_BG_SLIDES: readonly string[] = [
  'title-bg/01-emerald-lake.webp',
  'title-bg/02-dragonspire-castle.webp',
  'title-bg/03-coral-cove.webp',
  'title-bg/04-redrock-canyon.webp',
  'title-bg/05-snowcap-village.webp',
  'title-bg/06-wildheart-safari.webp',
  'title-bg/07-emerald-midway.webp',
  'title-bg/08-medieval-courtyard.webp',
  'title-bg/09-canyon-ravine.webp',
];

export const TITLE_BG_INTERVAL_MS = 6_000;
export const TITLE_BG_PRELOAD_LEAD_MS = 1_500;

export function titleBgUrl(slidePath: string, baseUrl = import.meta.env.BASE_URL): string {
  const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${prefix}${slidePath}`;
}

export interface TitleBgOptions {
  slides?: readonly string[];
  baseUrl?: string;
  intervalMs?: number;
  preloadLeadMs?: number;
}

/**
 * Full-bleed crossfading showcase-park background behind the title menu.
 * Loads slide #1 immediately, lazily preloads each upcoming slide right before
 * crossfading, and cancels all timers immediately when hidden.
 */
export class TitleBgSlideshow {
  readonly element: HTMLDivElement;
  private readonly layers: readonly [HTMLImageElement, HTMLImageElement];
  private readonly slides: readonly string[];
  private readonly baseUrl: string;
  private readonly intervalMs: number;
  private readonly preloadLeadMs: number;

  private running = false;
  private activeSlot: 0 | 1 = 0;
  private currentIndex = 0;
  private stepCount = 0;
  private generation = 0;
  private preloadTimer: ReturnType<typeof setTimeout> | null = null;
  private advanceTimer: ReturnType<typeof setTimeout> | null = null;
  private preloadedIndex: number | null = null;
  private preloadedReady = false;
  private preloadedFailed = false;
  private pendingAdvance = false;

  constructor(options: TitleBgOptions = {}) {
    this.slides = options.slides ?? TITLE_BG_SLIDES;
    this.baseUrl = options.baseUrl ?? import.meta.env.BASE_URL;
    this.intervalMs = options.intervalMs ?? TITLE_BG_INTERVAL_MS;
    this.preloadLeadMs = Math.min(
      options.preloadLeadMs ?? TITLE_BG_PRELOAD_LEAD_MS,
      Math.max(0, this.intervalMs - 100),
    );

    const root = document.createElement('div');
    root.className = 'title-bg';
    root.setAttribute('aria-hidden', 'true');

    const layerA = createSlideImage();
    const layerB = createSlideImage();
    const scrim = document.createElement('div');
    scrim.className = 'title-bg-scrim';

    root.append(layerA, layerB, scrim);
    this.element = root;
    this.layers = [layerA, layerB];
  }

  get activeIndex(): number {
    return this.currentIndex;
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running || this.slides.length === 0) return;
    this.running = true;
    const gen = ++this.generation;
    const activeLayer = this.layers[this.activeSlot];

    if (!activeLayer.classList.contains('is-active')) {
      this.activateInitial(activeLayer, this.currentIndex, gen);
    }

    if (this.slides.length > 1) {
      this.scheduleNextCycle(gen);
    }
  }

  stop(): void {
    if (!this.running && this.preloadTimer === null && this.advanceTimer === null) return;
    this.running = false;
    this.generation++;
    this.pendingAdvance = false;
    this.clearTimers();
  }

  private clearTimers(): void {
    if (this.preloadTimer !== null) {
      clearTimeout(this.preloadTimer);
      this.preloadTimer = null;
    }
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
  }

  private activateInitial(layer: HTMLImageElement, index: number, gen: number): void {
    const url = titleBgUrl(this.slides[index]!, this.baseUrl);
    const kbClass = this.stepCount % 2 === 0 ? 'kb-a' : 'kb-b';
    layer.loading = 'eager';
    layer.dataset.slideIndex = String(index);

    const reveal = (): void => {
      if (!this.running || gen !== this.generation) return;
      layer.classList.remove('kb-a', 'kb-b');
      layer.classList.add(kbClass, 'is-active');
      this.element.dataset.activeSlide = String(index);
    };

    if (layer.getAttribute('src') === url && isLoaded(layer)) {
      reveal();
      return;
    }

    layer.addEventListener('load', reveal, { once: true });
    layer.src = url;
    if (isLoaded(layer)) reveal();
  }

  private scheduleNextCycle(gen: number): void {
    this.clearTimers();
    this.preloadedIndex = null;
    this.preloadedReady = false;
    this.preloadedFailed = false;
    this.pendingAdvance = false;

    const preloadDelay = Math.max(0, this.intervalMs - this.preloadLeadMs);
    this.preloadTimer = setTimeout(() => {
      this.preloadTimer = null;
      if (!this.running || gen !== this.generation) return;
      this.preloadNext(gen);
    }, preloadDelay);

    this.advanceTimer = setTimeout(() => {
      this.advanceTimer = null;
      if (!this.running || gen !== this.generation) return;
      this.tryAdvance(gen);
    }, this.intervalMs);
  }

  private preloadNext(gen: number): void {
    const nextIndex = (this.currentIndex + 1) % this.slides.length;
    const standbySlot: 0 | 1 = this.activeSlot === 0 ? 1 : 0;
    const standby = this.layers[standbySlot];
    const url = titleBgUrl(this.slides[nextIndex]!, this.baseUrl);

    this.preloadedIndex = nextIndex;
    this.preloadedReady = false;
    this.preloadedFailed = false;

    // Reset Ken Burns on the now-hidden standby layer before loading the upcoming slide.
    standby.classList.remove('kb-a', 'kb-b', 'is-active');
    standby.dataset.slideIndex = String(nextIndex);

    const onLoad = (): void => {
      if (!this.running || gen !== this.generation || this.preloadedIndex !== nextIndex) return;
      this.preloadedReady = true;
      if (this.pendingAdvance) {
        this.pendingAdvance = false;
        this.commitTransition(nextIndex, standbySlot, gen);
      }
    };

    const onError = (): void => {
      if (!this.running || gen !== this.generation || this.preloadedIndex !== nextIndex) return;
      this.preloadedFailed = true;
      if (this.pendingAdvance) {
        this.pendingAdvance = false;
        this.currentIndex = nextIndex;
        this.scheduleNextCycle(gen);
      }
    };

    if (standby.getAttribute('src') === url && isLoaded(standby)) {
      this.preloadedReady = true;
      return;
    }

    standby.addEventListener('load', onLoad, { once: true });
    standby.addEventListener('error', onError, { once: true });
    standby.src = url;
    if (isLoaded(standby)) this.preloadedReady = true;
  }

  private tryAdvance(gen: number): void {
    const nextIndex = (this.currentIndex + 1) % this.slides.length;
    const standbySlot: 0 | 1 = this.activeSlot === 0 ? 1 : 0;

    if (this.preloadedIndex !== nextIndex) {
      this.preloadNext(gen);
    }

    if (this.preloadedFailed) {
      this.currentIndex = nextIndex;
      this.scheduleNextCycle(gen);
      return;
    }

    if (this.preloadedReady) {
      this.commitTransition(nextIndex, standbySlot, gen);
    } else {
      this.pendingAdvance = true;
    }
  }

  private commitTransition(nextIndex: number, nextSlot: 0 | 1, gen: number): void {
    const previous = this.layers[this.activeSlot];
    const incoming = this.layers[nextSlot];

    this.stepCount++;
    const kbClass = this.stepCount % 2 === 0 ? 'kb-a' : 'kb-b';
    incoming.classList.remove('kb-a', 'kb-b');
    incoming.classList.add(kbClass, 'is-active');
    // Keep the outgoing layer's Ken Burns transform class intact while it fades out.
    previous.classList.remove('is-active');

    this.activeSlot = nextSlot;
    this.currentIndex = nextIndex;
    this.element.dataset.activeSlide = String(nextIndex);
    this.scheduleNextCycle(gen);
  }
}

function createSlideImage(): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'title-bg-slide';
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  return img;
}

function isLoaded(img: HTMLImageElement): boolean {
  return Boolean(img.complete && img.naturalWidth > 0);
}
