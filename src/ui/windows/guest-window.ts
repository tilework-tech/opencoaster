import { ShopItem, shopItemDef } from '../../sim/rides/shop-items';
import { RIDE_CATALOG } from '../../sim/rides/ride-types';
import { VoucherKind } from '../../sim/economy/vouchers';
import { TILE_UNITS } from '../../sim/core/constants';
import { GuestState } from '../../sim/guests/guest-store';
import { REST_NAUSEA } from '../../sim/guests/resting';
import { DRINK_THIRST_LIMIT, FOOD_HUNGER_LIMIT } from '../../sim/guests/shopping';
import {
  RideInfo,
  RIDE_INFO_STRIDE,
  GUEST_DETAIL_STRIDE,
  GUEST_TARGET_RIDE_OFFSET,
  SNAPSHOT_STRIDE,
  CarriedItem,
  carriedConsumable,
  guestRowState,
} from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, gauge, setText, statRow } from '../dom';
import { icon } from '../icons';
import { entityViewport } from './viewport-window';
import { formatMoney } from '../format';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';

export const THOUGHT_LABELS: readonly string[] = [
  'No thought',
  'Hungry',
  'Thirsty',
  'Needs the toilet',
  'Feeling nauseous',
  'Ride is too intense',
  'Ride enjoyed',
  'Queue is too long',
  'Leaving the park',
  "I'm lost!",
  'Enjoying the scenery',
  'The park is very clean',
  "I've been queuing for ages",
  "I'm tired",
  "I'm running out of money",
  "I'm not paying that much",
  'The litter here is really bad',
  'This path is disgusting',
  'The vandalism here is really bad',
  "I can't find the ride I want",
  "I can't find the exit!",
  'The animals look well cared for',
  'I’m worried about these animals',
  'That animal scared me!',
  'I love my ride photo!',
  'I loved watching the animals play!',
  'The queue TV makes the wait more fun!',
  'Walk-Through Close Encounter! Amazing being right beside the animals!',
  'That Keeper Talk & Feeding Show was fascinating!',
  'Looking right through the glass at the aquarium!',
  'The Dolphin jumped!',
  'Looking right through the glass at the Orca!',
  'Watching the marine life from the overhead bridge is incredible!',
  'That aquarium tank water looks murky!',
  'A Scarlet Macaw flew right overhead in the Aviary!',
  "Look at the Peacock's feathers!",
  'Got soaked in the Splash Zone — amazing!',
  'The Orca jumped SO high!',
  'Those synchronized Dolphin leaps were incredible!',
  'What an unforgettable Marine Splash Show!',
];

export type ThoughtTone = 'positive' | 'negative' | 'neutral';

export interface ThoughtAdvice {
  tip: string;
  actionLabel?: string;
  windowId?: string;
}

const POSITIVE_THOUGHTS = new Set([
  6, 10, 11, 21, 24, 25, 26, 27, 28, 29, 30, 31, 32, 34, 35, 36, 37, 38, 39,
]);
const NEGATIVE_THOUGHTS = new Set([
  1, 2, 3, 4, 5, 7, 9, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 33,
]);

