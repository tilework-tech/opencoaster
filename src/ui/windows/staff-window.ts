import { StaffKind } from '../../sim/staff/staff-store';
import { button, element, setText } from '../dom';
import { icon } from '../icons';
import { STAFF_KIND_NAMES, StaffRoster } from '../staff-roster';
import type { Snapshot } from '../../worker/snapshot';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';

const PLURALS = ['Handymen', 'Mechanics', 'Security guards', 'Entertainers', 'Zookeepers'] as const;
const STAFF_HELP = [
  'Sweep litter, empty bins, mow grass and water flowers.',
  'Inspect rides and fix breakdowns. Keep exits connected so mechanics can reach them.',
  'Patrol busy paths to discourage vandalism.',
  'Perform near paths and queues to cheer up guests.',
  'Feed animals, clean exhibits and check animal health. Assign exhibits and edit patrol areas in a keeper’s Orders tab.',
] as const;
const TAB_ICONS = ['staff', 'build', 'info', 'guests', 'food'] as const;

export const STAFF_TABS: readonly TabSpec[] = STAFF_KIND_NAMES.map((_, kind) => ({
  id: String(kind),
  label: PLURALS[kind],
  icon: TAB_ICONS[kind],
}));

/** Staff window: one tab per role with a hire button and that role's roster. */
export function openStaffWindow(ctx: UiContext): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'staff',
    title: 'Staff',
    kind: 'staff',
    width: 340,
    tabs: STAFF_TABS,
  });
  const keeperTab = String(StaffKind.Zookeeper);
  win.setTabVisible(keeperTab, false);
  const summary = element('p', 'ui-help');
  const rosters: StaffRoster[] = [];
  if (created) {
    win.body.prepend(summary);
    STAFF_KIND_NAMES.forEach((name, kind) => {
      const pane = win.pane(String(kind));
      const row = element('div', 'button-row');
      const hire = button(
        `Hire ${name}`,
        () => ctx.actions.hireStaff(kind),
        'ui-button build-action build-primary',
      );
      hire.prepend(icon('plus', 16));
      hire.title = STAFF_HELP[kind]!;
      row.append(hire);
      const alternate = button(
        'Remove tiles',
        () => {
          const on = alternate.getAttribute('aria-pressed') !== 'true';
          alternate.setAttribute('aria-pressed', String(on));
          ctx.actions.setAlternate(on);
        },
        'ui-button',
      );
      alternate.setAttribute('aria-pressed', String(ctx.alternate()));
      alternate.title = 'While editing a patrol area, click tiles to remove them';
      row.append(alternate);
      pane.append(
        element('p', 'build-guide', STAFF_HELP[kind]),
        row,
        element('h3', 'build-heading', 'Roster'),
      );
      rosters.push(
        new StaffRoster(
          pane,
          {
            open: (staffId) => ctx.openWorker(staffId),
            rename: (staffId, newName) => ctx.actions.renameStaff(staffId, newName),
            fire: (staffId) => ctx.actions.fireStaff(staffId),
          },
          kind,
        ),
      );
    });
  }
  return {
    update(snapshot: Snapshot | null) {
      win.setTabVisible(keeperTab, snapshot?.scenario.zooEnabled === true);
      setText(summary, `Staff employed  ${snapshot?.staff.count ?? 0}`);
      for (const roster of rosters) roster.update(snapshot);
    },
  };
}
