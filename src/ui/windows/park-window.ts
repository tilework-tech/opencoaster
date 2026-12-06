import { visiblePathLitterCount } from '../../worker/keeper-snapshot';
import { PriceMode } from '../../sim/economy/ledger';
import { restrictionLines } from '../../sim/scenario/restrictions';
import { gameDate, TICKS_PER_MONTH } from '../../sim/economy/calendar';
import { AWARDS } from '../../sim/economy/awards';
import { RATING_FACTOR_LABELS } from '../../sim/economy/park-rating';
import type { Stats } from '../../worker/protocol';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, gauge, setText, statRow } from '../dom';
import { formatMoney } from '../format';
import { historyMonths, monthlyChart } from '../monthly-chart';
import { icon } from '../icons';
import { objectiveLines } from '../objective';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';
import { priceControl } from './price-control';

export const PARK_TABS: readonly TabSpec[] = [
  { id: 'entrance', label: 'View', icon: 'entrance' },
  { id: 'rating', label: 'Park rating', icon: 'park' },
  { id: 'guests', label: 'Guests', icon: 'guests' },
  { id: 'price', label: 'Admission', icon: 'cash' },
  { id: 'stats', label: 'Park statistics', icon: 'info' },
  { id: 'objective', label: 'Objectives', icon: 'news' },
  { id: 'awards', label: 'Awards', icon: 'award' },
];

export const MAX_PARK_RATING = 999;

const MODE_LABELS: ReadonlyArray<readonly [PriceMode, string]> = [
  [PriceMode.Free, 'Free entry'],
  [PriceMode.Admission, 'Pay to enter'],
  [PriceMode.PerRide, 'Pay per ride'],
];

export function formatParkDate(tick: number): string {
  const date = gameDate(tick);
  return `${date.monthName} ${date.day}, Year ${date.year}`;
}