const THOUGHT_ADVICE: Readonly<Record<number, ThoughtAdvice>> = {
  1: {
    tip: 'Guests are hungry — build food stalls along busy footpaths.',
    actionLabel: 'Build stall',
    windowId: 'ride-select',
  },
  2: {
    tip: 'Guests are thirsty — add drink stalls near rides and queues.',
    actionLabel: 'Build stall',
    windowId: 'ride-select',
  },
  3: {
    tip: 'Guests need restrooms — place a Restroom near busy paths.',
    actionLabel: 'Build facility',
    windowId: 'ride-select',
  },
  4: {
    tip: 'Nauseous guests need a First Aid room or benches to recover.',
    actionLabel: 'Place benches',
    windowId: 'scenery',
  },
  5: {
    tip: 'Some guests find a ride too intense — balance the park with gentler rides.',
    actionLabel: 'Open Rides',
    windowId: 'ride-list',
  },
  7: {
    tip: 'Queues are backing up — add capacity, speed up dispatch, or place Queue-Line TVs.',
    actionLabel: 'Open Rides',
    windowId: 'ride-list',
  },
  9: {
    tip: 'Guests are getting lost — connect loops and place an Information Kiosk for maps.',
    actionLabel: 'Footpaths',
    windowId: 'paths',
  },
  12: {
    tip: 'Wait times are long — shorten the queue limit or place Queue-Line TVs.',
    actionLabel: 'Place Queue TVs',
    windowId: 'scenery',
  },
  13: {
    tip: 'Tired guests need places to sit — add benches along main footpaths.',
    actionLabel: 'Place benches',
    windowId: 'scenery',
  },
  14: {
    tip: 'Guests are running out of cash — build a Cash Machine so they can stay longer.',
    actionLabel: 'Build facility',
    windowId: 'ride-select',
  },
  15: {
    tip: 'Guests think prices are too high — check ride and stall prices.',
    actionLabel: 'Open Rides',
    windowId: 'ride-list',
  },
  16: {
    tip: 'Litter is building up — hire Handymen and place litter bins on paths.',
    actionLabel: 'Open Staff',
    windowId: 'staff',
  },
  17: {
    tip: 'Paths need cleaning — hire Handymen and assign patrol zones.',
    actionLabel: 'Open Staff',
    windowId: 'staff',
  },
  18: {
    tip: 'Vandalism is spreading — hire Security guards to patrol busy paths.',
    actionLabel: 'Open Staff',
    windowId: 'staff',
  },
  19: {
    tip: 'Guests cannot reach a ride — check that entrances and exits connect to footpaths.',
    actionLabel: 'Footpaths',
    windowId: 'paths',
  },
  20: {
    tip: 'Guests cannot find the park exit — verify paths connect back to the entrance.',
    actionLabel: 'Footpaths',
    windowId: 'paths',
  },
  22: {
    tip: 'Guests are worried about animal welfare — hire Zookeepers and check exhibits.',
    actionLabel: 'Open Staff',
    windowId: 'staff',
  },
  23: {
    tip: 'An escaped animal scared guests — repair breached barriers and recapture it.',
    actionLabel: 'Zoo tools',
    windowId: 'zoo',
  },
  33: {
    tip: 'Aquarium tank water is murky — place an Aquarium water filter beside the tank and hire Zookeepers to service it.',
    actionLabel: 'Zoo tools',
    windowId: 'zoo',
  },
};

export function thoughtTone(thought: number): ThoughtTone {
  if (POSITIVE_THOUGHTS.has(thought)) return 'positive';
  if (NEGATIVE_THOUGHTS.has(thought)) return 'negative';
  return 'neutral';
}

export function thoughtAdvice(thought: number): ThoughtAdvice | null {
  return THOUGHT_ADVICE[thought] ?? null;
}

export interface GuestDetails {
  happiness: number;
  hunger: number;
  thirst: number;
  toilet: number;
  nausea: number;
  energy: number;
  cash: number;
  thoughts: readonly number[];
}

export interface GuestSummaryRow {
  id: number;
  thought: number;
  tileX: number;
  tileY: number;
  rideIds: readonly number[];
  state?: number;
  targetRide?: number;
  needs?: GuestNeeds;
}

type GuestNeeds = Pick<GuestDetails, 'hunger' | 'thirst' | 'nausea' | 'cash'>;
type GuestNeed = keyof GuestNeeds;

const NEED_FILTERS: Record<GuestNeed, { label: string; matches(value: number): boolean }> = {
  hunger: { label: 'Hungry', matches: (value) => value <= FOOD_HUNGER_LIMIT },
  thirst: { label: 'Thirsty', matches: (value) => value <= DRINK_THIRST_LIMIT },
  nausea: { label: 'Nauseous', matches: (value) => value >= REST_NAUSEA },
  cash: { label: 'Low cash (under $5)', matches: (value) => value < 500 },
};

const RIDE_ACTIVITIES = {
  recent: 'Recently rode',
  riding: 'Riding now',
  queue: 'In queue',
} as const;
type RideActivity = keyof typeof RIDE_ACTIVITIES;

export type GuestSummaryFilter =
  | { kind: 'all' }
  | { kind: 'thought'; value: number }
  | { kind: 'location'; x: number; y: number }
  | { kind: 'ride'; value?: number; activity?: RideActivity }
  | { kind: 'need'; value: GuestNeed };

