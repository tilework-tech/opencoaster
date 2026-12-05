import { StaffKind } from '../../sim/staff/staff-store';
import { button, element, setText } from '../dom';
import { icon } from '../icons';
import { rosterEntries, STAFF_KIND_NAMES, StaffRoster } from '../staff-roster';
import type { StaffRosterActions } from '../staff-roster';
import type { Snapshot } from '../../worker/snapshot';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';

const PLURALS = ['Handymen', 'Mechanics', 'Security', 'Entertainers', 'Zookeepers'] as const;
const STAFF_HELP = [
  'Sweep litter, empty bins, mow grass and water flowers.',
  'Inspect rides and fix breakdowns. Keep exits connected so mechanics can reach them.',
  'Patrol busy paths to discourage vandalism.',
  'Perform near paths and queues to cheer up guests.',
  'Feed animals, clean exhibits and check animal health. Assign exhibits and edit patrol areas in a keeper’s Orders tab.',
] as const;
const STAFF_TAB_ICONS = ['handyman', 'mechanic', 'security', 'entertainer', 'zookeeper'] as const;

export const STAFF_TABS: readonly TabSpec[] = [
  { id: 'all', label: 'All', icon: 'staff' },
  ...PLURALS.map((label, kind) => ({
    id: String(kind),
    label,
    icon: STAFF_TAB_ICONS[kind]!,
  })),
];

/** Staff window: an overall roster plus role-specific hiring and controls. */
export function openStaffWindow(ctx: UiContext): WindowController {
  let roster: StaffRoster | undefined;
  let entries = rosterEntries(null);
  function showRoster(tab: string): void {
    if (!roster) return;
    roster.showIn(win.pane(tab));
    roster.update(entries, tab === 'all' ? undefined : Number(tab));
  }
  const { window: win, created } = ctx.windows.open({
    id: 'staff',
    title: 'Staff',
    kind: 'staff',
    width: 344,
    tabs: STAFF_TABS,
    onTab(tab) {
      if (!roster) return;
      showRoster(tab);
      win.body.scrollTop = 0;
    },
  });
  const keeperTab = String(StaffKind.Zookeeper);
  win.setTabVisible(keeperTab, false);
  const summary = element('p', 'ui-help staff-summary');
  if (created) {
    const actions: StaffRosterActions = {
      open: (staffId) => ctx.openWorker(staffId),
      locate: (staffId) => ctx.actions.locateStaff(staffId),
      rename: (staffId, newName) => ctx.actions.renameStaff(staffId, newName),
      fire: (staffId) => ctx.actions.fireStaff(staffId),
      setCostume: (staffId, costume) =>
        ctx.actions.command({ type: 'setStaffCostume', staffId, costume }),
    };
    win.body.prepend(summary);
    STAFF_KIND_NAMES.forEach((name, kind) => {
      const pane = win.pane(String(kind));
      const row = element('div', 'button-row staff-toolbar');
      const hire = button(
        `Hire ${name}`,
        () => ctx.actions.hireStaff(kind),
        'ui-button build-action build-primary',
      );
      hire.prepend(icon(STAFF_TAB_ICONS[kind]!, 16));
      hire.title = STAFF_HELP[kind]!;
      row.append(hire);
      const alternate = button(
        'Remove tiles',
        () => {
          const on = alternate.getAttribute('aria-pressed') !== 'true';
          alternate.setAttribute('aria-pressed', String(on));
          ctx.actions.setAlternate(on);
        },
        'ui-button build-action',
      );
      alternate.prepend(icon('patrol', 16));
      alternate.setAttribute('aria-pressed', String(ctx.alternate()));
      alternate.title = 'While editing a patrol area, click tiles to remove them';
      row.append(alternate);
      pane.append(row, element('p', 'build-guide staff-role-hint', STAFF_HELP[kind]));
    });
    roster = new StaffRoster(win.pane(win.activeTab), actions);
  }
  return {
    update(snapshot: Snapshot | null) {
      win.setTabVisible(keeperTab, snapshot?.scenario.zooEnabled === true);
      setText(summary, `Staff employed  ${snapshot?.staff.count ?? 0}`);
      entries = rosterEntries(snapshot);
      showRoster(win.activeTab);
    },
  };
}
