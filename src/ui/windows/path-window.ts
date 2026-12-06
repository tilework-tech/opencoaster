import { button, element } from '../dom';
import { PATH_SLOPE_KEYS } from '../shortcuts';
import { icon } from '../icons';
import type { UiContext, WindowController } from '../ui-types';
import { takeFootpathHint } from '../../app/tools/path/state';
import type { PathMode } from '../../app/tools/path/state';
import type { PieceSlope } from '../../app/tools/path/run';
import { DEFAULT_QUEUE_STYLE, PATH_RAILINGS, PATH_STYLES, PathStyle } from '../../sim/map/styles';
import type { PathRailing } from '../../sim/map/styles';

const SURFACES: ReadonlyArray<{ style: PathStyle; label: string; swatch: string }> = [
  { style: PathStyle.Tarmac, label: 'Tarmac', swatch: 'tarmac' },
  { style: PathStyle.CrazyPaving, label: 'Crazy paving', swatch: 'crazy' },
  { style: PathStyle.Dirt, label: 'Dirt', swatch: 'dirt' },
];

const SLOPES: ReadonlyArray<{
  slope: PieceSlope;
  label: string;
  icon: 'slopeUp' | 'slopeLevel' | 'slopeDown';
}> = [
  { slope: 'level', label: 'Level', icon: 'slopeLevel' },
  { slope: 'up', label: 'Up', icon: 'slopeUp' },
  { slope: 'down', label: 'Down', icon: 'slopeDown' },
];

/** Arrow pad laid out as a cross: north is -y on the map, so it sits above the centre. */
const ARROWS: ReadonlyArray<{ dir: number; glyph: string; label: string; cell: string }> = [
  { dir: 3, glyph: '↑', label: 'Face −Y', cell: 'top' },
  { dir: 2, glyph: '←', label: 'Face −X', cell: 'left' },
  { dir: 0, glyph: '→', label: 'Face +X', cell: 'right' },
  { dir: 1, glyph: '↓', label: 'Face +Y', cell: 'bottom' },
];

const HINT =
  'Drag across ground, then release to build. For raised paths, choose Piece by piece, click a path end, then use Up, Level or Down.';

export const PATH_TABS = [
  { id: 'line', label: 'Lay line', icon: 'paths' },
  { id: 'piece', label: 'Piece by piece', icon: 'build' },
] as const;

