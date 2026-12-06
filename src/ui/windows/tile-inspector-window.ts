import type { Snapshot } from '../../worker/snapshot';
import {
  inspectTileElements,
  type InspectedTileElement,
  type TileInspectorEditAction,
} from '../../sim/map/tile-inspector';
import { element } from '../dom';
import { icon } from '../icons';
import type { UiContext, WindowController } from '../ui-types';

function formatLevel(level: number): string {
  return Number.isInteger(level) ? String(level) : level.toFixed(1);
}

/**
 * Clean-room Tile Inspector floating window. Clicking any map tile lists every stacked element
 * (Surface/Water, Footpaths, Track segments, Small/Large Scenery, Walls/Barriers/Gates, Roofs)
 * and provides undoable pro-builder actions on editable elements.
 */
export function openTileInspectorWindow(ctx: UiContext): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'tile-inspector',
    title: 'Tile Inspector',
    kind: 'map',
    width: 344,
    onClose: () => {
      ctx.actions.setInspectedTile?.(null);
      if (ctx.currentTool() === 'tile-inspector') ctx.chooseTool('select');
    },
  });

  if (created) {
    const pane = win.pane();
    pane.classList.add('tile-inspector-pane');

    const header = element('div', 'tile-inspector-header');
    const summary = element(
      'div',
      'tile-inspector-summary',
      'Click any map tile to inspect its stacked elements.',
    );
    const pickBtn = element('button', 'ui-button tile-inspector-pick');
    pickBtn.type = 'button';
    pickBtn.append(icon('tileInspector', 16), document.createTextNode('Pick tile'));
    pickBtn.setAttribute('aria-label', 'Pick tile to inspect');
    pickBtn.addEventListener('click', () => {
      ctx.chooseTool('tile-inspector');
    });
    header.append(summary, pickBtn);

    const list = element('div', 'tile-inspector-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Tile element stack');

    const actionsBar = element('div', 'tile-inspector-actions');
    actionsBar.setAttribute('role', 'group');
    actionsBar.setAttribute('aria-label', 'Tile element actions');

    const makeAction = (label: string, ariaLabel: string, extraClass?: string) => {
      const btn = element(
        'button',
        `ui-button tile-inspector-action${extraClass ? ` ${extraClass}` : ''}`,
        label,
      );
      btn.type = 'button';
      btn.setAttribute('aria-label', ariaLabel);
      btn.disabled = true;
      return btn;
    };

    const upBtn = makeAction('▲ Up', 'Nudge height up');
    const downBtn = makeAction('▼ Down', 'Nudge height down');
    const rotateBtn = makeAction('↻ Rotate', 'Rotate element');
    const copyHeightBtn = makeAction('↕ Copy Z', 'Copy height to Scenery tool');
    const deleteBtn = makeAction('✕ Delete', 'Delete selected element', 'tile-inspector-delete');
    actionsBar.append(upBtn, downBtn, rotateBtn, copyHeightBtn, deleteBtn);

    const hint = element('p', 'ui-help tile-inspector-hint');
    hint.setAttribute('role', 'status');

    pane.append(header, list, actionsBar, hint);

    const state: {
      tileKey: string;
      stamp: string;
      elements: InspectedTileElement[];
      selectedKey: string | null;
      pendingMatch: {
        kind: string;
        x: number;
        y: number;
        base: number;
        item?: number;
        facing?: number;
      } | null;
    } = {
      tileKey: '',
      stamp: '',
      elements: [],
      selectedKey: null,
      pendingMatch: null,
    };

    const selectedElement = (): InspectedTileElement | null =>
      state.elements.find((el) => el.key === state.selectedKey) ?? null;

    const syncButtons = (): void => {
      const el = selectedElement();
      pickBtn.setAttribute('aria-pressed', String(ctx.currentTool() === 'tile-inspector'));
      if (!el) {
        upBtn.disabled = true;
        downBtn.disabled = true;
        rotateBtn.disabled = true;
        copyHeightBtn.disabled = true;
        deleteBtn.disabled = true;
        hint.textContent =
          state.elements.length > 0
            ? 'Select an element in the stack above.'
            : 'Click any tile on the map to inspect its stack.';
        return;
      }
      upBtn.disabled = !el.canNudgeUp;
      downBtn.disabled = !el.canNudgeDown;
      rotateBtn.disabled = !el.canRotate;
      copyHeightBtn.disabled = false;
      deleteBtn.disabled = !el.canDelete;

      const reason = el.editDisabledReason ?? '';
      upBtn.title = el.canNudgeUp
        ? 'Raise element by 1 height level (Ctrl+Z undoable)'
        : reason || 'At maximum height.';
      downBtn.title = el.canNudgeDown
        ? 'Lower element by 1 height level (Ctrl+Z undoable)'
        : reason || 'At minimum support height.';
      rotateBtn.title = el.canRotate
        ? 'Rotate element 90° clockwise (Ctrl+Z undoable)'
        : reason || 'This element cannot rotate.';
      copyHeightBtn.title = `Lock Scenery Tool placement height to Z ${el.copyHeight}`;
      deleteBtn.title = el.canDelete
        ? 'Delete only this element (Ctrl+Z undoable)'
        : reason || 'This element cannot be deleted here.';

      hint.textContent =
        el.editDisabledReason ??
        `${el.typeLabel}: ${el.name} · Z ${formatLevel(el.base)}→${formatLevel(el.top)} · ${el.facingLabel}`;
    };

    const dispatchEdit = (action: TileInspectorEditAction): void => {
      const el = selectedElement();
      if (!el?.target) return;
      if (action === 'nudgeUp') {
        state.pendingMatch = { ...el.target, base: el.target.base + 1 };
      } else if (action === 'nudgeDown') {
        state.pendingMatch = { ...el.target, base: el.target.base - 1 };
      } else if (action === 'rotate') {
        state.pendingMatch = {
          ...el.target,
          facing: el.target.facing !== undefined ? (el.target.facing + 1) & 3 : undefined,
        };
      } else {
        state.pendingMatch = null;
      }
      ctx.actions.command({
        type: 'editTileElement',
        action,
        target: el.target,
      });
    };

    upBtn.addEventListener('click', () => dispatchEdit('nudgeUp'));
    downBtn.addEventListener('click', () => dispatchEdit('nudgeDown'));
    rotateBtn.addEventListener('click', () => dispatchEdit('rotate'));
    deleteBtn.addEventListener('click', () => dispatchEdit('delete'));
    copyHeightBtn.addEventListener('click', () => {
      const el = selectedElement();
      if (!el) return;
      ctx.actions.copyHeightToScenery?.(el.copyHeight, `${el.name} (Z ${el.copyHeight})`);
      hint.textContent = `Copied height Z ${el.copyHeight} from ${el.name} to Scenery Tool.`;
    });

    const renderList = (): void => {
      list.replaceChildren();
      if (state.elements.length === 0) {
        list.append(element('div', 'tile-inspector-empty', 'No tile selected yet.'));
        syncButtons();
        return;
      }
      // Show highest element at top, surface at bottom (architectural stack order).
      const displayOrder = [...state.elements].reverse();
      for (const el of displayOrder) {
        const row = element('button', `tile-inspector-row is-${el.category}`);
        row.type = 'button';
        row.setAttribute('role', 'option');
        row.dataset.elementKey = el.key;
        row.dataset.category = el.category;
        const active = el.key === state.selectedKey;
        row.setAttribute('aria-selected', String(active));
        row.classList.toggle('is-selected', active);

        const topLine = element('div', 'tile-inspector-row-top');
        const badge = element('span', 'tile-inspector-badge', el.typeLabel);
        const heightText =
          el.top > el.base
            ? `Z ${formatLevel(el.base)}→${formatLevel(el.top)}`
            : `Z ${formatLevel(el.base)}`;
        const elevation = element('span', 'tile-inspector-z', heightText);
        topLine.append(badge, elevation);

        const bottomLine = element('div', 'tile-inspector-row-bottom');
        const title = element(
          'span',
          'tile-inspector-name',
          el.detail ? `${el.name} · ${el.detail}` : el.name,
        );
        const facing = element('span', 'tile-inspector-facing', el.facingLabel);
        bottomLine.append(title, facing);

        row.append(topLine, bottomLine);
        row.addEventListener('click', () => {
          state.selectedKey = el.key;
          state.pendingMatch = null;
          for (const child of list.querySelectorAll<HTMLButtonElement>('.tile-inspector-row')) {
            const match = child.dataset.elementKey === state.selectedKey;
            child.setAttribute('aria-selected', String(match));
            child.classList.toggle('is-selected', match);
          }
          syncButtons();
        });
        list.append(row);
      }
      syncButtons();
    };

    const controller: WindowController = {
      update(snapshot: Snapshot | null) {
        pickBtn.setAttribute('aria-pressed', String(ctx.currentTool() === 'tile-inspector'));
        const tile = ctx.actions.inspectedTile?.() ?? null;
        const map = ctx.actions.map();
        if (!tile || !map) {
          if (state.tileKey !== '') {
            state.tileKey = '';
            state.stamp = '';
            state.elements = [];
            state.selectedKey = null;
            summary.textContent = 'Click any map tile to inspect its stacked elements.';
            renderList();
          }
          return;
        }
        const [tx, ty] = tile;
        const tileKey = `${tx}:${ty}`;
        const elements = inspectTileElements(map, snapshot, tx, ty);
        const stamp =
          tileKey +
          '|' +
          elements
            .map((e) => `${e.key}:${e.base}:${e.top}:${e.facingLabel}:${e.detail ?? ''}`)
            .join(';');
        if (stamp === state.stamp) return;
        const tileChanged = tileKey !== state.tileKey;
        state.tileKey = tileKey;
        state.stamp = stamp;
        state.elements = elements;

        const nonSurfaceCount = Math.max(0, elements.length - 1);
        summary.textContent = `Tile (${tx}, ${ty}) · ${nonSurfaceCount} element${nonSurfaceCount === 1 ? '' : 's'}`;
        win.setCollapsedSummary(`Tile (${tx}, ${ty})`);

        // Resolve selection: follow pending nudge/rotate target, keep existing key, or select top editable element.
        if (state.pendingMatch) {
          const pm = state.pendingMatch;
          const matched = elements.find(
            (el) =>
              el.target &&
              el.target.kind === pm.kind &&
              el.target.x === pm.x &&
              el.target.y === pm.y &&
              el.target.base === pm.base &&
              (pm.item === undefined || el.target.item === pm.item) &&
              (pm.facing === undefined || el.target.facing === pm.facing),
          );
          if (matched) {
            state.selectedKey = matched.key;
            state.pendingMatch = null;
          }
        }
        if (tileChanged || !elements.some((el) => el.key === state.selectedKey)) {
          const topNonSurface = [...elements].reverse().find((el) => el.category !== 'surface');
          state.selectedKey = (topNonSurface ?? elements[0])?.key ?? null;
          state.pendingMatch = null;
        }

        renderList();
      },
    };

    (win.root as unknown as { __tileInspector?: WindowController }).__tileInspector = controller;
  }

  ctx.chooseTool('tile-inspector');
  return (
    (win.root as unknown as { __tileInspector?: WindowController }).__tileInspector ?? {
      update() {},
    }
  );
}
