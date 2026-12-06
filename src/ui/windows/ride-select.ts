import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import type { RideCategory, RideType, RideTypeDef } from '../../sim/rides/ride-types';
import { RidePhase } from '../../sim/rides/ride-store';
import { PIECES_BY_ID } from '../../sim/track/catalog';
import { PieceFlag } from '../../sim/track/track-types';
import { button, element, setText } from '../dom';
import { formatMoney } from '../format';
import { icon } from '../icons';
import type { IconName } from '../icons';
import { isAnyWindowDragging } from '../window-manager';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';
import { spritePages } from '../../render/sprite-pages';
import { rideThumbSpriteKey } from '../../render/ride-thumb-keys';
import {
  drawRidePreview,
  hasCachedRidePreview,
  isRidePreviewLoaded,
  previewLoop,
} from '../ride-preview';
import { designsPane } from '../../designs/designs-pane';
import type { Snapshot } from '../../worker/snapshot';

/** Per-frame CPU budget (ms) for time-sliced menu thumbnail rendering. */
const PREVIEW_FRAME_BUDGET_MS = 3;
/** Max concurrent uncached menu categories loading at once (prevents LRU thrashing). */
const MAX_PENDING_MENU_CATEGORIES = 2;
/** Vertical overscan (px) around the scroll viewport for pre-rendering adjacent cards. */
const VIEWPORT_OVERSCAN_PX = 80;

const BUILD_HELP: Record<string, string> = {
  coaster:
    'Choose a coaster type to place a station and lay track piece by piece. Open Designs to build a complete layout.',
  shops:
    'Choose a stall and face its service window toward a regular footpath so guests can reach it.',
};
const RIDE_BUILD_HELP =
  'Place an attraction on owned land. Connect a queue to its entrance and a footpath to its exit before opening.';

export interface RideTab extends TabSpec {
  categories: readonly RideCategory[];
}

export const RIDE_TABS: readonly RideTab[] = [
  { id: 'transport', label: 'Transport rides', icon: 'transport', categories: ['transport'] },
  { id: 'coaster', label: 'Roller Coasters', icon: 'coaster', categories: ['coaster'] },
  { id: 'gentle', label: 'Gentle rides', icon: 'carousel', categories: ['gentle'] },
  { id: 'thrill', label: 'Thrill rides', icon: 'twist', categories: ['thrill'] },
  { id: 'water', label: 'Water rides', icon: 'boat', categories: ['water'] },
  { id: 'shops', label: 'Shops & Stalls', icon: 'food', categories: ['shop', 'stall', 'facility'] },
];

export const NEW_RIDE_TABS: readonly TabSpec[] = [
  ...RIDE_TABS,
  { id: 'designs', label: 'Designs', icon: 'loop' },
  { id: 'research', label: 'Research', icon: 'research' },
];

/** The ride types listed under a tab, in catalog order. */
export function ridesInTab(tab: RideTab): RideTypeDef[] {
  return Object.values(RIDE_CATALOG).filter((def) => tab.categories.includes(def.category));
}

/**
 * Summarises which attractions in an empty category tab can be unlocked via Research.
 * Returns up to `maxListed` ride names plus any remainder count so the panel stays readable.
 */
export function emptyCategoryResearchHint(
  tab: RideTab,
  unlockedRides?: Uint8Array,
  maxListed = 6,
): { heading: string; rideNames: string[]; summary: string } {
  const locked = ridesInTab(tab).filter((def) => !unlockedRides || unlockedRides[def.id] !== 1);
  const rideNames = locked.map((def) => def.name);
  const heading = `No ${tab.label.toLowerCase()} unlocked yet.`;
  if (rideNames.length === 0) {
    return {
      heading,
      rideNames,
      summary: 'Research this category to unlock attractions here.',
    };
  }
  const shown = rideNames.slice(0, maxListed);
  const extra = rideNames.length - shown.length;
  const list =
    extra > 0
      ? `${shown.join(', ')}, and ${extra} more`
      : shown.length > 1
        ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
        : shown[0]!;
  return {
    heading,
    rideNames,
    summary: `Unlock via Research: ${list}.`,
  };
}

