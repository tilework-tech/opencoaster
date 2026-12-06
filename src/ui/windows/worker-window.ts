import { TILE_UNITS, Z_STEP } from '../../sim/core/constants';
import { STAFF_WAGE_CENTS_PER_WEEK, StaffKind, StaffOrder } from '../../sim/staff/staff-store';
import { SNAPSHOT_STRIDE, STAFF_STAT_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, iconButton, setText, statRow } from '../dom';
import { icon } from '../icons';
import { liveViewport } from '../live-viewport';
import { formatMoney } from '../format';
import { gameDate } from '../../sim/economy/calendar';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';
import { STAFF_KIND_NAMES, staffTaskLabel } from '../staff-roster';
import { zooView } from '../zoo-data';

export interface WorkerDetails {
  id: number;
  name: string;
  kind: number;
  role: string;
  tileX: number;
  tileY: number;
  height: number;
  weeklyWage: number;
  /** Park tick the worker was hired. */
  hiredTick: number;
  /** The activity totals shown for the worker's role. */
  stats: { label: string; value: number }[];
}

/** Stat labels per role, each with its offset in `Snapshot.staffStats`. */
const ROLE_STATS: readonly (readonly (readonly [string, number])[])[] = [
  [
    ['Lawns mown', 1],
    ['Gardens watered', 2],
    ['Litter swept', 0],
    ['Bins emptied', 3],
  ],
  [
    ['Rides inspected', 4],
    ['Rides fixed', 5],
  ],
  [['Vandals stopped', 6]],
  [['Guests entertained', 7]],
];

/** Resolves a worker's display details from the latest transferable snapshot. */
export function workerDetails(snapshot: Snapshot | null, staffId: number): WorkerDetails | null {
  if (!snapshot) return null;
  for (let slot = 0; slot < snapshot.staff.count; slot++) {
    if (snapshot.staffIds[slot] !== staffId) continue;
    const offset = slot * SNAPSHOT_STRIDE;
    const kind = snapshot.staff.data[offset + 3] & 0xff;
    const role = STAFF_KIND_NAMES[kind] ?? 'Staff';
    return {
      id: staffId,
      name: snapshot.staffNames.get(staffId) ?? `${role} ${staffId + 1}`,
      kind,
      role,
      tileX: Math.floor(snapshot.staff.data[offset] / TILE_UNITS),
      tileY: Math.floor(snapshot.staff.data[offset + 1] / TILE_UNITS),
      height: Math.floor(snapshot.staff.data[offset + 2] / Z_STEP),
      weeklyWage: STAFF_WAGE_CENTS_PER_WEEK[kind] ?? 0,
      hiredTick: snapshot.staffStats[slot * STAFF_STAT_STRIDE + 8],
      stats: (ROLE_STATS[kind] ?? []).map(([label, offset]) => ({
        label,
        value: snapshot.staffStats[slot * STAFF_STAT_STRIDE + offset],
      })),
    };
  }
  return null;
}

export const WORKER_TABS: readonly TabSpec[] = [
  { id: 'view', label: 'View', icon: 'info' },
  { id: 'orders', label: 'Orders', icon: 'staff' },
  { id: 'statistics', label: 'Statistics', icon: 'chart' },
];

const ROLE_ORDERS = [
  [
    ['sweep-paths', 'Sweep paths'],
    ['empty-bins', 'Empty bins'],
    ['water-gardens', 'Water gardens'],
    ['mow-grass', 'Mow grass'],
    ['repair-barriers', 'Repair barriers'],
  ],
  [
    ['inspect-rides', 'Inspect rides'],
    ['repair-rides', 'Repair rides'],
  ],
  [['watch-for-vandalism', 'Watch for vandalism']],
  [['entertain-guests', 'Entertain guests']],
  [
    ['feed-animals', 'Feed animals'],
    ['clean-exhibits', 'Clean exhibits'],
    ['check-animal-health', 'Check animal health'],
  ],
] as const;

export type WorkerTaskOrder = (typeof ROLE_ORDERS)[number][number][0];
export type WorkerOrderChange = (staffId: number, order: WorkerTaskOrder, enabled: boolean) => void;
const ORDER_BITS: Record<WorkerTaskOrder, number> = {
  'sweep-paths': 1 << 0,
  'empty-bins': 1 << 1,
  'water-gardens': 1 << 2,
  'inspect-rides': 1 << 3,
  'repair-rides': 1 << 4,
  'watch-for-vandalism': 1 << 5,
  'entertain-guests': 1 << 6,
  'mow-grass': 1 << StaffOrder.MowGrass,
  'feed-animals': 1 << StaffOrder.FeedAnimals,
  'clean-exhibits': 1 << StaffOrder.CleanExhibits,
  'check-animal-health': 1 << StaffOrder.CheckAnimalHealth,
  'repair-barriers': 1 << StaffOrder.RepairBarriers,
};

