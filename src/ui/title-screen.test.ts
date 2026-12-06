import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LedgerCategory } from '../sim/economy/ledger';
import { ObjectiveKind } from '../sim/scenario/scenario';
import type { ScenarioDef } from '../sim/scenario/scenario';
import { createMemorySlotStore } from '../save/slot-store';
import {
  TITLE_BG_INTERVAL_MS,
  TITLE_BG_PRELOAD_LEAD_MS,
  TITLE_BG_SLIDES,
  TitleBgSlideshow,
  titleBgUrl,
} from './title-bg';
import {
  TitleScreen,
  objectiveText,
  scenarioRulesText,
  scenarioTerrainLines,
} from './title-screen';

function scenario(
  kind: ObjectiveKind,
  target: number,
  byTick = 512,
  categoryMask = 0,
): ScenarioDef {
  return {
    id: 'title-test',
    name: 'Title Test',
    seed: 1,
    mapWidth: 16,
    mapHeight: 16,
    startingCash: 1_000_000,
    startingLoan: 0,
    maxLoan: 0,
    annualInterestBps: 0,
    averageGuestCashCents: 5_000,
    difficultRating: false,
    priceMode: 0,
    admissionPrice: 0,
    availableItemIds: [],
    inventions: [],
    objective: { kind, target, rating: 0, categoryMask, byTick },
  };
}

describe('title screen objective descriptions', () => {
  it('describes each ride-building objective', () => {
    expect(objectiveText(scenario(ObjectiveKind.QualifyingRides, 5))).toContain(
      'build 5 qualifying rides',
    );
    expect(objectiveText(scenario(ObjectiveKind.BuildRides, 12))).toContain('build 12 rides');
    expect(objectiveText(scenario(ObjectiveKind.QualifyingCoasters, 3))).toContain(
      'build 3 qualifying coaster types',
    );
    expect(objectiveText(scenario(ObjectiveKind.CompleteCoasters, 2))).toContain(
      'build 2 complete coasters',
    );
    expect(objectiveText(scenario(ObjectiveKind.BestRide, 700))).toContain(
      'have a ride with excitement of at least 700',
    );
  });

  it('describes Have Fun without inventing a deadline', () => {
    expect(objectiveText(scenario(ObjectiveKind.HaveFun, 0, 0))).toBe(
      'Objective: have fun. No deadline.',
    );
  });

  it('distinguishes ride-ticket income from food and drink profit', () => {
    expect(
      objectiveText(
        scenario(ObjectiveKind.MonthlyIncome, 12_000, 512, 1 << LedgerCategory.RideTickets),
      ),
    ).toContain('monthly ride ticket income');

    expect(
      objectiveText(
        scenario(
          ObjectiveKind.MonthlyIncome,
          8_000,
          512,
          (1 << LedgerCategory.FoodDrinkSales) | (1 << LedgerCategory.FoodDrinkStock),
        ),
      ),
    ).toContain('monthly food and drink profit');
  });
});

describe('title screen park rules', () => {
  it('lists the scenario restrictions before the game starts', () => {
    const def = {
      ...scenario(ObjectiveKind.HaveFun, 0, 0),
      restrictions: { forbidTreeRemoval: true, maxConstructionHeight: 8 },
    };
    expect(scenarioRulesText(def)).toBe(
      'Park rules: Trees may not be removed. Nothing may be built more than 8 height levels above the ground.',
    );
  });

  it('says so when a scenario has no restrictions', () => {
    expect(scenarioRulesText(scenario(ObjectiveKind.HaveFun, 0, 0))).toBe(
      'Park rules: no restrictions.',
    );
  });
});

describe('title screen terrain and challenge notes', () => {
  it('names the terrain and the challenge when the scenario describes them', () => {
    const def = {
      ...scenario(ObjectiveKind.Guests, 100),
      landscape: 'Narrow benches between red ridges.',
      challenge: 'Landscaping is forbidden; follow the slopes.',
    };
    expect(scenarioTerrainLines(def)).toEqual([
      'Terrain: Narrow benches between red ridges.',
      'Challenge: Landscaping is forbidden; follow the slopes.',
    ]);
  });

  it('adds nothing for scenarios without notes', () => {
    expect(scenarioTerrainLines(scenario(ObjectiveKind.Guests, 100))).toEqual([]);
  });
});