function rideFeatureTag(def: RideTypeDef): string {
  if (def.usesTrack) {
    const loop = previewLoop(def.id);
    const hasInversion = loop.some(
      (piece) => ((PIECES_BY_ID[piece.pieceType]?.flags ?? 0) & PieceFlag.Inverted) !== 0,
    );
    const hasHill = loop.some((piece) => piece.z > 0);
    if (def.category === 'water') {
      return hasHill ? 'Water chute & boats' : 'Water channel track';
    }
    if (hasInversion) return 'Inversions & custom track';
    if (hasHill) return 'Hills & custom track';
    return 'Custom track layout';
  }
  if (def.category === 'shop' || def.category === 'stall' || def.category === 'facility') {
    return '1 × 1 pathside service';
  }
  if (def.footprint.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of def.footprint) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    return `${maxX - minX + 1} × ${maxY - minY + 1} tiles · Cap ${def.capacity}`;
  }
  return `Capacity ${def.capacity}`;
}

const RIDE_ICONS: Partial<Record<RideType, IconName>> = {
  1: 'carousel',
  2: 'ship',
  3: 'wheel',
  4: 'twist',
  5: 'food',
  6: 'drink',
  7: 'info',
  8: 'toilet',
  9: 'coaster',
  10: 'loop',
  11: 'rides',
  12: 'rides',
  13: 'ship',
  14: 'twist',
  15: 'rides',
  16: 'water',
  17: 'water',
  18: 'rides',
  19: 'rides',
  20: 'rides',
  21: 'coaster',
  22: 'coaster',
  23: 'rides',
  24: 'food',
};

export function rideIcon(type: number): IconName {
  return RIDE_ICONS[type as RideType] ?? 'rides';
}

interface CardEntry {
  tabId: string;
  rideType: RideType;
  button: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  /** Cached layout dimensions to avoid repeated forced reflows while scrolling/ticking. */
  cssWidth: number;
  cssHeight: number;
}

interface TabDetailPanel {
  tabId: string;
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  name: HTMLElement;
  meta: HTMLElement;
  cost: HTMLElement;
  action: HTMLButtonElement;
  selectedType: RideType | null;
  rotationOffset: number;
}

interface TabDomState {
  tab: RideTab;
  pane: HTMLElement;
  cards: CardEntry[];
  empty: HTMLElement;
  emptyHeading: HTMLElement;
  emptyList: HTMLElement;
  emptyTip: HTMLElement;
  detail: TabDetailPanel;
}

interface RideSelectState {
  designs: ReturnType<typeof designsPane>;
  tabs: Map<string, TabDomState>;
  cardByButton: WeakMap<Element, CardEntry>;
  visibleCards: Set<CardEntry>;
  pendingQueue: Set<CardEntry>;
  rafId: number;
  observer: IntersectionObserver | null;
  observerReady: boolean;
  lastUnlockedSignature: string;
  lastRotation: number;
  lastTick: number;
  scrollTimer: number;
  scrolling: boolean;
  unsubscribePages: () => void;
  cleanup: () => void;
}

/** Per-window state for open New Ride windows. */
const windowStates = new WeakMap<HTMLElement, RideSelectState>();

/**
 * The "new ride" window: category tabs of ride and stall cards. Picking one arms the Ride tool.
 * A card is offered only once research has unlocked its ride type, as the snapshot reports it.
 */
