import { circuitLabel } from '../coaster-panel';
import { INSPECTION_INTERVAL_MINUTES, RIDE_CATALOG, RideType } from '../../sim/rides/ride-types';
import { FeedbackDomain } from '../../sim/core/feedback';
import { feedbackMessage } from '../track-tool';
import { BreakdownReason } from '../../sim/rides/breakdown-reasons';
import { DEFAULT_RACE_LAPS, MAX_RACE_LAPS, MIN_RACE_LAPS } from '../../sim/rides/go-karts';
import { RideMode } from '../../sim/rides/ride-modes';
import { RideResult } from '../../sim/rides/ride-results';
import { RIDE_COLOURS } from '../../sim/rides/ride-colours';
import { STATION_STYLES } from '../../sim/rides/station-styles';
import { RIDE_MUSIC_STYLES } from '../../sim/rides/ride-music';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import {
  DEFAULT_TOWER_HEIGHT,
  defaultRideHeight,
  variableHeightRideCost,
  variableHeightSpec,
} from '../../sim/rides/observation-tower';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { decodeCarPose } from '../../worker/car-poses';
import { button, element, gauge, iconButton, setText, statRow } from '../dom';
import { icon } from '../icons';
import { SampleSeries, drawChart, formatMoney } from '../format';
import type { TabSpec } from '../window-manager';
import type { UiContext, WindowController } from '../ui-types';
import { RIDE_STATE_NAMES } from './ride-list';
import { priceControl } from './price-control';
import type { PriceControl } from './price-control';
import { stallItemRows } from './stall-items';
import { spritePages } from '../../render/sprite-pages';
import { drawRidePreview } from '../ride-preview';
import { InspectionViewport } from '../live-viewport';
import { rideViewportTargets } from './viewport-window';
import { trackArtByRide } from '../../render/ride-modules';
import {
  formatLateralG,
  formatSignedG,
  formatSpeed,
  type TrackHeatmapMode,
} from '../../render/track-heatmap';
import { speedQ8ToKmh } from '../../sim/vehicles/speed-units';
import { saveRideDesign } from '../../designs/save-ride';

export const RIDE_WINDOW_TABS: readonly TabSpec[] = [
  { id: 'main', label: 'View', icon: 'rides' },
  { id: 'vehicle', label: 'Description', icon: 'coaster' },
  { id: 'operating', label: 'Mechanics', icon: 'options' },
  { id: 'maintenance', label: 'Maintenance', icon: 'build' },
  { id: 'measurements', label: 'Ride statistics', icon: 'info' },
  { id: 'graphs', label: 'Data log', icon: 'chart' },
  { id: 'income', label: 'Financial data', icon: 'finances' },
  { id: 'customers', label: 'Guest data', icon: 'guests' },
];

const TICKS_PER_SECOND = 40;
/** How long a chosen inspection interval stays on screen while the simulation catches up. */
const PENDING_INTERVAL_MS = 2000;

const MECHANIC_STATUS_LABELS = [
  'None needed',
  'Called, none on the way',
  'On the way',
  'Working on it',
] as const;
const BREAKDOWN_LABELS: Record<BreakdownReason, string> = {
  [BreakdownReason.None]: 'Unknown',
  [BreakdownReason.SafetyCutOut]: 'Safety cut-out',
  [BreakdownReason.RestraintsStuckClosed]: 'Restraints stuck closed',
  [BreakdownReason.RestraintsStuckOpen]: 'Restraints stuck open',
  [BreakdownReason.DoorsStuckClosed]: 'Doors stuck closed',
  [BreakdownReason.DoorsStuckOpen]: 'Doors stuck open',
  [BreakdownReason.VehicleMalfunction]: 'Vehicle malfunction',
  [BreakdownReason.BrakesFailure]: 'Brake failure',
  [BreakdownReason.ControlFailure]: 'Control failure',
};

const GRAPH_INTERVAL_TICKS = 40;

/** Short blocker label for why guests cannot reach a stall's service window. */
function stallFrontLabel(problem: number): string {
  switch (problem) {
    case RideResult.StallQueue:
      return 'Window faces a queue line';
    case RideResult.StallHeight:
      return 'Path not level with the stall';
    case RideResult.StallSlope:
      return 'Ramp runs across the window';
    case RideResult.StallGate:
      return 'Window faces a ride exit';
    case RideResult.NotOwned:
      return 'Path in front is not park land';
    case RideResult.OutOfBounds:
      return 'Window faces the map edge';
    default:
      return 'No path in front of the window';
  }
}

function seconds(ticks: number): string {
  return `${(ticks / TICKS_PER_SECOND).toFixed(1)} s`;
}

