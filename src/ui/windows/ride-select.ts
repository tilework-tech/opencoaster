import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import type { RideCategory, RideType, RideTypeDef } from '../../sim/rides/ride-types';
import { button, element } from '../dom';
import { formatMoney } from '../format';
import { icon } from '../icons';
import type { IconName } from '../icons';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';
import { spritePages } from '../../render/sprite-pages';
import { drawRidePreview } from '../ride-preview';
import { designsPane } from '../../designs/designs-pane';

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

/** The Designs tab of each open New Ride window. */
const paneControllers = new WeakMap<HTMLElement, ReturnType<typeof designsPane>>();

/**
 * The "new ride" window: category tabs of ride and stall cards. Picking one arms the Ride tool.
 * A card is offered only once research has unlocked its ride type, as the snapshot reports it.
 */
export function openRideSelect(ctx: UiContext): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'ride-select',
    title: 'New attraction',
    kind: 'build',
    width: 360,
    tabs: NEW_RIDE_TABS,
    onClose: () => {
      if (ctx.currentTool() === 'ride') ctx.chooseTool('select');
    },
  });
  let designs = created ? null : paneControllers.get(win.root);
  if (created) {
    designs = designsPane(win.pane('designs'), ctx);
    paneControllers.set(win.root, designs);
    for (const tab of RIDE_TABS) {
      const pane = win.pane(tab.id);
      pane.append(element('p', 'build-guide', BUILD_HELP[tab.id] ?? RIDE_BUILD_HELP));
      const empty = element('p', 'ui-help', 'Research this category to unlock attractions here.');
      empty.dataset.empty = '';
      empty.hidden = true;
      pane.append(empty);
      const grid = element('div', 'card-grid');
      const defs = ridesInTab(tab);
      for (const def of defs) {
        const card = button('', () => ctx.actions.chooseRideType(def.id), 'ride-card');
        card.dataset.rideType = String(def.id);
        card.title = def.usesTrack
          ? 'Choose a location for the station, then build track.'
          : tab.id === 'shops'
            ? 'Place next to a footpath. Use Rotate to face the window toward it.'
            : 'Choose a site on owned land.';
        card.setAttribute('aria-label', `${def.name}, ${formatMoney(def.cost)}`);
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
  }
  const rotationOf = (): number => ctx.actions.camera().rotation;
  /** Draws a card's sprite thumbnail once its pages are loaded, and again when the view turns. */
  function drawThumbnail(card: HTMLElement, tick: number): void {
    const canvas = card.querySelector<HTMLCanvasElement>('.ride-card-thumbnail');
    if (!canvas) return;
    const stamp = `${rotationOf()}:${spritePages.version}:${canvas.clientWidth}`;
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
  return {
    update(snapshot) {
      if (!snapshot) return;
      designs?.update(snapshot);
      const unlocked = snapshot.research.unlockedRides;
      for (const card of win.root.querySelectorAll<HTMLElement>('[data-ride-type]')) {
        card.hidden = unlocked[Number(card.dataset.rideType)] !== 1;
        if (!card.hidden) drawThumbnail(card, snapshot.tick);
      }
      for (const tab of RIDE_TABS) {
        const pane = win.pane(tab.id);
        const anyUnlocked = pane.querySelector('[data-ride-type]:not([hidden])') !== null;
        const empty = pane.querySelector<HTMLElement>('[data-empty]');
        if (empty) empty.hidden = anyUnlocked;
      }
    },
  };
}
