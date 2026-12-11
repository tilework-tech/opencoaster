import type { SceneryItem } from '../../sim/map/scenery';
import { button, element } from '../dom';
import type { IconName } from '../icons';
import type { ToolMode, UiContext, WindowController } from '../ui-types';
import {
  buildSceneryBrushSize,
  buildSceneryPicker,
  type SceneryPickerHandle,
} from './scenery-picker';

interface ToolTab {
  id: string;
  label: string;
  icon: IconName;
  tool: ToolMode;
  help: string;
  /** Label for the alternate action toggle (lower, remove) when the tool has one. */
  alternate?: string;
  scenery?: 'all' | 'habitat' | 'zoo-viewing';
}

interface ToolWindowSpec {
  id: string;
  title: string;
  tabs: readonly ToolTab[];
}

export const SCENERY_WINDOW: ToolWindowSpec = {
  id: 'scenery',
  title: 'Scenery',
  tabs: [
    {
      id: 'place-scenery',
      label: 'Place scenery',
      icon: 'scenery',
      tool: 'scenery',
      help: 'Pick a piece, then tap owned land. Drag eligible plants to paint a stroke.',
      scenery: 'all',
    },
    {
      id: 'flowerbed',
      label: 'Flower beds',
      icon: 'flower',
      tool: 'flowerbed',
      help: 'Tap or drag to plant flower beds on open ground.',
      alternate: 'Remove',
    },
    {
      id: 'bench',
      label: 'Benches',
      icon: 'bench',
      tool: 'bench',
      help: 'Place a bench on an owned footpath so tired guests can rest.',
    },
    {
      id: 'bin',
      label: 'Litter bins',
      icon: 'bin',
      tool: 'bin',
      help: 'Place bins on owned footpaths. Handymen empty them during their rounds.',
    },
    {
      id: 'shelter',
      label: 'Rain shelters',
      icon: 'shelter',
      tool: 'shelter',
      help: 'Guests shelter here when it rains.',
    },
    {
      id: 'lamp',
      label: 'Lamps',
      icon: 'lamp',
      tool: 'lamp',
      help: 'Lamps go on footpath tiles you own.',
    },
    {
      id: 'queue-tv',
      label: 'Queue-Line TVs',
      icon: 'view',
      tool: 'queue-tv',
      help: 'Place on a queue or nearby footpath to keep waiting guests entertained.',
    },
    {
      id: 'donation-box',
      label: 'Donation Boxes',
      icon: 'cash',
      tool: 'donation-box',
      help: 'Place on a footpath at an exhibit viewing area. Guests watching from that path or the next one donate to the exhibit they watch.',
    },
    {
      id: 'info-sign',
      label: 'Info Signs',
      icon: 'info',
      tool: 'info-sign',
      help: 'Place on a footpath at an exhibit viewing area. Guests watching from that path or the next one learn about the animals.',
    },
  ],
};

export const HABITAT_FEATURES_WINDOW: ToolWindowSpec = {
  id: 'habitat-features',
  title: 'Habitat features',
  tabs: [
    {
      id: 'place-habitat-feature',
      label: 'Place habitat feature',
      icon: 'scenery',
      tool: 'scenery',
      help: 'Paint habitat foliage or place features where animals can reach them.',
      scenery: 'habitat',
    },
  ],
};

export const ZOO_VIEWING_WINDOW: ToolWindowSpec = {
  id: 'zoo-viewing',
  title: 'Donations & viewing',
  tabs: [
    {
      id: 'donation-box',
      label: 'Donation Boxes',
      icon: 'cash',
      tool: 'donation-box',
      help: 'Place on a footpath at an exhibit viewing area. Guests watching from that path or the next one donate to the exhibit they watch.',
    },
    {
      id: 'info-sign',
      label: 'Info Signs',
      icon: 'info',
      tool: 'info-sign',
      help: 'Place on a footpath at an exhibit viewing area. Guests watching from that path or the next one learn about the animals.',
    },
    {
      id: 'place-zoo-viewing',
      label: 'Viewing features',
      icon: 'scenery',
      tool: 'scenery',
      help: 'Place viewing pavilions, keeper talk podiums, and aquarium and aviary features.',
      scenery: 'zoo-viewing',
    },
  ],
};

