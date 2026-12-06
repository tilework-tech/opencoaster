import {
  estimateBlueprintCost,
  parseAreaBlueprint,
  type AreaBlueprint,
} from '../../sim/map/area-blueprint';
import {
  deleteSavedBlueprint,
  downloadBlueprintFile,
  loadSavedBlueprints,
  renameSavedBlueprint,
  saveBlueprintToLibrary,
  type SavedAreaBlueprint,
} from '../area-blueprint-store';
import { button, element, iconButton } from '../dom';
import { formatMoney } from '../format';
import { icon } from '../icons';
import type { AreaBlueprintUiBridge, UiContext, WindowController } from '../ui-types';

/**
 * Compact floating Area Blueprints window harmonious with the 960x720 multi-window layout.
 * Lets players drag-select & copy multi-tile plazas/buildings, rotate 90 deg CW (Z/R), adjust
 * vertical offset, stamp atomically (single Ctrl+Z undo), manage localStorage blueprints, and
 * export/import `.ocblueprint` JSON files.
 */
export function openAreaBlueprintsWindow(ctx: UiContext): WindowController {
  const bridge: AreaBlueprintUiBridge | undefined = ctx.actions.areaBlueprints;
  let unsubscribe: (() => void) | null = null;

  const { window: win, created } = ctx.windows.open({
    id: 'area-blueprints',
    title: 'Area Blueprints',
    kind: 'tool',
    width: 316,
    onClose: () => {
      unsubscribe?.();
      unsubscribe = null;
      if (ctx.currentTool() === 'blueprint') ctx.chooseTool('select');
    },
  });

  if (!created) {
    ctx.chooseTool('blueprint');
    return { update() {} };
  }

  ctx.chooseTool('blueprint');
  const pane = win.pane();
  pane.classList.add('blueprint-window');

  const statusLine = element('p', 'build-guide blueprint-status');
  statusLine.setAttribute('role', 'status');
  statusLine.textContent = 'Drag a rectangle on the map to copy paths, walls, roofs & scenery.';

  // Mode toggle row
  const modeRow = element('div', 'button-row blueprint-mode-row');
  const selectBtn = button(
    'Select & Copy',
    () => {
      ctx.chooseTool('blueprint');
      bridge?.setMode('select');
    },
    'ui-button blueprint-mode-btn',
  );
  selectBtn.setAttribute('aria-pressed', 'true');

  const stampBtn = button(
    'Stamp Mode',
    () => {
      ctx.chooseTool('blueprint');
      bridge?.setMode('stamp');
    },
    'ui-button blueprint-mode-btn',
  );
  stampBtn.setAttribute('aria-pressed', 'false');
  modeRow.append(selectBtn, stampBtn);

  // Active blueprint card
  const activeCard = element('div', 'blueprint-active-card');
  const activeHeader = element('div', 'blueprint-active-header');
  const activeTitle = element('strong', 'blueprint-active-title', 'No blueprint copied yet');
  const activeMeta = element('span', 'blueprint-active-meta', '');
  activeHeader.append(activeTitle, activeMeta);

  const controlsRow = element('div', 'button-row blueprint-controls-row');
  const rotateBtn = button(
    'Rotate 90° (Z/R)',
    () => {
      bridge?.rotateClockwise();
    },
    'ui-button blueprint-action-btn',
  );
  rotateBtn.prepend(icon('rotateRight', 16));

  const heightGroup = element('div', 'blueprint-height-group');
  const heightDown = iconButton(
    'minus',
    'Lower blueprint elevation',
    () => bridge?.adjustVerticalOffset(-1),
    'ui-button compact-icon-btn',
    undefined,
    16,
  );
  const heightVal = button(
    'Z +0',
    () => bridge?.resetVerticalOffset(),
    'ui-button blueprint-z-btn',
  );
  heightVal.title = 'Click to reset elevation offset to 0';
  const heightUp = iconButton(
    'plus',
    'Raise blueprint elevation',
    () => bridge?.adjustVerticalOffset(1),
    'ui-button compact-icon-btn',
    undefined,
    16,
  );
  heightGroup.append(heightDown, heightVal, heightUp);
  controlsRow.append(rotateBtn, heightGroup);

  const costLine = element('div', 'blueprint-cost-line');

  const saveRow = element('div', 'blueprint-save-row');
  const nameInput = element('input', 'blueprint-name-input');
  nameInput.type = 'text';
  nameInput.maxLength = 48;
  nameInput.placeholder = 'Blueprint name...';
  nameInput.setAttribute('aria-label', 'Blueprint name');

  const saveBtn = button(
    'Save',
    () => {
      const bp = bridge?.state().activeBlueprint;
      if (!bp) return;
      const chosenName = nameInput.value.trim() || bp.name;
      const { entry, list } = saveBlueprintToLibrary(bp, chosenName);
      bridge?.setActiveBlueprintName(entry.blueprint.name);
      savedList = list;
      renderLibrary();
      statusLine.textContent = `Saved "${entry.blueprint.name}" to My Blueprints.`;
    },
    'ui-button blueprint-save-btn',
  );

  const exportBtn = button(
    'Export',
    () => {
      const bp = bridge?.state().activeBlueprint;
      if (!bp) return;
      const chosenName = nameInput.value.trim() || bp.name;
      downloadBlueprintFile({ ...bp, name: chosenName });
      statusLine.textContent = `Exported ${chosenName}.ocblueprint.`;
    },
    'ui-button blueprint-export-btn',
  );
  exportBtn.title = 'Download .ocblueprint JSON file';
  saveRow.append(nameInput, saveBtn, exportBtn);

  activeCard.append(activeHeader, controlsRow, costLine, saveRow);

  // Library section
  const libraryHeader = element('div', 'blueprint-library-header');
  const libraryHeading = element('span', 'blueprint-library-title', 'My Blueprints');

  const fileInput = element('input');
  fileInput.type = 'file';
  fileInput.accept = '.ocblueprint,.json';
  fileInput.hidden = true;
  fileInput.setAttribute('aria-label', 'Import .ocblueprint file');

  const importBtn = button(
    'Import .ocblueprint',
    () => {
      fileInput.value = '';
      fileInput.click();
    },
    'ui-button blueprint-import-btn',
  );

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      try {
        const bp = parseAreaBlueprint(text);
        const { entry, list } = saveBlueprintToLibrary(bp, bp.name);
        savedList = list;
        renderLibrary();
        ctx.chooseTool('blueprint');
        bridge?.loadBlueprint(entry.blueprint, true);
        nameInput.value = entry.blueprint.name;
        statusLine.textContent = `Imported "${entry.blueprint.name}" (${bp.width}×${bp.height}) — ready to stamp!`;
      } catch (err) {
        statusLine.textContent = `Import failed: ${(err as Error).message}`;
      }
    });
  });

  libraryHeader.append(libraryHeading, importBtn, fileInput);
  const libraryListEl = element('div', 'blueprint-library-list');
  libraryListEl.setAttribute('role', 'list');

  let savedList: SavedAreaBlueprint[] = loadSavedBlueprints();
  let lastActiveRef: AreaBlueprint | null = null;

  function renderLibrary(): void {
    libraryListEl.replaceChildren();
    if (savedList.length === 0) {
      libraryListEl.append(
        element(
          'p',
          'ui-help blueprint-empty',
          'No saved blueprints yet. Copy a region and click Save, or import a .ocblueprint file.',
        ),
      );
      return;
    }
    for (const entry of savedList) {
      const bp = entry.blueprint;
      const item = element('div', 'blueprint-item');
      item.setAttribute('role', 'listitem');

      const loadBtn = button(
        '',
        () => {
          ctx.chooseTool('blueprint');
          bridge?.loadBlueprint(bp, true);
          nameInput.value = bp.name;
          statusLine.textContent = `Loaded "${bp.name}" — click map to stamp, Z/R to rotate.`;
        },
        'blueprint-item-load',
      );
      const count = bp.paths.length + bp.scenery.length;
      loadBtn.append(
        element('span', 'blueprint-item-name', bp.name),
        element(
          'span',
          'blueprint-item-meta',
          `${bp.width}×${bp.height} · ${count} pcs · ${formatMoney(estimateBlueprintCost(bp))}`,
        ),
      );

      const actions = element('div', 'blueprint-item-actions');
      const renameBtn = button(
        'Rename',
        () => {
          const next = window.prompt('Rename blueprint:', bp.name);
          if (next === null || !next.trim()) return;
          savedList = renameSavedBlueprint(entry.id, next);
          renderLibrary();
        },
        'ui-button blueprint-mini-btn',
      );
      renameBtn.setAttribute('aria-label', `Rename ${bp.name}`);

      const dlBtn = button(
        'JSON',
        () => {
          downloadBlueprintFile(bp);
        },
        'ui-button blueprint-mini-btn',
      );
      dlBtn.title = 'Export .ocblueprint';
      dlBtn.setAttribute('aria-label', `Export ${bp.name}`);

      const delBtn = button(
        '×',
        () => {
          savedList = deleteSavedBlueprint(entry.id);
          renderLibrary();
        },
        'ui-button blueprint-mini-btn danger',
      );
      delBtn.title = 'Delete blueprint';
      delBtn.setAttribute('aria-label', `Delete ${bp.name}`);

      actions.append(renameBtn, dlBtn, delBtn);
      item.append(loadBtn, actions);
      libraryListEl.append(item);
    }
  }

  function syncFromBridge(): void {
    const state = bridge?.state();
    if (!state) return;
    const bp = state.activeBlueprint;
    selectBtn.setAttribute('aria-pressed', String(state.mode === 'select'));
    stampBtn.setAttribute('aria-pressed', String(state.mode === 'stamp'));
    stampBtn.disabled = !bp;
    rotateBtn.disabled = !bp || state.mode !== 'stamp';
    heightDown.disabled = !bp;
    heightVal.disabled = !bp;
    heightUp.disabled = !bp;
    saveBtn.disabled = !bp;
    exportBtn.disabled = !bp;

    heightVal.textContent =
      state.verticalOffset === 0
        ? 'Z +0'
        : `Z ${state.verticalOffset > 0 ? '+' : ''}${state.verticalOffset}`;

    if (bp) {
      activeTitle.textContent = bp.name;
      activeMeta.textContent = `${bp.width}×${bp.height} · ${bp.paths.length} paths · ${bp.scenery.length} scenery`;
      if (bp !== lastActiveRef && document.activeElement !== nameInput) {
        nameInput.value = bp.name;
        lastActiveRef = bp;
      }
      const cost = state.preview ? state.preview.totalCostCents : estimateBlueprintCost(bp);
      const total = bp.paths.length + bp.scenery.length;
      if (state.preview) {
        costLine.textContent = state.preview.canAfford
          ? `Live cost: ${formatMoney(cost)} (${state.preview.placeableCount}/${total} placeable)`
          : `Live cost: ${formatMoney(cost)} (Insufficient funds)`;
        costLine.dataset.bad = String(
          !state.preview.canAfford || state.preview.placeableCount === 0,
        );
      } else {
        costLine.textContent = `Est. cost: ${formatMoney(cost)} · Hover map to preview`;
        costLine.dataset.bad = 'false';
      }
    } else {
      activeTitle.textContent = 'No blueprint loaded';
      activeMeta.textContent = 'Drag on map to copy';
      costLine.textContent = 'Select a region or pick a saved blueprint below.';
      costLine.dataset.bad = 'false';
      lastActiveRef = null;
    }
  }

  pane.append(statusLine, modeRow, activeCard, libraryHeader, libraryListEl);
  renderLibrary();
  syncFromBridge();

  if (bridge) {
    unsubscribe = bridge.subscribe(() => syncFromBridge());
  }

  return {
    update() {
      // Driven reactively via bridge.subscribe
    },
  };
}
