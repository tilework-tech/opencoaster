import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScenerySpotPreview } from './scenery-preview';
import type { SceneryHover } from './scenery-preview';
import { SceneryItem, SceneryResult } from '../../sim/map/scenery';
import type { SimClient } from '../../worker/sim-client';

interface FakeElement {
  hidden: boolean;
  textContent: string;
  dataset: Record<string, string>;
  style: Record<string, string>;
  className: string;
  setAttribute(name: string, value: string): void;
  remove(): void;
}

function fakeElement(): FakeElement {
  return {
    hidden: false,
    textContent: '',
    dataset: {},
    style: {},
    className: '',
    setAttribute: () => {},
    remove: () => {},
  };
}

function hover(overrides: Partial<SceneryHover> = {}): SceneryHover {
  return {
    x: 4,
    y: 5,
    level: 2,
    slopeMask: 0,
    item: SceneryItem.OakTree,
    rotation: 0,
    viewRotation: 0,
    clientX: 100,
    clientY: 80,
    ...overrides,
  };
}

function fakeSim(result: SceneryResult): SimClient {
  return { previewScenery: vi.fn(async () => result) } as unknown as SimClient;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('scenery spot preview', () => {
  let label: FakeElement;
  let parent: { append: (el: FakeElement) => void };

  beforeEach(() => {
    vi.stubGlobal('document', { createElement: () => (label = fakeElement()) });
    parent = { append: () => {} };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws the piece translucent and priced at the cursor once the sim accepts the spot', async () => {
    const preview = new ScenerySpotPreview(parent as never, fakeSim(SceneryResult.Ok));
    expect(preview.update(hover(), 0)).toBeNull();
    await flush();
    expect(preview.update(hover(), 0)).toEqual({
      x: 4,
      y: 5,
      level: 2,
      width: 64,
      height: 84,
      sprite: 'trees/tree-oak',
      kind: 'scenery',
      tone: 'ok',
    });
    expect(label.hidden).toBe(false);
    expect(label.textContent).toContain('$1.50');
    expect(label.style.left).toBe('114px');
    expect(label.style.top).toBe('94px');
  });

  it.each([
    [3, 0, 'East paddock'],
    [4, 0, 'East paddock'],
    [5, 2, 'West paddock'],
    [2, 0, 'outside'],
  ] as const)(
    'names just the sheltered exhibit or explains no coverage at x=%i',
    async (x, rotation, expected) => {
      const sim = fakeSim(SceneryResult.Ok);
      const exhibitOf = new Uint16Array(64);
      exhibitOf[5 * 8 + 4] = 2;
      exhibitOf[5 * 8 + 5] = 1;
      const exhibits = [
        { id: 1, name: 'West paddock' },
        { id: 2, name: 'East paddock' },
      ];
      Object.assign(sim, { map: { width: 8 }, latest: { zoo: { exhibitOf, exhibits } } });
      const preview = new ScenerySpotPreview(parent as never, sim);
      const spot = hover({ x, rotation, item: SceneryItem.ShadeCanopy });
      preview.update(spot, 0);
      await flush();
      preview.update(spot, 0);
      expect(label.textContent.toLowerCase()).toContain(expected.toLowerCase());
      for (const { name } of exhibits)
        if (name !== expected) expect(label.textContent).not.toContain(name);
    },
  );

  it('uses the camera-facing palm view in the placement preview', async () => {
    const preview = new ScenerySpotPreview(parent as never, fakeSim(SceneryResult.Ok));
    const treeHover = hover({ item: SceneryItem.PalmTree, viewRotation: 3 });
    preview.update(treeHover, 0);
    await flush();

    expect(preview.update(treeHover, 0)?.sprite).toBe('trees/tree-palm/view-3');
  });

  it('tints the piece red and states the reason when the sim refuses the spot', async () => {
    const preview = new ScenerySpotPreview(parent as never, fakeSim(SceneryResult.NotOwned));
    preview.update(hover(), 0);
    await flush();
    const ghost = preview.update(hover(), 0);
    expect(ghost?.tone).toBe('refused');
    expect(label.dataset.tone).toBe('refused');
    expect(label.textContent).toBe('Buy this land first.');
  });

  it('hides the preview when no tile is hovered', async () => {
    const preview = new ScenerySpotPreview(parent as never, fakeSim(SceneryResult.Ok));
    preview.update(hover(), 0);
    await flush();
    expect(preview.update(null, 0)).toBeNull();
    expect(label.hidden).toBe(true);
  });
});
