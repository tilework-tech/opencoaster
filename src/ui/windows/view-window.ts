import {
  clampCutAwayHeight,
  hasActiveViewFilter,
  type ViewVisibility,
} from '../../render/view-visibility';
import { MAX_HEIGHT } from '../../sim/map/tile-map';
import { lightingPresetLabel, type LightingPreset } from '../display-options';
import { button, element } from '../dom';
import type { UiContext, WindowController } from '../ui-types';

const LIGHTING_PRESETS: ReadonlyArray<readonly [LightingPreset, string]> = [
  ['day', 'Day'],
  ['golden-hour', 'Golden Hour'],
  ['night', 'Night'],
  ['auto', 'Auto'],
];

export interface ViewWindowCallbacks {
  getVisibility(): ViewVisibility;
  setVisibility(patch: Partial<ViewVisibility>): void;
  toggleCutAway(): void;
  stepCutAwayHeight(delta: number): void;
  getUndergroundView(): boolean;
  toggleUndergroundView(): void;
  toggleUndergroundInsidePreset(): void;
  resetAllViewToggles(): void;
  getLightingPreset(): LightingPreset;
  setLightingPreset(preset: LightingPreset): void;
  getPerformanceOverlay(): boolean;
  togglePerformanceOverlay(): void;
  openNewViewport(): void;
  openTileInspector(): void;
  captureGiantScreenshot(): void;
  getGiantScreenshotBusy(): boolean;
}