/** The scenery picker built into a window, found again when the window is reopened. */
const pickersByWindow = new WeakMap<HTMLElement, SceneryPickerHandle>();

/** Selects a sampled scenery item in an open Scenery window (switching tab/category/colours). */
export function selectSampledInSceneryWindow(
  winRoot: HTMLElement | undefined,
  item: SceneryItem,
  primaryColor: number,
  secondaryColor: number,
): void {
  if (!winRoot) return;
  const placeTab = winRoot.querySelector<HTMLButtonElement>(
    '[role="tab"][aria-label="Place scenery"]',
  );
  if (placeTab && placeTab.getAttribute('aria-selected') !== 'true') placeTab.click();
  pickersByWindow.get(winRoot)?.selectSampled(item, primaryColor, secondaryColor);
}

/** A window of build-tool tabs: choosing a tab picks its map tool; closing the window returns to Select. */
export function openToolWindow(ctx: UiContext, spec: ToolWindowSpec): WindowController {
  const byId = new Map(spec.tabs.map((tab) => [tab.id, tab]));
  const toggles: HTMLButtonElement[] = [];
  const select = (tab: ToolTab | undefined): void => {
    if (!tab) return;
    ctx.actions.setAlternate(false);
    ctx.chooseTool(tab.tool);
    for (const toggle of toggles) toggle.setAttribute('aria-pressed', 'false');
  };
  const { window: win, created } = ctx.windows.open({
    id: spec.id,
    title: spec.title,
    kind:
      spec === HABITAT_FEATURES_WINDOW || spec === ZOO_VIEWING_WINDOW || spec === SCENERY_WINDOW
        ? 'zoo'
        : 'tool',
    width: spec === SCENERY_WINDOW ? 392 : 300,
    tabs: spec.tabs.length > 1 ? spec.tabs : undefined,
    onTab: (id) => {
      const tab = byId.get(id);
      select(tab);
      if (tab && !tab.scenery) {
        const current = ctx.windows.get(spec.id);
        current?.setCollapsedSummary(`${spec.title} · ${tab.label}`);
        current?.setMobileQuickActions([]);
      }
    },
    onClose: () => {
      const ownedTools = new Set(spec.tabs.map((tab) => tab.tool));
      if (ownedTools.has(ctx.currentTool())) {
        ctx.actions.setAlternate(false);
        ctx.chooseTool('select');
      }
    },
  });
  if (created) {
    for (const tab of spec.tabs) {
      const pane = win.panes.get(tab.id) ?? win.pane();
      pane.append(element('p', 'build-guide', tab.help));
      if (tab.alternate) {
        const toggle = button(
          tab.alternate,
          () => {
            const on = toggle.getAttribute('aria-pressed') !== 'true';
            if (on && ctx.actions.sceneryEyedropper?.()) {
              ctx.actions.setSceneryEyedropper?.(false);
            }
            toggle.setAttribute('aria-pressed', String(on));
            ctx.actions.setAlternate(on);
          },
          'ui-button',
        );
        toggles.push(toggle);
        toggle.setAttribute('aria-pressed', 'false');
        pane.append(toggle);
      }
      if (tab.tool === 'flowerbed') pane.append(buildSceneryBrushSize(ctx, tab.tool).row);
      if (tab.scenery) pickersByWindow.set(win.root, buildSceneryPicker(ctx, pane, tab.scenery));
    }
    if (spec.tabs.length === 1) select(spec.tabs[0]);
  }
  return {
    update(snapshot) {
      if (ctx.actions.sceneryEyedropper?.()) {
        for (const toggle of toggles) {
          if (toggle.getAttribute('aria-pressed') === 'true') {
            toggle.setAttribute('aria-pressed', 'false');
          }
        }
      }
      pickersByWindow.get(win.root)?.update(snapshot);
    },
  };
}