/** The Footpaths window: surface and queue choice, then line or piece-by-piece construction. */
export function openPathWindow(ctx: UiContext): WindowController {
  const { footpath } = ctx.actions;
  const { state } = footpath;
  const setMode = (mode: PathMode): void => {
    footpath.setMode(mode);
    ctx.chooseTool('path');
  };
  const { window: win, created } = ctx.windows.open({
    id: 'paths',
    title: 'Footpaths',
    kind: 'tool',
    width: 288,
    tabs: PATH_TABS,
    onTab: (id) => setMode(id as PathMode),
    onClose: () => {
      footpath.leave();
      if (ctx.currentTool() === 'path') {
        ctx.actions.setAlternate(false);
        ctx.chooseTool('select');
      }
    },
  });
  if (!created) return { update() {} };

  const linePane = win.panes.get('line') ?? win.pane();
  const piecePane = win.panes.get('piece') ?? win.pane();

  if (takeFootpathHint(window.localStorage))
    linePane.append(element('p', 'ui-help path-hint', HINT));

  // Each control exists once per tab, and every copy is kept in step with the one pressed.
  const surfaceToggles: HTMLButtonElement[] = [];
  const queueToggles: HTMLButtonElement[] = [];
  const styleMenus: HTMLSelectElement[] = [];
  const railingMenus: HTMLSelectElement[] = [];
  const removeToggles: HTMLButtonElement[] = [];
  const pressAll = (
    group: HTMLButtonElement[],
    on: (button: HTMLButtonElement) => boolean,
  ): void => {
    for (const toggle of group) toggle.setAttribute('aria-pressed', String(on(toggle)));
  };
  const clearRemove = (): void => {
    if (!ctx.alternate()) return;
    ctx.actions.setAlternate(false);
    pressAll(removeToggles, () => false);
  };
  const refreshMaterials = (): void => {
    for (const menu of styleMenus) {
      for (const option of menu.options) {
        const applicable = (option.dataset.queue === 'true') === state.queue;
        option.hidden = !applicable;
        option.disabled = !applicable || option.value === '-2';
      }
      menu.value = String(
        state.queue ? (state.queueStyle ?? -1) : state.style > PathStyle.Dirt ? state.style : -2,
      );
    }
    for (const menu of railingMenus) menu.value = String(state.railing);
    pressAll(surfaceToggles, (other) => other.dataset.style === String(state.style));
    pressAll(removeToggles, () => ctx.alternate());
    const surfaceLabel =
      PATH_STYLES[state.style]?.label ??
      SURFACES.find((entry) => entry.style === state.style)?.label ??
      'Path';
    const modeLabel = ctx.alternate() ? 'Remove' : state.queue ? 'Queue line' : surfaceLabel;
    win.setCollapsedSummary(`Footpaths · ${modeLabel}`);
  };
  const surface = (pane: HTMLElement): void => {
    const row = element('div', 'path-surfaces');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Footpath surface');
    for (const option of SURFACES) {
      const swatch = button(
        option.label,
        () => {
          clearRemove();
          footpath.setStyle(option.style);
          refreshMaterials();
          if (ctx.windows.mobile) win.setCollapsed(true);
        },
        'ui-button path-surface',
      );
      swatch.dataset.surface = option.swatch;
      swatch.dataset.style = String(option.style);
      swatch.setAttribute('aria-pressed', String(state.style === option.style));
      surfaceToggles.push(swatch);
      row.append(swatch);
    }
    const queueToggle = button(
      'Queue line',
      () => {
        const on = queueToggles[0]!.getAttribute('aria-pressed') !== 'true';
        if (on) clearRemove();
        pressAll(queueToggles, () => on);
        footpath.setQueue(on);
        refreshMaterials();
      },
      'ui-button build-action',
    );
    queueToggle.prepend(icon('paths', 16));
    queueToggle.setAttribute('aria-pressed', String(state.queue));
    queueToggles.push(queueToggle);
    const removeToggle = button(
      'Remove footpath',
      () => {
        const on = removeToggles[0]!.getAttribute('aria-pressed') !== 'true';
        pressAll(removeToggles, () => on);
        ctx.actions.setAlternate(on);
        refreshMaterials();
        footpath.announce(
          on ? 'Remove footpath: tap a footpath tile to remove it.' : 'Remove footpath off.',
        );
      },
      'ui-button build-action',
    );
    removeToggle.prepend(icon('demolish', 16));
    removeToggle.setAttribute('aria-pressed', 'false');
    removeToggles.push(removeToggle);
    const materials = element('div', 'path-material-options');
    const styleMenu = element('select', 'ui-button');
    styleMenu.setAttribute('aria-label', 'Paving style');
    const styleOption = (id: number, label: string, queue: boolean): HTMLOptionElement => {
      const option = element('option', '', label);
      option.value = String(id);
      option.dataset.queue = String(queue);
      return option;
    };
    const more = styleOption(-2, 'More paving', false);
    more.disabled = true;
    styleMenu.append(more);
    for (const [style, option] of PATH_STYLES.entries())
      if (style > PathStyle.Dirt)
        styleMenu.append(styleOption(style, option.label, option.pattern === 'brick'));
    // Keep the normal and default queue labels distinct despite their shared legacy ID.
    styleMenu.append(styleOption(-1, DEFAULT_QUEUE_STYLE.label, true));
    styleMenu.addEventListener('change', () => {
      const style = Number(styleMenu.value) as PathStyle;
      clearRemove();
      if (state.queue) footpath.setQueueStyle(style < 0 ? undefined : style);
      else if (style >= 0) footpath.setStyle(style);
      refreshMaterials();
      if (ctx.windows.mobile) win.setCollapsed(true);
    });
    const railingMenu = element('select', 'ui-button');
    railingMenu.setAttribute('aria-label', 'Path railing');
    for (const [railing, option] of PATH_RAILINGS.entries()) {
      const item = element('option', '', option.label);
      item.value = String(railing);
      railingMenu.append(item);
    }
    railingMenu.addEventListener('change', () => {
      footpath.setRailing(Number(railingMenu.value) as PathRailing);
      refreshMaterials();
    });
    styleMenus.push(styleMenu);
    railingMenus.push(railingMenu);
    const pavingLabel = element('label', 'coaster-row', 'Paving');
    const railingLabel = element('label', 'coaster-row', 'Railing');
    pavingLabel.append(styleMenu);
    railingLabel.append(railingMenu);
    materials.append(pavingLabel, railingLabel);
    const modes = element('div', 'path-surfaces');
    modes.append(queueToggle, removeToggle);
    pane.append(row, modes, materials);
  };
  surface(linePane);
  surface(piecePane);
  refreshMaterials();

  linePane.append(
    element('p', 'ui-help', 'Drag on ground or from a bridge · Right-click removes · Esc cancels.'),
  );

  piecePane.append(
    element(
      'p',
      'ui-help',
      'Click any path or elevated bridge to extend (R/Z rotates) · Slopes: [ Down · \\ Level · ] Up.',
    ),
  );
  const arrows = element('div', 'path-arrows');
  arrows.setAttribute('role', 'group');
  arrows.setAttribute('aria-label', 'Piece direction');
  const arrowButtons: HTMLButtonElement[] = [];
  for (const arrow of ARROWS) {
    const cell = button(
      arrow.glyph,
      () => {
        footpath.setDirection(arrow.dir);
        for (const other of arrowButtons)
          other.setAttribute('aria-pressed', String(other === cell));
      },
      'ui-button path-arrow',
    );
    cell.setAttribute('aria-label', arrow.label);
    cell.setAttribute('aria-pressed', String(state.dir === arrow.dir));
    cell.dataset.cell = arrow.cell;
    cell.dataset.dir = String(arrow.dir);
    arrowButtons.push(cell);
    arrows.append(cell);
  }
  piecePane.append(arrows);

  const slopes = element('div', 'path-slopes');
  slopes.setAttribute('role', 'group');
  slopes.setAttribute('aria-label', 'Piece slope');
  const slopeButtons: HTMLButtonElement[] = [];
  for (const option of SLOPES) {
    const key = PATH_SLOPE_KEYS[option.slope];
    const slopeButton = button(
      '',
      () => {
        footpath.setSlope(option.slope);
        for (const other of slopeButtons)
          other.setAttribute('aria-pressed', String(other === slopeButton));
      },
      'ui-button',
    );
    slopeButton.setAttribute('aria-label', option.label);
    slopeButton.setAttribute('aria-keyshortcuts', key);
    slopeButton.title = `${option.label} · ${key}`;
    slopeButton.replaceChildren(
      icon(option.icon, 16),
      element('span', 'path-slope-label', `${option.label} ${key}`),
    );
    slopeButton.setAttribute('aria-pressed', String(state.slope === option.slope));
    slopeButton.dataset.slope = option.slope;
    slopeButtons.push(slopeButton);
    slopes.append(slopeButton);
  }
  piecePane.append(slopes);

  const heightReadout = element('p', 'ui-help path-height-readout', 'Build height: —');
  heightReadout.setAttribute('aria-live', 'polite');
  piecePane.append(heightReadout);

  const actions = element('div', 'path-piece-actions');
  const buildBtn = button(
    'Build',
    () => void footpath.build(),
    'ui-button build-action build-primary',
  );
  buildBtn.prepend(icon('build', 16));
  const removeBtn = button('Remove', () => footpath.remove(), 'ui-button build-action');
  removeBtn.prepend(icon('demolish', 16));
  const lastBtn = button('Demolish last', () => footpath.demolishLast(), 'ui-button build-action');
  lastBtn.prepend(icon('prev', 16));
  actions.append(buildBtn, removeBtn, lastBtn);
  piecePane.append(actions);

  ctx.chooseTool('path');
  return {
    update() {
      pressAll(queueToggles, () => state.queue);
      refreshMaterials();
      pressAll(arrowButtons, (other) => Number(other.dataset.dir) === state.dir);
      pressAll(slopeButtons, (other) => other.dataset.slope === state.slope);
      const target = footpath.buildTarget;
      heightReadout.textContent = `Build height: ${target?.level ?? '—'}`;
    },
  };
}