export function filterGuestSummary(
  guests: readonly GuestSummaryRow[],
  filter: GuestSummaryFilter,
): GuestSummaryRow[] {
  return guests.filter((guest) => {
    if (guest.id < 0) return false;
    if (filter.kind === 'thought') return guest.thought === filter.value;
    if (filter.kind === 'location') return guest.tileX === filter.x && guest.tileY === filter.y;
    if (filter.kind === 'ride') {
      if (filter.activity === 'riding' || filter.activity === 'queue') {
        if (guest.targetRide === undefined || guest.targetRide < 0) return false;
        if (filter.value !== undefined && guest.targetRide !== filter.value) return false;
        return filter.activity === 'riding'
          ? guest.state === GuestState.Riding
          : guest.state === GuestState.Queuing || guest.state === GuestState.Waiting;
      }
      return filter.value === undefined
        ? guest.rideIds.length > 0
        : guest.rideIds.includes(filter.value);
    }
    if (filter.kind === 'need')
      return (
        guest.needs !== undefined && NEED_FILTERS[filter.value].matches(guest.needs[filter.value])
      );
    return true;
  });
}

/** A cursor points at the next write, so walking backwards returns newest entries first. */
export function orderedHistory(cursor: number, ring: readonly number[], minimumId = 1): number[] {
  if (ring.length === 0) return [];
  const next = ((cursor % ring.length) + ring.length) % ring.length;
  return Array.from(
    { length: ring.length },
    (_, i) => ring[(next + ring.length - 1 - i) % ring.length]!,
  ).filter((id) => id >= minimumId);
}

export function guestDetailsText(details: GuestDetails): string {
  const thoughts = details.thoughts
    .filter((thought) => thought > 0)
    .map((thought) => THOUGHT_LABELS[thought] ?? `Thought ${thought}`);
  return [
    `Happiness  ${details.happiness}`,
    `Hunger satisfaction  ${details.hunger}`,
    `Thirst satisfaction  ${details.thirst}`,
    `Toilet  ${details.toilet}`,
    `Nausea  ${details.nausea}`,
    `Energy  ${details.energy}`,
    `Cash  $${(details.cash / 100).toFixed(2)}`,
    'Thoughts',
    ...(thoughts.length ? thoughts : ['No recent thoughts']),
  ].join('\n');
}

/** Describes the voucher a guest carries and the ride or stall it names. */
export function voucherText(kind: number, targetName: string): string {
  if (kind === VoucherKind.HalfPriceRide) return `Voucher: half-price ride on ${targetName}`;
  if (kind === VoucherKind.FreeRide) return `Voucher: free ride on ${targetName}`;
  if (kind === VoucherKind.FreeFoodOrDrink) return `Voucher: free food or drink at ${targetName}`;
  return 'Carrying no vouchers.';
}

/** Lists the souvenirs and other items a guest carries, from the snapshot's carried-items word. */
export function carriedItemsText(mask: number): string {
  const names = [
    [CarriedItem.Balloon, 'Balloon'],
    [CarriedItem.Hat, 'Hat'],
    [CarriedItem.TShirt, 'T-Shirt'],
    [CarriedItem.Umbrella, 'Umbrella'],
    [CarriedItem.Map, 'Park Map'],
    [CarriedItem.Sunglasses, 'Sunglasses'],
    [CarriedItem.CuddlyToy, 'Cuddly Toy'],
    [CarriedItem.OnRidePhoto, 'On-Ride Photo'],
    [CarriedItem.DeluxeRidePhoto, 'Deluxe On-Ride Photo'],
  ] as const;
  const held: string[] = names.filter(([bit]) => (mask & bit) !== 0).map(([, name]) => name);
  const item = carriedConsumable(mask);
  if (item !== ShopItem.None) {
    const def = shopItemDef(item);
    if (def) held.push(def.name);
  }
  return held.length ? `Carrying: ${held.join(', ')}` : 'Carrying no items.';
}

export function guestSelectionText(details: string, tick: number): string {
  return `Selection at tick ${tick}\n${details}`;
}

export const GUEST_SUMMARY_TABS: readonly TabSpec[] = [
  { id: 'all', label: 'Guests', icon: 'guests' },
  { id: 'thought', label: 'By thought', icon: 'thought' },
  { id: 'thought-summary', label: 'Thoughts Summary', icon: 'chart' },
  { id: 'location', label: 'By location', icon: 'map' },
  { id: 'ride', label: 'By ride', icon: 'rides' },
  { id: 'need', label: 'By need', icon: 'info' },
];

