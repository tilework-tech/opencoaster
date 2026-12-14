import { FeedbackDomain } from '../../sim/core/feedback';
import { RESTRICTION_REFUSALS } from '../../sim/scenario/restrictions';
import type { EconomyAction } from '../../sim/economy/actions';
import { CAMPAIGNS, MAX_CAMPAIGN_WEEKS, MIN_CAMPAIGN_WEEKS } from '../../sim/economy/marketing';
import { HISTORY_MONTHS, LedgerCategory } from '../../sim/economy/ledger';
import { LOAN_STEP_CENTS } from '../../sim/economy/finance';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, setText, statRow } from '../dom';
import { formatMoney, formatWholeMoney } from '../format';
import { icon } from '../icons';
import { historyMonths, monthlyChart } from '../monthly-chart';
import { financeOutlook, outlookMessage } from '../finance-outlook';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';
import { fundingControls } from './research-window';
import {
  economyFeedbackMessage,
  isFoodOrDrinkStall,
  isPromotableRide,
  targetOptions,
} from './campaign-targets';
import type { TargetOption } from './campaign-targets';

export const FINANCE_TABS: readonly TabSpec[] = [
  { id: 'summary', label: 'Financial accounts', icon: 'finances' },
  { id: 'cash', label: 'Cash graph', icon: 'cash' },
  { id: 'value', label: 'Park value', icon: 'park' },
  { id: 'profit', label: 'Monthly profit', icon: 'chart' },
  { id: 'revenue', label: 'Revenue', icon: 'bag' },
  { id: 'marketing', label: 'Marketing', icon: 'megaphone' },
  { id: 'research', label: 'Research', icon: 'research' },
];

export const CATEGORY_LABELS: Record<LedgerCategory, string> = {
  [LedgerCategory.RideConstruction]: 'Ride construction',
  [LedgerCategory.RideRunning]: 'Ride running costs',
  [LedgerCategory.Land]: 'Land purchase',
  [LedgerCategory.Landscaping]: 'Landscaping',
  [LedgerCategory.Admission]: 'Park entrance tickets',
  [LedgerCategory.RideTickets]: 'Ride tickets',
  [LedgerCategory.ShopSales]: 'Shop sales',
  [LedgerCategory.ShopStock]: 'Shop stock',
  [LedgerCategory.FoodDrinkSales]: 'Food and drink sales',
  [LedgerCategory.FoodDrinkStock]: 'Food and drink stock',
  [LedgerCategory.Wages]: 'Staff wages',
  [LedgerCategory.Marketing]: 'Marketing',
  [LedgerCategory.Research]: 'Research',
  [LedgerCategory.Interest]: 'Loan interest',
  [LedgerCategory.Donations]: 'Zoo donations',
  [LedgerCategory.AnimalPurchase]: 'Animal purchases',
  [LedgerCategory.AnimalFood]: 'Animal food',
  [LedgerCategory.KeeperWages]: 'Keeper wages',
  [LedgerCategory.COUNT]: '',
};

const DEFAULT_CAMPAIGN_WEEKS = 4;

/** Rebuilds a target list only when its contents change, keeping the player's choice. */
function fillTargetSelect(
  select: HTMLSelectElement,
  options: TargetOption[],
  emptyText: string,
): void {
  const key = options.map((option) => `${option.id}:${option.name}`).join('|');
  if (select.dataset.key !== key) {
    const previous = select.value;
    select.dataset.key = key;
    if (options.length === 0) {
      select.replaceChildren(new Option(emptyText, ''));
      select.title = emptyText;
    } else {
      select.replaceChildren(...options.map((o) => new Option(o.name, String(o.id))));
      select.removeAttribute('title');
      if (options.some((o) => String(o.id) === previous)) select.value = previous;
    }
  }
  select.disabled = options.length === 0;
}

function labelled(text: string, control: HTMLElement): HTMLElement {
  const row = element('label', 'campaign-field');
  row.append(element('span', '', text), control);
  return row;
}

