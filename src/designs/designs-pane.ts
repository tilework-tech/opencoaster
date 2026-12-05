import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { spritePages } from '../render/sprite-pages';
import { button, element, fileChooser } from '../ui/dom';
import { formatMoney } from '../ui/format';
import { icon } from '../ui/icons';
import type { UiContext } from '../ui/ui-types';
import type { Snapshot } from '../worker/snapshot';
import { BUILTIN_DESIGNS, BUILTIN_RATINGS } from './builtin';
import { designPreview, drawDesignPreview } from './design-preview';
import { DESIGN_EXTENSION, parseDesign, serializeDesign } from './format';
import type { TrackDesign } from './format';
import { designsRevision, loadDesigns, removeDesign, saveDesign } from './library';
import { designCost, designRefusal } from './planner';

/**
 * Fills the New Ride window's Designs tab: the built-in blueprints and the player's saved designs,
 * each offered once research has unlocked its ride type. Picking one arms design placement.
 */
export function designsPane(
  pane: HTMLElement,
  ctx: UiContext,
): { update(snapshot: Snapshot): void; dispose?(): void } {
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
  const entries = new Map<HTMLButtonElement, TrackDesign>();
  const previews = new Map<HTMLCanvasElement, TrackDesign>();
  const savedRows = new Map<string, { content: string; item: HTMLElement }>();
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
      redrawVisiblePreviews();
    },
    'ui-button design-rotate-preview',
  );
  rotatePreview.prepend(icon('rotateRight', 16));
  rotatePreview.title = 'Rotate isometric design previews 90°';
  builtInHeader.append(element('h3', 'design-heading', 'Built-in designs'), rotatePreview);

  function isNearViewport(canvas: HTMLCanvasElement, overscan = 220): boolean {
    const scroller = canvas.closest<HTMLElement>('.ui-body');
    if (!scroller) return true;
    const sRect = scroller.getBoundingClientRect();
    if (sRect.width === 0 || sRect.height === 0) return true;
    const rect = canvas.getBoundingClientRect();
    return rect.bottom >= sRect.top - overscan && rect.top <= sRect.bottom + overscan;
  }

  function drawCardPreview(canvas: HTMLCanvasElement, design: TrackDesign): void {
    const row = canvas.closest<HTMLElement>('.design-row');
    if (row?.hidden) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    if (!isNearViewport(canvas)) return;
    const drawnStamp = `${previewRotation}:${width}x${height}`;
    if (canvas.dataset.preview === drawnStamp) return;
    const pendingStamp = `pending:${previewRotation}:${spritePages.version}:${width}x${height}`;
    if (canvas.dataset.preview === pendingStamp) return;
    const result = drawDesignPreview(canvas, spritePages, design, previewRotation);
    if (result === 'drawn') {
      canvas.dataset.preview = drawnStamp;
      canvas.dataset.previewState = 'drawn';
    } else if (result === 'pending') {
      canvas.dataset.preview = pendingStamp;
      canvas.dataset.previewState = 'pending';
    }
  }

  function redrawVisiblePreviews(): void {
    if (!pane.isConnected) return;
    for (const [canvas, design] of previews) {
      drawCardPreview(canvas, design);
    }
  }

  let scrollTarget: HTMLElement | null = null;
  const onScroll = () => redrawVisiblePreviews();
  function ensureScrollListener(): void {
    if (scrollTarget) return;
    const scroller = pane.closest<HTMLElement>('.ui-body');
    if (!scroller) return;
    scrollTarget = scroller;
    scroller.addEventListener('scroll', onScroll, { passive: true });
  }

  const unsubscribePages = spritePages.onPagesLoaded(() => {
    redrawVisiblePreviews();
  });

  function updateSelection(): void {
    const selected = ctx.currentTool() === 'ride' ? ctx.actions.selectedDesign() : null;
    controls.hidden = selected === null;
    for (const [card, design] of entries) {
      const pressed = String(selected === design);
      if (card.getAttribute('aria-pressed') !== pressed) card.setAttribute('aria-pressed', pressed);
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

  function unregisterRow(item: HTMLElement): void {
    const buildBtn = item.querySelector<HTMLButtonElement>('.design-build');
    if (buildBtn) entries.delete(buildBtn);
    const canvas = item.querySelector<HTMLCanvasElement>('.design-thumbnail');
    if (canvas) previews.delete(canvas);
  }

  function row(design: TrackDesign, removable: boolean, description?: string): HTMLElement {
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
        updateSelection();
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
    entries.set(build, design);
    previews.set(thumbnail, design);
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
    return item;
  }

  builtIn.append(...BUILTIN_DESIGNS.map((design) => row(design, false, design.description)));
  let shownRevision = -1;

  return {
    update(snapshot) {
      if (shownRevision !== designsRevision()) {
        shownRevision = designsRevision();
        const designs = loadDesigns();
        const names = new Set(designs.map(({ name }) => name));
        for (const [name, { item }] of savedRows) {
          if (names.has(name)) continue;
          unregisterRow(item);
          savedRows.delete(name);
        }
        const rows = designs.map((design) => {
          const content = serializeDesign(design);
          const existing = savedRows.get(design.name);
          if (existing?.content === content) return existing.item;
          if (existing) unregisterRow(existing.item);
          const item = row(design, true);
          savedRows.set(design.name, { content, item });
          return item;
        });
        saved.replaceChildren(...(rows.length ? rows : [noSaved]));
      }
      const unlocked = snapshot.research.unlockedRides;
      for (const item of pane.querySelectorAll<HTMLElement>('[data-design-ride]'))
        item.hidden = unlocked[Number(item.dataset.designRide)] !== 1;
      unavailable.hidden = builtIn.querySelector('.design-row:not([hidden])') !== null;
      savedLocked.hidden =
        !saved.querySelector('.design-row') ||
        saved.querySelector('.design-row:not([hidden])') !== null;
      updateSelection();
      ensureScrollListener();
      redrawVisiblePreviews();
    },
    dispose() {
      unsubscribePages();
      scrollTarget?.removeEventListener('scroll', onScroll);
      scrollTarget = null;
    },
  };
}