export const GUEST_TABS: readonly TabSpec[] = [
  { id: 'view', label: 'View', icon: 'guests' },
  { id: 'stats', label: 'Stats', icon: 'info' },
  { id: 'rides', label: 'Rides', icon: 'rides' },
  { id: 'cash', label: 'Cash info', icon: 'cash' },
  { id: 'thoughts', label: 'Recent thoughts', icon: 'thought' },
  { id: 'items', label: 'Carrying', icon: 'bag' },
];

const NEED_MAX = 255;
/** Energy lives between these bounds, so its bar spans them rather than 0..255. */
const ENERGY_MIN = 32;
const ENERGY_MAX = 128;

export function energyFraction(energy: number): number {
  return Math.max(0, Math.min(1, (energy - ENERGY_MIN) / (ENERGY_MAX - ENERGY_MIN)));
}

export function guestSummaries(snapshot: Snapshot | null): GuestSummaryRow[] {
  if (!snapshot) return [];
  const count = Math.min(
    snapshot.guests.count,
    snapshot.guestIds.length,
    Math.floor(snapshot.guests.data.length / SNAPSHOT_STRIDE),
    Math.floor(snapshot.guestDetails.length / GUEST_DETAIL_STRIDE),
  );
  const result: GuestSummaryRow[] = [];
  for (let i = 0; i < count; i++) {
    const id = snapshot.guestIds[i];
    const layer = i * SNAPSHOT_STRIDE;
    const details = i * GUEST_DETAIL_STRIDE;
    const data = snapshot.guestDetails;
    const cursor = data[details + 7];
    const thought = data[details + 8 + ((cursor + 3) & 3)];
    result.push({
      id,
      thought,
      tileX: Math.floor((snapshot.guests.data[layer] ?? 0) / TILE_UNITS),
      tileY: Math.floor((snapshot.guests.data[layer + 1] ?? 0) / TILE_UNITS),
      rideIds: Array.from(data.subarray(details + 13, details + 17)).filter((id) => id >= 0),
      state: guestRowState(snapshot.guests.data[layer + 3]),
      targetRide: data[details + GUEST_TARGET_RIDE_OFFSET],
      needs: {
        hunger: data[details + 1],
        thirst: data[details + 2],
        nausea: data[details + 4],
        cash: data[details + 6],
      },
    });
  }
  return result;
}

function selectedSummary(
  filter: string,
  rows: readonly GuestSummaryRow[],
  rideActivity?: RideActivity,
): GuestSummaryRow[] {
  if (rideActivity)
    return filterGuestSummary(rows, {
      kind: 'ride',
      value: filter === 'all' ? undefined : Number(filter.slice(5)),
      activity: rideActivity,
    });
  if (filter.startsWith('thought:'))
    return filterGuestSummary(rows, { kind: 'thought', value: Number(filter.slice(8)) });
  if (filter.startsWith('location:')) {
    const [x, y] = filter.slice(9).split(',').map(Number);
    return filterGuestSummary(rows, { kind: 'location', x: x ?? -1, y: y ?? -1 });
  }
  if (filter.startsWith('need:')) {
    const value = filter.slice(5) as GuestNeed;
    if (Object.hasOwn(NEED_FILTERS, value))
      return filterGuestSummary(rows, { kind: 'need', value });
  }
  return filterGuestSummary(rows, { kind: 'all' });
}

function rideLabel(id: number, type?: number): string {
  return `${RIDE_CATALOG[type as keyof typeof RIDE_CATALOG]?.name ?? 'Ride'} ${id + 1}`;
}

function rideName(snapshot: Snapshot, id: number): string {
  for (let i = 0; i < snapshot.rides.count; i++) {
    const offset = i * RIDE_INFO_STRIDE;
    if (snapshot.rideInfo[offset + RideInfo.Id] !== id) continue;
    return rideLabel(id, snapshot.rideInfo[offset + RideInfo.Type]);
  }
  return rideLabel(id);
}

function rideHistory(data: Int32Array, offset: number): number[] {
  return orderedHistory(
    data[offset + 12],
    Array.from({ length: 4 }, (_, i) => data[offset + 13 + i] ?? -1),
    0,
  );
}

function thoughtGroups(snapshot: Snapshot | null, rows: readonly GuestSummaryRow[]) {
  const groups = new Map<number, GuestSummaryRow[]>();
  if (!snapshot) return groups;
  rows.forEach((guest, i) => {
    if (guest.id < 0) return;
    const start = i * GUEST_DETAIL_STRIDE + 8;
    const retained = snapshot.guestDetails.subarray(start, start + 4);
    retained.forEach((thought, j) => {
      if (thought <= 0 || retained.indexOf(thought) !== j) return;
      const members = groups.get(thought);
      if (members) members.push(guest);
      else groups.set(thought, [guest]);
    });
  });
  return groups;
}

