import { ZOO_RESEARCH_CATEGORY, zooResearchName } from '../../sim/research/zoo-research';
import { sceneryResearchName } from '../../sim/research/scenery-research';
import { Funding, FUNDING_MONTHLY_CENTS } from '../../sim/research/research';
import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, gauge, setText, statRow } from '../dom';
import { formatMoney } from '../format';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';

export const RESEARCH_TABS: readonly TabSpec[] = [
  { id: 'development', label: 'Development', icon: 'research' },
  { id: 'funding', label: 'Funding', icon: 'cash' },
];

export const FUNDING_LABELS: ReadonlyArray<readonly [Funding, string]> = [
  [Funding.None, 'None'],
  [Funding.Minimum, 'Minimum'],
  [Funding.Normal, 'Normal'],
  [Funding.Maximum, 'Maximum'],
];

/** Display names for the research category bits. */
export const RESEARCH_CATEGORIES: readonly string[] = [
  'Transport Rides',
  'Gentle Rides',
  'Roller Coasters',
  'Thrill Rides',
  'Water Rides',
  'Shops & Stalls',
  'Scenery & Theming',
  'Zoo',
];

export interface FundingControls {
  root: HTMLElement;
  update(snapshot: Snapshot): void;
}

/** Funding level buttons and category toggles; shared by the research and finance windows. */
export function fundingControls(ctx: UiContext): FundingControls {
  const root = element('div', 'funding-controls');
  const levels = new Map<Funding, HTMLButtonElement>();
  const levelRow = element('div', 'button-row');
  for (const [level, label] of FUNDING_LABELS) {
    const caption =
      level === Funding.None
        ? label
        : `${label} ${formatMoney(FUNDING_MONTHLY_CENTS[level])}/month`;
    const b = button(
      caption,
      () => ctx.actions.command({ type: 'research', action: { type: 'setFunding', level } }),
      'ui-button',
    );
    b.dataset.funding = String(level);
    levels.set(level, b);
    levelRow.append(b);
  }
  const categories = element('div', 'category-list');
  const boxes: HTMLInputElement[] = [];
  let mask = 0;
  let pendingMask: number | null = null;
  RESEARCH_CATEGORIES.forEach((name, bit) => {
    const label = element('label', 'check-row');
    const box = element('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => {
      mask = box.checked ? mask | (1 << bit) : mask & ~(1 << bit);
      pendingMask = mask;
      ctx.actions.command({
        type: 'research',
        action: { type: 'setCategories', mask },
      });
    });
    boxes.push(box);
    label.append(box, element('span', '', name));
    categories.append(label);
  });
  const noCategoryWarning = element(
    'p',
    'ui-help research-warning',
    'Select at least one category to continue researching new items.',
  );
  noCategoryWarning.hidden = true;
  root.append(
    element('p', 'ui-help', 'Research funding'),
    levelRow,
    element('p', 'ui-help', 'Research priorities'),
    categories,
    noCategoryWarning,
  );
  return {
    root,
    update(snapshot) {
      if (pendingMask === snapshot.research.enabledCategoryMask) pendingMask = null;
      if (pendingMask === null) mask = snapshot.research.enabledCategoryMask;
      else mask = pendingMask;
      for (const [level, b] of levels)
        b.setAttribute('aria-pressed', String(snapshot.research.funding === level));
      boxes.forEach((box, bit) => {
        if (bit === ZOO_RESEARCH_CATEGORY)
          box.parentElement!.hidden = !snapshot.scenario.zooEnabled;
        const on = (mask & (1 << bit)) !== 0;
        if (box.checked !== on) box.checked = on;
      });
      const visibleMask = snapshot.scenario.zooEnabled
        ? mask
        : mask & ~(1 << ZOO_RESEARCH_CATEGORY);
      noCategoryWarning.hidden =
        visibleMask !== 0 || snapshot.research.unlockedCount >= snapshot.research.inventionCount;
    },
  };
}

