import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { designThumbSpriteKey } from '../render/ride-thumb-keys';
import { spritePages } from '../render/sprite-pages';
import { button, element, fileChooser } from '../ui/dom';
import { formatMoney } from '../ui/format';
import { icon } from '../ui/icons';
import { isAnyWindowDragging } from '../ui/window-manager';
import type { UiContext } from '../ui/ui-types';
import type { Snapshot } from '../worker/snapshot';
import { BUILTIN_DESIGNS, BUILTIN_RATINGS } from './builtin';
import {
  designCacheKey,
  designPreview,
  drawDesignPreview,
  hasCachedDesignPreview,
} from './design-preview';
import { DESIGN_EXTENSION, parseDesign, serializeDesign } from './format';
import type { TrackDesign } from './format';
import { designsRevision, loadDesigns, removeDesign, saveDesign } from './library';
import { designCost, designRefusal } from './planner';

/** Per-frame CPU budget (ms) for time-sliced isometric design thumbnail renders. */
const DESIGN_PREVIEW_BUDGET_MS = 3;
/** Max concurrent uncached menu categories loading at once (prevents LRU thrashing). */
const MAX_PENDING_DESIGN_CATEGORIES = 2;
const VIEWPORT_OVERSCAN_PX = 160;

interface DesignRowEntry {
  item: HTMLElement;
  build: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  design: TrackDesign;
  removable: boolean;
  cssWidth: number;
  cssHeight: number;
}

/**
 * Fills the New Ride window's Designs tab: the built-in blueprints and the player's saved designs,
 * each offered once research has unlocked its ride type. Picking one arms design placement.
 */