/** A ride's window with the eight information tabs. Closes itself when the ride is demolished. */
export function openRideWindow(ctx: UiContext, rideId: number): WindowController {
  const id = `ride-${rideId}`;
  let unsubscribeHeatmap: (() => void) | null = null;
  const { window: win, created } = ctx.windows.open({
    id,
    title: `Ride ${rideId + 1}`,
    kind: 'ride',
    width: 340,
    tabs: RIDE_WINDOW_TABS,
    onClose: () => {
      unsubscribeHeatmap?.();
      unsubscribeHeatmap = null;
      ctx.actions.onRideWindowClosed?.(rideId);
    },
  });
  const queueSeries = new SampleSeries(120, GRAPH_INTERVAL_TICKS);
  const servedSeries = new SampleSeries(120, GRAPH_INTERVAL_TICKS);
  const p = (tab: string): HTMLElement => win.pane(tab);

  const status = element('div', 'ride-status');
  const preview = element('canvas', 'ride-preview');
  preview.setAttribute('role', 'img');
  preview.setAttribute('aria-label', 'Ride preview');
  spritePages.start();
  let rideName = `Ride ${rideId + 1}`;
  let refund = 0;
  status.setAttribute('role', 'status');
  const excitement = gauge('Excitement');
  const intensity = gauge('Intensity');
  const nausea = gauge('Nausea');
  const statusBar = element('div', 'ride-control-strip');
  const statusButtons = element('div', 'ride-stoplight');
  statusButtons.setAttribute('role', 'group');
  statusButtons.setAttribute('aria-label', 'Ride status');
  const setStatus = (value: 'open' | 'close' | 'test') => () =>
    ctx.actions.setRideStatus(rideId, value);
  const makeLight = (
    light: 'close' | 'test' | 'open',
    label: string,
    hint: string,
  ): HTMLButtonElement => {
    const b = button('', setStatus(light), 'stoplight-lamp');
    b.dataset.light = light;
    b.setAttribute('aria-label', label);
    b.title = hint;
    return b;
  };
  const closeLight = makeLight('close', 'Close', 'Close ride');
  const testLight = makeLight('test', 'Test', 'Test ride');
  const openLight = makeLight('open', 'Open', 'Open ride');
  statusButtons.append(closeLight, testLight, openLight);
  const ridePovBtn = button(
    'Ride POV',
    () => ctx.actions.openCoasterPov?.(rideId),
    'ui-button ride-pov-btn',
  );
  ridePovBtn.prepend(icon('view', 16));
  ridePovBtn.title = 'Climb into the front seat (3D Coaster Cam)';
  ridePovBtn.setAttribute('aria-label', 'Ride POV');
  ridePovBtn.hidden = true;
  const demolish = iconButton(
    'demolish',
    'Demolish ride',
    () => {
      if (window.confirm(`Demolish ${rideName}? Refund: ${formatMoney(refund)}`))
        ctx.actions.demolishRide(rideId);
    },
    'ui-button compact-icon-btn danger',
    undefined,
    16,
  );
  statusBar.append(statusButtons, status, ridePovBtn, demolish);
  const turnStall = element('div', 'button-row');
  const turnStallBtn = button(
    'Turn stall',
    () => ctx.actions.placeRidePart(rideId, 'entrance'),
    'ui-button build-action',
  );
  turnStallBtn.prepend(icon('rotateRight', 16));
  turnStall.append(turnStallBtn);
  const partButtons = element('div', 'button-row');
  const placeEntranceLabel = element('span', undefined, 'Place entrance');
  const placeEntrance = button(
    '',
    () => ctx.actions.placeRidePart(rideId, 'entrance'),
    'ui-button build-action',
  );
  placeEntrance.append(icon('entrance', 16), placeEntranceLabel);
  const placeExitLabel = element('span', undefined, 'Place exit');
  const placeExit = button(
    '',
    () => ctx.actions.placeRidePart(rideId, 'exit'),
    'ui-button build-action',
  );
  placeExit.append(icon('exit', 16), placeExitLabel);
  partButtons.append(placeEntrance, placeExit);
  const buildTrack = button(
    'Edit track',
    () => ctx.actions.editTrack(rideId),
    'ui-button build-action',
  );
  buildTrack.prepend(icon('build', 16));
  const editMaze = button(
    'Edit maze',
    () => ctx.actions.editMaze(rideId),
    'ui-button build-action',
  );
  editMaze.title =
    'Open Maze Builder to expand freely to any size, carve corridors, fill walls, or bulldoze tiles';
  editMaze.prepend(icon('build', 16));
  /** Set by Save design; the next `update` exports the circuit from its current snapshot. */
  let saveDesignRequested = false;
  const designStatus = element('span', 'ui-help');
  designStatus.setAttribute('role', 'status');
  const saveDesignButton = button(
    'Save design',
    () => {
      saveDesignRequested = true;
    },
    'ui-button build-action',
  );
  saveDesignButton.prepend(icon('saveLoad', 16));
  const editFromPiece = button(
    'Edit from this piece',
    () => ctx.actions.editTrack(rideId, ctx.clickedTrackPiece(rideId)),
    'ui-button build-action',
  );
  editFromPiece.prepend(icon('coaster', 16));
  editFromPiece.title = 'Open construction with the track piece you clicked selected';
  const mainFacts = {
    queue: statRow('Queue'),
    wait: statRow('Wait time'),
    served: statRow('Guests served'),
    setup: statRow('Setup'),
  };
  const viewport = new InspectionViewport(
    ctx.actions,
    `Ride ${rideId + 1} live view`,
    (snapshot) => rideViewportTargets(snapshot, rideId),
    true,
  );
  const colourControls = element('div', 'ride-colour-controls');
  const colourSelect = (label: string, part: 'track' | 'vehicle') => {
    const control = element('select', 'ride-mode-select');
    control.setAttribute('aria-label', label);
    for (const [index, colour] of RIDE_COLOURS.entries()) {
      const option = element('option', undefined, colour.name);
      option.value = String(index);
      control.append(option);
    }
    const swatch = element('span', 'ride-colour-swatch');
    swatch.setAttribute('aria-hidden', 'true');
    const applySwatch = (index: number): void => {
      const rgb = RIDE_COLOURS[index]?.rgb ?? 0;
      if (rgb === 0) {
        swatch.dataset.original = 'true';
        swatch.style.removeProperty('--swatch');
      } else {
        delete swatch.dataset.original;
        swatch.style.setProperty('--swatch', `#${rgb.toString(16).padStart(6, '0')}`);
      }
    };
    applySwatch(0);
    const picker = element('span', 'ride-colour-picker');
    picker.append(swatch, control);
    const row = element('label', 'stat-row');
    const caption = element('span', 'stat-label', label);
    row.append(caption, picker);
    const wrapper = element('div');
    wrapper.append(row);
    colourControls.append(wrapper);
    let pending: { value: number; at: number } | null = null;
    control.addEventListener('change', () => {
      const value = Number(control.value);
      pending = { value, at: performance.now() };
      applySwatch(value);
      ctx.actions.command(
        part === 'track'
          ? { type: 'setRideColours', rideId, track: value }
          : { type: 'setRideColours', rideId, vehicle: value },
      );
    });
    return (applied: number, available: boolean, name = label): void => {
      wrapper.hidden = !available;
      if (caption.textContent !== name) {
        setText(caption, name);
        control.setAttribute('aria-label', name);
      }
      if (
        !pending ||
        pending.value === applied ||
        performance.now() - pending.at >= PENDING_INTERVAL_MS
      ) {
        pending = null;
        if (control.value !== String(applied)) control.value = String(applied);
        applySwatch(applied);
      }
    };
  };
  const showTrackColour = colourSelect('Track colour', 'track');
  const showVehicleColour = colourSelect('Vehicle colour', 'vehicle');
  const limit = { natural: 0, current: 0 };
  const limitValue = element('span', 'stat-value ride-limit-value', '');
  const setLimit = (value: number): void => ctx.actions.setRideQueueLimit(rideId, value);
  const limitControls = element('span', 'stepper-group');
  limitControls.append(
    iconButton(
      'minus',
      'Shorten queue limit',
      () => setLimit(Math.max(1, (limit.current > 0 ? limit.current : limit.natural) - 1)),
      'ui-button icon-button stepper-btn',
      undefined,
      16,
    ),
    limitValue,
    iconButton(
      'plus',
      'Lengthen queue limit',
      () => setLimit(limit.current > 0 ? limit.current + 1 : 0),
      'ui-button icon-button stepper-btn',
      undefined,
      16,
    ),
  );
  const limitRow = element('div', 'stat-row ride-queue-limit');
  limitRow.append(element('span', 'stat-label', 'Queue limit'), limitControls);
  const checklist = element('div', 'ride-checklist');
  let checklistSignature = '';

  const vehicle = {
    type: statRow('Type'),
    capacity: statRow('Guests per dispatch'),
    cost: statRow('Build cost'),
  };
  const operating = {
    load: statRow('Loading time'),
    run: statRow('Ride time'),
    unload: statRow('Unloading time'),
  };
  const styleSelect = element('select', 'ride-mode-select');
  styleSelect.setAttribute('aria-label', 'Station style');
  for (const style of STATION_STYLES) {
    const option = element('option', undefined, style.name);
    option.value = String(style.id);
    styleSelect.append(option);
  }
  let pendingStyle: { value: number; at: number } | null = null;
  styleSelect.addEventListener('change', () => {
    pendingStyle = { value: Number(styleSelect.value), at: performance.now() };
    ctx.actions.command({ type: 'setStationStyle', rideId, style: pendingStyle.value });
  });
  const stationStyleRow = element('div', 'stat-row station-style-row');
  stationStyleRow.append(element('span', 'stat-label', 'Station style'), styleSelect);
  const musicSelect = element('select', 'ride-mode-select');
  musicSelect.setAttribute('aria-label', 'Ride music');
  for (const style of RIDE_MUSIC_STYLES) {
    const option = element('option', undefined, style.name);
    option.value = String(style.id);
    musicSelect.append(option);
  }
  let pendingMusic: { value: number; at: number } | null = null;
  musicSelect.addEventListener('change', () => {
    pendingMusic = { value: Number(musicSelect.value), at: performance.now() };
    ctx.actions.command({ type: 'setRideMusic', rideId, style: pendingMusic.value });
  });
  const musicRow = element('div', 'stat-row ride-music-row');
  musicRow.append(element('span', 'stat-label', 'Music'), musicSelect);
  const trainsInput = element('input', 'count-input');
  trainsInput.type = 'number';
  trainsInput.min = '0';
  trainsInput.value = '0';
  trainsInput.setAttribute('aria-label', 'Trains on the track (0 for automatic)');
  const carsInput = element('input', 'count-input');
  carsInput.type = 'number';
  carsInput.min = '0';
  carsInput.value = '0';
  carsInput.setAttribute('aria-label', 'Cars per train (0 for default)');
  const modeSelect = element('select', 'ride-mode-select');
  modeSelect.setAttribute('aria-label', 'Ride mode');
  modeSelect.addEventListener('change', () =>
    ctx.actions.setRideMode(rideId, Number(modeSelect.value)),
  );
  const modeRow = element('div', 'stat-row ride-mode-row');
  modeRow.append(element('span', 'stat-label', 'Mode'), modeSelect);
  const modeReason = element('p', 'ui-help ride-mode-reason');
  const lapsSelect = element('select', 'ride-mode-select');
  lapsSelect.setAttribute('aria-label', 'Race laps');
  for (let lap = MIN_RACE_LAPS; lap <= MAX_RACE_LAPS; lap++) {
    const option = element('option', undefined, `${lap} ${lap === 1 ? 'lap' : 'laps'}`);
    option.value = String(lap);
    lapsSelect.append(option);
  }
  let pendingLaps: { value: number; at: number } | null = null;
  lapsSelect.addEventListener('change', () => {
    const value = Number(lapsSelect.value);
    pendingLaps = { value, at: performance.now() };
    ctx.actions.command({ type: 'setRideLaps', rideId, laps: value });
  });
  const lapsRow = element('div', 'stat-row ride-laps-row');
  lapsRow.append(element('span', 'stat-label', 'Laps per race'), lapsSelect);
  lapsRow.hidden = true;
  let modeSignature = '';
  let layoutEdited = false;
  for (const input of [trainsInput, carsInput])
    input.addEventListener('input', () => (layoutEdited = true));
  const setTrains = button(
    'Set trains',
    () => {
      layoutEdited = false;
      ctx.actions.setRideTrains(rideId, Number(trainsInput.value), Number(carsInput.value));
    },
    'ui-button',
  );
  const trainsLabel = element('label', 'train-count-field');
  trainsLabel.append(element('span', undefined, 'Trains'), trainsInput);
  const carsLabel = element('label', 'train-count-field');
  carsLabel.append(element('span', undefined, 'Cars'), carsInput);
  const trainsRow = element('div', 'button-row train-layout-row');
  trainsRow.append(trainsLabel, carsLabel, setTrains);
  const trainsReason = element('p', 'ui-help train-layout-reason');
  const trainsSection = element('div', 'train-layout-section');
  trainsSection.append(
    element('p', 'ui-help', 'Trains and cars per train (0 for automatic)'),
    trainsRow,
    trainsReason,
  );
  const stationSync = element('input');
  stationSync.type = 'checkbox';
  let lastSyncEnabled: boolean | null = null;
  stationSync.addEventListener('change', () =>
    ctx.actions.command({ type: 'setRideStationSync', rideId, enabled: stationSync.checked }),
  );
  const stationSyncLabel = element('label', 'button-row station-sync-row');
  stationSyncLabel.append(
    stationSync,
    document.createTextNode('Synchronize with Adjacent Stations'),
  );
  const stationSyncStatus = element('p', 'ui-help station-sync-status');
  stationSyncStatus.hidden = true;
  const reliability = gauge('Reliability');
  const maintenance = {
    downtime: statRow('Downtime'),
    lastInspection: statRow('Last inspection'),
    mechanic: statRow('Mechanic'),
    breakdowns: statRow('Breakdowns'),
    cause: statRow('Breakdown reason'),
  };
  const callMechanic = button(
    'Call Mechanic',
    () => ctx.actions.command({ type: 'callRideMechanic', rideId }),
    'ui-button build-action',
  );
  callMechanic.prepend(icon('mechanic', 16));
  callMechanic.title = 'Call the nearest mechanic to inspect or repair this ride';
  const callMechanicRow = element('div', 'button-row call-mechanic-row');
  callMechanicRow.append(callMechanic);
  const maintenanceFeedback = element('p', 'ui-help');
  let maintenanceFeedbackSeq: number | null = null;
  const liveMaintenance = element('div');
  liveMaintenance.setAttribute('aria-live', 'polite');
  liveMaintenance.append(maintenance.mechanic.row, maintenanceFeedback);
  const inspectionInterval = element('select', 'inspection-interval');
  inspectionInterval.setAttribute('aria-label', 'Inspection interval');
  for (const minutes of [...INSPECTION_INTERVAL_MINUTES, 0]) {
    const option = element('option', undefined, minutes === 0 ? 'Never' : `${minutes} minutes`);
    option.value = String(minutes);
    inspectionInterval.append(option);
  }
  /** The interval just chosen and when, held until the simulation publishes it or the wait lapses. */
  let pendingInterval: { value: string; at: number } | null = null;
  inspectionInterval.addEventListener('change', () => {
    pendingInterval = { value: inspectionInterval.value, at: performance.now() };
    ctx.actions.command({
      type: 'setRideInspection',
      rideId,
      minutes: Number(inspectionInterval.value),
    });
  });
  const inspectionRow = element('div', 'stat-row');
  inspectionRow.append(element('span', 'stat-label', 'Inspection interval'), inspectionInterval);
  const measurements = {
    tested: statRow('Test status'),
    excitement: statRow('Excitement'),
    intensity: statRow('Intensity'),
    nausea: statRow('Nausea'),
    pieces: statRow('Track'),
    maxSpeed: statRow('Peak speed'),
    verticalG: statRow('Vertical G'),
    lateralG: statRow('Max lateral G'),
  };
  measurements.maxSpeed.row.hidden = true;
  measurements.verticalG.row.hidden = true;
  measurements.lateralG.row.hidden = true;

  const heatmapButtons: Array<{ mode: TrackHeatmapMode; btn: HTMLButtonElement }> = [];
  const buildHeatmapSelector = (label: string): HTMLElement => {
    const wrap = element('div', 'track-heatmap-selector');
    const caption = element('span', 'track-heatmap-selector-label', label);
    const group = element('div', 'track-heatmap-selector-group');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Track heatmap');
    const modes: ReadonlyArray<readonly [TrackHeatmapMode, string]> = [
      ['off', 'Off'],
      ['speed', 'Speed'],
      ['verticalG', 'Vertical G'],
      ['lateralG', 'Lateral G'],
    ];
    for (const [mode, text] of modes) {
      const btn = button(
        text,
        () => ctx.actions.trackHeatmap?.setMode(rideId, mode),
        'ui-button track-heatmap-btn',
      );
      btn.dataset.heatmapMode = mode;
      btn.setAttribute('aria-pressed', String(mode === 'off'));
      heatmapButtons.push({ mode, btn });
      group.append(btn);
    }
    wrap.append(caption, group);
    wrap.hidden = true;
    return wrap;
  };
  const mainHeatmapSelector = buildHeatmapSelector('Heatmap');
  const statsHeatmapSelector = buildHeatmapSelector('Track overlay');

  const syncHeatmapUi = (): void => {
    const hmState = ctx.actions.trackHeatmap?.state();
    const activeMode: TrackHeatmapMode =
      hmState && hmState.rideId === rideId ? hmState.mode : 'off';
    for (const { mode, btn } of heatmapButtons) {
      btn.setAttribute('aria-pressed', String(mode === activeMode));
    }
    const telemetry = hmState && hmState.rideId === rideId ? hmState.telemetry : null;
    const unit = hmState?.speedUnit ?? 'kmh';
    if (telemetry) {
      measurements.maxSpeed.row.hidden = false;
      measurements.verticalG.row.hidden = false;
      measurements.lateralG.row.hidden = false;
      setText(measurements.maxSpeed.value, formatSpeed(speedQ8ToKmh(telemetry.maxSpeedQ8), unit));
      setText(
        measurements.verticalG.value,
        `${formatSignedG(telemetry.minVerticalGQ8 / 256)} / ${formatSignedG(telemetry.maxVerticalGQ8 / 256)}`,
      );
      setText(measurements.lateralG.value, formatLateralG(telemetry.maxLateralGQ8 / 256));
    }
  };
  if (ctx.actions.trackHeatmap) {
    unsubscribeHeatmap = ctx.actions.trackHeatmap.subscribe(() => syncHeatmapUi());
  }
  const queueChart = element('canvas', 'chart');
  queueChart.width = 300;
  queueChart.height = 90;
  const servedChart = element('canvas', 'chart');
  servedChart.width = 300;
  servedChart.height = 90;
  const price = priceControl('Ride price', (cents) => ctx.actions.setRidePrice(rideId, cents));
  const ticketPriceLabel = element('p', 'ui-help', 'Ticket price');
  const stallPanel = element('div', 'stall-items');
  stallPanel.setAttribute('aria-label', 'Items for sale');
  let stallPanelType = -1;
  let stallRows: Array<{
    price: PriceControl;
    worth: ReturnType<typeof statRow>;
    sold: ReturnType<typeof statRow>;
    sales: ReturnType<typeof statRow>;
    profit: ReturnType<typeof statRow>;
  }> = [];
  const income = {
    total: statRow('Total income'),
    profit: statRow('Operating profit'),
    perGuest: statRow('Income per guest'),
    recent: statRow('Recent guests (5 min)'),
  };
  const customers = { served: statRow('Guests served'), waiting: statRow('Waiting in queue') };
  let towerHeight = DEFAULT_TOWER_HEIGHT;
  let pendingHeight: { value: number; at: number } | null = null;
  let heightRideType: RideType = RideType.ObservationTower;
  const towerHeightLabel = element('span', 'stat-label', 'Tower height');
  const towerHeightValue = element('span', 'stat-value');
  const adjustTowerHeight = (amount: number): void => {
    const spec = variableHeightSpec(heightRideType);
    if (!spec) return;
    const base = pendingHeight ? pendingHeight.value : towerHeight;
    const next = Math.min(spec.maxHeight, Math.max(spec.minHeight, base + amount));
    if (next === base) return;
    pendingHeight = { value: next, at: performance.now() };
    towerHeight = next;
    ctx.actions.command({
      type: 'setObservationTowerHeight',
      rideId,
      height: next,
    });
  };
  const removeSection = iconButton('minus', 'Remove one tower section', () =>
    adjustTowerHeight(-1),
  );
  const addSection = iconButton('plus', 'Add one tower section', () => adjustTowerHeight(1));
  const towerHeightRow = element('div', 'stat-row tower-height-row');
  towerHeightRow.append(towerHeightLabel, removeSection, towerHeightValue, addSection);
  const towerHeightNote = element('p', 'hint tower-height-note');
  towerHeightRow.hidden = true;
  towerHeightNote.hidden = true;

  if (created) {
    const rideTools = element('div', 'button-row ride-tools-row');
    rideTools.append(buildTrack, editMaze, saveDesignButton, editFromPiece);
    p('main').append(
      viewport.root,
      statusBar,
      mainHeatmapSelector,
      towerHeightRow,
      towerHeightNote,
      excitement.row,
      intensity.row,
      nausea.row,
      mainFacts.queue.row,
      mainFacts.wait.row,
      limitRow,
      mainFacts.served.row,
      mainFacts.setup.row,
      checklist,
      partButtons,
      turnStall,
      rideTools,
      designStatus,
      preview,
    );
    p('vehicle').append(
      vehicle.type.row,
      vehicle.capacity.row,
      vehicle.cost.row,
      element('p', 'ui-help', 'Vehicle choice is fixed for each ride type in this version.'),
      colourControls,
    );
    p('operating').append(
      stationStyleRow,
      musicRow,
      modeRow,
      lapsRow,
      modeReason,
      stationSyncLabel,
      stationSyncStatus,
      operating.load.row,
      operating.run.row,
      operating.unload.row,
      trainsSection,
    );
    p('maintenance').append(
      reliability.row,
      maintenance.downtime.row,
      inspectionRow,
      maintenance.lastInspection.row,
      liveMaintenance,
      maintenance.breakdowns.row,
      maintenance.cause.row,
      callMechanicRow,
    );
    p('measurements').append(
      statsHeatmapSelector,
      measurements.tested.row,
      measurements.excitement.row,
      measurements.intensity.row,
      measurements.nausea.row,
      measurements.pieces.row,
      measurements.maxSpeed.row,
      measurements.verticalG.row,
      measurements.lateralG.row,
    );
    p('graphs').append(
      element('p', 'ui-help', 'Queue length'),
      queueChart,
      element('p', 'ui-help', 'Guests served'),
      servedChart,
    );
    p('income').append(
      ticketPriceLabel,
      price.root,
      stallPanel,
      income.total.row,
      income.profit.row,
      income.perGuest.row,
      income.recent.row,
    );
    p('customers').append(customers.served.row, customers.waiting.row);
  }

  return {
    viewport,
    update(snapshot: Snapshot | null) {
      if (saveDesignRequested && snapshot) {
        saveDesignRequested = false;
        try {
          designStatus.textContent = `${saveRideDesign(snapshot, rideId, rideName).name} saved to your designs.`;
        } catch (error) {
          designStatus.textContent = (error as Error).message;
        }
      }
      if (!snapshot) return;
      const row = findRow(snapshot, rideId);
      if (row === null) {
        ctx.windows.close(id);
        return;
      }
      const o = row * RIDE_INFO_STRIDE;
      const info = snapshot.rideInfo;
      const type = info[o + RideInfo.Type];
      const def = RIDE_CATALOG[type as keyof typeof RIDE_CATALOG];
      const art = trackArtByRide.get(type as RideType);
      const serviceRide = def?.category === 'stall' || def?.category === 'facility';
      const flat = !!def && !def.usesTrack && !serviceRide;
      colourControls.hidden = !art && !flat;
      showTrackColour(info[o + RideInfo.TrackColour], !!art);
      showVehicleColour(
        info[o + RideInfo.VehicleColour],
        flat || (!!art && !art.riderOnFoot),
        flat ? 'Ride colour' : 'Vehicle colour',
      );
      const flags = info[o + RideInfo.Flags];
      refund = info[o + RideInfo.DemolitionRefund];
      rideName = `${def?.name ?? 'Ride'} ${rideId + 1}`;
      const tested = (flags & RideFlag.Tested) !== 0;
      const state = info[o + RideInfo.State];
      const heightSpec = variableHeightSpec(type as RideType);
      towerHeightRow.hidden = !heightSpec;
      towerHeightNote.hidden = !heightSpec;
      if (heightSpec) {
        heightRideType = type as RideType;
        const snapshotHeight = info[o + RideInfo.TowerHeight] || heightSpec.defaultHeight;
        if (
          pendingHeight &&
          (snapshotHeight === pendingHeight.value || performance.now() - pendingHeight.at > 1_500)
        ) {
          pendingHeight = null;
        }
        towerHeight = pendingHeight ? pendingHeight.value : snapshotHeight;
        const editable =
          state === RideState.Closed && info[o + RideInfo.Phase] === RidePhase.Closed;
        towerHeightLabel.textContent = heightSpec.label;
        towerHeightValue.textContent = `${towerHeight} levels (${heightSpec.minHeight}–${heightSpec.maxHeight})`;
        const noun = type === RideType.TerraceLift ? 'Lift' : 'Tower';
        towerHeightNote.textContent = editable
          ? `${noun} value ${formatMoney(variableHeightRideCost(type as RideType, def?.cost ?? 0, towerHeight))}. Each section costs ${formatMoney(heightSpec.sectionCost)} to add and refunds ${formatMoney(Math.floor((heightSpec.sectionCost * heightSpec.refundPercent) / 100))} to remove.`
          : 'Close the ride to change its height.';
        removeSection.disabled = !editable || towerHeight <= heightSpec.minHeight;
        addSection.disabled = !editable || towerHeight >= heightSpec.maxHeight;
      }
      win.setTitle(rideName);
      preview.setAttribute('aria-label', `${rideName} preview`);
      if (def) {
        drawRidePreview(preview, spritePages, {
          type: type as RideType,
          dir: info[o + RideInfo.Dir],
          rotation: ctx.actions.camera().rotation,
          phase: info[o + RideInfo.Phase],
          phaseProgress: info[o + RideInfo.PhaseProgress],
          towerHeight: info[o + RideInfo.TowerHeight] || defaultRideHeight(type as RideType),
          towerCabinLevel: info[o + RideInfo.TowerCabinLevel]! / 1_000,
          tick: snapshot.tick,
        });
      }
      setText(status, `${RIDE_STATE_NAMES[state] ?? ''}`);
      status.dataset.state =
        state === RideState.Open
          ? 'open'
          : state === RideState.Testing
            ? 'testing'
            : state === RideState.Broken
              ? 'broken'
              : 'closed';
      closeLight.classList.toggle(
        'is-active',
        state === RideState.Closed || state === RideState.Broken,
      );
      testLight.classList.toggle('is-active', state === RideState.Testing);
      openLight.classList.toggle('is-active', state === RideState.Open);
      testLight.hidden = serviceRide;
      const ex = info[o + RideInfo.Excitement];
      const inten = info[o + RideInfo.Intensity];
      const nau = info[o + RideInfo.Nausea];
      excitement.set(
        ex / 1000,
        tested ? (ex / 100).toFixed(2) : 'not tested',
        !tested ? 'neutral' : ex >= 350 ? 'good' : ex >= 180 ? 'warn' : 'bad',
      );
      intensity.set(
        inten / 1000,
        tested ? (inten / 100).toFixed(2) : 'not tested',
        !tested ? 'neutral' : inten > 950 ? 'bad' : inten > 750 ? 'warn' : 'good',
      );
      nausea.set(
        nau / 1000,
        tested ? (nau / 100).toFixed(2) : 'not tested',
        !tested ? 'neutral' : nau > 650 ? 'bad' : nau > 400 ? 'warn' : 'good',
      );
      const capacity = info[o + RideInfo.QueueCapacity];
      setText(
        mainFacts.queue.value,
        flags & RideFlag.HasQueue
          ? `${info[o + RideInfo.QueueLength]} of ${capacity}`
          : String(info[o + RideInfo.QueueLength]),
      );
      limit.current = info[o + RideInfo.QueueLimit];
      limit.natural = limit.current > 0 ? limit.natural : capacity;
      setText(limitValue, limit.current > 0 ? `${limit.current} guests` : 'None');
      limitRow.hidden = def?.category === 'stall' || def?.category === 'facility';
      setText(
        mainFacts.wait.value,
        `${Math.round(info[o + RideInfo.WaitTicks] / TICKS_PER_SECOND)} s`,
      );
      setText(mainFacts.served.value, String(info[o + RideInfo.GuestsServed]));
      const blockers: { label: string; action: string; onClick: () => void }[] = [];
      const blocked = serviceRide
        ? info[o + RideInfo.StallFront] !== RideResult.Ok
        : !(flags & RideFlag.EntrancePlaced);
      if (blocked) {
        blockers.push(
          serviceRide
            ? {
                label: stallFrontLabel(info[o + RideInfo.StallFront]!),
                action: 'Build path',
                onClick: () => {
                  ctx.actions.footpath.setQueue(false);
                  ctx.chooseTool('path');
                },
              }
            : {
                label: 'No entrance',
                action: 'Place entrance',
                onClick: () => ctx.actions.placeRidePart(rideId, 'entrance'),
              },
        );
      }
      const needsExit = def?.category !== 'stall' && def?.category !== 'facility';
      if (needsExit && !(flags & RideFlag.ExitPlaced))
        blockers.push({
          label: 'No exit',
          action: 'Place exit',
          onClick: () => ctx.actions.placeRidePart(rideId, 'exit'),
        });
      if (needsExit && flags & RideFlag.EntrancePlaced && !(flags & RideFlag.QueueConnected))
        blockers.push({
          label:
            info[o + RideInfo.QueueTiles] > 0
              ? 'Queue line is not joined to a path'
              : 'Entrance has no queue or path',
          action: 'Build queue',
          onClick: () => ctx.actions.buildRideQueue(rideId),
        });
      if (needsExit && !(flags & RideFlag.EntrancePlaced) && snapshot.park.orphanQueueTiles > 0)
        blockers.push({
          label: 'A queue line is not linked to any ride entrance',
          action: 'Place entrance',
          onClick: () => ctx.actions.placeRidePart(rideId, 'entrance'),
        });
      if (def?.trackRules?.course === 'hire' && !(flags & RideFlag.CircuitComplete))
        blockers.push({
          label: 'Dock needs open water',
          action: 'Edit track',
          onClick: () => ctx.actions.editTrack(rideId),
        });
      else if (def?.usesTrack && !tested)
        blockers.push({
          label: 'Untested',
          action: 'Test ride',
          onClick: () => ctx.actions.setRideStatus(rideId, 'test'),
        });
      const signature = blockers.map((blocker) => `${blocker.label}:${blocker.action}`).join('|');
      if (signature !== checklistSignature) {
        checklistSignature = signature;
        checklist.replaceChildren(
          ...blockers.map((blocker) => {
            const row = element('div', 'ride-checklist-item');
            row.append(element('span', 'ride-checklist-label', blocker.label));
            row.append(button(blocker.action, blocker.onClick, 'ui-button'));
            return row;
          }),
        );
      }
      const missing = blockers.map((blocker) => blocker.label);
      setText(mainFacts.setup.value, missing.length ? missing.join(' · ') : 'Ride setup complete');
      let hasTrainOnTrack = false;
      if (def?.usesTrack) {
        const cars = snapshot.cars;
        for (let ci = 0; ci < cars.count; ci++) {
          if (decodeCarPose(cars.data[ci * SNAPSHOT_STRIDE + 3]!).rideId === rideId) {
            hasTrainOnTrack = true;
            break;
          }
        }
      }
      ridePovBtn.hidden = !(
        def?.usesTrack &&
        ctx.actions.openCoasterPov &&
        (state === RideState.Open || state === RideState.Testing || hasTrainOnTrack)
      );
      buildTrack.hidden = !def?.usesTrack;
      const showHeatmap = Boolean(def?.usesTrack && ctx.actions.trackHeatmap);
      mainHeatmapSelector.hidden = !showHeatmap;
      statsHeatmapSelector.hidden = !showHeatmap;
      if (showHeatmap) syncHeatmapUi();
      editMaze.hidden = def?.id !== RideType.Maze;
      saveDesignButton.hidden = !def?.usesTrack;
      designStatus.hidden = !def?.usesTrack;
      editFromPiece.hidden = !def?.usesTrack || ctx.clickedTrackPiece(rideId) === undefined;
      trainsSection.hidden = !def?.usesTrack;
      trainsRow.hidden = !def?.usesTrack;
      partButtons.hidden = serviceRide;
      const entrancePlaced = (flags & RideFlag.EntrancePlaced) !== 0;
      const exitPlaced = (flags & RideFlag.ExitPlaced) !== 0;
      const phase = info[o + RideInfo.Phase];
      const busy =
        state === RideState.Open ||
        state === RideState.Testing ||
        phase === RidePhase.Loading ||
        phase === RidePhase.Running ||
        phase === RidePhase.Unloading;
      setText(placeEntranceLabel, entrancePlaced ? 'Move entrance' : 'Place entrance');
      setText(placeExitLabel, exitPlaced ? 'Move exit' : 'Place exit');
      placeEntrance.title = busy
        ? 'Close the ride first before moving its entrance or exit.'
        : entrancePlaced
          ? 'Move the ride entrance to another adjacent tile'
          : 'Place the ride entrance next to the ride';
      placeExit.title = busy
        ? 'Close the ride first before moving its entrance or exit.'
        : exitPlaced
          ? 'Move the ride exit to another adjacent tile'
          : 'Place the ride exit next to the ride';
      stationStyleRow.hidden = serviceRide;
      const appliedStyle = info[o + RideInfo.StationStyle];
      if (
        pendingStyle &&
        (appliedStyle === pendingStyle.value || performance.now() - pendingStyle.at > 2000)
      )
        pendingStyle = null;
      styleSelect.value = String(pendingStyle?.value ?? appliedStyle);
      musicRow.hidden = serviceRide;
      const appliedMusic = info[o + RideInfo.MusicStyle];
      if (
        pendingMusic &&
        (appliedMusic === pendingMusic.value || performance.now() - pendingMusic.at > 2000)
      )
        pendingMusic = null;
      musicSelect.value = String(pendingMusic?.value ?? appliedMusic);
      turnStall.hidden = !serviceRide;

      setText(vehicle.type.value, def?.name ?? 'Ride');
      setText(vehicle.capacity.value, String(info[o + RideInfo.Capacity]));
      const maxTrains = info[o + RideInfo.MaxTrains];
      const maxCars = info[o + RideInfo.MaxCars];
      const layoutLocked = state !== 0;
      const mode = info[o + RideInfo.Mode];
      const blockSectioned = mode === RideMode.ContinuousCircuitBlockSectioned;
      const modes = def?.modes ?? [];
      modeRow.hidden = modes.length < 2;
      modeReason.hidden = modeRow.hidden;
      const modesKey = modes.map((entry) => entry.mode).join(',');
      if (modesKey !== modeSignature) {
        modeSignature = modesKey;
        modeSelect.replaceChildren(
          ...modes.map((entry) => {
            const option = element('option', undefined, entry.name);
            option.value = String(entry.mode);
            return option;
          }),
        );
      }
      modeSelect.value = String(mode);
      modeSelect.disabled = layoutLocked;
      const isGoKarts = type === RideType.GoKarts;
      lapsRow.hidden = !isGoKarts || mode !== RideMode.Race;
      if (!lapsRow.hidden) {
        const appliedLaps = info[o + RideInfo.RaceLaps] || DEFAULT_RACE_LAPS;
        if (
          pendingLaps &&
          (appliedLaps === pendingLaps.value ||
            performance.now() - pendingLaps.at >= PENDING_INTERVAL_MS)
        ) {
          pendingLaps = null;
        }
        lapsSelect.value = String(pendingLaps?.value ?? appliedLaps);
        lapsSelect.disabled = layoutLocked;
      }
      setText(
        modeReason,
        layoutLocked
          ? 'Close the ride to change its mode.'
          : isGoKarts
            ? mode === RideMode.Race
              ? 'Karts launch together from the 2-lane grid and race for the configured laps.'
              : 'Guests rent karts continuously and drive freely around the circuit.'
            : blockSectioned
              ? 'Block brakes and the station split the track into sections; each holds one train.'
              : 'Trains share the track and keep their distance; block brakes act as plain brakes.',
      );
      trainsInput.max = String(maxTrains);
      carsInput.max = String(maxCars);
      trainsInput.disabled = layoutLocked;
      carsInput.disabled = layoutLocked;
      carsLabel.hidden = isGoKarts;
      carsInput.hidden = isGoKarts;
      const trainsValue = Number(trainsInput.value);
      const carsValue = isGoKarts ? 0 : Number(carsInput.value);
      const outOfRange =
        !Number.isInteger(trainsValue) ||
        !Number.isInteger(carsValue) ||
        trainsValue < 0 ||
        carsValue < 0 ||
        trainsValue > maxTrains ||
        carsValue > maxCars;
      setTrains.disabled = layoutLocked || outOfRange;
      if (!layoutEdited) {
        trainsInput.value = String(info[o + RideInfo.TrainsSet]);
        carsInput.value = String(info[o + RideInfo.CarsSet]);
      }
      setText(
        trainsReason,
        layoutLocked
          ? isGoKarts
            ? 'Close the ride to change the number of karts.'
            : 'Close the ride to change trains and cars per train.'
          : isGoKarts
            ? `Up to ${maxTrains} karts on the 2-lane grid (0 for automatic from station length).`
            : trainLimitText(blockSectioned, maxTrains, maxCars, outOfRange),
      );
      setText(vehicle.cost.value, formatMoney(def?.cost ?? 0));
      setText(operating.load.value, seconds(def?.loadTicks ?? 0));
      setText(
        operating.run.value,
        def?.usesTrack ? 'set by the track' : seconds(def?.runTicks ?? 0),
      );
      setText(operating.unload.value, seconds(def?.unloadTicks ?? 0));
      const isCoasterTrack = def?.category === 'coaster' && def.usesTrack;
      stationSyncLabel.hidden = !isCoasterTrack;
      const syncEnabled = info[o + RideInfo.SyncAdjacentStations] !== 0;
      if (syncEnabled !== lastSyncEnabled) {
        lastSyncEnabled = syncEnabled;
        stationSync.checked = syncEnabled;
      }
      const rideNameById = (targetId: number): string => {
        for (let r = 0; r < snapshot.rides.count; r++) {
          const ro = r * RIDE_INFO_STRIDE;
          if (info[ro + RideInfo.Id] === targetId) {
            const partnerDef = RIDE_CATALOG[info[ro + RideInfo.Type] as RideType];
            return `${partnerDef?.name ?? 'Coaster'} ${targetId + 1}`;
          }
        }
        return `Coaster ${targetId + 1}`;
      };
      const syncInfo = isCoasterTrack ? snapshot.rideSync?.[rideId] : undefined;
      if (!isCoasterTrack) {
        stationSyncStatus.hidden = true;
      } else if (syncEnabled && syncInfo && syncInfo.syncedWith.length > 0) {
        const names = syncInfo.syncedWith.map(rideNameById).join(', ');
        stationSyncStatus.hidden = false;
        stationSyncStatus.dataset.state = syncInfo.holding ? 'holding' : 'synced';
        setText(
          stationSyncStatus,
          syncInfo.holding
            ? `Holding for ${names} — lockstep launch ready`
            : `Synced with ${names} (+0.40 Excitement)`,
        );
      } else if (syncEnabled && syncInfo && syncInfo.adjacentIds.length > 0) {
        const names = syncInfo.adjacentIds.map(rideNameById).join(', ');
        const anyPartnerOptedIn = syncInfo.adjacentIds.some((pid) => {
          for (let r = 0; r < snapshot.rides.count; r++) {
            const ro = r * RIDE_INFO_STRIDE;
            if (info[ro + RideInfo.Id] === pid)
              return info[ro + RideInfo.SyncAdjacentStations] !== 0;
          }
          return false;
        });
        stationSyncStatus.hidden = false;
        stationSyncStatus.dataset.state = 'pending';
        setText(
          stationSyncStatus,
          anyPartnerOptedIn
            ? `Adjacent: ${names} (open or test partner to sync)`
            : `Adjacent: ${names} (enable sync on partner to duel)`,
        );
      } else if (syncEnabled) {
        stationSyncStatus.hidden = false;
        stationSyncStatus.dataset.state = 'idle';
        setText(stationSyncStatus, 'No adjacent station within 1 tile');
      } else if (syncInfo && syncInfo.adjacentIds.length > 0) {
        const names = syncInfo.adjacentIds.map(rideNameById).join(', ');
        stationSyncStatus.hidden = false;
        stationSyncStatus.dataset.state = 'hint';
        setText(stationSyncStatus, `Adjacent station detected: ${names}`);
      } else {
        stationSyncStatus.hidden = true;
      }
      callMechanicRow.hidden = (def?.breakdowns.length ?? 0) === 0;
      callMechanic.disabled = state === RideState.Testing;
      const reliabilityPercent = info[o + RideInfo.Reliability];
      reliability.set(
        reliabilityPercent / 100,
        `${reliabilityPercent}%`,
        reliabilityPercent >= 70 ? 'good' : reliabilityPercent >= 40 ? 'warn' : 'bad',
      );
      setText(maintenance.downtime.value, `${info[o + RideInfo.Downtime]}%`);
      const intervalValue = String(info[o + RideInfo.InspectionMinutes]);
      if (pendingInterval && pendingInterval.value === intervalValue) pendingInterval = null;
      if (pendingInterval && performance.now() - pendingInterval.at > PENDING_INTERVAL_MS) {
        pendingInterval = null;
      }
      if (!pendingInterval && inspectionInterval.value !== intervalValue) {
        inspectionInterval.value = intervalValue;
      }
      setText(
        maintenance.lastInspection.value,
        `${info[o + RideInfo.MinutesSinceInspection]} minutes ago`,
      );
      setText(
        maintenance.mechanic.value,
        MECHANIC_STATUS_LABELS[info[o + RideInfo.MechanicStatus]] ?? 'None needed',
      );
      const breakdowns = info[o + RideInfo.BreakdownCount];
      const reason = info[o + RideInfo.LastBreakdownReason] as BreakdownReason;
      const feedback = snapshot.feedback;
      if (
        maintenanceFeedbackSeq !== null &&
        feedback.seq !== maintenanceFeedbackSeq &&
        feedback.domain === FeedbackDomain.Ride &&
        feedback.subject === rideId &&
        feedback.code === RideResult.NoMechanicAvailable
      ) {
        setText(maintenanceFeedback, feedbackMessage(feedback.domain, feedback.code).text);
      }
      maintenanceFeedbackSeq = feedback.seq;
      if (info[o + RideInfo.MechanicStatus] > 1) setText(maintenanceFeedback, '');
      maintenanceFeedback.hidden = maintenanceFeedback.textContent === '';
      setText(maintenance.breakdowns.value, String(breakdowns));
      setText(
        maintenance.cause.value,
        breakdowns > 0 ? (BREAKDOWN_LABELS[reason] ?? 'Unknown') : 'None',
      );
      setText(measurements.tested.value, tested ? 'Tested' : 'Run a test to measure it');
      setText(
        measurements.excitement.value,
        tested ? (info[o + RideInfo.Excitement] / 100).toFixed(2) : '-',
      );
      setText(
        measurements.intensity.value,
        tested ? (info[o + RideInfo.Intensity] / 100).toFixed(2) : '-',
      );
      setText(
        measurements.nausea.value,
        tested ? (info[o + RideInfo.Nausea] / 100).toFixed(2) : '-',
      );
      setText(
        measurements.pieces.value,
        def?.usesTrack
          ? `${info[o + RideInfo.TrackPieces]} pieces · ${circuitLabel(flags)}`
          : 'not a track ride',
      );

      queueSeries.record(snapshot.tick, info[o + RideInfo.QueueLength]);
      servedSeries.record(snapshot.tick, info[o + RideInfo.GuestsServed]);
      if (win.activeTab === 'graphs') {
        drawChart(queueChart, queueSeries.values(), '#f2c14e');
        drawChart(servedChart, servedSeries.values(), '#8fd3ff');
      }
      price.show(info[o + RideInfo.Price]);
      const rows = stallItemRows(type as RideType, info, o, snapshot.weather.temperature);
      ticketPriceLabel.hidden = rows.length > 0;
      price.root.hidden = rows.length > 0;
      stallPanel.hidden = rows.length === 0;
      if (rows.length > 0 && stallPanelType !== type) {
        stallPanelType = type;
        stallRows = rows.map((row, index) => {
          const entry = {
            price: priceControl(`Price of ${row.name}`, (cents) =>
              ctx.actions.setRidePrice(rideId, cents, index),
            ),
            worth: statRow('Worth to guests today'),
            sold: statRow('Sold'),
            sales: statRow('Sales'),
            profit: statRow('Profit'),
          };
          const section = element('div', 'stall-item');
          section.append(
            element('p', 'ui-help', row.name),
            entry.price.root,
            entry.worth.row,
            entry.sold.row,
            entry.sales.row,
            entry.profit.row,
          );
          stallPanel.append(section);
          return entry;
        });
      }
      if (rows.length === 0 && stallPanelType !== -1) {
        stallPanelType = -1;
        stallPanel.replaceChildren();
        stallRows = [];
      }
      rows.forEach((row, index) => {
        const entry = stallRows[index];
        if (!entry) return;
        entry.price.show(row.priceCents);
        setText(entry.worth.value, formatMoney(row.valueCents));
        setText(entry.sold.value, String(row.sold));
        setText(entry.sales.value, formatMoney(row.revenueCents));
        setText(entry.profit.value, formatMoney(row.profitCents));
      });
      const served = info[o + RideInfo.GuestsServed];
      const total = info[o + RideInfo.IncomeCents];
      const profitCents = info[o + RideInfo.OperatingProfitCents];
      setText(income.total.value, formatMoney(total));
      setText(income.profit.value, formatMoney(profitCents));
      income.profit.value.dataset.sign = profitCents > 0 ? 'pos' : profitCents < 0 ? 'neg' : 'zero';
      setText(income.perGuest.value, served > 0 ? formatMoney(Math.round(total / served)) : '-');
      setText(income.recent.value, String(info[o + RideInfo.RecentCustomers]));
      setText(customers.served.value, String(served));
      setText(customers.waiting.value, String(info[o + RideInfo.QueueLength]));
    },
  };
}

function findRow(snapshot: Snapshot, rideId: number): number | null {
  for (let i = 0; i < snapshot.rides.count; i++)
    if (snapshot.rideInfo[i * RIDE_INFO_STRIDE + RideInfo.Id] === rideId) return i;
  return null;
}

/** Why the ride runs no more trains than it does, and what would allow more. */
function trainLimitText(
  blockSectioned: boolean,
  maxTrains: number,
  maxCars: number,
  outOfRange: boolean,
): string {
  const cars = `The station holds up to ${maxCars} cars per train. `;
  if (blockSectioned) {
    const limit = `Block sections allow up to ${maxTrains} ${maxTrains === 1 ? 'train' : 'trains'}.`;
    return `${outOfRange ? cars : ''}${limit} Add block brakes for more trains.`;
  }
  const limit = `The track has room for up to ${maxTrains} ${maxTrains === 1 ? 'train' : 'trains'} of this length`;
  return outOfRange
    ? `${cars}${limit}; use fewer cars or a longer track for more trains.`
    : `${limit} (0 for automatic).`;
}
