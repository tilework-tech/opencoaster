import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import type { RideCategory, RideType, RideTypeDef } from '../../sim/rides/ride-types';
import { RidePhase } from '../../sim/rides/ride-store';
import { PIECES_BY_ID } from '../../sim/track/catalog';
import { PieceFlag } from '../../sim/track/track-types';
import { button, element, setText } from '../dom';
import { formatMoney } from '../format';
import { icon } from '../icons';
import type { IconName } from '../icons';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';
import { spritePages } from '../../render/sprite-pages';
import { drawRidePreview, previewLoop } from '../ride-preview';
import { designsPane } from '../../designs/designs-pane';
import type { Snapshot } from '../../worker/snapshot';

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

interface TabDetailPanel {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  name: HTMLElement;
  meta: HTMLElement;
  cost: HTMLElement;
  action: HTMLButtonElement;
  selectedType: RideType | null;
  rotationOffset: number;
}

interface RideSelectState {
  designs: ReturnType<typeof designsPane>;
  details: Map<string, TabDetailPanel>;
  unsubscribePages: () => void;
  lastTick: number;
}

/** Per-window state for open New Ride windows. */
const windowStates = new WeakMap<HTMLElement, RideSelectState>();

/**
 * The "new ride" window: category tabs of ride and stall cards. Picking one arms the Ride tool.
 * A card is offered only once research has unlocked its ride type, as the snapshot reports it.
 */