class FakeClassList {
  private readonly set = new Set<string>();
  add(...tokens: string[]): void {
    for (const token of tokens) {
      if (token) this.set.add(token);
    }
  }
  remove(...tokens: string[]): void {
    for (const token of tokens) this.set.delete(token);
  }
  toggle(token: string, force?: boolean): boolean {
    const next = force ?? !this.set.has(token);
    if (next) this.set.add(token);
    else this.set.delete(token);
    return next;
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
  toString(): string {
    return [...this.set].join(' ');
  }
}

class FakeElement {
  readonly tagName: string;
  readonly classList = new FakeClassList();
  readonly dataset: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Array<{ fn: () => void; once: boolean }>>();
  hidden = false;
  disabled = false;
  textContent = '';
  href = '';
  target = '';
  rel = '';
  alt = '';
  draggable = true;
  decoding = '';
  loading = '';
  type = '';
  accept = '';
  complete = false;
  naturalWidth = 0;
  private _src = '';

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(value: string) {
    for (const existing of this.classList.toString().split(/\s+/)) {
      if (existing) this.classList.remove(existing);
    }
    for (const token of value.split(/\s+/)) {
      if (token) this.classList.add(token);
    }
  }

  get src(): string {
    return this._src;
  }

  set src(value: string) {
    this._src = value;
    this.attributes.set('src', value);
    this.complete = false;
    this.naturalWidth = 0;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  append(...nodes: Array<FakeElement | string>): void {
    for (const node of nodes) {
      if (typeof node !== 'string') this.children.push(node);
    }
  }

  replaceChildren(...nodes: Array<FakeElement | string>): void {
    this.children.length = 0;
    this.append(...nodes);
  }

  addEventListener(type: string, fn: () => void, options?: { once?: boolean }): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, once: Boolean(options?.once) });
    this.listeners.set(type, list);
  }

  dispatch(type: 'load' | 'error'): void {
    if (type === 'load') {
      this.complete = true;
      this.naturalWidth = 1600;
    }
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((entry) => !entry.once),
    );
    for (const entry of list) entry.fn();
  }
}

