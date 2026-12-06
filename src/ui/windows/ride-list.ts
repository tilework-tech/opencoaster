import { FeedbackDomain } from '../../sim/core/feedback';
import { RideState } from '../../sim/rides/ride-store';
import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, iconButton, setText } from '../dom';
import { formatMoney } from '../format';
import { icon } from '../icons';
import { feedbackMessage } from '../track-tool';
import type { UiContext, WindowController } from '../ui-types';

export const RIDE_STATE_NAMES = ['Closed', 'Open', 'Testing', 'Broken down'] as const;

export const LIST_TABS = [
  {
    id: 'rides',
    label: 'Rides',
    icon: 'rides',
    categories: ['gentle', 'thrill', 'coaster', 'water'],
  },
  { id: 'stalls', label: 'Shops and stalls', icon: 'food', categories: ['shop', 'stall'] },
  { id: 'facilities', label: 'Guest facilities', icon: 'toilet', categories: ['facility'] },
] as const;

const COLUMNS = [
  { key: 'name', label: 'Name', description: '' },
  { key: 'status', label: 'Status', description: '' },
  { key: 'profit', label: 'Profit', description: 'Recorded revenue less stock and running costs' },
  {
    key: 'popularity',
    label: 'Popularity',
    description: 'Customers served in the recent five-minute window',
  },
  { key: 'excitement', label: 'Excitement', description: 'Measured ride excitement' },
  { key: 'queue', label: 'Queue', description: 'Guests currently waiting' },
] as const;

type SortKey = (typeof COLUMNS)[number]['key'];
type TabId = (typeof LIST_TABS)[number]['id'];
type Direction = 1 | -1;
const names = new Intl.Collator('en', { numeric: true });

interface Attraction {
  id: number;
  name: string;
  status: RideState;
  profit: number;
  popularity: number;
  excitement: number | null;
  queue: number;
  x: number;
  y: number;
}

function compareAttractions(
  a: Attraction,
  b: Attraction,
  key: SortKey,
  direction: Direction,
): number {
  const left = a[key];
  const right = b[key];
  if (left === null || right === null) {
    if (left !== right) return left === null ? 1 : -1;
  }
  const byValue =
    typeof left === 'number' && typeof right === 'number'
      ? left - right
      : typeof left === 'string' && typeof right === 'string'
        ? names.compare(left, right)
        : 0;
  return byValue * direction || names.compare(a.name, b.name) || a.id - b.id;
}

function makeAttractionRow(ctx: UiContext, id: number, onStatus: (id: number) => void) {
  const row = element('tr');
  const nameCell = element('th');
  nameCell.scope = 'row';
  const name = button('', () => ctx.openRide(id), 'list-row');
  name.dataset.rideId = String(id);
  name.title = 'Open attraction details';
  const label = element('span', 'list-name');
  name.append(label);
  nameCell.append(name);
  const status = element('td', 'ride-list-status');
  const profit = element('td', 'ride-list-number');
  const popularity = element('td', 'ride-list-number');
  const excitement = element('td', 'ride-list-number');
  const queue = element('td', 'ride-list-number');
  const actions = element('td', 'ride-list-actions');
  let data: Attraction;
  const toggle = button(
    '',
    () => {
      onStatus(id);
      ctx.actions.setRideStatus(id, data.status === RideState.Closed ? 'open' : 'close');
    },
    'ui-button compact-icon-btn stoplight-toggle',
  );
  const locate = iconButton(
    'locate',
    'Locate',
    () => ctx.actions.locate(data.x, data.y),
    'ui-button compact-icon-btn',
    undefined,
    16,
  );
  actions.append(toggle, locate);
  row.append(nameCell, status, profit, popularity, excitement, queue, actions);
  return {
    row,
    update(next: Attraction): void {
      data = next;
      setText(label, data.name);
      setText(status, RIDE_STATE_NAMES[data.status] ?? 'Unknown');
      const stateKey =
        data.status === RideState.Open
          ? 'open'
          : data.status === RideState.Testing
            ? 'testing'
            : data.status === RideState.Broken
              ? 'broken'
              : 'closed';
      status.dataset.state = stateKey;
      row.dataset.state = stateKey;
      setText(profit, formatMoney(data.profit));
      profit.dataset.sign = data.profit > 0 ? 'pos' : data.profit < 0 ? 'neg' : 'zero';
      setText(popularity, String(data.popularity));
      setText(excitement, data.excitement === null ? '—' : (data.excitement / 100).toFixed(2));
      setText(queue, String(data.queue));
      const action = data.status === RideState.Closed ? 'Open' : 'Close';
      toggle.dataset.state = stateKey;
      toggle.setAttribute('aria-label', action + ' ' + data.name);
      toggle.title =
        data.status === RideState.Broken ? `${data.name} is broken down` : `${action} ${data.name}`;
      toggle.disabled = data.status === RideState.Broken;
      locate.setAttribute('aria-label', 'Locate ' + data.name);
      locate.title = 'Locate ' + data.name;
    },
  };
}

