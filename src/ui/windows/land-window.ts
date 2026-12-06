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

const SHEER_HELP =
  'Sheer cliffs: Vertical walls without sloping neighbors — lower 2+ levels to build escape-proof sunken Zoo enclosures.';

/**
 * Land window: tool size, raise/lower/flatten/smooth, sloped vs sheer cliff walls, and corner
 * picking. Changes go to the map tool through `setLand`; the window keeps no other state.
 */
export function openLandWindow(ctx: UiContext): WindowController {
  const settings: LandSettings = {
    size: 1,
    mode: 'raise',
    corners: true,
    sheer: false,
  };
  const { window: win, created } = ctx.windows.open({
    id: 'land',
    title: 'Land',
    kind: 'tool',
    width: 288,
    onClose: () => {
      if (ctx.currentTool() === 'land') ctx.chooseTool('select');
    },
  });
  if (created) {
    const pane = win.pane();
    const help = element('p', 'ui-help');
    const sizeLabel = element('output', 'land-size-label');
    sizeLabel.setAttribute('aria-label', 'Tool size');
    const modeButtons = new Map<LandMode, HTMLButtonElement>();
    const cornerToggle = element('input', 'land-corners') as HTMLInputElement;
    const paintOptions = element('div', 'land-paint-options');
    const wallRow = element('div', 'land-mode-row');
    wallRow.setAttribute('role', 'group');
    wallRow.setAttribute('aria-label', 'Cliff wall style');
    const slopedButton = button(
      'Sloped ramps',
      () => {
        settings.sheer = false;
        sync();
      },
      'ui-button',
    );
    slopedButton.title = 'Slope neighbouring tiles smoothly when raising or lowering.';
    const sheerButton = button(
      'Sheer cliffs',
      () => {
        settings.sheer = true;
        sync();
      },
      'ui-button',
    );
    sheerButton.title =
      'Vertical walls — lower 2+ levels to build escape-proof sunken Zoo enclosures.';
    wallRow.append(slopedButton, sheerButton);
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
      const supportsSheer =
        settings.mode === 'raise' || settings.mode === 'lower' || settings.mode === 'flatten';
      sizeLabel.textContent = `${settings.size}×${settings.size}`;
      for (const [mode, node] of modeButtons)
        node.setAttribute('aria-pressed', String(mode === settings.mode));
      slopedButton.setAttribute('aria-pressed', String(!settings.sheer));
      sheerButton.setAttribute('aria-pressed', String(Boolean(settings.sheer)));
      wallRow.hidden = !supportsSheer;
      const baseHelp = MODES.find((m) => m.mode === settings.mode)?.help ?? '';
      help.textContent =
        supportsSheer && settings.sheer
          ? SHEER_HELP
          : supportsSheer
            ? `${baseHelp} Switch to Sheer cliffs for vertical walls (lower 2+ levels for escape-proof sunken Zoo pits).`
            : baseHelp;
      smaller.disabled = settings.size <= LAND_SIZE_RANGE.min;
      larger.disabled = settings.size >= LAND_SIZE_RANGE.max;
      cornerToggle.disabled =
        Boolean(settings.sheer) ||
        settings.size > 1 ||
        (settings.mode !== 'raise' && settings.mode !== 'lower');
      cornerLabel.title = cornerToggle.disabled
        ? 'Corner and edge picking is available at size 1×1 with Sloped ramps in Raise or Lower mode.'
        : 'Pick individual tile corners and edges when raising or lowering a 1×1 tile.';
      paintOptions.hidden = settings.mode !== 'paint';
      const activeLabel = MODES.find((m) => m.mode === settings.mode)?.label ?? 'Land';
      win.setCollapsedSummary(
        `Land · ${activeLabel}${supportsSheer && settings.sheer ? ' (Sheer)' : ''} ${settings.size}×${settings.size}`,
      );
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
    pane.append(sizeRow, modeRow, wallRow, cornerLabel, paintOptions, help);
    sync();
  }
  ctx.chooseTool('land');
  return { update() {} };
}