describe('title screen background slideshow', () => {
  const originalDocument = globalThis.document;

  beforeEach(() => {
    vi.useFakeTimers();
    (
      globalThis as unknown as { document: { createElement: (tag: string) => FakeElement } }
    ).document = {
      createElement: (tag: string) => new FakeElement(tag),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as unknown as { document: Document }).document = originalDocument;
  });

  it('resolves slide URLs cleanly across root, relative, and subpath BASE_URL values', () => {
    expect(titleBgUrl('title-bg/01-emerald-lake.webp', '/')).toBe('/title-bg/01-emerald-lake.webp');
    expect(titleBgUrl('title-bg/01-emerald-lake.webp', './')).toBe(
      './title-bg/01-emerald-lake.webp',
    );
    expect(titleBgUrl('title-bg/01-emerald-lake.webp', '/opencoaster')).toBe(
      '/opencoaster/title-bg/01-emerald-lake.webp',
    );
    expect(TITLE_BG_SLIDES.length).toBeGreaterThanOrEqual(8);
  });

  it('initializes with slide 0 only, lazily preloads the next slide, and cycles with crossfade', () => {
    const slides = ['title-bg/a.webp', 'title-bg/b.webp', 'title-bg/c.webp'];
    const slideshow = new TitleBgSlideshow({
      slides,
      baseUrl: './',
      intervalMs: TITLE_BG_INTERVAL_MS,
      preloadLeadMs: TITLE_BG_PRELOAD_LEAD_MS,
    });
    const root = slideshow.element as unknown as FakeElement;
    const [layerA, layerB, scrim] = root.children as [FakeElement, FakeElement, FakeElement];
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(scrim.className).toBe('title-bg-scrim');

    slideshow.start();
    expect(slideshow.isRunning).toBe(true);
    expect(layerA.src).toBe('./title-bg/a.webp');
    expect(layerB.src).toBe('');

    // Reveal slide 0 once loaded.
    layerA.dispatch('load');
    expect(layerA.classList.contains('is-active')).toBe(true);
    expect(layerA.classList.contains('kb-a')).toBe(true);
    expect(layerB.classList.contains('is-active')).toBe(false);

    // Just before preload lead time, slide 1 has still not been requested.
    vi.advanceTimersByTime(TITLE_BG_INTERVAL_MS - TITLE_BG_PRELOAD_LEAD_MS - 1);
    expect(layerB.src).toBe('');

    // At preload lead time, standby layer starts loading slide 1.
    vi.advanceTimersByTime(1);
    expect(layerB.src).toBe('./title-bg/b.webp');
    layerB.dispatch('load');
    expect(layerB.classList.contains('is-active')).toBe(false);

    // At the interval boundary, slide 1 fades in and slide 0 fades out keeping kb-a.
    vi.advanceTimersByTime(TITLE_BG_PRELOAD_LEAD_MS);
    expect(slideshow.activeIndex).toBe(1);
    expect(layerB.classList.contains('is-active')).toBe(true);
    expect(layerB.classList.contains('kb-b')).toBe(true);
    expect(layerA.classList.contains('is-active')).toBe(false);
    expect(layerA.classList.contains('kb-a')).toBe(true);

    // Advance through slide 2 and wrap back to slide 0.
    vi.advanceTimersByTime(TITLE_BG_INTERVAL_MS - TITLE_BG_PRELOAD_LEAD_MS);
    expect(layerA.src).toBe('./title-bg/c.webp');
    layerA.dispatch('load');
    vi.advanceTimersByTime(TITLE_BG_PRELOAD_LEAD_MS);
    expect(slideshow.activeIndex).toBe(2);
    expect(layerA.classList.contains('is-active')).toBe(true);

    vi.advanceTimersByTime(TITLE_BG_INTERVAL_MS - TITLE_BG_PRELOAD_LEAD_MS);
    expect(layerB.src).toBe('./title-bg/a.webp');
    layerB.dispatch('load');
    vi.advanceTimersByTime(TITLE_BG_PRELOAD_LEAD_MS);
    expect(slideshow.activeIndex).toBe(0);
    expect(layerB.classList.contains('is-active')).toBe(true);
  });

  it('stops all timers on TitleScreen.hide() and resumes cleanly on TitleScreen.show()', () => {
    const parent = new FakeElement('div');
    const slots = createMemorySlotStore();
    const titleScreen = new TitleScreen(
      parent as unknown as HTMLElement,
      [scenario(ObjectiveKind.HaveFun, 0, 0)],
      slots,
      {
        newGame: () => undefined,
        sandbox: () => undefined,
        multiplayer: () => undefined,
        loadSlot: () => undefined,
        importFile: () => undefined,
      },
    );

    const root = parent.children[0]!;
    const bgRoot = root.children[0]!;
    const [layerA, layerB] = bgRoot.children as [FakeElement, FakeElement];
    expect(bgRoot.classList.contains('title-bg')).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    titleScreen.show();
    expect(titleScreen.visible).toBe(true);
    expect(vi.getTimerCount()).toBe(2);
    layerA.dispatch('load');
    expect(layerA.classList.contains('is-active')).toBe(true);

    // Entering a park hides the title screen and must immediately clear all slideshow timers.
    titleScreen.hide();
    expect(titleScreen.visible).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    // Advancing time while hidden must never preload or transition slides.
    vi.advanceTimersByTime(TITLE_BG_INTERVAL_MS * 3);
    expect(layerB.src).toBe('');
    expect(layerA.classList.contains('is-active')).toBe(true);

    // Returning to the title screen resumes cycling cleanly.
    titleScreen.show();
    expect(vi.getTimerCount()).toBe(2);
    vi.advanceTimersByTime(TITLE_BG_INTERVAL_MS - TITLE_BG_PRELOAD_LEAD_MS);
    expect(layerB.src).toContain('02-dragonspire-castle.webp');
    layerB.dispatch('load');
    vi.advanceTimersByTime(TITLE_BG_PRELOAD_LEAD_MS);
    expect(layerB.classList.contains('is-active')).toBe(true);
    expect(layerA.classList.contains('is-active')).toBe(false);

    titleScreen.hide();
    expect(vi.getTimerCount()).toBe(0);
  });
});