function attractionTable(
  ctx: UiContext,
  tab: (typeof LIST_TABS)[number],
  onStatus: (id: number) => void,
) {
  const scroll = element('div', 'ride-list-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', tab.label + ' management');
  const table = element('table', 'ride-list');
  table.setAttribute('aria-label', tab.label);
  const headers = table.createTHead().insertRow();
  const body = table.createTBody();
  const summary = element('p', 'ui-help ride-list-summary');
  const feedback = element('p', 'ui-help ride-list-feedback');
  feedback.setAttribute('role', 'status');
  const empty = element(
    'p',
    'ui-help',
    tab.id === 'rides'
      ? 'No rides built yet.'
      : tab.id === 'stalls'
        ? 'No shops or stalls built yet.'
        : 'No facilities built yet.',
  );
  const rendered = new Map<number, ReturnType<typeof makeAttractionRow>>();
  let records: Attraction[] = [];
  let key: SortKey = 'name';
  let direction: Direction = 1;
  const sortHeaders = new Map<SortKey, HTMLElement>();

  function render(): void {
    const present = new Set(records.map(({ id }) => id));
    for (const [id, nodes] of rendered) {
      if (present.has(id)) continue;
      nodes.row.remove();
      rendered.delete(id);
    }
    records.sort((a, b) => compareAttractions(a, b, key, direction));
    for (const [index, attraction] of records.entries()) {
      let nodes = rendered.get(attraction.id);
      if (!nodes) {
        nodes = makeAttractionRow(ctx, attraction.id, onStatus);
        rendered.set(attraction.id, nodes);
      }
      nodes.update(attraction);
      const atIndex = body.children[index] ?? null;
      if (nodes.row !== atIndex) body.insertBefore(nodes.row, atIndex);
    }
    scroll.hidden = records.length === 0;
    empty.hidden = records.length > 0;
    summary.hidden = records.length === 0;
    if (records.length > 0) {
      let openCount = 0;
      let testingCount = 0;
      let brokenCount = 0;
      let closedCount = 0;
      for (const r of records) {
        if (r.status === RideState.Open) openCount++;
        else if (r.status === RideState.Testing) testingCount++;
        else if (r.status === RideState.Broken) brokenCount++;
        else closedCount++;
      }
      const parts = [`${records.length} total`];
      if (openCount > 0) parts.push(`${openCount} open`);
      if (testingCount > 0) parts.push(`${testingCount} testing`);
      if (closedCount > 0) parts.push(`${closedCount} closed`);
      if (brokenCount > 0) parts.push(`${brokenCount} broken`);
      setText(summary, parts.join(' · '));
      summary.dataset.alert = brokenCount > 0 ? 'true' : 'false';
    }
  }

  for (const column of COLUMNS) {
    const th = element('th');
    th.scope = 'col';
    if (column.key === key) th.setAttribute('aria-sort', 'ascending');
    const sort = button(
      column.label,
      () => {
        sortHeaders.get(key)?.removeAttribute('aria-sort');
        direction =
          key === column.key
            ? direction === 1
              ? -1
              : 1
            : column.key === 'name' || column.key === 'status'
              ? 1
              : -1;
        key = column.key;
        th.setAttribute('aria-sort', direction === 1 ? 'ascending' : 'descending');
        render();
      },
      'ui-button ride-list-sort',
    );
    if (column.description) sort.title = column.description;
    th.append(sort);
    headers.append(th);
    sortHeaders.set(column.key, th);
  }
  const actions = element('th', '', 'Actions');
  actions.scope = 'col';
  headers.append(actions);
  scroll.append(table);
  scroll.hidden = true;
  return {
    nodes: [summary, feedback, scroll, empty],
    feedback,
    update(next: Attraction[]): void {
      records = next;
      render();
    },
  };
}

