import { TERRAIN_EDGES, TERRAIN_MATERIALS } from '../../sim/map/styles';
import { button, element, iconButton } from '../dom';
import { icon } from '../icons';
import type { IconName } from '../icons';
import { LAND_SIZE_RANGE } from '../ui-types';
import type { LandMode, LandSettings, UiContext, WindowController } from '../ui-types';

const MODES: ReadonlyArray<{ mode: LandMode; label: string; icon: IconName; help: string }> = [
  {
    mode: 'raise',
    label: 'Raise',
    icon: 'raise',
    help: 'Tap or drag up to raise the land by one step.',
  },
  {
    mode: 'lower',
    label: 'Lower',
    icon: 'lower',
    help: 'Tap or drag down to lower the land by one step.',
  },
  {
    mode: 'flatten',
    label: 'Flatten',
    icon: 'flatten',
    help: 'Tap or drag to level the area to the first tile you touch.',
  },
  {
    mode: 'paint',
    label: 'Paint',
    icon: 'biomeBrush',
    help: 'Tap or drag to paint ground and exposed cliff edges.',
  },
  {
    mode: 'smooth',
    label: 'Smooth',
    icon: 'smooth',
    help: 'Tap or drag to ease spikes and pits into the surrounding land.',
  },
];

/**
 * Land window: tool size, raise/lower/flatten/smooth and corner picking. Changes go to the map
 * tool through `setLand`; the window keeps no other state.
 */
export function openLandWindow(ctx: UiContext): WindowController {
  const settings: LandSettings = {
    size: 1,
    mode: 'raise',
    corners: true,
  };
  const { window: win, created } = ctx.windows.open({
    id: 'land',
    title: 'Land',
    kind: 'tool',
    width: 288,
    onClose: () => ctx.chooseTool('select'),
  });
  if (created) {
    const pane = win.pane();
    const help = element('p', 'ui-help');
    const sizeLabel = element('output', 'land-size-label');
    sizeLabel.setAttribute('aria-label', 'Tool size');
    const modeButtons = new Map<LandMode, HTMLButtonElement>();
    const cornerToggle = element('input', 'land-corners') as HTMLInputElement;
    const paintOptions = element('div', 'land-paint-options');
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
    const sync = (): void => {
      sizeLabel.textContent = `${settings.size}×${settings.size}`;
      for (const [mode, node] of modeButtons)
        node.setAttribute('aria-pressed', String(mode === settings.mode));
      help.textContent = MODES.find((m) => m.mode === settings.mode)?.help ?? '';
      smaller.disabled = settings.size <= LAND_SIZE_RANGE.min;
      larger.disabled = settings.size >= LAND_SIZE_RANGE.max;
      cornerToggle.disabled = settings.mode !== 'raise' && settings.mode !== 'lower';
      paintOptions.hidden = settings.mode !== 'paint';
      const activeLabel = MODES.find((m) => m.mode === settings.mode)?.label ?? 'Land';
      win.setCollapsedSummary(`Land · ${activeLabel} ${settings.size}×${settings.size}`);
      ctx.actions.setLand({ ...settings });
    };
    const resize = (delta: number): void => {
      settings.size = Math.max(
        LAND_SIZE_RANGE.min,
        Math.min(LAND_SIZE_RANGE.max, settings.size + delta),
      );
      sync();
    };
    const sizeRow = element('div', 'land-size-row');
    const stepper = element('div', 'stepper-group');
    stepper.append(smaller, sizeLabel, larger);
    sizeRow.append(element('span', 'stat-label', 'Tool size'), stepper);
    const modeRow = element('div', 'land-mode-row land-mode-grid');
    for (const { mode, label, icon: picture, help: tip } of MODES) {
      const node = button(
        '',
        () => {
          settings.mode = mode;
          sync();
          if (ctx.windows.mobile && mode !== 'paint') win.setCollapsed(true);
        },
        'ui-button icon-tile',
      );
      node.setAttribute('aria-label', label);
      node.title = tip;
      node.append(icon(picture, 16), element('span', 'icon-tile-caption', label));
      modeButtons.set(mode, node);
      modeRow.append(node);
    }
    cornerToggle.type = 'checkbox';
    cornerToggle.checked = true;
    cornerToggle.setAttribute('aria-label', 'Pick corners and edges');
    cornerToggle.addEventListener('change', () => {
      settings.corners = cornerToggle.checked;
      sync();
    });
    const appearanceSelect = (
      label: string,
      list: readonly { id?: number; label: string }[],
      change: (id?: number) => void,
    ): HTMLLabelElement => {
      const field = element('label', 'coaster-row', label);
      const select = element('select', 'ui-button');
      const keep = element('option', '', 'Keep current');
      keep.value = '';
      select.append(keep);
      for (const [index, def] of list.entries()) {
        const option = element('option', '', def.label);
        option.value = String(def.id ?? index);
        select.append(option);
      }
      select.addEventListener('change', () => {
        change(select.value ? Number(select.value) : undefined);
        sync();
      });
      field.append(select);
      return field;
    };
    paintOptions.append(
      appearanceSelect('Terrain surface', TERRAIN_MATERIALS, (id) => {
        settings.material = id;
      }),
      appearanceSelect('Cliff edge', TERRAIN_EDGES, (id) => {
        settings.edge = id;
      }),
    );
    const cornerLabel = element('label', 'check-row');
    cornerLabel.append(cornerToggle, element('span', '', 'Pick single corners and edges (size 1)'));
    pane.append(sizeRow, modeRow, cornerLabel, paintOptions, help);
    sync();
  }
  ctx.chooseTool('land');
  return { update() {} };
}