function researchCategoryLabel(itemId: number): string {
  if (itemId < 0) return '—';
  const ride = RIDE_CATALOG[itemId as keyof typeof RIDE_CATALOG];
  if (ride) {
    switch (ride.category) {
      case 'coaster':
        return 'Roller Coasters';
      case 'gentle':
        return 'Gentle Rides';
      case 'thrill':
        return 'Thrill Rides';
      case 'water':
        return 'Water Rides';
      case 'shop':
      case 'stall':
      case 'facility':
        return 'Shops & Stalls';
      default:
        return 'Transport Rides';
    }
  }
  if (sceneryResearchName(itemId)) return 'Scenery & Theming';
  if (zooResearchName(itemId)) return 'Zoo';
  return 'General';
}

export function openResearchWindow(ctx: UiContext): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'research',
    title: 'Research and development',
    kind: 'research',
    width: 340,
    tabs: RESEARCH_TABS,
  });
  const progress = gauge('Progress');
  const current = statRow('Current research');
  const category = statRow('Category');
  const fundingRow = statRow('Current funding');
  const discovered = statRow('Items discovered');
  const notice = element('div', 'research-notice');
  notice.hidden = true;
  const noticeText = element('p', 'ui-help');
  const noticeAction = button('Open Funding', () => win.showTab('funding'), 'ui-button');
  notice.append(noticeText, noticeAction);
  const funding = fundingControls(ctx);
  if (created) {
    win
      .pane('development')
      .append(current.row, category.row, progress.row, fundingRow.row, discovered.row, notice);
    win.pane('funding').append(funding.root);
  }
  return {
    update(snapshot: Snapshot | null) {
      if (!snapshot) return;
      const r = snapshot.research;
      setText(
        current.value,
        r.currentItemId >= 0
          ? `${RIDE_CATALOG[r.currentItemId as keyof typeof RIDE_CATALOG]?.name ?? sceneryResearchName(r.currentItemId) ?? zooResearchName(r.currentItemId) ?? 'Unknown item'} — ${r.progressStage}`
          : r.inventionCount === 0
            ? 'Nothing to research'
            : r.unlockedCount < r.inventionCount
              ? 'No research selected'
              : 'Complete',
      );
      setText(category.value, researchCategoryLabel(r.currentItemId));
      category.row.hidden = r.currentItemId < 0;
      const pct = r.currentCost > 0 ? Math.floor((100 * r.progress) / r.currentCost) : 0;
      progress.set(
        r.currentCost > 0 ? r.progress / r.currentCost : 0,
        r.currentCost > 0 ? `${pct}%` : '',
        r.funding === Funding.None ? 'warn' : 'good',
      );
      const levelName = FUNDING_LABELS.find(([lvl]) => lvl === r.funding)?.[1] ?? 'None';
      const monthly = FUNDING_MONTHLY_CENTS[r.funding] ?? 0;
      setText(
        fundingRow.value,
        r.funding === Funding.None ? 'None (paused)' : `${levelName} · ${formatMoney(monthly)}/mo`,
      );
      fundingRow.value.dataset.sign = r.funding === Funding.None ? 'neg' : 'pos';
      setText(discovered.value, `${r.unlockedCount} of ${r.inventionCount}`);
      const hasRemaining = r.unlockedCount < r.inventionCount;
      if (hasRemaining && r.funding === Funding.None) {
        notice.hidden = false;
        setText(
          noticeText,
          'Research is paused at None funding. Increase funding to unlock items.',
        );
        setText(noticeAction, 'Set funding');
      } else if (hasRemaining && r.currentItemId < 0) {
        notice.hidden = false;
        setText(noticeText, 'No enabled categories have undiscovered items left.');
        setText(noticeAction, 'Choose categories');
      } else {
        notice.hidden = true;
      }
      funding.update(snapshot);
    },
  };
}