function thoughtLabel(thought: number): string {
  return THOUGHT_LABELS[thought] ?? `Thought ${thought}`;
}

function guestCountLabel(count: number): string {
  return `${count} guest${count === 1 ? '' : 's'}`;
}

function renderGuestRoster(
  list: HTMLElement,
  matching: readonly GuestSummaryRow[],
  openGuest: (id: number) => void,
  summaryThought?: number,
): void {
  const signature = matching.map((guest) => guest.id).join(',');
  const label = (guest: GuestSummaryRow): string =>
    `Guest ${guest.id} · tile ${guest.tileX}, ${guest.tileY} · ${thoughtLabel(summaryThought ?? guest.thought)}`;
  if (list.dataset.signature === signature) {
    const buttons = list.querySelectorAll<HTMLButtonElement>('.guest-entry');
    matching.forEach((guest, index) => setText(buttons[index], label(guest)));
    return;
  }
  list.dataset.signature = signature;
  list.replaceChildren(
    ...matching.map((guest) => {
      const line = element('li');
      const open = button(label(guest), () => openGuest(guest.id), 'ui-button guest-entry');
      open.dataset.guestId = String(guest.id);
      line.append(open);
      return line;
    }),
  );
}

/** Park-wide guest list and summaries by thought, location, ride history and current needs. */
export function openGuestWindow(ctx: UiContext): WindowController {
  const controls = new Map<string, HTMLSelectElement>();
  const optionSignatures = new Map<string, string>();
  const lists = new Map<string, HTMLElement>();
  const counts = new Map<string, HTMLElement>();
  const average = statRow('Average happiness');
  const thoughts = element('ul', 'thought-summary-list');
  thoughts.setAttribute('role', 'list');
  thoughts.setAttribute('aria-label', 'Guest thought summary');
  const emptyThoughts = element('p', 'ui-help', 'No active guest thoughts.');
  const sampleNote = element('p', 'ui-help');
  const drillDown = element('div');
  drillDown.hidden = true;
  const selectedLabel = element('p', 'thought-summary-selection');
  const adviceBox = element('div', 'thought-summary-advice');
  adviceBox.hidden = true;
  const adviceText = element('p', 'ui-help');
  let adviceTargetWindow: string | null = null;
  const adviceAction = button(
    '',
    () => {
      if (adviceTargetWindow) ctx.openWindow(adviceTargetWindow);
    },
    'ui-button',
  );
  adviceBox.append(adviceText, adviceAction);
  const matchingGuests = element('ul', 'guest-list');
  matchingGuests.setAttribute('aria-label', 'Matching guests');
  const back = button(
    'All thoughts',
    () => {
      const previous = selectedThought;
      selectedThought = null;
      refreshThoughtSummary();
      if (previous !== null) thoughtButtons.get(previous)?.control.focus();
    },
    'ui-button',
  );
  drillDown.append(back, selectedLabel, adviceBox, matchingGuests);
  const thoughtButtons = new Map<
    number,
    {
      row: HTMLLIElement;
      control: HTMLButtonElement;
      count: HTMLElement;
    }
  >();
  let selectedThought: number | null = null;
  let thoughtOrder = '';
  let currentThoughtGroups = new Map<number, GuestSummaryRow[]>();
  let totalGuests = 0;
  let currentRows: GuestSummaryRow[] = [];
  let currentRideNames = new Map<number, string>();
  let rideActivity: RideActivity = 'recent';
  const { window: win, created } = ctx.windows.open({
    id: 'guests',
    title: 'Guests',
    kind: 'guest',
    width: 340,
    tabs: GUEST_SUMMARY_TABS,
    onTab: refreshSummary,
  });
  if (created) {
    win.body.prepend(average.row);
    for (const tab of GUEST_SUMMARY_TABS) {
      const pane = win.pane(tab.id);
      if (tab.id === 'thought-summary') {
        pane.append(sampleNote, emptyThoughts, thoughts, drillDown);
        continue;
      }
      const control = element('select', 'guest-filter');
      control.setAttribute('aria-label', `Filter guests ${tab.label.toLowerCase()}`);
      control.hidden = tab.id === 'all';
      const list = element('ul', 'guest-list');
      list.setAttribute('aria-label', 'Guests');
      const count = element('p', 'ui-help', '0 guests');
      if (tab.id === 'ride') {
        const activity = element('select', 'guest-filter');
        activity.setAttribute('aria-label', 'Ride activity');
        for (const [value, label] of Object.entries(RIDE_ACTIVITIES)) {
          const option = element('option', '', label);
          option.value = value;
          activity.append(option);
        }
        activity.addEventListener('change', () => {
          rideActivity = activity.value as RideActivity;
          refreshSummary(tab.id);
        });
        pane.append(activity);
      }
      pane.append(control, count, list);
      controls.set(tab.id, control);
      optionSignatures.set(tab.id, '');
      lists.set(tab.id, list);
      counts.set(tab.id, count);
      control.addEventListener('change', () => refreshSummary(tab.id));
    }
  }
  function refreshThoughtSummary(): void {
    const groups = currentThoughtGroups;
    const sampled = currentRows.length < totalGuests;
    sampleNote.hidden = !sampled;
    if (sampled)
      setText(sampleNote, `Showing thoughts from ${currentRows.length} of ${totalGuests} guests.`);
    drillDown.hidden = selectedThought === null;
    emptyThoughts.hidden = selectedThought !== null || groups.size > 0;
    thoughts.hidden = selectedThought !== null || groups.size === 0;
    if (selectedThought !== null) {
      const matching = groups.get(selectedThought) ?? [];
      setText(
        selectedLabel,
        `${thoughtLabel(selectedThought)} · ${guestCountLabel(matching.length)}`,
      );
      const advice = thoughtAdvice(selectedThought);
      adviceBox.hidden = !advice;
      if (advice) {
        setText(adviceText, advice.tip);
        adviceTargetWindow = advice.windowId ?? null;
        adviceAction.hidden = !advice.actionLabel || !advice.windowId;
        if (advice.actionLabel) setText(adviceAction, advice.actionLabel);
      }
      renderGuestRoster(matchingGuests, matching, ctx.openGuest, selectedThought);
      return;
    }
    const sorted = [...groups].sort(([a, left], [b, right]) => right.length - left.length || a - b);
    const nextOrder = sorted.map(([thought]) => thought).join(',');
    for (const [thought, matching] of sorted) {
      if (!thoughtButtons.has(thought)) {
        const row = element('li');
        const control = button(
          '',
          () => {
            selectedThought = thought;
            refreshThoughtSummary();
            back.focus();
          },
          'ui-button thought-summary-entry',
        );
        const count = element('span', 'thought-summary-count');
        control.dataset.tone = thoughtTone(thought);
        control.append(element('span', '', thoughtLabel(thought)), count);
        row.append(control);
        thoughtButtons.set(thought, { row, control, count });
      }
      const entry = thoughtButtons.get(thought)!;
      setText(entry.count, String(matching.length));
      entry.count.setAttribute('aria-label', guestCountLabel(matching.length));
    }
    if (nextOrder !== thoughtOrder) {
      const focused = document.activeElement;
      thoughts.replaceChildren(...sorted.map(([thought]) => thoughtButtons.get(thought)!.row));
      if (focused instanceof HTMLElement && thoughts.contains(focused)) focused.focus();
      thoughtOrder = nextOrder;
    }
  }

  function refreshSummary(tab: string): void {
    if (tab === 'thought-summary') {
      refreshThoughtSummary();
      return;
    }
    const control = controls.get(tab);
    if (!control) return;
    const old = control.value;
    const options: Array<[string, string]> = [['all', tab === 'ride' ? 'Any ride' : 'All guests']];
    if (tab === 'thought') {
      for (const [key, label] of Object.entries(THOUGHT_LABELS)) {
        const thought = Number(key);
        if (thought > 0 && label) options.push([`thought:${thought}`, label]);
      }
    } else if (tab === 'location') {
      const locations = new Map<string, string>();
      for (const row of currentRows)
        locations.set(`${row.tileX},${row.tileY}`, `Tile ${row.tileX}, ${row.tileY}`);
      for (const [key, label] of locations) options.push([`location:${key}`, label]);
    } else if (tab === 'ride') {
      for (const [id, name] of currentRideNames) options.push([`ride:${id}`, name]);
    } else if (tab === 'need') {
      for (const [need, { label }] of Object.entries(NEED_FILTERS))
        options.push([`need:${need}`, label]);
    }
    const optionSignature = options.map(([value, label]) => `${value}:${label}`).join('|');
    if (optionSignatures.get(tab) !== optionSignature) {
      control.replaceChildren(
        ...options.map(([value, label]) => {
          const option = element('option', '', label);
          option.value = value;
          return option;
        }),
      );
      optionSignatures.set(tab, optionSignature);
    }
    if (options.some(([value]) => value === old)) control.value = old;
    const matching = selectedSummary(
      control.value,
      currentRows,
      tab === 'ride' ? rideActivity : undefined,
    );
    setText(counts.get(tab)!, guestCountLabel(matching.length));
    renderGuestRoster(lists.get(tab)!, matching, ctx.openGuest);
  }
  return {
    update(snapshot, stats) {
      const rows = guestSummaries(snapshot);
      totalGuests = stats?.guests ?? rows.length;
      currentRows = rows;
      if (win.activeTab === 'thought-summary') currentThoughtGroups = thoughtGroups(snapshot, rows);
      currentRideNames = new Map();
      if (snapshot) {
        const rideCount = Math.min(
          snapshot.rides.count,
          Math.floor(snapshot.rideInfo.length / RIDE_INFO_STRIDE),
        );
        for (let i = 0; i < rideCount; i++) {
          const offset = i * RIDE_INFO_STRIDE;
          const id = snapshot.rideInfo[offset + RideInfo.Id];
          currentRideNames.set(id, rideLabel(id, snapshot.rideInfo[offset + RideInfo.Type]));
        }
        // A demolished ride can remain in a guest's recent history.
        for (const row of rows)
          for (const id of row.rideIds)
            if (!currentRideNames.has(id)) currentRideNames.set(id, rideLabel(id));
        currentRideNames = new Map([...currentRideNames].sort(([a], [b]) => a - b));
      }
      const n = Math.min(rows.length, snapshot?.guests.count ?? 0);
      let sum = 0;
      for (let i = 0; snapshot && i < n; i++)
        sum += snapshot.guestDetails[i * GUEST_DETAIL_STRIDE] ?? 0;
      setText(average.value, n ? String(Math.round(sum / n)) : '-');
      refreshSummary(win.activeTab);
    },
  };
}