function weeksLabel(weeks: number): string {
  return `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;
}

/** Finances window: monthly summary with loan controls, history graphs, marketing and research funding. */
export function openFinanceWindow(ctx: UiContext): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'finance',
    title: 'Finances',
    kind: 'finance',
    width: 460,
    tabs: FINANCE_TABS,
  });
  const cash = statRow('Cash');
  const loan = statRow('Loan');
  const loanRow = element('div', 'button-row');
  const borrowButton = button(
    'Borrow $1,000',
    () =>
      ctx.actions.command({
        type: 'economy',
        action: { type: 'borrow', cents: LOAN_STEP_CENTS },
      }),
    'ui-button build-action',
  );
  borrowButton.prepend(icon('plus', 16));
  const repayButton = button(
    'Repay $1,000',
    () =>
      ctx.actions.command({ type: 'economy', action: { type: 'repay', cents: LOAN_STEP_CENTS } }),
    'ui-button build-action',
  );
  repayButton.prepend(icon('minus', 16));
  loanRow.append(borrowButton, repayButton);
  const table = element('table', 'ledger-table');
  const head = element('tr');
  head.append(element('th', '', ''), element('th', '', 'This month'));
  for (let m = 0; m < HISTORY_MONTHS; m++) {
    head.append(element('th', '', m === 0 ? 'Last month' : `${m + 1} mo ago`));
  }
  table.append(head);
  const cells: Array<{ row: HTMLElement; now: HTMLElement; before: HTMLElement[] }> = [];
  for (let c = 0; c < LedgerCategory.COUNT; c++) {
    const row = element('tr');
    const now = element('td', 'num');
    const before = Array.from({ length: HISTORY_MONTHS }, () => element('td', 'num'));
    row.hidden = c >= LedgerCategory.Donations;
    cells.push({ row, now, before });
    row.append(element('th', '', CATEGORY_LABELS[c as LedgerCategory]), now, ...before);
    table.append(row);
  }
  const totalRow = element('tr', 'ledger-total');
  const totalNow = element('td', 'num');
  const totalBefore = Array.from({ length: HISTORY_MONTHS }, () => element('td', 'num'));
  totalRow.append(element('th', '', 'Profit'), totalNow, ...totalBefore);
  table.append(totalRow);
  const interestRate = statRow('Interest rate');
  const bills = statRow('Weekly bills');
  const billsBreakdown = element('p', 'ui-help finance-bills-breakdown');
  const outlookLine = element('p', 'ui-help finance-outlook');
  outlookLine.setAttribute('role', 'status');

  const charts = {
    cash: monthlyChart(
      'Cash history',
      [{ label: 'Cash', color: '#a8e88d', value: ({ park }) => park?.cash ?? null }],
      'balance',
    ),
    value: monthlyChart(
      'Valuation history',
      [
        { label: 'Park value', color: '#9bd9ff', value: ({ park }) => park?.parkValue ?? null },
        {
          label: 'Company value',
          color: '#f3c278',
          value: ({ park }) => park?.companyValue ?? null,
        },
      ],
      'balance',
    ),
    profit: monthlyChart(
      'Profit history',
      [
        {
          label: 'Profit',
          color: '#f3c278',
          value: ({ ledger }) => ledger.reduce((sum, value) => sum + value, 0),
        },
      ],
      'money',
    ),
    revenue: monthlyChart(
      'Revenue history',
      [
        {
          label: 'Ride tickets',
          color: '#9bd9ff',
          value: ({ ledger }) => ledger[LedgerCategory.RideTickets],
        },
        {
          label: 'Stalls',
          color: '#f3c278',
          value: ({ ledger }) =>
            ledger[LedgerCategory.ShopSales] + ledger[LedgerCategory.FoodDrinkSales],
        },
        {
          label: 'Zoo donations',
          color: '#a8e88d',
          value: ({ ledger }) => ledger[LedgerCategory.Donations],
        },
      ],
      'money',
    ),
  };
  const noCampaigns = element('p', 'ui-help', 'No active campaigns.');
  const activeBadges = element('ul', 'campaign-badges');
  activeBadges.setAttribute('aria-label', 'Active campaigns');
  activeBadges.setAttribute('role', 'list');
  let activeKey = '';
  const summaryFeedback = element('p', 'ui-help campaign-feedback');
  const marketingFeedback = element('p', 'ui-help campaign-feedback');
  marketingFeedback.setAttribute('role', 'status');
  const feedbackLines = [summaryFeedback, marketingFeedback];

  const durationSelect = element('select', 'campaign-select');
  for (let weeks = MIN_CAMPAIGN_WEEKS; weeks <= MAX_CAMPAIGN_WEEKS; weeks++) {
    durationSelect.append(new Option(weeksLabel(weeks), String(weeks)));
  }
  durationSelect.value = String(DEFAULT_CAMPAIGN_WEEKS);
  const rideSelect = element('select', 'campaign-select');
  const stallSelect = element('select', 'campaign-select');

  const startCampaign = (campaignId: number): void => {
    const campaign = CAMPAIGNS[campaignId];
    const action: EconomyAction = {
      type: 'startCampaign',
      campaignId,
      weeks: Number(durationSelect.value),
    };
    if (campaign.target === 'ride') action.targetId = Number(rideSelect.value);
    if (campaign.target === 'item') action.targetId = Number(stallSelect.value);
    ctx.actions.command({ type: 'economy', action });
  };
  const campaignButtons = CAMPAIGNS.map((_, id) => {
    const b = button('', () => startCampaign(id), 'ui-button');
    b.dataset.campaign = String(id);
    return b;
  });
  const marketing = element('div', 'campaign-list');
  marketing.append(
    labelled('Length', durationSelect),
    labelled('Ride', rideSelect),
    labelled('Food or drink stall', stallSelect),
    ...campaignButtons,
  );
  const funding = fundingControls(ctx);

  let lastFeedbackSeq: number | null = null;

  if (created) {
    win
      .pane('summary')
      .append(
        cash.row,
        loan.row,
        interestRate.row,
        bills.row,
        billsBreakdown,
        outlookLine,
        loanRow,
        summaryFeedback,
        table,
      );
    for (const [id, chart] of Object.entries(charts)) win.pane(id).append(chart.root);
    win.pane('marketing').append(noCampaigns, activeBadges, marketingFeedback, marketing);
    win.pane('research').append(funding.root);
  }
  return {
    update(snapshot: Snapshot | null) {
      if (!snapshot) return;
      const e = snapshot.economy;
      setText(cash.value, formatMoney(snapshot.park.cash));
      cash.value.dataset.sign = snapshot.park.cash < 0 ? 'neg' : 'pos';
      setText(loan.value, `${formatMoney(snapshot.park.loan)} of ${formatMoney(e.maxLoan)} limit`);
      borrowButton.disabled = snapshot.park.loan + LOAN_STEP_CENTS > e.maxLoan;
      if (borrowButton.disabled) borrowButton.title = 'Maximum borrowing limit reached.';
      else borrowButton.removeAttribute('title');
      repayButton.disabled =
        snapshot.park.loan < LOAN_STEP_CENTS || snapshot.park.cash < LOAN_STEP_CENTS;
      if (repayButton.disabled)
        repayButton.title = 'Repayment requires at least $1,000 in loan and cash.';
      else repayButton.removeAttribute('title');
      const outlook = financeOutlook(snapshot);
      setText(interestRate.value, `${(e.annualInterestBps / 100).toFixed(1)}% a year`);
      setText(bills.value, formatMoney(outlook.weeklyBills));
      setText(
        billsBreakdown,
        `Wages ${formatMoney(outlook.wagesPerWeek)} · Interest ${formatMoney(outlook.interestPerWeek)} · Running ${formatMoney(outlook.upkeepPerWeek)} · Research ${formatMoney(outlook.researchPerWeek)} · Marketing ${formatMoney(outlook.marketingPerWeek)}`,
      );
      setText(outlookLine, outlookMessage(outlook));
      outlookLine.hidden = outlook.level === 'ok';
      outlookLine.dataset.level = outlook.level;
      let sumNow = 0;
      const sumBefore = new Array<number>(HISTORY_MONTHS).fill(0);
      for (let c = 0; c < LedgerCategory.COUNT; c++) {
        if (c >= LedgerCategory.Donations)
          cells[c].row.hidden =
            !snapshot.scenario.zooEnabled &&
            e.thisMonth[c] === 0 &&
            e.pastMonths.every((month) => month[c] === 0);
        sumNow += e.thisMonth[c];
        const formatAmount = c === LedgerCategory.Donations ? formatMoney : formatWholeMoney;
        setText(cells[c].now, formatAmount(e.thisMonth[c]));
        for (let m = 0; m < HISTORY_MONTHS; m++) {
          sumBefore[m] += e.pastMonths[m][c];
          setText(
            cells[c].before[m],
            e.monthsCompleted > m ? formatAmount(e.pastMonths[m][c]) : '-',
          );
        }
      }
      setText(totalNow, formatWholeMoney(sumNow));
      totalNow.dataset.sign = sumNow > 0 ? 'pos' : sumNow < 0 ? 'neg' : 'zero';
      for (let m = 0; m < HISTORY_MONTHS; m++) {
        setText(totalBefore[m], e.monthsCompleted > m ? formatWholeMoney(sumBefore[m]) : '-');
        totalBefore[m].dataset.sign =
          e.monthsCompleted > m
            ? sumBefore[m] > 0
              ? 'pos'
              : sumBefore[m] < 0
                ? 'neg'
                : 'zero'
            : 'zero';
      }
      const tab = win.activeTab;
      if (tab === 'cash' || tab === 'value' || tab === 'profit' || tab === 'revenue')
        charts[tab].update(historyMonths(snapshot));

      const rideOptions = targetOptions(snapshot, isPromotableRide);
      const stallOptions = targetOptions(snapshot, (type) => isFoodOrDrinkStall(type));
      fillTargetSelect(rideSelect, rideOptions, 'No rides built yet');
      fillTargetSelect(stallSelect, stallOptions, 'No food or drink stalls built yet');
      const weeks = Number(durationSelect.value);
      CAMPAIGNS.forEach((campaign, id) => {
        const b = campaignButtons[id];
        const unavailableReason = snapshot.scenario.restrictions.forbidMarketing
          ? RESTRICTION_REFUSALS.marketing
          : e.activeCampaigns.some((active) => active.id === id)
            ? 'This campaign is already running.'
            : campaign.target === 'ride' && rideOptions.length === 0
              ? 'Build a promotable ride to run this campaign.'
              : campaign.target === 'item' && stallOptions.length === 0
                ? 'Build a food or drink stall to run this campaign.'
                : undefined;
        setText(
          b,
          `${campaign.name}: ${formatMoney(campaign.weeklyCostCents)}/wk for ${weeksLabel(weeks)} (${formatMoney(campaign.weeklyCostCents * weeks)} total)`,
        );
        b.disabled = unavailableReason !== undefined;
        if (unavailableReason) b.title = unavailableReason;
        else b.removeAttribute('title');
      });

      const feedback = snapshot.feedback;
      if (
        lastFeedbackSeq !== null &&
        feedback.seq !== lastFeedbackSeq &&
        feedback.domain === FeedbackDomain.Economy
      ) {
        for (const line of feedbackLines) setText(line, economyFeedbackMessage(feedback.code));
      }
      lastFeedbackSeq = feedback.seq;
      if (snapshot.scenario.restrictions.forbidMarketing)
        setText(marketingFeedback, RESTRICTION_REFUSALS.marketing);

      const badges = e.activeCampaigns.map(({ id, targetId, weeksLeft }) => {
        const campaign = CAMPAIGNS[id];
        const options = campaign.target === 'ride' ? rideOptions : stallOptions;
        const target = targetId >= 0 ? options.find((option) => option.id === targetId)?.name : '';
        return `${campaign.name}${target ? ` · ${target}` : ''} · ${weeksLabel(weeksLeft)} left`;
      });
      const nextActiveKey = badges.join('\n');
      if (activeKey !== nextActiveKey) {
        activeKey = nextActiveKey;
        activeBadges.replaceChildren(
          ...badges.map((label) => element('li', 'campaign-badge', label)),
        );
      }
      noCampaigns.hidden = badges.length > 0;
      activeBadges.hidden = badges.length === 0;
      funding.update(snapshot);
    },
  };
}
