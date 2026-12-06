import { ENTERTAINER_COSTUME_NAMES, StaffKind, StaffTask } from '../sim/staff/staff-store';
import type { EntertainerCostume } from '../sim/staff/staff-store';
import { SNAPSHOT_STRIDE, staffRowCostume, staffRowTask, type Snapshot } from '../worker/snapshot';
import { button, element, iconButton, setText } from './dom';
import type { IconName } from './icons';

export const STAFF_KIND_NAMES = [
  'Handyman',
  'Mechanic',
  'Security',
  'Entertainer',
  'Zookeeper',
] as const;

const STAFF_TASK_LABELS: Record<StaffTask, string> = {
  [StaffTask.Patrolling]: 'Patrolling',
  [StaffTask.Sweeping]: 'Sweeping litter',
  [StaffTask.EmptyingBin]: 'Emptying a bin',
  [StaffTask.WateringGarden]: 'Watering flowers',
  [StaffTask.MowingGrass]: 'Mowing grass',
  [StaffTask.RepairingBarrier]: 'Repairing a barrier',
  [StaffTask.InspectingRide]: 'Inspecting a ride',
  [StaffTask.RepairingRide]: 'Repairing a ride',
  [StaffTask.WatchingForVandalism]: 'Watching for vandalism',
  [StaffTask.Entertaining]: 'Entertaining guests',
  [StaffTask.HeadingToExhibit]: 'Heading to an exhibit',
  [StaffTask.FeedingAnimals]: 'Feeding animals',
  [StaffTask.CleaningExhibit]: 'Cleaning an exhibit',
  [StaffTask.CheckingAnimalHealth]: 'Checking animal health',
  [StaffTask.TreatingAnimal]: 'Treating an animal',
  [StaffTask.LeavingExhibit]: 'Leaving an exhibit',
  [StaffTask.Idle]: 'Idle',
  [StaffTask.HostingKeeperTalk]: 'Hosting Keeper Talk',
  [StaffTask.HostingMarineShow]: 'Hosting Marine Show',
};

export function staffTaskLabel(metadata: number): string {
  return STAFF_TASK_LABELS[staffRowTask(metadata) as StaffTask] ?? 'Patrolling';
}

export interface RosterEntry {
  id: number;
  kind: number;
  name: string;
  role: string;
  task: string;
  costume?: EntertainerCostume;
}

export interface StaffRosterActions {
  open(staffId: number): void;
  locate(staffId: number): void;
  rename(staffId: number, name: string): void;
  fire(staffId: number): void;
  setCostume(staffId: number, costume: EntertainerCostume): void;
}

/** One entry per staff member in the latest snapshot, in staff slot order. */
export function rosterEntries(snapshot: Snapshot | null): RosterEntry[] {
  if (!snapshot) return [];
  const entries: RosterEntry[] = [];
  for (let slot = 0; slot < snapshot.staff.count; slot++) {
    const id = snapshot.staffIds[slot];
    const metadata = snapshot.staff.data[slot * SNAPSHOT_STRIDE + 3];
    const kind = metadata & 0xff;
    const role = STAFF_KIND_NAMES[kind] ?? 'Staff';
    const task = STAFF_TASK_LABELS[staffRowTask(metadata) as StaffTask] ?? 'Patrolling';
    const entry: RosterEntry = {
      id,
      kind,
      name: snapshot.staffNames.get(id) ?? `${role} ${id + 1}`,
      role,
      task,
    };
    if (kind === StaffKind.Entertainer) entry.costume = staffRowCostume(metadata);
    entries.push(entry);
  }
  return entries;
}

interface StaffRow {
  item: HTMLLIElement;
  label: HTMLElement;
  task: HTMLElement;
  inspect: HTMLButtonElement;
  locate: HTMLButtonElement;
  costume?: HTMLSelectElement;
  name: string;
  kind: number;
}

/** Retains each row so changing tasks never replaces the active control. */
export class StaffRoster {
  private readonly list = element('ul', 'staff-roster');
  private readonly empty: HTMLLIElement;
  private readonly rows = new Map<number, StaffRow>();

  constructor(
    parent: HTMLElement,
    private readonly actions: StaffRosterActions,
  ) {
    this.list.setAttribute('aria-label', 'Staff members');
    this.empty = element('li', 'ui-help');
    this.list.append(this.empty);
    parent.append(this.list);
  }