/** Management tables for built rides, stalls, and facilities. */
export function openRideList(ctx: UiContext): WindowController {
  const { window: win } = ctx.windows.open({
    id: 'ride-list',
    title: 'Rides and attractions',
    kind: 'ride',
    tabs: LIST_TABS.map(({ id, label, icon }) => ({ id, label, icon })),
  });
  const build = button(
    'New attraction',
    () => ctx.openWindow('ride-select'),
    'ui-button build-action build-primary',
  );
  build.prepend(icon('newRide', 16));
  build.title = 'Browse attractions to build';
  const footer = element('div', 'ride-list-footer');
  footer.append(build);
  win.body.append(footer);
  const tables = new Map<TabId, ReturnType<typeof attractionTable>>();
  let lastFeedbackSeq: number | undefined;
  let pendingStatus: { id: number; tab: TabId } | undefined;
  for (const tab of LIST_TABS) {
    const view = attractionTable(ctx, tab, (id) => {
      pendingStatus = { id, tab: tab.id };
      setText(view.feedback, '');
    });
    win.pane(tab.id).append(...view.nodes);
    tables.set(tab.id, view);
  }

  return {
    update(snapshot: Snapshot | null) {
      if (!snapshot) return;
      const rows: Record<TabId, Attraction[]> = { rides: [], stalls: [], facilities: [] };
      const info = snapshot.rideInfo;
      for (let i = 0; i < snapshot.rides.count; i++) {
        const o = i * RIDE_INFO_STRIDE;
        const id = info[o + RideInfo.Id];
        const def = RIDE_CATALOG[info[o + RideInfo.Type] as keyof typeof RIDE_CATALOG];
        const category = def?.category;
        const tab =
          category === 'stall' || category === 'shop'
            ? 'stalls'
            : category === 'facility'
              ? 'facilities'
              : 'rides';
        const rated =
          tab === 'rides' &&
          ((info[o + RideInfo.Flags] & RideFlag.Tested) !== 0 ||
            (!def?.usesTrack && info[o + RideInfo.Excitement] > 0));
        rows[tab].push({
          id,
          name: (def?.name ?? 'Ride') + ' ' + (id + 1),
          status: info[o + RideInfo.State],
          profit: info[o + RideInfo.OperatingProfitCents],
          popularity: info[o + RideInfo.RecentCustomers],
          excitement: rated ? info[o + RideInfo.Excitement] : null,
          queue: info[o + RideInfo.QueueLength],
          x: info[o + RideInfo.RideX],
          y: info[o + RideInfo.RideY],
        });
      }
      for (const [tab, view] of tables) view.update(rows[tab]);
      const feedback = snapshot.feedback;
      if (
        feedback.seq !== lastFeedbackSeq &&
        feedback.domain === FeedbackDomain.Ride &&
        pendingStatus?.id === feedback.subject
      ) {
        const message = feedbackMessage(feedback.domain, feedback.code, feedback.detail);
        setText(tables.get(pendingStatus.tab)!.feedback, message.ok ? '' : message.text);
        pendingStatus = undefined;
      }
      lastFeedbackSeq = feedback.seq;
    },
  };
}