export function openRideSelect(ctx: UiContext): WindowController {
  let state: RideSelectState | undefined;
  let scheduleActiveTabRef: (() => void) | null = null;
  const { window: win, created } = ctx.windows.open({
    id: 'ride-select',
    title: 'New attraction',
    kind: 'build',
    width: 400,
    tabs: NEW_RIDE_TABS,
    onTab: () => {
      scheduleActiveTabRef?.();
    },
    onClose: () => {
      if (ctx.currentTool() === 'ride') ctx.chooseTool('select');
      const current = windowStates.get(win.root);
      current?.cleanup();
      current?.designs.dispose?.();
    },
  });
  const rotationOf = (): number => ctx.actions.camera().rotation;
  const armRidePlacement = (type: RideType): void => {
    const def = RIDE_CATALOG[type];
    ctx.actions.chooseRideType(type);
    if (ctx.windows.mobile && def) {
      win.setCollapsedSummary(`${def.name} · Tap park`);
      win.setMobileQuickActions([]);
      win.setCollapsed(true);
    }
  };

  const thumbRotationFor = (type: RideType): number =>
    spritePages.hasSprite(rideThumbSpriteKey(type)) ? 0 : rotationOf();

  function drawThumbnail(card: CardEntry, tick: number): boolean {
    if (card.button.hidden) return false;
    const width = card.canvas.clientWidth || card.cssWidth;
    const height = card.canvas.clientHeight || card.cssHeight;
    if (width === 0 || height === 0) return false;
    card.cssWidth = width;
    card.cssHeight = height;
    const rot = thumbRotationFor(card.rideType);
    const drawnStamp = `${rot}:${width}x${height}`;
    if (card.canvas.dataset.preview === drawnStamp) return false;
    const pendingStamp = `pending:${rot}:${spritePages.version}:${width}x${height}`;
    if (card.canvas.dataset.preview === pendingStamp) return false;
    const result = drawRidePreview(card.canvas, spritePages, {
      type: card.rideType,
      dir: 0,
      rotation: rot,
      phase: 0,
      tick,
    });
    if (result === 'drawn') {
      card.canvas.dataset.preview = drawnStamp;
      card.button.classList.add('has-thumbnail');
      return true;
    }
    if (result === 'pending') {
      card.canvas.dataset.preview = pendingStamp;
      return true;
    }
    return false;
  }

  function drawDetail(panel: TabDetailPanel, tick: number): void {
    if (panel.root.hidden || panel.selectedType === null) return;
    if (win.activeTab !== panel.tabId) return;
    if (isAnyWindowDragging() || state?.scrolling) return;
    const def = RIDE_CATALOG[panel.selectedType];
    if (!def) return;
    const width = panel.canvas.clientWidth;
    const height = panel.canvas.clientHeight;
    if (width === 0 || height === 0) return;
    const rotation = (rotationOf() + panel.rotationOffset) & 3;
    const animStep = def.usesTrack ? Math.floor(tick / 12) % 24 : Math.floor(tick / 8) % 8;
    const liveReq = {
      type: panel.selectedType,
      dir: 0,
      rotation,
      phase: def.usesTrack ? 0 : RidePhase.Running,
      phaseProgress: ((tick % 120) / 120) * 1000,
      trainOffset: def.usesTrack ? animStep * 0.25 : 0,
      tick,
    };
    const usePrebakedThumb =
      panel.rotationOffset === 0 &&
      spritePages.hasSprite(rideThumbSpriteKey(panel.selectedType)) &&
      !isRidePreviewLoaded(spritePages, liveReq);
    const req = usePrebakedThumb
      ? { type: panel.selectedType, dir: 0, rotation: 0, phase: 0, tick: 0 }
      : liveReq;
    const stampRot = usePrebakedThumb ? 0 : rotation;
    const stampStep = usePrebakedThumb ? 'thumb' : String(animStep);
    const drawnStamp = `${panel.selectedType}:${stampRot}:${width}x${height}:${stampStep}`;
    if (panel.canvas.dataset.preview === drawnStamp) return;
    const pendingStamp = `pending:${panel.selectedType}:${stampRot}:${spritePages.version}:${width}x${height}:${stampStep}`;
    if (panel.canvas.dataset.preview === pendingStamp) return;
    const result = drawRidePreview(panel.canvas, spritePages, req);
    if (result === 'drawn') {
      panel.canvas.dataset.preview = drawnStamp;
      panel.root.classList.add('has-preview');
    } else if (result === 'pending') {
      panel.canvas.dataset.preview = pendingStamp;
    }
  }

  function selectDetailRide(tabId: string, type: RideType, tick = 0): void {
    const tabState = state?.tabs.get(tabId);
    const def = RIDE_CATALOG[type];
    if (!tabState || !def) return;
    const panel = tabState.detail;
    panel.selectedType = type;
    setText(panel.name, def.name);
    setText(panel.cost, formatMoney(def.cost));
    setText(panel.meta, rideFeatureTag(def));
    panel.action.setAttribute('aria-label', `Place ${def.name}`);
    for (const card of tabState.cards) {
      card.button.classList.toggle('is-featured', card.rideType === type);
    }
    panel.canvas.dataset.preview = '';
    drawDetail(panel, tick);
  }

  function queueActiveTabVisible(targetState: RideSelectState, drainNow = false): void {
    if (!win.root.isConnected) return;
    const tabState = targetState.tabs.get(win.activeTab);
    if (!tabState) return;
    let hasObservedForTab = false;
    if (targetState.observer !== null && targetState.observerReady) {
      for (const card of targetState.visibleCards) {
        if (card.tabId === win.activeTab) {
          hasObservedForTab = true;
          break;
        }
      }
    }
    const useObserver = hasObservedForTab;
    let bodyRect: DOMRect | null = null;
    if (!useObserver) {
      bodyRect = win.body.getBoundingClientRect();
      if (bodyRect.height === 0) return;
    }
    for (const card of tabState.cards) {
      if (card.button.hidden) continue;
      const cardRot = thumbRotationFor(card.rideType);
      if (card.cssWidth > 0 && card.cssHeight > 0) {
        if (card.canvas.dataset.preview === `${cardRot}:${card.cssWidth}x${card.cssHeight}`)
          continue;
        if (
          card.canvas.dataset.preview ===
          `pending:${cardRot}:${spritePages.version}:${card.cssWidth}x${card.cssHeight}`
        )
          continue;
      }
      const hasPrebaked = spritePages.peek(rideThumbSpriteKey(card.rideType)) !== undefined;
      let visible = hasPrebaked;
      if (!visible) {
        if (useObserver) {
          visible = targetState.visibleCards.has(card);
        } else if (bodyRect && bodyRect.height > 0) {
          const rect = card.button.getBoundingClientRect();
          visible =
            rect.height > 0 &&
            rect.bottom >= bodyRect.top - VIEWPORT_OVERSCAN_PX &&
            rect.top <= bodyRect.bottom + VIEWPORT_OVERSCAN_PX;
        }
      }
      if (visible) targetState.pendingQueue.add(card);
    }
    if (drainNow) drainBudget(targetState, true);
    else scheduleDrain(targetState);
  }

  function drainBudget(targetState: RideSelectState, flushArrived = false): void {
    if (!win.root.isConnected) {
      targetState.pendingQueue.clear();
      return;
    }
    if (!flushArrived && (isAnyWindowDragging() || targetState.scrolling)) {
      scheduleDrain(targetState);
      return;
    }
    const start = performance.now();
    let drawn = 0;
    const activeTab = win.activeTab;
    const fresh: CardEntry[] = [];

    // Pass 1: Always draw cached or previously-requested ('pending:*') cards FIRST so newly
    // arrived atlas categories are rendered & cached before new fetches or LRU eviction run.
    for (const card of [...targetState.pendingQueue]) {
      if (card.tabId !== activeTab || card.button.hidden) {
        targetState.pendingQueue.delete(card);
        continue;
      }
      const width = card.cssWidth || card.canvas.clientWidth;
      const height = card.cssHeight || card.canvas.clientHeight;
      const cached = hasCachedRidePreview(
        spritePages,
        {
          type: card.rideType,
          dir: 0,
          rotation: thumbRotationFor(card.rideType),
          phase: 0,
          tick: 0,
        },
        width,
        height,
      );
      const wasPending = card.canvas.dataset.preview?.startsWith('pending:') ?? false;
      if (!cached && !wasPending) {
        fresh.push(card);
        continue;
      }
      targetState.pendingQueue.delete(card);
      if (drawThumbnail(card, targetState.lastTick)) {
        drawn++;
        if (
          !flushArrived &&
          !cached &&
          drawn >= 1 &&
          performance.now() - start >= PREVIEW_FRAME_BUDGET_MS
        ) {
          scheduleDrain(targetState);
          return;
        }
      }
    }

    // Pass 2: Start unattempted cards up to the concurrency cap and per-frame CPU budget.
    for (const card of fresh) {
      if (spritePages.inFlightCategoryCount >= MAX_PENDING_MENU_CATEGORIES) break;
      targetState.pendingQueue.delete(card);
      if (drawThumbnail(card, targetState.lastTick)) {
        drawn++;
        if (drawn >= 1 && performance.now() - start >= PREVIEW_FRAME_BUDGET_MS) break;
      }
    }
    if (
      targetState.pendingQueue.size > 0 &&
      spritePages.inFlightCategoryCount < MAX_PENDING_MENU_CATEGORIES
    ) {
      scheduleDrain(targetState);
    }
  }

  function scheduleDrain(targetState: RideSelectState): void {
    if (targetState.rafId !== 0 || targetState.pendingQueue.size === 0) return;
    targetState.rafId = requestAnimationFrame(() => {
      targetState.rafId = 0;
      drainBudget(targetState);
    });
  }

  if (created) {
    const designs = designsPane(win.pane('designs'), ctx);
    const tabs = new Map<string, TabDomState>();
    const cardByButton = new WeakMap<Element, CardEntry>();
    const visibleCards = new Set<CardEntry>();
    const pendingQueue = new Set<CardEntry>();

    const createdState: RideSelectState = {
      designs,
      tabs,
      cardByButton,
      visibleCards,
      pendingQueue,
      rafId: 0,
      observer: null,
      observerReady: false,
      lastUnlockedSignature: '',
      lastRotation: rotationOf(),
      lastTick: 0,
      scrollTimer: 0,
      scrolling: false,
      unsubscribePages: () => {},
      cleanup: () => {},
    };
    state = createdState;
    windowStates.set(win.root, createdState);

    scheduleActiveTabRef = () => {
      createdState.pendingQueue.clear();
      if (win.activeTab === 'designs') {
        createdState.designs.onShow?.();
        return;
      }
      queueActiveTabVisible(createdState, true);
      const tabState = createdState.tabs.get(win.activeTab);
      if (tabState) drawDetail(tabState.detail, createdState.lastTick);
    };

    if (typeof IntersectionObserver === 'function') {
      createdState.observer = new IntersectionObserver(
        (entries) => {
          createdState.observerReady = true;
          let added = false;
          for (const entry of entries) {
            const card = createdState.cardByButton.get(entry.target);
            if (!card) continue;
            if (entry.isIntersecting) {
              createdState.visibleCards.add(card);
              if (card.tabId === win.activeTab && !card.button.hidden) {
                createdState.pendingQueue.add(card);
                added = true;
              }
            } else {
              createdState.visibleCards.delete(card);
            }
          }
          if (added) scheduleDrain(createdState);
        },
        { root: win.body, rootMargin: `${VIEWPORT_OVERSCAN_PX}px 0px` },
      );
    }

    for (const tab of RIDE_TABS) {
      const pane = win.pane(tab.id);

      // Selected-ride detail preview banner pinned cleanly at the top of each category tab.
      const detailRoot = element('div', 'ride-detail-panel');
      detailRoot.hidden = true;
      const stage = element('div', 'ride-detail-stage');
      const detailCanvas = element('canvas', 'ride-detail-canvas');
      detailCanvas.setAttribute('aria-hidden', 'true');
      const rotateBtn = button(
        '',
        () => {
          const panel = tabs.get(tab.id)?.detail;
          if (!panel) return;
          panel.rotationOffset = (panel.rotationOffset + 1) & 3;
          panel.canvas.dataset.preview = '';
          drawDetail(panel, createdState.lastTick);
        },
        'ui-button icon-button ride-detail-rotate',
      );
      rotateBtn.append(icon('rotateRight', 16));
      rotateBtn.setAttribute('aria-label', `Rotate ${tab.label} preview`);
      rotateBtn.title = 'Rotate preview 90°';
      stage.append(detailCanvas, rotateBtn);

      const detailInfo = element('div', 'ride-detail-info');
      const detailName = element('strong', 'ride-detail-name');
      const detailMeta = element('span', 'ride-detail-meta');
      const detailFoot = element('div', 'ride-detail-foot');
      const detailCost = element('span', 'ride-detail-cost');
      const detailAction = button(
        'Build',
        () => {
          const panel = tabs.get(tab.id)?.detail;
          if (panel?.selectedType !== null && panel?.selectedType !== undefined) {
            armRidePlacement(panel.selectedType);
          }
        },
        'ui-button ride-detail-build',
      );
      detailFoot.append(detailCost, detailAction);
      detailInfo.append(detailName, detailMeta, detailFoot);
      detailRoot.append(stage, detailInfo);
      pane.append(detailRoot);

      pane.append(element('p', 'build-guide', BUILD_HELP[tab.id] ?? RIDE_BUILD_HELP));

      // Empty-category research hint box (shown when zero rides in this tab are unlocked).
      const empty = element('div', 'ride-empty-state');
      empty.dataset.empty = '';
      empty.hidden = true;
      const emptyHeading = element('strong', 'ride-empty-heading');
      const emptyList = element('p', 'ui-help ride-empty-list');
      const emptyTip = element('p', 'ui-help ride-empty-tip');
      const openResearch = button(
        'Open research',
        () => ctx.openWindow('research'),
        'ui-button ride-empty-action',
      );
      openResearch.prepend(icon('research', 16));
      empty.append(emptyHeading, emptyList, emptyTip, openResearch);
      pane.append(empty);

      const detail: TabDetailPanel = {
        tabId: tab.id,
        root: detailRoot,
        canvas: detailCanvas,
        name: detailName,
        meta: detailMeta,
        cost: detailCost,
        action: detailAction,
        selectedType: null,
        rotationOffset: 0,
      };

      const grid = element('div', 'card-grid');
      const defs = ridesInTab(tab);
      const cards: CardEntry[] = [];
      for (const def of defs) {
        const card = button(
          '',
          () => {
            selectDetailRide(tab.id, def.id, createdState.lastTick);
            armRidePlacement(def.id);
          },
          'ride-card',
        );
        card.dataset.rideType = String(def.id);
        card.title = def.usesTrack
          ? 'Choose a location for the station, then build track.'
          : tab.id === 'shops'
            ? 'Place next to a footpath. Use Rotate to face the window toward it.'
            : 'Choose a site on owned land.';
        card.setAttribute('aria-label', `${def.name}, ${formatMoney(def.cost)}`);
        card.addEventListener('pointerenter', () =>
          selectDetailRide(tab.id, def.id, createdState.lastTick),
        );
        card.addEventListener('focus', () =>
          selectDetailRide(tab.id, def.id, createdState.lastTick),
        );
        const thumbnail = element('canvas', 'ride-card-thumbnail');
        thumbnail.setAttribute('aria-hidden', 'true');
        const art = element('span', 'ride-card-art');
        art.append(icon(rideIcon(def.id)), thumbnail);
        card.append(
          art,
          element('span', 'ride-card-name', def.name),
          element('span', 'ride-card-cost', formatMoney(def.cost)),
          ...(def.usesTrack ? [element('span', 'ride-card-detail', 'Build track')] : []),
        );
        grid.append(card);
        const entry: CardEntry = {
          tabId: tab.id,
          rideType: def.id,
          button: card,
          canvas: thumbnail,
          cssWidth: 0,
          cssHeight: 0,
        };
        cards.push(entry);
        cardByButton.set(card, entry);
        createdState.observer?.observe(card);
      }
      pane.append(grid);
      tabs.set(tab.id, {
        tab,
        pane,
        cards,
        empty,
        emptyHeading,
        emptyList,
        emptyTip,
        detail,
      });
    }

    const research = win.pane('research');
    research.append(
      element('p', 'ui-help', 'New attractions are discovered through research.'),
      button('Open research', () => ctx.openWindow('research'), 'ui-button'),
    );
    win.showTab('coaster');
    const list = button('Ride list', () => ctx.openWindow('ride-list'), 'ui-button build-action');
    list.prepend(icon('rides', 16));
    list.title = 'Manage attractions already in your park';
    win.body.append(list);

    const onScroll = (): void => {
      createdState.scrolling = true;
      if (createdState.scrollTimer) window.clearTimeout(createdState.scrollTimer);
      createdState.scrollTimer = window.setTimeout(() => {
        createdState.scrollTimer = 0;
        createdState.scrolling = false;
        queueActiveTabVisible(createdState);
      }, 60);
      if (!createdState.observerReady) queueActiveTabVisible(createdState);
    };
    win.body.addEventListener('scroll', onScroll, { passive: true });

    createdState.unsubscribePages = spritePages.onPagesLoaded(() => {
      if (!win.root.isConnected) return;
      queueActiveTabVisible(createdState, true);
      const active = createdState.tabs.get(win.activeTab);
      if (active) drawDetail(active.detail, createdState.lastTick);
    });

    createdState.cleanup = () => {
      createdState.unsubscribePages();
      createdState.observer?.disconnect();
      win.body.removeEventListener('scroll', onScroll);
      if (createdState.scrollTimer) {
        window.clearTimeout(createdState.scrollTimer);
        createdState.scrollTimer = 0;
      }
      if (createdState.rafId) {
        cancelAnimationFrame(createdState.rafId);
        createdState.rafId = 0;
      }
      createdState.pendingQueue.clear();
      createdState.visibleCards.clear();
    };
  } else {
    state = windowStates.get(win.root);
  }

  return {
    update(snapshot: Snapshot | null) {
      if (!snapshot || !state) return;
      state.lastTick = snapshot.tick;
      state.designs.update(snapshot);
      const unlocked = snapshot.research.unlockedRides;
      const hasResearchLeft = snapshot.research.inventionCount > snapshot.research.unlockedCount;
      let unlockedHash = hasResearchLeft ? 1 : 0;
      for (const tabState of state.tabs.values()) {
        for (const card of tabState.cards) {
          unlockedHash = Math.imul(
            unlockedHash ^ (unlocked[card.rideType] === 1 ? card.rideType : 0),
            16777619,
          );
        }
      }
      const unlockedSig = `${snapshot.research.unlockedCount}:${unlockedHash >>> 0}`;
      const unlockedChanged = unlockedSig !== state.lastUnlockedSignature;
      if (unlockedChanged) {
        state.lastUnlockedSignature = unlockedSig;
        for (const tabState of state.tabs.values()) {
          let firstVisible: CardEntry | null = null;
          for (const card of tabState.cards) {
            const hide = unlocked[card.rideType] !== 1;
            if (card.button.hidden !== hide) card.button.hidden = hide;
            if (!hide && firstVisible === null) firstVisible = card;
          }
          const anyUnlocked = firstVisible !== null;
          tabState.empty.hidden = anyUnlocked;
          if (!anyUnlocked) {
            const hint = emptyCategoryResearchHint(tabState.tab, unlocked);
            setText(tabState.emptyHeading, hint.heading);
            setText(tabState.emptyList, hint.summary);
            setText(
              tabState.emptyTip,
              hasResearchLeft
                ? `Enable ${tabState.tab.label} in Research & Development to discover attractions here.`
                : 'All research inventions in this scenario are already discovered.',
            );
          }
          const panel = tabState.detail;
          panel.root.hidden = !anyUnlocked;
          if (anyUnlocked) {
            const currentUnlocked =
              panel.selectedType !== null && unlocked[panel.selectedType] === 1;
            if (!currentUnlocked && firstVisible) {
              selectDetailRide(tabState.tab.id, firstVisible.rideType, snapshot.tick);
            }
          }
        }
        queueActiveTabVisible(state, true);
      }

      const rot = rotationOf();
      if (rot !== state.lastRotation) {
        state.lastRotation = rot;
        queueActiveTabVisible(state, true);
      }

      const activeTabState = state.tabs.get(win.activeTab);
      if (activeTabState && !activeTabState.detail.root.hidden) {
        drawDetail(activeTabState.detail, snapshot.tick);
      }
    },
  };
}
