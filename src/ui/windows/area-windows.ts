import { button, element, iconButton } from '../dom';
import { icon } from '../icons';
import { LAND_SIZE_RANGE } from '../ui-types';
import type { AreaToolSettings, UiContext, WindowController } from '../ui-types';

interface AreaWindowSpec {
  id: 'clear' | 'water';
  title: string;
  intro: string;
  /** Raise and Lower buttons, for the Water tool. */
  modes: boolean;
  apply(ctx: UiContext, settings: AreaToolSettings): void;
}

const CLEAR_WINDOW: AreaWindowSpec = {
  id: 'clear',
  title: 'Clear scenery',
  intro:
    'Hover to preview what goes and its cost; tap to remove trees, scenery, walls, Zoo barriers and footpath additions on land the park owns.',
  modes: false,
  apply: (ctx, settings) => ctx.actions.setClearScenery(settings),
};

const WATER_WINDOW: AreaWindowSpec = {
  id: 'water',
  title: 'Water',
  intro:
    'Tap or drag up/down to raise or lower water one step inside a basin (dig with Land first to make lakes for Boat Hire). Hold Shift to lower.',
  modes: true,
  apply: (ctx, settings) => ctx.actions.setWater(settings),
};

/** Tool size, and for Water raise or lower; changes go to the map tool, the window keeps no other state. */
function openAreaWindow(ctx: UiContext, spec: AreaWindowSpec): WindowController {
  const settings: AreaToolSettings = { size: 1, lower: false };
  const { window: win, created } = ctx.windows.open({
    id: spec.id,
    title: spec.title,
    kind: 'tool',
    width: 280,
    onClose: () => {
      if (ctx.currentTool() === spec.id) ctx.chooseTool('select');
    },
  });
  if (created) {
    const pane = win.pane();
    const sizeLabel = element('output', 'land-size-label');
    sizeLabel.setAttribute('aria-label', 'Tool size');
    const smaller = iconButton(
      'minus',
      'Smaller tool size',
      () => resize(-1),
      'ui-button stepper-btn',
      undefined,
      16,
    );
    const larger = iconButton(
      'plus',
      'Larger tool size',
      () => resize(1),
      'ui-button stepper-btn',
      undefined,
      16,
    );
    const raise = button('', () => setLower(false), 'ui-button icon-tile');
    raise.setAttribute('aria-label', 'Raise');
    raise.title = 'Raise water level';
    raise.append(icon('raise', 16), element('span', 'icon-tile-caption', 'Raise'));
    const lower = button('', () => setLower(true), 'ui-button icon-tile');
    lower.setAttribute('aria-label', 'Lower');
    lower.title = 'Lower water level';
    lower.append(icon('lower', 16), element('span', 'icon-tile-caption', 'Lower'));
    const sync = (): void => {
      sizeLabel.textContent = `${settings.size}×${settings.size}`;
      smaller.disabled = settings.size <= LAND_SIZE_RANGE.min;
      larger.disabled = settings.size >= LAND_SIZE_RANGE.max;
      raise.setAttribute('aria-pressed', String(!settings.lower));
      lower.setAttribute('aria-pressed', String(settings.lower));
      win.setCollapsedSummary(
        spec.modes
          ? `${spec.title} · ${settings.lower ? 'Lower' : 'Raise'} ${settings.size}×${settings.size}`
          : `${spec.title} · ${settings.size}×${settings.size}`,
      );
      spec.apply(ctx, { ...settings });
    };
    const resize = (delta: number): void => {
      settings.size = Math.max(
        LAND_SIZE_RANGE.min,
        Math.min(LAND_SIZE_RANGE.max, settings.size + delta),
      );
      sync();
    };
    const setLower = (on: boolean): void => {
      settings.lower = on;
      sync();
      if (ctx.windows.mobile) win.setCollapsed(true);
    };
    const sizeRow = element('div', 'land-size-row');
    const stepper = element('div', 'stepper-group');
    stepper.append(smaller, sizeLabel, larger);
    sizeRow.append(element('span', 'stat-label', 'Tool size'), stepper);
    pane.append(sizeRow);
    if (spec.modes) {
      const modeRow = element('div', 'land-mode-row');
      modeRow.append(raise, lower);
      pane.append(modeRow);
    }
    pane.append(element('p', 'ui-help', spec.intro));
    sync();
  }
  ctx.chooseTool(spec.id);
  return { update() {} };
}

export function openClearWindow(ctx: UiContext): WindowController {
  return openAreaWindow(ctx, CLEAR_WINDOW);
}

export function openWaterWindow(ctx: UiContext): WindowController {
  return openAreaWindow(ctx, WATER_WINDOW);
}