/** Compact View Options popover/panel: Cut-Away height-slice, See-Through filters, Giant Screenshot & viewports. */
export function openViewWindow(ctx: UiContext, callbacks: ViewWindowCallbacks): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'view',
    title: 'View options',
    kind: 'map',
    width: 316,
  });

  if (!created) {
    return (
      (win.root as unknown as { __viewController?: WindowController }).__viewController ?? {
        update() {},
      }
    );
  }

  const pane = win.pane();
  pane.classList.add('view-options-pane');

  // --- Section 0: Atmosphere & Time of Day ---
  const lightingSection = element('section', 'view-options-section view-lighting-section');
  const lightingHeader = element('div', 'view-options-header');
  lightingHeader.append(element('div', 'view-options-section-title', 'Lighting & Time of Day'));
  const lightingBadge = element('span', 'view-lighting-badge', 'Auto Cycle');
  lightingHeader.append(lightingBadge);

  const lightingRow = element('div', 'view-lighting-row');
  lightingRow.setAttribute('role', 'group');
  lightingRow.setAttribute('aria-label', 'Lighting preset');
  const lightingButtons = new Map<LightingPreset, HTMLButtonElement>();
  for (const [preset, label] of LIGHTING_PRESETS) {
    const b = button(
      label,
      () => {
        callbacks.setLightingPreset(preset);
        sync();
      },
      `ui-button view-lighting-btn view-lighting-${preset}`,
    );
    b.dataset.lightingPreset = preset;
    b.title = `Switch park lighting to ${lightingPresetLabel(preset)}`;
    lightingButtons.set(preset, b);
    lightingRow.append(b);
  }
  lightingSection.append(lightingHeader, lightingRow);

  // --- Section 1: Cut-Away View (Height Slice) ---
  const cutSection = element('section', 'view-options-section');
  const cutHeader = element('div', 'view-options-header');
  const cutToggle = button(
    'Cut-Away View (C)',
    () => {
      callbacks.toggleCutAway();
      sync();
    },
    'ui-button view-cutaway-toggle',
  );
  const cutValue = element('span', 'view-cutaway-readout', 'H = 4');
  cutHeader.append(cutToggle, cutValue);

  const cutControls = element('div', 'view-cutaway-controls');
  const stepDown = button(
    '−',
    () => {
      callbacks.stepCutAwayHeight(-1);
      sync();
    },
    'ui-button view-step-btn',
  );
  stepDown.setAttribute('aria-label', 'Lower cut-away height');
  stepDown.title = 'Lower cut-away height (,)';

  const slider = element('input', 'view-cutaway-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(MAX_HEIGHT);
  slider.step = '1';
  slider.setAttribute('aria-label', 'Cut-Away height');
  slider.addEventListener('input', () => {
    callbacks.setVisibility({
      cutAwayEnabled: true,
      cutAwayHeight: clampCutAwayHeight(Number(slider.value)),
    });
    sync();
  });

  const stepUp = button(
    '+',
    () => {
      callbacks.stepCutAwayHeight(1);
      sync();
    },
    'ui-button view-step-btn',
  );
  stepUp.setAttribute('aria-label', 'Raise cut-away height');
  stepUp.title = 'Raise cut-away height (.)';

  cutControls.append(stepDown, slider, stepUp);
  const cutHint = element(
    'p',
    'view-options-hint',
    'Slices terrain, roofs, tracks & scenery above H (, / . steps height).',
  );
  cutSection.append(cutHeader, cutControls, cutHint);

  // --- Section 2: See-Through & Hide Toggles ---
  const filterSection = element('section', 'view-options-section');
  filterSection.append(element('div', 'view-options-section-title', 'See-Through & Visibility'));

  const checkboxes = new Map<
    Exclude<keyof ViewVisibility, 'cutAwayEnabled' | 'cutAwayHeight'> | 'underground',
    HTMLInputElement
  >();

  const makeCheckRow = (
    key: Exclude<keyof ViewVisibility, 'cutAwayEnabled' | 'cutAwayHeight'> | 'underground',
    labelText: string,
    onToggle: (checked: boolean) => void,
  ): HTMLLabelElement => {
    const label = element('label', 'check-row view-filter-row');
    const input = element('input');
    input.type = 'checkbox';
    if (key === 'underground') input.dataset.option = 'underground-view';
    else input.dataset.viewFilter = key;
    input.addEventListener('change', () => {
      onToggle(input.checked);
      sync();
    });
    checkboxes.set(key, input);
    label.append(input, element('span', undefined, labelText));
    return label;
  };

  const toggleList = element('div', 'view-filter-list');
  toggleList.append(
    makeCheckRow('seeThroughRides', 'See-Through Rides', (checked) =>
      callbacks.setVisibility({ seeThroughRides: checked }),
    ),
    makeCheckRow('seeThroughScenery', 'See-Through Scenery & Buildings', (checked) =>
      callbacks.setVisibility({ seeThroughScenery: checked }),
    ),
    makeCheckRow('seeThroughTrees', 'See-Through Trees / Vegetation', (checked) =>
      callbacks.setVisibility({ seeThroughTrees: checked }),
    ),
    makeCheckRow('seeThroughPathsAndSupports', 'See-Through Paths & Supports', (checked) =>
      callbacks.setVisibility({ seeThroughPathsAndSupports: checked }),
    ),
    makeCheckRow('hideGuestsAndStaff', 'Hide Guests & Staff', (checked) =>
      callbacks.setVisibility({ hideGuestsAndStaff: checked }),
    ),
    makeCheckRow('underground', 'Underground view (U)', () => callbacks.toggleUndergroundView()),
  );

  const presetRow = element('div', 'button-row view-preset-row');
  const insidePreset = button(
    'Underground / Inside View',
    () => {
      callbacks.toggleUndergroundInsidePreset();
      sync();
    },
    'ui-button underground-view-toggle',
  );
  const resetBtn = button(
    'Reset All View Toggles',
    () => {
      callbacks.resetAllViewToggles();
      sync();
    },
    'ui-button view-reset-btn',
  );
  presetRow.append(insidePreset, resetBtn);
  filterSection.append(toggleList, presetRow);

  // --- Section 3: Capture & Viewports ---
  const utilitySection = element('section', 'view-options-section');
  const giantShotBtn = button(
    'Giant Park Screenshot (Ctrl+Shift+S)',
    () => {
      callbacks.captureGiantScreenshot();
      sync();
    },
    'ui-button view-giant-shot-btn',
  );
  const utilRow = element('div', 'button-row');
  const newViewport = button('New viewport', () => callbacks.openNewViewport(), 'ui-button');
  const tileInspector = button('Tile inspector', () => callbacks.openTileInspector(), 'ui-button');
  const hud = button(
    'Performance overlay',
    () => {
      callbacks.togglePerformanceOverlay();
      sync();
    },
    'ui-button performance-overlay-toggle',
  );
  utilRow.append(newViewport, tileInspector);
  utilitySection.append(giantShotBtn, utilRow, hud);

  pane.append(lightingSection, cutSection, filterSection, utilitySection);

  const sync = (): void => {
    const v = callbacks.getVisibility();
    const underground = callbacks.getUndergroundView();
    const lighting = callbacks.getLightingPreset();
    const perfOn = callbacks.getPerformanceOverlay();
    const busy = callbacks.getGiantScreenshotBusy();
    const anyActive = hasActiveViewFilter(v, underground);

    lightingBadge.textContent = lightingPresetLabel(lighting);
    lightingBadge.dataset.preset = lighting;
    for (const [preset, btn] of lightingButtons) {
      btn.setAttribute('aria-pressed', String(preset === lighting));
    }

    cutToggle.setAttribute('aria-pressed', String(v.cutAwayEnabled));
    cutValue.textContent = v.cutAwayEnabled ? `H = ${v.cutAwayHeight}` : `Off (${v.cutAwayHeight})`;
    cutValue.classList.toggle('active', v.cutAwayEnabled);
    const maxSlider = Math.max(MAX_HEIGHT, v.cutAwayHeight);
    if (Number(slider.max) !== maxSlider) slider.max = String(maxSlider);
    slider.value = String(v.cutAwayHeight);
    stepDown.disabled = v.cutAwayHeight <= 0;

    checkboxes.get('seeThroughRides')!.checked = v.seeThroughRides;
    checkboxes.get('seeThroughScenery')!.checked = v.seeThroughScenery;
    checkboxes.get('seeThroughTrees')!.checked = v.seeThroughTrees;
    checkboxes.get('seeThroughPathsAndSupports')!.checked = v.seeThroughPathsAndSupports;
    checkboxes.get('hideGuestsAndStaff')!.checked = v.hideGuestsAndStaff;
    checkboxes.get('underground')!.checked = underground;

    insidePreset.setAttribute('aria-pressed', String(underground && v.cutAwayEnabled));
    resetBtn.disabled = !anyActive;
    hud.setAttribute('aria-pressed', String(perfOn));
    giantShotBtn.disabled = busy;
    giantShotBtn.textContent = busy
      ? 'Capturing Giant Screenshot…'
      : 'Giant Park Screenshot (Ctrl+Shift+S)';
  };

  sync();
  const controller: WindowController = { update: sync };
  (win.root as unknown as { __viewController?: WindowController }).__viewController = controller;
  return controller;
}
