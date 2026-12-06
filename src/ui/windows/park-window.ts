import { visiblePathLitterCount } from '../../worker/keeper-snapshot';
import { PriceMode } from '../../sim/economy/ledger';
import { ScenarioStatus } from '../../sim/scenario/scenario';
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

const MODE_DESCRIPTIONS: Record<PriceMode, string> = {
  [PriceMode.Free]: 'Guests enter the park for free and ride attractions for free.',
  [PriceMode.Admission]: 'Guests pay once at the park entrance; individual rides are free.',
  [PriceMode.PerRide]: 'Park entry is free; guests pay per ride ticket and stall item.',
};

const FACTOR_REMEDIES: readonly (string | null)[] = [
  null, // Base
  'attract more guests with rides or marketing', // Guest numbers
  'check guest thoughts for hunger, thirst, or prices', // Guest happiness
  'connect footpaths and place an Information Kiosk', // Lost guests
  'hire Mechanics and shorten inspection intervals', // Ride uptime
  'build rides with balanced excitement and intensity', // Ride mix
  'add more varied ride types', // Ride variety
  'hire Handymen and place litter bins on paths', // Litter
  'prevent ride crashes, drownings, and animal escapes', // Casualties
  null, // Zoo appeal
];

/** Plain-English summary of the largest negative factors dragging down the park rating. */
export function ratingAdvice(factors: readonly number[]): string {
  const drags: Array<{ index: number; value: number }> = [];
  for (let i = 1; i < factors.length; i++) {
    const value = factors[i] ?? 0;
    if (value < 0 && FACTOR_REMEDIES[i]) drags.push({ index: i, value });
  }
  if (drags.length === 0) return '';
  drags.sort((a, b) => a.value - b.value);
  const top = drags
    .slice(0, 2)
    .map(
      ({ index, value }) => `${RATING_FACTOR_LABELS[index]} (${value}): ${FACTOR_REMEDIES[index]}`,
    );
  return `Top rating drags — ${top.join('; ')}.`;
}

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
  const ratingDiagnosis = element('p', 'ui-help park-rating-advice');
  ratingDiagnosis.hidden = true;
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
  const modeHint = element('p', 'ui-help park-mode-hint');
  const managePricesBtn = button(
    'Manage ride & stall prices',
    () => ctx.openWindow('ride-list'),
    'ui-button build-action',
  );
  managePricesBtn.prepend(icon('rides', 16));
  managePricesBtn.hidden = true;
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
  const objectiveBadge = element('span', 'park-objective-badge', 'In progress');
  const objective = element('pre', 'ui-pre');
  const objectiveCard = element('div', 'park-objective-card');
  objectiveCard.append(objectiveBadge, objective);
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
        ratingDiagnosis,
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
    win
      .pane('price')
      .append(
        element('p', 'ui-help', 'How guests pay'),
        modeRow,
        modeHint,
        admissionBlock,
        managePricesBtn,
      );
    win
      .pane('stats')
      .append(stats.date.row, stats.tick.row, stats.rides.row, stats.staff.row, stats.litter.row);
    win.pane('objective').append(objectiveCard);
    win.pane('awards').append(noAwards, awards);
  }
  return {
    update(snapshot: Snapshot | null, simStats: Stats | null) {
      if (!snapshot) return;
      const guests = simStats?.guests ?? snapshot.guests.count;
      setText(entrance.guests.value, String(guests));
      setText(entrance.rides.value, String(snapshot.park.rides));
      setText(entrance.value.value, formatMoney(snapshot.economy.parkValue));
      const parkRatingValue = snapshot.scenario.parkRating;
      rating.set(
        parkRatingValue / MAX_PARK_RATING,
        String(parkRatingValue),
        parkRatingValue >= 700 ? 'good' : parkRatingValue >= 450 ? 'warn' : 'bad',
      );
      const advice = parkRatingValue < 750 ? ratingAdvice(snapshot.economy.ratingFactors) : '';
      ratingDiagnosis.hidden = advice === '';
      setText(ratingDiagnosis, advice);
      zooFactor.hidden = snapshot.economy.ratingFactors.length < ratingFactors.length;
      snapshot.economy.ratingFactors.forEach((value, i) => {
        const text = i === 0 ? String(value) : value > 0 ? `+${value}` : String(value);
        setText(ratingFactors[i].value, text);
        if (i > 0) {
          ratingFactors[i].value.dataset.sign = value > 0 ? 'pos' : value < 0 ? 'neg' : 'zero';
        }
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
      setText(modeHint, MODE_DESCRIPTIONS[snapshot.economy.priceMode] ?? '');
      admissionBlock.hidden = snapshot.economy.priceMode !== PriceMode.Admission;
      managePricesBtn.hidden = snapshot.economy.priceMode !== PriceMode.PerRide;
      admission.show(snapshot.economy.admissionPrice);
      setText(stats.tick.value, String(snapshot.tick));
      setText(stats.date.value, formatParkDate(snapshot.tick));
      setText(stats.rides.value, String(snapshot.park.rides));
      setText(stats.staff.value, String(snapshot.staff.count));
      setText(stats.litter.value, String(visiblePathLitterCount(snapshot.litter)));
      const lines = objectiveLines(snapshot.scenario, snapshot.park.loan, snapshot.tick);
      const rules = restrictionLines(snapshot.scenario.restrictions);
      const parkName = ctx.actions.parkName?.();
      const objState = !snapshot.scenario.objective
        ? 'sandbox'
        : snapshot.scenario.status === ScenarioStatus.Won
          ? 'won'
          : snapshot.scenario.status === ScenarioStatus.Lost
            ? 'lost'
            : 'active';
      objectiveBadge.dataset.state = objState;
      setText(
        objectiveBadge,
        objState === 'won'
          ? 'Objective met'
          : objState === 'lost'
            ? 'Objective missed'
            : objState === 'sandbox'
              ? 'Sandbox'
              : 'In progress',
      );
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
