import { gameDate, TICKS_PER_MONTH } from '../sim/economy/calendar';
import { companyValue } from '../sim/economy/finance';
import type { ParkMonthMetrics } from '../sim/economy/ledger';
import type { Snapshot } from '../worker/snapshot';
import { element } from './dom';
import { formatMoney } from './format';

interface Month {
  index: number;
  current: boolean;
  park: ParkMonthMetrics | null;
  ledger: readonly number[];
}

interface Series {
  label: string;
  color: string;
  value(month: Month): number | null;
}

/** The current month and the retained ledger months, oldest first. */
export function historyMonths(snapshot: Snapshot, guests = snapshot.guests.count): Month[] {
  const { economy, park } = snapshot;
  // At the exact boundary the worker may not have run the rollover tick yet.
  const index = Math.max(0, Math.floor((snapshot.tick - 1) / TICKS_PER_MONTH));
  const count = Math.min(index, economy.monthsCompleted, economy.pastMonths.length);
  const months: Month[] = [];
  for (let offset = count; offset > 0; offset--) {
    months.push({
      index: index - offset,
      current: false,
      park: economy.pastParkMetrics?.[offset - 1] ?? null,
      ledger: economy.pastMonths[offset - 1],
    });
  }
  months.push({
    index,
    current: true,
    park: {
      cash: park.cash,
      parkValue: economy.parkValue,
      companyValue: companyValue({ ...park, parkValue: economy.parkValue }),
      rating: snapshot.scenario.parkRating,
      guests,
    },
    ledger: economy.thisMonth,
  });
  return months;
}

const svgNamespace = 'http://www.w3.org/2000/svg';
const width = 340;
const height = 148;
const left = 54;
const right = 6;
const top = 10;
const bottom = 116;
const plotWidth = width - left - right;
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('en-US');

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function tickValues(values: Array<number | null>, money: boolean, includeZero: boolean): number[] {
  const points = values.filter((n) => n !== null);
  const unit = money ? 100 : 1;
  let low = includeZero ? Math.min(0, ...points) : Math.min(...points);
  let high = includeZero ? Math.max(unit, ...points) : Math.max(...points);
  if (low === high) {
    const margin = Math.max(unit, Math.abs(low) / 20);
    low -= margin;
    high += margin;
  }
  const approximate = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(approximate));
  const step = Math.max(unit, [1, 2, 5, 10].find((n) => n * power >= approximate)! * power);
  const start = Math.floor(low / step);
  const end = Math.ceil(high / step);
  return Array.from({ length: end - start + 1 }, (_, i) => (start + i) * step);
}

function monthLabel(index: number): string {
  const { monthName, year } = gameDate(index * TICKS_PER_MONTH);
  return `${monthName}, Year ${year}`;
}