export function designsPane(
  pane: HTMLElement,
  ctx: UiContext,
): { update(snapshot: Snapshot): void; onShow?(): void; dispose?(): void } {
  const status = element('p', 'ui-help');
  status.setAttribute('role', 'status');
  const builtIn = element('div', 'design-list');
  const saved = element('div', 'design-list');
  const importer = fileChooser((file) => {
    void file.text().then((text) => {
      try {
        const design = parseDesign(text);
        const refusal = designRefusal(design);
        if (refusal) {
          status.textContent = refusal;
          return;
        }
        saveDesign(design);
        status.textContent = `${design.name} added to your designs.`;
      } catch (error) {
        status.textContent = (error as Error).message;
      }
    });
  }, DESIGN_EXTENSION);
  const builtInEntries: DesignRowEntry[] = [];
  const savedEntries = new Map<string, { content: string; entry: DesignRowEntry }>();
  const pendingQueue = new Set<DesignRowEntry>();
  const noSaved = element(
    'p',
    'ui-help',
    'Save a finished coaster or tracked ride from its ride window to keep it here.',
  );
  const unavailable = element(
    'p',
    'ui-help',
    'Research a coaster or water ride to unlock its designs.',
  );
  const savedLocked = element(
    'p',
    'ui-help',
    'Research the ride types used by your saved designs to build them.',
  );
  let previewRotation = 0;
  let rafId = 0;
  let lastUnlockedSig = '';
  let lastSelectedDesign: TrackDesign | null | undefined = undefined;
  let wasActive = false;

  const controls = element('div', 'design-placement-controls');
  const rotate = button(
    'Rotate design',
    () => ctx.actions.rotateConstruction(),
    'ui-button build-action',
  );
  rotate.prepend(icon('rotateRight', 16));
  rotate.setAttribute('aria-keyshortcuts', 'R');
  controls.append(rotate);
  controls.hidden = true;

  const builtInHeader = element('div', 'design-section-header');
  const rotatePreview = button(
    'Rotate preview',
    () => {
      previewRotation = (previewRotation + 1) & 3;
      pendingQueue.clear();
      queueVisiblePreviews();
    },
    'ui-button design-rotate-preview',
  );
  rotatePreview.prepend(icon('rotateRight', 16));
  rotatePreview.title = 'Rotate isometric design previews 90°';
  builtInHeader.append(element('h3', 'design-heading', 'Built-in designs'), rotatePreview);

  function* allEntries(): IterableIterator<DesignRowEntry> {
    yield* builtInEntries;
    for (const { entry } of savedEntries.values()) yield entry;
  }

  function drawEntryPreview(entry: DesignRowEntry): boolean {
    if (entry.item.hidden) return false;
    const width = entry.canvas.clientWidth || entry.cssWidth;
    const height = entry.canvas.clientHeight || entry.cssHeight;
    if (width === 0 || height === 0) return false;
    entry.cssWidth = width;
    entry.cssHeight = height;
    const drawnStamp = `${previewRotation}:${width}x${height}`;
    if (entry.canvas.dataset.preview === drawnStamp) return false;
    const pendingStamp = `pending:${previewRotation}:${spritePages.version}:${width}x${height}`;
    if (entry.canvas.dataset.preview === pendingStamp) return false;
    const result = drawDesignPreview(entry.canvas, spritePages, entry.design, previewRotation);
    if (result === 'drawn') {
      entry.canvas.dataset.preview = drawnStamp;
      entry.canvas.dataset.previewState = 'drawn';
      return true;
    }
    if (result === 'pending') {
      entry.canvas.dataset.preview = pendingStamp;
      entry.canvas.dataset.previewState = 'pending';
      return true;
    }
    return false;
  }

  function drainBudget(flushArrived = false): void {
    if (!pane.isConnected || !pane.classList.contains('active')) {
      pendingQueue.clear();
      return;
    }
    if (!flushArrived && isAnyWindowDragging()) {
      scheduleDrain();
      return;
    }
    const start = performance.now();
    let drawn = 0;
    const fresh: DesignRowEntry[] = [];
    // Pass 1: Draw cached or previously-requested ('pending:*') rows first before new fetches or LRU eviction.
    for (const entry of [...pendingQueue]) {
      if (entry.item.hidden) {
        pendingQueue.delete(entry);
        continue;
      }
      const width = entry.cssWidth || entry.canvas.clientWidth;
      const height = entry.cssHeight || entry.canvas.clientHeight;
      const cached = hasCachedDesignPreview(
        entry.design,
        previewRotation,
        width,
        height,
        undefined,
        spritePages,
      );
      const wasPending = entry.canvas.dataset.preview?.startsWith('pending:') ?? false;
      if (!cached && !wasPending) {
        fresh.push(entry);
        continue;
      }
      pendingQueue.delete(entry);
      if (drawEntryPreview(entry)) {
        drawn++;
        if (
          !flushArrived &&
          !cached &&
          drawn >= 1 &&
          performance.now() - start >= DESIGN_PREVIEW_BUDGET_MS
        ) {
          scheduleDrain();
          return;
        }
      }
    }
    // Pass 2: Start new rows up to concurrency cap & budget.
    for (const entry of fresh) {
      if (spritePages.inFlightCategoryCount >= MAX_PENDING_DESIGN_CATEGORIES) break;
      pendingQueue.delete(entry);
      if (drawEntryPreview(entry)) {
        drawn++;
        if (drawn >= 1 && performance.now() - start >= DESIGN_PREVIEW_BUDGET_MS) break;
      }
    }
    if (
      pendingQueue.size > 0 &&
      spritePages.inFlightCategoryCount < MAX_PENDING_DESIGN_CATEGORIES
    ) {
      scheduleDrain();
    }
  }

  function scheduleDrain(): void {
    if (rafId !== 0 || pendingQueue.size === 0) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      drainBudget();
    });
  }

  function queueVisiblePreviews(drainNow = false): void {
    if (!pane.isConnected || !pane.classList.contains('active')) return;
    const scroller = scrollTarget ?? pane.closest<HTMLElement>('.ui-body');
    const sRect = scroller ? scroller.getBoundingClientRect() : null;
    const cull = sRect !== null && sRect.width > 0 && sRect.height > 0;
    for (const entry of allEntries()) {
      if (entry.item.hidden) continue;
      if (entry.cssWidth > 0 && entry.cssHeight > 0) {
        if (
          entry.canvas.dataset.preview === `${previewRotation}:${entry.cssWidth}x${entry.cssHeight}`
        )
          continue;
        if (
          entry.canvas.dataset.preview ===
          `pending:${previewRotation}:${spritePages.version}:${entry.cssWidth}x${entry.cssHeight}`
        )
          continue;
      }
      const hasPrebaked =
        previewRotation === 0 &&
        spritePages.peek(designThumbSpriteKey(designCacheKey(entry.design))) !== undefined;
      if (!hasPrebaked && cull && sRect) {
        const rect = entry.canvas.getBoundingClientRect();
        if (
          rect.height === 0 ||
          rect.bottom < sRect.top - VIEWPORT_OVERSCAN_PX ||
          rect.top > sRect.bottom + VIEWPORT_OVERSCAN_PX
        )
          continue;
      }
      pendingQueue.add(entry);
    }
    if (drainNow) drainBudget(true);
    else scheduleDrain();
  }

  let scrollTarget: HTMLElement | null = null;
  const onScroll = () => queueVisiblePreviews();
  function ensureScrollListener(): void {
    if (scrollTarget) return;
    const scroller = pane.closest<HTMLElement>('.ui-body');
    if (!scroller) return;
    scrollTarget = scroller;
    scroller.addEventListener('scroll', onScroll, { passive: true });
  }

  const unsubscribePages = spritePages.onPagesLoaded(() => {
    queueVisiblePreviews(true);
  });

  function updateSelection(): void {
    const selected = ctx.currentTool() === 'ride' ? ctx.actions.selectedDesign() : null;
    if (selected === lastSelectedDesign) return;
    lastSelectedDesign = selected;
    controls.hidden = selected === null;
    for (const entry of allEntries()) {
      const pressed = String(selected === entry.design);
      if (entry.build.getAttribute('aria-pressed') !== pressed)
        entry.build.setAttribute('aria-pressed', pressed);
    }
  }

  pane.append(
    element(
      'p',
      'build-guide',
      'Pick a design, then tap owned land for the station. R rotates. Shift+Page Up and Shift+Page Down adjust height. The site and test run can change ratings.',
    ),
    controls,
    builtInHeader,
    builtIn,
    unavailable,
    element('h3', 'design-heading', 'Your designs'),
    saved,
    savedLocked,
    button('Import design file', () => importer.click(), 'ui-button'),
    importer,
    status,
  );
  ctx.actions.attachDesignControls(controls);

  function createRow(
    design: TrackDesign,
    removable: boolean,
    description?: string,
  ): DesignRowEntry {
    const ride = RIDE_CATALOG[design.rideType];
    const item = element('div', 'design-row');
    item.dataset.designRide = String(design.rideType);
    const cost = formatMoney(designCost(design));
    const { thumbnail, footprint, ratings: estimate } = designPreview(design);
    const measured = removable ? design.ratings : BUILTIN_RATINGS[design.name];
    const ratings = measured ?? estimate;
    const ratingSource = measured ? 'Test ratings' : 'Estimated ratings';
    const build = button(
      '',
      () => {
        ctx.actions.chooseDesign(design);
        lastSelectedDesign = undefined;
        updateSelection();
        if (ctx.windows.mobile && ctx.actions.selectedDesign() === design) {
          const picker = ctx.windows.get('ride-select');
          if (picker) {
            picker.setCollapsedSummary(`${design.name} · Tap park`);
            picker.setMobileQuickActions([
              {
                id: 'rotate-design',
                label: 'Rotate design',
                icon: 'rotateRight',
                onClick: () => ctx.actions.rotateConstruction(),
              },
            ]);
            picker.setCollapsed(true);
          }
        }
      },
      'design-build',
    );
    build.setAttribute(
      'aria-label',
      `Build ${design.name}, ${ride.name}, approximately ${cost}, ${footprint}, ${ratingSource}, excitement ${(ratings.excitement / 100).toFixed(2)}, intensity ${(ratings.intensity / 100).toFixed(2)}, nausea ${(ratings.nausea / 100).toFixed(2)}`,
    );
    build.title = 'Select this design for placement';
    const previewFrame = element('span', 'design-preview-frame');
    previewFrame.append(thumbnail);
    const info = element('span', 'design-info');
    const stats = element('span', 'design-stats');
    for (const [label, value] of [
      ['Excitement', ratings.excitement],
      ['Intensity', ratings.intensity],
      ['Nausea', ratings.nausea],
    ] as const) {
      const stat = element('span', 'design-stat');
      stat.append(
        element('b', undefined, (value / 100).toFixed(2)),
        element('span', undefined, label),
      );
      stats.append(stat);
    }
    const site = element('span', 'design-site');
    site.append(element('b', undefined, `≈ ${cost}`), element('span', undefined, footprint));
    info.append(
      element('strong', 'design-name', design.name),
      element('span', 'design-type', `${ride.name} · ${ratingSource}`),
      stats,
      site,
    );
    if (description) {
      build.setAttribute('aria-description', description);
      info.append(element('span', 'design-type', description));
    }
    build.append(previewFrame, info);
    item.append(build);
    if (removable) {
      const remove = button(
        'Delete',
        () => {
          removeDesign(design.name);
          status.textContent = `${design.name} deleted.`;
        },
        'ui-button secondary',
      );
      remove.setAttribute('aria-label', `Delete ${design.name}`);
      item.append(remove);
    }
    return {
      item,
      build,
      canvas: thumbnail,
      design,
      removable,
      cssWidth: 0,
      cssHeight: 0,
    };
  }

  for (const design of BUILTIN_DESIGNS) {
    const entry = createRow(design, false, design.description);
    builtInEntries.push(entry);
    builtIn.append(entry.item);
  }
  let shownRevision = -1;

  return {
    update(snapshot) {
      let rowsChanged = false;
      if (shownRevision !== designsRevision()) {
        shownRevision = designsRevision();
        rowsChanged = true;
        const designs = loadDesigns();
        const names = new Set(designs.map(({ name }) => name));
        for (const [name, { entry }] of savedEntries) {
          if (names.has(name)) continue;
          pendingQueue.delete(entry);
          savedEntries.delete(name);
        }
        const rows = designs.map((design) => {
          const content = serializeDesign(design);
          const existing = savedEntries.get(design.name);
          if (existing?.content === content) return existing.entry.item;
          if (existing) pendingQueue.delete(existing.entry);
          const entry = createRow(design, true);
          savedEntries.set(design.name, { content, entry });
          return entry.item;
        });
        saved.replaceChildren(...(rows.length ? rows : [noSaved]));
        lastSelectedDesign = undefined;
      }

      const unlocked = snapshot.research.unlockedRides;
      let unlockedHash = 0;
      for (const entry of allEntries()) {
        const type = entry.design.rideType;
        unlockedHash = Math.imul(unlockedHash ^ (unlocked[type] === 1 ? type : 0), 16777619);
      }
      const unlockedSig = `${snapshot.research.unlockedCount}:${unlockedHash >>> 0}`;
      if (rowsChanged || unlockedSig !== lastUnlockedSig) {
        lastUnlockedSig = unlockedSig;
        let anyBuiltIn = false;
        for (const entry of builtInEntries) {
          const hide = unlocked[entry.design.rideType] !== 1;
          if (entry.item.hidden !== hide) entry.item.hidden = hide;
          if (!hide) anyBuiltIn = true;
        }
        let anySaved = false;
        for (const { entry } of savedEntries.values()) {
          const hide = unlocked[entry.design.rideType] !== 1;
          if (entry.item.hidden !== hide) entry.item.hidden = hide;
          if (!hide) anySaved = true;
        }
        unavailable.hidden = anyBuiltIn;
        savedLocked.hidden = savedEntries.size === 0 || anySaved;
      }

      updateSelection();
      ensureScrollListener();
      const active = pane.classList.contains('active');
      if (active && (!wasActive || rowsChanged)) {
        queueVisiblePreviews(true);
      }
      wasActive = active;
    },
    onShow() {
      pendingQueue.clear();
      queueVisiblePreviews(true);
    },
    dispose() {
      unsubscribePages();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      pendingQueue.clear();
      scrollTarget?.removeEventListener('scroll', onScroll);
      scrollTarget = null;
    },
  };
}