/** Opens an ID-stable guest window with the six information tabs. */
export function openIndividualGuestWindow(ctx: UiContext, guestId: number): WindowController {
  const id = `guest-${guestId}`;
  const { window: win, created } = ctx.windows.open({
    id,
    title: `Guest ${guestId}`,
    kind: 'guest',
    width: 340,
    tabs: GUEST_TABS,
  });
  const where = statRow('Where');
  const gauges = {
    happiness: gauge('Happiness'),
    hunger: gauge('Hunger satisfaction'),
    thirst: gauge('Thirst satisfaction'),
    toilet: gauge('Toilet'),
    nausea: gauge('Nausea'),
    energy: gauge('Energy'),
  };
  const cash = statRow('Cash');
  const voucher = element('p', 'ui-help', 'Carrying no vouchers.');
  const carried = element('p', 'ui-help guest-carried', 'Carrying no items.');
  const thoughts = element('ul', 'thought-list');
  thoughts.setAttribute('aria-label', 'Guest thoughts');
  const rides = element('ul', 'guest-ride-history');
  rides.setAttribute('aria-label', 'Ride history');
  const viewport = entityViewport(ctx, `Guest ${guestId} live view`, {
    kind: 'guest',
    id: guestId,
  });
  let pickUpButton: HTMLButtonElement | undefined;
  if (created) {
    const pickUp = (pickUpButton = button(
      'Pick up',
      () => ctx.actions.pickUpPerson('guest', guestId),
      'ui-button build-action',
    ));
    pickUp.prepend(icon('pickup', 16));
    win.pane('view').append(viewport.root, where.row, pickUp);
    win.pane('stats').append(...Object.values(gauges).map((item) => item.row));
    win.pane('rides').append(rides);
    win.pane('cash').append(cash.row);
    win.pane('thoughts').append(thoughts);
    win.pane('items').append(carried, voucher);
  }
  let signature = '';
  return {
    viewport,
    update(snapshot: Snapshot | null) {
      const row = guestRow(snapshot, guestId);
      if (!snapshot || row === null) {
        win.setTitle(`Guest ${guestId} · left park`);
        setText(where.value, 'No longer in the park');
        if (pickUpButton) pickUpButton.disabled = true;
        return;
      }
      if (pickUpButton) pickUpButton.disabled = false;
      const layer = row * 4;
      const offset = row * GUEST_DETAIL_STRIDE;
      const data = snapshot.guestDetails;
      const x = Math.floor((snapshot.guests.data[layer] ?? 0) / TILE_UNITS);
      const y = Math.floor((snapshot.guests.data[layer + 1] ?? 0) / TILE_UNITS);
      const state =
        (
          [
            'walking',
            'queueing',
            'riding',
            'leaving',
            'shopping',
            'waiting to board',
            'sitting, resting',
          ] as const
        )[guestRowState(snapshot.guests.data[layer + 3]!)] ?? 'unknown';
      win.setTitle(`Guest ${guestId}`);
      setText(where.value, `tile ${x}, ${y} · ${state}`);
      const happinessVal = data[offset] ?? 0;
      const hungerVal = data[offset + 1] ?? 0;
      const thirstVal = data[offset + 2] ?? 0;
      const toiletVal = data[offset + 3] ?? 0;
      const nauseaVal = data[offset + 4] ?? 0;
      const energyVal = data[offset + 5] ?? 0;
      gauges.happiness.set(
        happinessVal / NEED_MAX,
        String(happinessVal),
        happinessVal >= 150 ? 'good' : happinessVal >= 85 ? 'warn' : 'bad',
      );
      gauges.hunger.set(
        hungerVal / NEED_MAX,
        String(hungerVal),
        hungerVal >= 140 ? 'good' : hungerVal > FOOD_HUNGER_LIMIT ? 'warn' : 'bad',
      );
      gauges.thirst.set(
        thirstVal / NEED_MAX,
        String(thirstVal),
        thirstVal >= 140 ? 'good' : thirstVal > DRINK_THIRST_LIMIT ? 'warn' : 'bad',
      );
      gauges.toilet.set(
        toiletVal / NEED_MAX,
        String(toiletVal),
        toiletVal >= 175 ? 'bad' : toiletVal >= 110 ? 'warn' : 'good',
      );
      gauges.nausea.set(
        nauseaVal / NEED_MAX,
        String(nauseaVal),
        nauseaVal >= REST_NAUSEA ? 'bad' : nauseaVal >= 70 ? 'warn' : 'good',
      );
      gauges.energy.set(
        energyFraction(energyVal),
        String(energyVal),
        energyVal >= 85 ? 'good' : energyVal >= 55 ? 'warn' : 'bad',
      );
      setText(cash.value, formatMoney(data[offset + 6] ?? 0));
      setText(carried, carriedItemsText(data[offset + 19] ?? 0));
      const voucherKind = data[offset + 17] ?? 0;
      const voucherTarget = data[offset + 18] ?? -1;
      setText(
        voucher,
        voucherText(
          voucherKind,
          voucherTarget >= 0 ? rideName(snapshot, voucherTarget) : 'nothing',
        ),
      );
      const thoughtsByTime = orderedHistory(
        data[offset + 7] ?? 0,
        Array.from({ length: 4 }, (_, i) => data[offset + 8 + i] ?? 0),
      );
      const rideIds = rideHistory(data, offset);
      const nextSignature = `${thoughtsByTime.join(',')}|${rideIds.join(',')}`;
      if (signature !== nextSignature) {
        signature = nextSignature;
        thoughts.replaceChildren(
          ...(thoughtsByTime.length ? thoughtsByTime : [0]).map((thought) => {
            const item = element(
              'li',
              'guest-thought-item',
              THOUGHT_LABELS[thought] ?? `Thought ${thought}`,
            );
            item.dataset.tone = thoughtTone(thought);
            return item;
          }),
        );
        rides.replaceChildren(
          ...rideIds.map((rideId) => {
            const li = element('li');
            const open = button(
              rideName(snapshot, rideId),
              () => ctx.openRide(rideId),
              'ui-button guest-entry',
            );
            open.title = 'Open ride details';
            li.append(open);
            return li;
          }),
        );
        if (rideIds.length === 0)
          rides.replaceChildren(element('li', 'ui-help', 'No recent rides'));
      }
    },
  };
}

function guestRow(snapshot: Snapshot | null, guestId: number): number | null {
  if (!snapshot || guestId < 0) return null;
  const count = Math.min(snapshot.guests.count, snapshot.guestIds.length);
  for (let i = 0; i < count; i++) if (snapshot.guestIds[i] === guestId) return i;
  return null;
}