/** A monthly chart with stable per-month targets for pointer, touch and keyboard inspection. */
export function monthlyChart(
  title: string,
  series: readonly Series[],
  scale: 'money' | 'balance' | 'count' | 'rating',
): { root: HTMLElement; update(months: Month[]): void } {
  const money = scale === 'money' || scale === 'balance';
  const root = element('figure', 'monthly-chart');
  const legend = element('figcaption', 'monthly-chart-legend');
  for (const { label, color } of series) {
    const swatch = element('span', 'monthly-chart-key', label);
    swatch.style.setProperty('--series-color', color);
    legend.append(swatch);
  }

  const graph = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'group',
    'aria-label': title,
  });
  const grid = svg('g', { 'aria-hidden': 'true' });
  const traces = svg('g', { 'aria-hidden': 'true' });
  const targets = svg('g', {});
  graph.append(grid, traces, targets);
  const readout = element('div', 'monthly-chart-readout');
  const hint = element('span', '', '○ Month in progress');
  const tip = element('div', 'monthly-chart-tooltip');
  tip.id = `${title.toLowerCase().replaceAll(' ', '-')}-tooltip`;
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  readout.append(hint, tip);
  root.append(legend, graph, readout);

  let months: Month[] = [];
  let values: Array<Array<number | null>> = [];
  let layoutKey = '';
  let dataKey = '';
  let hovered = -1;
  let focused = -1;
  let touched = -1;

  function showTooltip(): void {
    const i = hovered >= 0 ? hovered : focused >= 0 ? focused : touched;
    const month = months[i];
    for (let index = 0; index < targets.children.length; index++)
      targets.children[index].classList.toggle('is-inspected', index === i);
    tip.hidden = !month;
    hint.hidden = Boolean(month);
    if (!month) return;

    const heading = element(
      'strong',
      '',
      monthLabel(month.index) + (month.current ? ' · In progress' : ''),
    );
    const figures = values.map((points, s) => {
      const value = points[i];
      const text =
        value === null ? 'No record' : money ? formatMoney(value) : integer.format(value);
      const figure = element('span', 'monthly-chart-key', `${series[s].label} ${text}`);
      figure.style.setProperty('--series-color', series[s].color);
      return figure;
    });
    tip.replaceChildren(heading, ...figures);
  }

  return {
    root,
    update(nextMonths) {
      const nextValues = series.map((line) => nextMonths.map(line.value));
      const nextLayout = nextMonths.map(({ index }) => index).join(',');
      const nextData = JSON.stringify(nextValues);
      if (nextLayout === layoutKey && nextData === dataKey) return;
      months = nextMonths;
      values = nextValues;
      const column = plotWidth / months.length;
      const x = (i: number): number => left + (i + 0.5) * column;

      if (nextLayout !== layoutKey) {
        hovered = focused = touched = -1;
        targets.replaceChildren(
          ...months.map((month, i) => {
            const hit = svg('rect', {
              class: 'monthly-chart-target',
              x: left + i * column,
              y: top,
              width: column,
              height: bottom - top,
              tabindex: 0,
              'aria-label': monthLabel(month.index),
              'aria-describedby': tip.id,
            });
            hit.addEventListener('pointerenter', () => {
              hovered = i;
              showTooltip();
            });
            hit.addEventListener('pointerleave', () => {
              hovered = -1;
              showTooltip();
            });
            hit.addEventListener('focus', () => {
              focused = i;
              showTooltip();
            });
            hit.addEventListener('blur', () => {
              focused = -1;
              touched = -1;
              showTooltip();
            });
            hit.addEventListener('pointerdown', (event) => {
              if (event.pointerType !== 'touch') return;
              touched = i;
              showTooltip();
            });
            hit.addEventListener('keydown', (event) => {
              if (event.key !== 'Escape' || tip.hidden) return;
              event.stopPropagation();
              hovered = focused = touched = -1;
              showTooltip();
            });
            return hit;
          }),
        );
      }
      layoutKey = nextLayout;
      dataKey = nextData;

      const ticks =
        scale === 'rating'
          ? [0, 250, 500, 750, 999]
          : tickValues(values.flat(), money, scale !== 'balance');
      const min = ticks[0];
      const max = ticks[ticks.length - 1];
      const y = (value: number): number => bottom - ((value - min) / (max - min)) * (bottom - top);
      grid.replaceChildren();
      for (const tick of ticks) {
        const cy = y(tick);
        const line = svg('line', {
          x1: left,
          x2: width - right,
          y1: cy,
          y2: cy,
          class: tick === 0 ? 'monthly-chart-zero' : '',
        });
        const label = svg('text', {
          x: left - 5,
          y: cy,
          'text-anchor': 'end',
          'dominant-baseline': 'middle',
        });
        label.textContent = money
          ? `${tick < 0 ? '−' : ''}$${compact.format(Math.abs(tick) / 100)}`
          : compact.format(tick);
        grid.append(line, label);
      }
      months.forEach(({ index }, i) => {
        const date = gameDate(index * TICKS_PER_MONTH);
        const label = svg('text', { x: x(i), y: bottom + 15, 'text-anchor': 'middle' });
        label.textContent = date.monthName.slice(0, 3);
        grid.append(label);
        if (i === 0 || date.month === 0) {
          const year = svg('text', { x: x(i), y: bottom + 27, 'text-anchor': 'middle' });
          year.textContent = `Year ${date.year}`;
          grid.append(year);
        }
      });

      traces.replaceChildren();
      values.forEach((points, s) => {
        const color = series[s].color;
        let previous: number | null = null;
        points.forEach((value, i) => {
          if (value !== null) {
            if (previous !== null)
              traces.append(
                svg('line', {
                  x1: x(i - 1),
                  y1: y(previous),
                  x2: x(i),
                  y2: y(value),
                  stroke: color,
                  'stroke-dasharray': months[i].current ? '4 3' : 'none',
                }),
              );
            traces.append(
              svg('circle', {
                cx: x(i),
                cy: y(value),
                r: 3,
                stroke: color,
                fill: months[i].current ? 'var(--history-plot)' : color,
              }),
            );
          }
          previous = value;
        });
      });
      showTooltip();
    },
  };
}