/** Displays park information, admission settings, objectives and awards. */
export function openParkWindow(ctx: UiContext): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'park',
    title: 'Park',
    kind: 'park',
    width: 340,
    tabs: PARK_TABS,
  });
  const entrance = {
    guests: statRow('Guests in park'),
    rides: statRow('Attractions'),
    value: statRow('Park value'),
  };
  const rating = gauge('Park rating');
  const ratingFactors = RATING_FACTOR_LABELS.map((label) => statRow(label));
  const zooFactor = ratingFactors.at(-1)!.row;
  zooFactor.hidden = true;
  const arrivals = {
    chance: statRow('Arrivals per month'),
    cap: statRow('Suggested guest maximum'),
    value: statRow('Ride value for money'),
  };
  const guestChart = monthlyChart(
    'Guest count history',
    [{ label: 'Guests in park', color: '#9bd9ff', value: ({ park }) => park?.guests ?? null }],
    'count',
  );
  const ratingChart = monthlyChart(
    'Park rating history',
    [{ label: 'Park rating', color: '#a8e88d', value: ({ park }) => park?.rating ?? null }],
    'rating',
  );
  const modeButtons = new Map<PriceMode, HTMLButtonElement>();
  const modeRow = element('div', 'button-row');
  for (const [mode, label] of MODE_LABELS) {
    const b = button(
      label,
      () => ctx.actions.command({ type: 'economy', action: { type: 'setPriceMode', mode } }),
      'ui-button',
    );
    b.dataset.priceMode = String(mode);
    modeButtons.set(mode, b);
    modeRow.append(b);
  }
  const admission = priceControl('Park admission', (cents) =>
    ctx.actions.command({ type: 'economy', action: { type: 'setAdmissionPrice', cents } }),
  );
  const admissionBlock = element('div', 'price-block');
  admissionBlock.append(element('p', 'ui-help', 'Admission price'), admission.root);
  const stats = {
    tick: statRow('Simulation tick'),
    date: statRow('Date'),
    rides: statRow('Rides'),
    staff: statRow('Staff'),
    litter: statRow('Litter on paths'),
  };
  const objective = element('pre', 'ui-pre');
  const awards = element('ul', 'park-awards');
  awards.setAttribute('role', 'list');
  awards.hidden = true;
  const noAwards = element('p', 'ui-help', 'No active awards.');
  let awardsKey = '';

  if (created) {
    const quickActions = element('div', 'button-row park-quick-actions');
    const rightsBtn = button(
      'Land rights',
      () => ctx.openWindow('land-rights'),
      'ui-button build-action',
    );
    rightsBtn.prepend(icon('land', 16));
    const marketingBtn = button(
      'Marketing campaigns',
      () => {
        ctx.openWindow('finance');
        ctx.windows.get('finance')?.showTab('marketing');
      },
      'ui-button build-action',
    );
    marketingBtn.prepend(icon('megaphone', 16));
    quickActions.append(rightsBtn, marketingBtn);
    win
      .pane('entrance')
      .append(entrance.guests.row, entrance.rides.row, entrance.value.row, quickActions);
    win
      .pane('rating')
      .append(
        rating.row,
        ratingChart.root,
        element(
          'p',
          'ui-help',
          'Rating rises with happy guests, exciting rides and a tidy, well-run park.',
        ),
        element('p', 'ui-help', 'Rating factors (they add up to the rating, capped at 0-999)'),
        ...ratingFactors.map((factor) => factor.row),
        element('p', 'ui-help', 'Guest arrivals'),
        arrivals.chance.row,
        arrivals.cap.row,
        arrivals.value.row,
      );
    win.pane('guests').append(guestChart.root);
    win.pane('price').append(element('p', 'ui-help', 'How guests pay'), modeRow, admissionBlock);
    win
      .pane('stats')
      .append(stats.date.row, stats.tick.row, stats.rides.row, stats.staff.row, stats.litter.row);
    win.pane('objective').append(objective);
    win.pane('awards').append(noAwards, awards);
  }
  return {
    update(snapshot: Snapshot | null, simStats: Stats | null) {
      if (!snapshot) return;
      const guests = simStats?.guests ?? snapshot.guests.count;
      setText(entrance.guests.value, String(guests));
      setText(entrance.rides.value, String(snapshot.park.rides));
      setText(entrance.value.value, formatMoney(snapshot.economy.parkValue));
      rating.set(
        snapshot.scenario.parkRating / MAX_PARK_RATING,
        String(snapshot.scenario.parkRating),
      );
      zooFactor.hidden = snapshot.economy.ratingFactors.length < ratingFactors.length;
      snapshot.economy.ratingFactors.forEach((value, i) => {
        const text = i === 0 ? String(value) : value > 0 ? `+${value}` : String(value);
        setText(ratingFactors[i].value, text);
      });
      setText(
        arrivals.chance.value,
        String(Math.round((snapshot.economy.guestProbability * TICKS_PER_MONTH) / 65_536)),
      );
      setText(arrivals.cap.value, String(snapshot.economy.suggestedGuestMax));
      setText(arrivals.value.value, formatMoney(snapshot.economy.rideValueForMoney));
      if (win.activeTab === 'guests') guestChart.update(historyMonths(snapshot, guests));
      if (win.activeTab === 'rating') ratingChart.update(historyMonths(snapshot, guests));
      for (const [mode, b] of modeButtons)
        b.setAttribute('aria-pressed', String(snapshot.economy.priceMode === mode));
      admissionBlock.hidden = snapshot.economy.priceMode !== PriceMode.Admission;
      admission.show(snapshot.economy.admissionPrice);
      setText(stats.tick.value, String(snapshot.tick));
      setText(stats.date.value, formatParkDate(snapshot.tick));
      setText(stats.rides.value, String(snapshot.park.rides));
      setText(stats.staff.value, String(snapshot.staff.count));
      setText(stats.litter.value, String(visiblePathLitterCount(snapshot.litter)));
      const lines = objectiveLines(snapshot.scenario, snapshot.park.loan, snapshot.tick);
      const rules = restrictionLines(snapshot.scenario.restrictions);
      const parkName = ctx.actions.parkName?.();
      setText(
        objective,
        [
          ...(parkName ? [`Park: ${parkName}`, ''] : []),
          lines.length ? lines.join('\n') : 'Sandbox: no objective.',
          ...(rules.length ? ['', 'Park rules:', ...rules.map((rule) => `• ${rule}`)] : []),
        ].join('\n'),
      );
      const currentAwards = snapshot.activeAwards
        .filter((award) => award.expiresTick > snapshot.tick)
        .map(({ awardId, expiresTick }) => ({
          awardId,
          months: Math.ceil((expiresTick - snapshot.tick) / TICKS_PER_MONTH),
        }));
      const currentKey = currentAwards
        .map(({ awardId, months }) => `${awardId}:${months}`)
        .join(',');
      if (currentKey !== awardsKey) {
        awardsKey = currentKey;
        const badges = currentAwards.map(({ awardId, months }) => {
          const award = AWARDS[awardId];
          const badge = element('li', 'park-award');
          const details = element('div');
          details.append(
            element('strong', undefined, award?.name ?? `Award ${awardId}`),
            element(
              'div',
              'park-award-duration',
              `${months} month${months === 1 ? '' : 's'} remaining`,
            ),
          );
          if (award) {
            badge.dataset.effect = award.positive ? 'boost' : 'penalty';
            details.append(
              element(
                'div',
                'park-award-effect',
                award.positive ? 'Boosts guest arrivals' : 'Reduces guest arrivals',
              ),
            );
          }
          badge.append(icon('award', 16), details);
          return badge;
        });
        awards.replaceChildren(...badges);
        awards.hidden = badges.length === 0;
        noAwards.hidden = badges.length !== 0;
      }
    },
  };
}