/** Opens the three-tab inspector for a worker selected from the staff roster. */
export function openWorkerWindow(
  ctx: UiContext,
  staffId: number,
  onOrderChange?: WorkerOrderChange,
): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: `worker-${staffId}`,
    title: 'Worker',
    kind: 'staff',
    width: 320,
    tabs: WORKER_TABS,
  });
  const name = element('strong', 'worker-name');
  let currentWorker: WorkerDetails | null = null;
  let activityLabels = '';
  let activityValues: HTMLElement[] = [];
  const role = statRow('Role');
  const task = statRow('Current task');
  const location = statRow('Location');
  const employed = statRow('Employed');
  const activity = element('div', 'worker-activity');
  const wage = statRow('Wage per week');
  const taskLegend = element('legend', 'stat-label', 'Task orders');
  const patrolHint = element(
    'p',
    'ui-help',
    'This worker follows only the tiles in this patrol area.',
  );
  const assignments = element('fieldset', 'worker-task-orders');
  const assignmentRows = element('div', 'worker-orders-grid');
  const assignmentHint = element('p', 'ui-help');
  assignments.append(
    element('legend', 'stat-label', 'Exhibit assignments'),
    assignmentRows,
    assignmentHint,
  );
  const exhibitControls = new Map<
    number,
    { row: HTMLLabelElement; checkbox: HTMLInputElement; label: HTMLElement }
  >();
  let patrolButton: HTMLButtonElement | undefined;
  let removePatrolButton: HTMLButtonElement | undefined;
  if (created) {
    const view = win.pane('view');
    const locate = iconButton(
      'locate',
      'Locate',
      () => {
        ctx.actions.locateStaff(staffId);
      },
      'ui-button compact-icon-btn',
      undefined,
      16,
    );
    const rename = iconButton(
      'rename',
      'Rename',
      () => {
        if (!currentWorker) return;
        const next = window.prompt(
          'Name for this staff member (blank clears it):',
          currentWorker.name,
        );
        if (next !== null) ctx.actions.renameStaff(staffId, next);
      },
      'ui-button compact-icon-btn',
      undefined,
      16,
    );
    const sack = iconButton(
      'demolish',
      'Sack',
      () => {
        ctx.actions.fireStaff(staffId);
        ctx.windows.close(`worker-${staffId}`);
      },
      'ui-button compact-icon-btn ui-danger',
      undefined,
      16,
    );
    const pickUp = iconButton(
      'pickup',
      'Pick up',
      () => ctx.actions.pickUpPerson('staff', staffId),
      'ui-button compact-icon-btn',
      undefined,
      16,
    );
    const actionBar = element('div', 'button-row action-icon-bar');
    actionBar.append(locate, pickUp, rename, sack);
    view.append(
      liveViewport(`staff:${staffId}`, `Staff ${staffId} live view`),
      name,
      actionBar,
      role.row,
      task.row,
      location.row,
    );

    const orders = win.pane('orders');
    const taskOrders = element('fieldset', 'worker-task-orders');
    const taskHint = element('p', 'ui-help', 'Choose the tasks this worker should perform.');
    const patrol = (patrolButton = button(
      'Edit patrol area',
      () => {
        if (!currentWorker) return;
        ctx.actions.setPatrolStaff(staffId);
        ctx.chooseTool('patrol');
      },
      'ui-button build-action',
    ));
    patrol.prepend(icon('patrol', 16));
    patrol.setAttribute('aria-label', 'Edit this worker patrol area');
    const removeTiles = (removePatrolButton = button(
      'Remove tiles',
      () => {
        if (!currentWorker) return;
        const on = !ctx.alternate();
        ctx.actions.setPatrolStaff(staffId);
        if (ctx.currentTool() !== 'patrol') ctx.chooseTool('patrol');
        ctx.actions.setAlternate(on);
        removeTiles.setAttribute('aria-pressed', String(on));
      },
      'ui-button build-action',
    ));
    removeTiles.prepend(icon('demolish', 16));
    removeTiles.setAttribute('aria-pressed', String(ctx.alternate()));
    removeTiles.title = 'Click patrol tiles on the map to erase them';
    const patrolActions = element('div', 'button-row worker-patrol-actions');
    patrolActions.append(patrol, removeTiles);
    orders.append(taskOrders, taskHint, assignments, patrolActions, patrolHint);

    const statistics = win.pane('statistics');
    statistics.append(wage.row, employed.row, activity);
  }

  return {
    update(snapshot: Snapshot | null) {
      currentWorker = workerDetails(snapshot, staffId) ?? currentWorker;
      const worker = currentWorker;
      win.setTitle(worker ? worker.name : 'Worker');
      setText(name, worker?.name ?? 'Worker no longer employed');
      setText(role.value, worker?.role ?? 'Unavailable');
      setText(
        location.value,
        worker ? `Tile ${worker.tileX}, ${worker.tileY} · height ${worker.height}` : 'Unavailable',
      );
      setText(wage.value, worker ? formatMoney(worker.weeklyWage) : 'Unavailable');
      if (worker) {
        const hired = gameDate(worker.hiredTick);
        setText(employed.value, `${hired.monthName}, year ${hired.year}`);
      } else setText(employed.value, 'Unavailable');
      const stats = worker?.stats ?? [];
      const labels = stats.map((stat) => stat.label).join('|');
      if (labels !== activityLabels) {
        activityLabels = labels;
        activityValues = stats.map(({ label }) => {
          const row = statRow(label);
          activity.append(row.row);
          return row.value;
        });
        activity.replaceChildren(...activityValues.map((value) => value.parentElement as Node));
      }
      stats.forEach(({ value }, index) => setText(activityValues[index], String(value)));
      const orderGroup = win.pane('orders').firstElementChild as HTMLFieldSetElement;
      const selectedKind = worker?.kind ?? -1;
      let staffSlot = -1;
      for (let slot = 0; snapshot && slot < snapshot.staff.count; slot++) {
        if (snapshot.staffIds[slot] === staffId) {
          staffSlot = slot;
          break;
        }
      }
      const orders = staffSlot >= 0 ? (snapshot?.staffOrders[staffSlot] ?? 0) : 0;
      setText(
        task.value,
        staffSlot >= 0 && snapshot
          ? staffTaskLabel(snapshot.staff.data[staffSlot * SNAPSHOT_STRIDE + 3]!)
          : 'Unavailable',
      );
      if (patrolButton) {
        patrolButton.setAttribute('aria-pressed', String(ctx.currentTool() === 'patrol'));
      }
      if (removePatrolButton) {
        removePatrolButton.setAttribute(
          'aria-pressed',
          String(ctx.currentTool() === 'patrol' && ctx.alternate()),
        );
      }
      for (const checkbox of win
        .pane('orders')
        .querySelectorAll<HTMLInputElement>('input[data-order]')) {
        const order = checkbox.dataset.order as WorkerTaskOrder;
        checkbox.checked = (orders & ORDER_BITS[order]) !== 0;
      }
      const zooEnabled = snapshot?.scenario.zooEnabled === true;
      const isKeeper = zooEnabled && selectedKind === StaffKind.Zookeeper;
      assignments.hidden = !isKeeper;
      if (isKeeper) {
        const zoo = zooView(snapshot);
        const exhibitIds = zoo?.keepers.find(({ id }) => id === staffId)?.exhibitIds ?? [];
        const selected = new Set(exhibitIds);
        const choices = new Map<number, string>();
        for (const exhibit of zoo?.exhibits ?? []) {
          if (exhibit.keeperIds.includes(staffId)) selected.add(exhibit.id);
          if (!exhibit.open || selected.has(exhibit.id))
            choices.set(exhibit.id, exhibit.open ? `${exhibit.name} (open)` : exhibit.name);
        }
        for (const id of selected) {
          if (!choices.has(id)) choices.set(id, `Exhibit ${id} (unavailable)`);
        }
        for (const [id, control] of exhibitControls) {
          if (choices.has(id)) continue;
          control.row.remove();
          exhibitControls.delete(id);
        }
        for (const [id, title] of choices) {
          let control = exhibitControls.get(id);
          if (!control) {
            const row = element('label', 'worker-order');
            const checkbox = element('input');
            checkbox.type = 'checkbox';
            checkbox.addEventListener('change', () =>
              ctx.actions.command({
                type: 'zoo',
                action: {
                  type: 'assignKeeper',
                  staffId,
                  exhibitId: id,
                  assigned: checkbox.checked,
                },
              }),
            );
            const label = element('span');
            row.append(checkbox, label);
            assignmentRows.append(row);
            control = { row, checkbox, label };
            exhibitControls.set(id, control);
          }
          setText(control.label, title);
          control.checkbox.checked = selected.has(id);
        }
        setText(
          assignmentHint,
          choices.size
            ? 'Without assignments, this keeper can visit any reachable exhibit.'
            : 'Close an enclosure to assign this keeper to it.',
        );
      }
      setText(
        patrolHint,
        isKeeper
          ? 'Paint a connected route to each keeper gate you want this worker to use.'
          : 'This worker follows only the tiles in this patrol area.',
      );
      const orderKey = selectedKind + '/' + zooEnabled;
      if (orderGroup.dataset.kind !== orderKey) {
        orderGroup.dataset.kind = orderKey;
        const roleOrders = (ROLE_ORDERS[selectedKind] ?? []).filter(
          ([order]) => zooEnabled || order !== 'repair-barriers',
        );
        const controls = roleOrders.map(([order, label]) => {
          const option = element('label', 'worker-order');
          const checkbox = element('input');
          checkbox.type = 'checkbox';
          checkbox.checked = true;
          checkbox.dataset.order = order;
          checkbox.addEventListener('change', () => {
            onOrderChange?.(staffId, order, checkbox.checked);
          });
          option.append(checkbox, element('span', undefined, label));
          return option;
        });
        const grid = element('div', 'worker-orders-grid');
        grid.append(...controls);
        orderGroup.replaceChildren(taskLegend, grid);
        for (const checkbox of orderGroup.querySelectorAll<HTMLInputElement>('input[data-order]')) {
          const order = checkbox.dataset.order as WorkerTaskOrder;
          checkbox.checked = (orders & ORDER_BITS[order]) !== 0;
        }
      }
    },
  };
}