export function openRideSelect(ctx: UiContext): WindowController {
  let state: RideSelectState | undefined;
  const { window: win, created } = ctx.windows.open({
    id: 'ride-select',
    title: 'New attraction',
    kind: 'build',
    width: 400,
    tabs: NEW_RIDE_TABS,
    onClose: () => {
      if (ctx.currentTool() === 'ride') ctx.chooseTool('select');
      const current = windowStates.get(win.root);
      current?.unsubscribePages();
      current?.designs.dispose?.();
    },
  });
  const rotationOf = (): number => ctx.actions.camera().rotation;

  function drawThumbnail(card: HTMLElement, tick: number): void {
    const canvas = card.querySelector<HTMLCanvasElement>('.ride-card-thumbnail');
    if (!canvas) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    const stamp = `${rotationOf()}:${spritePages.version}:${width}x${height}`;
    if (canvas.dataset.preview === stamp) return;
    const result = drawRidePreview(canvas, spritePages, {
      type: Number(card.dataset.rideType) as RideType,
      dir: 0,
      rotation: rotationOf(),
      phase: 0,
      tick,
    });
    if (result === 'drawn') {
      canvas.dataset.preview = stamp;
      card.classList.add('has-thumbnail');
    }
  }

  function drawDetail(panel: TabDetailPanel, tick: number): void {
    if (panel.root.hidden || panel.selectedType === null) return;
    const def = RIDE_CATALOG[panel.selectedType];
    if (!def) return;
    const width = panel.canvas.clientWidth;
    const height = panel.canvas.clientHeight;
    if (width === 0 || height === 0) return;
    const rotation = (rotationOf() + panel.rotationOffset) & 3;
    const animStep = def.usesTrack ? Math.floor(tick / 12) % 24 : Math.floor(tick / 8) % 8;
    const stamp = `${panel.selectedType}:${rotation}:${spritePages.version}:${width}x${height}:${animStep}`;
    if (panel.canvas.dataset.preview === stamp) return;
    const result = drawRidePreview(panel.canvas, spritePages, {
      type: panel.selectedType,
      dir: 0,
      rotation,
      phase: def.usesTrack ? 0 : RidePhase.Running,
      phaseProgress: ((tick % 120) / 120) * 1000,
      trainOffset: def.usesTrack ? animStep * 0.25 : 0,
      tick,
    });
    if (result === 'drawn') {
      panel.canvas.dataset.preview = stamp;
      panel.root.classList.add('has-preview');
    }
  }

  function selectDetailRide(tabId: string, type: RideType, tick = 0): void {
    const panel = state?.details.get(tabId);
    const def = RIDE_CATALOG[type];
    if (!panel || !def) return;
    panel.selectedType = type;
    setText(panel.name, def.name);
    setText(panel.cost, formatMoney(def.cost));
    setText(panel.meta, rideFeatureTag(def));
    panel.action.setAttribute('aria-label', `Place ${def.name}`);
    const pane = win.pane(tabId);
    for (const card of pane.querySelectorAll<HTMLElement>('.ride-card')) {
      card.classList.toggle('is-featured', Number(card.dataset.rideType) === type);
    }
    panel.canvas.dataset.preview = '';
    drawDetail(panel, tick);
  }

  if (created) {
    const designs = designsPane(win.pane('designs'), ctx);
    const details = new Map<string, TabDetailPanel>();
    const createdState: RideSelectState = {
      designs,
      details,
      unsubscribePages: () => {},
      lastTick: 0,
    };
    state = createdState;
    windowStates.set(win.root, createdState);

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
          const panel = details.get(tab.id);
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
          const panel = details.get(tab.id);
          if (panel?.selectedType !== null && panel?.selectedType !== undefined) {
            ctx.actions.chooseRideType(panel.selectedType);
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

      details.set(tab.id, {
        root: detailRoot,
        canvas: detailCanvas,
        name: detailName,
        meta: detailMeta,
        cost: detailCost,
        action: detailAction,
        selectedType: null,
        rotationOffset: 0,
      });

      const grid = element('div', 'card-grid');
      const defs = ridesInTab(tab);
      for (const def of defs) {
        const card = button(
          '',
          () => {
            selectDetailRide(tab.id, def.id, createdState.lastTick);
            ctx.actions.chooseRideType(def.id);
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
      }
      pane.append(grid);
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

    createdState.unsubscribePages = spritePages.onPagesLoaded(() => {
      if (!win.root.isConnected) return;
      for (const card of win.root.querySelectorAll<HTMLElement>('[data-ride-type]')) {
        if (!card.hidden) drawThumbnail(card, createdState.lastTick);
      }
      for (const panel of details.values()) drawDetail(panel, createdState.lastTick);
    });
  } else {
    state = windowStates.get(win.root);
  }

  return {
    update(snapshot: Snapshot | null) {
      if (!snapshot || !state) return;
      state.lastTick = snapshot.tick;
      state.designs.update(snapshot);
      const unlocked = snapshot.research.unlockedRides;
      for (const card of win.root.querySelectorAll<HTMLElement>('[data-ride-type]')) {
        card.hidden = unlocked[Number(card.dataset.rideType)] !== 1;
        if (!card.hidden) drawThumbnail(card, snapshot.tick);
      }
      for (const tab of RIDE_TABS) {
        const pane = win.pane(tab.id);
        const firstVisible = pane.querySelector<HTMLElement>('[data-ride-type]:not([hidden])');
        const anyUnlocked = firstVisible !== null;
        const empty = pane.querySelector<HTMLElement>('[data-empty]');
        if (empty) {
          empty.hidden = anyUnlocked;
          if (!anyUnlocked) {
            const hint = emptyCategoryResearchHint(tab, unlocked);
            const heading = empty.querySelector<HTMLElement>('.ride-empty-heading');
            const listEl = empty.querySelector<HTMLElement>('.ride-empty-list');
            const tipEl = empty.querySelector<HTMLElement>('.ride-empty-tip');
            if (heading) setText(heading, hint.heading);
            if (listEl) setText(listEl, hint.summary);
            if (tipEl) {
              const hasResearchLeft =
                snapshot.research.inventionCount > snapshot.research.unlockedCount;
              setText(
                tipEl,
                hasResearchLeft
                  ? `Enable ${tab.label} in Research & Development to discover attractions here.`
                  : 'All research inventions in this scenario are already discovered.',
              );
            }
          }
        }
        const panel = state.details.get(tab.id);
        if (panel) {
          panel.root.hidden = !anyUnlocked;
          if (anyUnlocked) {
            const currentUnlocked =
              panel.selectedType !== null && unlocked[panel.selectedType] === 1;
            if (!currentUnlocked && firstVisible) {
              selectDetailRide(
                tab.id,
                Number(firstVisible.dataset.rideType) as RideType,
                snapshot.tick,
              );
            } else {
              drawDetail(panel, snapshot.tick);
            }
          }
        }
      }
    },
  };
}