  showIn(parent: HTMLElement): void {
    if (this.list.parentElement !== parent) parent.append(this.list);
  }

  update(entries: readonly RosterEntry[], kind?: number): void {
    setText(
      this.empty,
      kind === undefined ? 'No staff hired yet.' : 'No staff hired for this role.',
    );
    const active = new Set<number>();
    let next: ChildNode | null = this.list.firstChild;
    for (const entry of entries) {
      if (kind !== undefined && entry.kind !== kind) continue;
      active.add(entry.id);
      let row = this.rows.get(entry.id);
      if (!row || row.kind !== entry.kind) {
        if (row && row.item === next) next = row.item.nextSibling;
        row?.item.remove();
        row = this.createRow(entry);
        this.rows.set(entry.id, row);
      }
      if (row.item !== next) this.list.insertBefore(row.item, next);
      next = row.item.nextSibling;
      this.updateRow(row, entry);
    }
    for (const [id, row] of this.rows) {
      if (active.has(id)) continue;
      row.item.remove();
      this.rows.delete(id);
    }
    this.empty.hidden = active.size !== 0;
  }

  private updateRow(row: StaffRow, entry: RosterEntry): void {
    if (row.name !== entry.name) {
      row.name = entry.name;
      setText(row.label, `${entry.name} · ${entry.role}`);
      row.inspect.setAttribute('aria-label', `Open ${entry.name} details`);
      row.locate.setAttribute('aria-label', `Locate ${entry.name}`);
      row.costume?.setAttribute('aria-label', `Costume for ${entry.name}`);
    }
    setText(row.task, entry.task);
    if (row.costume && row.costume.selectedIndex !== entry.costume) {
      row.costume.selectedIndex = entry.costume ?? 0;
    }
  }

  private createRow(entry: RosterEntry): StaffRow {
    const { id, kind } = entry;
    const item = element('li');
    const heading = element('div', 'staff-roster-heading');
    const label = button('', () => this.actions.open(id), 'staff-name-btn');
    label.title = 'Open worker details';
    const task = element('span', 'staff-task');
    heading.append(label, task);

    const controls = element('div', 'staff-roster-controls');
    const inspect = this.actionIcon(
      'view',
      'View worker',
      () => this.actions.open(id),
      `open-staff-${id}`,
    );
    const locate = this.actionIcon(
      'locate',
      'Locate',
      () => this.actions.locate(id),
      `locate-staff-${id}`,
    );
    const rename = this.actionIcon(
      'rename',
      'Rename',
      () => this.promptRename(id, row.name),
      `rename-staff-${id}`,
    );
    const fire = this.actionIcon(
      'demolish',
      'Fire',
      () => this.actions.fire(id),
      `fire-staff-${id}`,
      'ui-danger',
    );
    const row: StaffRow = { item, label, task, inspect, locate, name: '', kind };
    controls.append(inspect, locate, rename, fire);
    const top = element('div', 'staff-roster-row');
    top.append(heading, controls);
    item.dataset.staffId = String(id);
    item.append(top);
    if (kind === StaffKind.Entertainer) {
      row.costume = element('select');
      for (const [costume, name] of ENTERTAINER_COSTUME_NAMES.entries()) {
        const option = element('option', undefined, name);
        option.value = String(costume);
        row.costume.append(option);
      }
      const select = row.costume;
      select.addEventListener('change', () => {
        this.actions.setCostume(id, Number(select.value) as EntertainerCostume);
      });
      const costumeLabel = element('label', 'staff-costume', 'Costume');
      costumeLabel.append(select);
      item.append(costumeLabel);
    }
    return row;
  }

  private promptRename(id: number, name: string): void {
    const next = window.prompt('Name for this staff member (blank clears it):', name);
    if (next !== null) this.actions.rename(id, next);
  }

  private actionIcon(
    picture: IconName,
    label: string,
    click: () => void,
    id: string,
    extraClass = '',
  ): HTMLButtonElement {
    const btn = iconButton(
      picture,
      label,
      click,
      `ui-button compact-icon-btn${extraClass ? ` ${extraClass}` : ''}`,
      undefined,
      16,
    );
    btn.dataset.action = id;
    return btn;
  }
}
