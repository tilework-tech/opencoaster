import { RideState } from '../../sim/rides/ride-store';
import { MAZE_WALL_STYLES, type MazeWallStyle } from '../../sim/rides/maze-store';
import { RideInfo, RIDE_INFO_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { mazeStatsFromSnapshot, type MazeToolMode } from '../../app/tools/maze/controller';
import { button, element } from '../dom';
import { icon } from '../icons';
import type { IconName } from '../icons';
import type { UiContext, WindowController } from '../ui-types';

const MODES: ReadonlyArray<{
  mode: MazeToolMode;
  label: string;
  icon: IconName;
  tip: string;
}> = [
  {
    mode: 'build',
    label: 'Build / Carve',
    icon: 'build',
    tip: 'Click or drag to expand freely onto adjacent flat land and carve open corridors',
  },
  {
    mode: 'fill',
    label: 'Fill Walls',
    icon: 'barrier',
    tip: 'Click or drag to expand with solid walls or restore walls and dead ends',
  },
  {
    mode: 'bulldoze',
    label: 'Bulldoze',
    icon: 'demolish',
    tip: 'Click or drag over maze tiles to remove them and refund cost',
  },
];

/**
 * Compact Maze Builder window: beveled forest-green/terracotta chrome with icon-tile mode toggles
 * (Build/Carve, Fill Walls, Bulldoze), 4 wall material styles (Hedges, Brick, Ice, Wooden Fence),
 * Entrance/Exit placement, and one-click Auto-Carve Maze.
 */
export function openMazeWindow(ctx: UiContext, rideId: number): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'maze-construction',
    title: `Maze Builder — Hedge Maze ${rideId + 1}`,
    kind: 'zoo',
    width: 300,
    onClose: () => {
      if (ctx.currentTool() === 'maze') ctx.chooseTool('select');
    },
  });

  win.root.classList.add('maze-construction-window');
  win.setTitle(`Maze Builder — Hedge Maze ${rideId + 1}`);
  win.root.dataset.rideId = String(rideId);

  const pane = win.pane();
  if (!created) pane.replaceChildren();

  let currentMode: MazeToolMode = ctx.actions.mazeMode?.() ?? 'build';
  let currentStyle: MazeWallStyle = 0;

  const statusStrip = element('div', 'maze-status-strip');
  const statusBadge = element('span', 'maze-status-badge', 'Ready to edit');
  const closeToEditBtn = button(
    'Close maze',
    () => ctx.actions.setRideStatus(rideId, 'close'),
    'ui-button maze-close-btn',
  );
  closeToEditBtn.hidden = true;
  statusStrip.append(statusBadge, closeToEditBtn);

  // 1. Mode toggle grid (Build/Carve, Fill Walls, Bulldoze)
  const modeSection = element('div', 'maze-section');
  modeSection.append(element('span', 'maze-section-label', 'Construction mode'));
  const modeRow = element('div', 'maze-mode-grid');
  modeRow.setAttribute('role', 'group');
  modeRow.setAttribute('aria-label', 'Maze construction mode');
  const modeButtons = new Map<MazeToolMode, HTMLButtonElement>();
  const syncModeButtons = (): void => {
    for (const [mode, btn] of modeButtons) {
      btn.setAttribute('aria-pressed', String(mode === currentMode));
    }
    const active = MODES.find((m) => m.mode === currentMode);
    helpLine.textContent = active?.tip ?? '';
  };
  for (const { mode, label, icon: iconName, tip } of MODES) {
    const btn = button(
      '',
      () => {
        currentMode = mode;
        ctx.actions.setMazeMode?.(mode);
        ctx.chooseTool('maze');
        syncModeButtons();
      },
      'ui-button icon-tile',
    );
    btn.dataset.mazeMode = mode;
    btn.setAttribute('aria-label', label);
    btn.title = tip;
    btn.append(icon(iconName, 16), element('span', 'icon-tile-caption', label));
    modeButtons.set(mode, btn);
    modeRow.append(btn);
  }
  modeSection.append(modeRow);

  // 2. Wall Style selector (Hedges / Brick / Ice / Wooden Fence)
  const styleSection = element('div', 'maze-section');
  styleSection.append(element('span', 'maze-section-label', 'Wall style'));
  const styleRow = element('div', 'maze-style-grid');
  styleRow.setAttribute('role', 'group');
  styleRow.setAttribute('aria-label', 'Maze wall style');
  const styleButtons = new Map<MazeWallStyle, HTMLButtonElement>();
  const syncStyleButtons = (): void => {
    for (const [style, btn] of styleButtons) {
      btn.setAttribute('aria-pressed', String(style === currentStyle));
    }
  };
  for (const styleDef of MAZE_WALL_STYLES) {
    const btn = button(
      '',
      () => {
        currentStyle = styleDef.id;
        ctx.actions.command({ type: 'setMazeStyle', rideId, style: styleDef.id });
        syncStyleButtons();
      },
      'ui-button icon-tile maze-style-tile',
    );
    btn.dataset.mazeStyle = String(styleDef.id);
    btn.setAttribute('aria-label', styleDef.name);
    btn.title = `Switch maze walls to ${styleDef.name}`;
    const swatch = element('span', 'maze-style-swatch');
    swatch.style.setProperty('--swatch', styleDef.swatch);
    swatch.dataset.style = styleDef.sprite;
    btn.append(swatch, element('span', 'icon-tile-caption', styleDef.shortLabel));
    styleButtons.set(styleDef.id, btn);
    styleRow.append(btn);
  }
  styleSection.append(styleRow);

  // 3. Entrance, Exit & Auto-Carve helper controls
  const toolsSection = element('div', 'maze-section');
  toolsSection.append(element('span', 'maze-section-label', 'Access & layout'));
  const toolsRow = element('div', 'maze-action-grid');
  const entranceBtn = button(
    '',
    () => ctx.actions.placeRidePart(rideId, 'entrance'),
    'ui-button icon-tile',
  );
  entranceBtn.setAttribute('aria-label', 'Place Entrance');
  entranceBtn.title = 'Place the maze entrance hut on any perimeter edge';
  entranceBtn.append(icon('entrance', 16), element('span', 'icon-tile-caption', 'Entrance'));

  const exitBtn = button(
    '',
    () => ctx.actions.placeRidePart(rideId, 'exit'),
    'ui-button icon-tile',
  );
  exitBtn.setAttribute('aria-label', 'Place Exit');
  exitBtn.title = 'Place the maze exit hut on any perimeter edge';
  exitBtn.append(icon('exit', 16), element('span', 'icon-tile-caption', 'Exit'));

  const autoCarveBtn = button(
    '',
    () => ctx.actions.command({ type: 'autoCarveMaze', rideId }),
    'ui-button icon-tile maze-autocarve-btn',
  );
  autoCarveBtn.setAttribute('aria-label', 'Auto-Carve Maze');
  autoCarveBtn.title = 'Generate a solvable winding labyrinth across all placed tiles';
  autoCarveBtn.append(icon('smooth', 16), element('span', 'icon-tile-caption', 'Auto-Carve'));

  toolsRow.append(entranceBtn, exitBtn, autoCarveBtn);
  toolsSection.append(toolsRow);

  // 4. Compact recessed layout stats & contextual hint
  const statsWell = element('div', 'maze-stats-well');
  statsWell.style.flexDirection = 'column';
  statsWell.style.alignItems = 'stretch';
  statsWell.style.gap = '2px';
  const tilesReadout = element(
    'span',
    'maze-stat',
    '— tiles · Expand freely on any adjacent flat land',
  );
  const routeReadout = element('span', 'maze-stat', 'Route: —');
  statsWell.append(tilesReadout, routeReadout);

  const helpLine = element('p', 'ui-help maze-help');

  pane.append(statusStrip, modeSection, styleSection, toolsSection, statsWell, helpLine);
  syncModeButtons();
  syncStyleButtons();

  return {
    update(snapshot: Snapshot | null) {
      if (!snapshot) return;
      let found = false;
      let isOpen = false;
      for (let i = 0; i < snapshot.rides.count; i++) {
        const o = i * RIDE_INFO_STRIDE;
        if (snapshot.rideInfo[o + RideInfo.Id] !== rideId) continue;
        found = true;
        isOpen = snapshot.rideInfo[o + RideInfo.State] !== RideState.Closed;
        break;
      }
      if (!found) {
        ctx.windows.close('maze-construction');
        return;
      }
      const map = ctx.actions.map();
      const stats = mazeStatsFromSnapshot(snapshot, map?.width ?? 0, map?.height ?? 0, rideId);
      currentStyle = stats.style as MazeWallStyle;
      currentMode = ctx.actions.mazeMode?.() ?? currentMode;
      syncModeButtons();
      syncStyleButtons();

      closeToEditBtn.hidden = !isOpen;
      autoCarveBtn.disabled = isOpen || stats.tileCount === 0;
      statusBadge.textContent = isOpen ? 'Maze open — close to edit walls' : 'Editing closed maze';
      statusStrip.dataset.open = String(isOpen);

      tilesReadout.textContent = `${stats.tileCount} tile${stats.tileCount === 1 ? '' : 's'} · Expand freely on any adjacent flat land`;
      if (!stats.hasEntrance || !stats.hasExit) {
        routeReadout.textContent = !stats.hasEntrance ? 'Place Entrance' : 'Place Exit';
        routeReadout.dataset.state = 'warn';
      } else if (stats.routeSteps === null) {
        routeReadout.textContent = 'No path to Exit';
        routeReadout.dataset.state = 'warn';
      } else {
        routeReadout.textContent = `Path: ${stats.routeSteps} · Dead ends: ${stats.deadEnds}`;
        routeReadout.dataset.state = 'ok';
      }
    },
  };
}
