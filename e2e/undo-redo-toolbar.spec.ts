import { SceneryItem } from '../src/sim/map/scenery';
import { BarrierId } from '../src/sim/zoo/barriers';
import { expect, startStarterPark, toolbarAction } from './support/park';
import { test } from './support/test';
import type { Page } from './support/test';

test.use({ serviceWorkers: 'block' });

interface LiveWorldCheck {
  cash: number;
  cliffHeight: number;
  hasPath: boolean;
  hasScenery: boolean;
  hasBarrier: boolean;
}

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function readWorldCheck(page: Page): Promise<LiveWorldCheck> {
  return page.evaluate(() => {
    const sim = (
      window as unknown as {
        __sim?: {
          map: {
            width: number;
            heights: Uint8Array;
            pathElements: Int32Array;
            pathCount: number;
            sceneryElements: Int32Array;
            sceneryCount: number;
          } | null;
          latest: { park: { cash: number } } | null;
        };
      }
    ).__sim;
    if (!sim?.map || !sim.latest) {
      return { cash: -1, cliffHeight: -1, hasPath: false, hasScenery: false, hasBarrier: false };
    }
    const { map, latest } = sim;
    const cliffHeight = map.heights[42 * map.width + 32] ?? -1;
    let hasPath = false;
    for (let i = 0; i < map.pathCount; i++) {
      if (map.pathElements[i * 6] === 33 && map.pathElements[i * 6 + 1] === 42) {
        hasPath = true;
        break;
      }
    }
    let hasScenery = false;
    let hasBarrier = false;
    for (let i = 0; i < map.sceneryCount; i++) {
      const x = map.sceneryElements[i * 5];
      const y = map.sceneryElements[i * 5 + 1];
      const item = map.sceneryElements[i * 5 + 4] ?? 0;
      if (x === 34 && y === 42 && item >= 0) hasScenery = true;
      if (x === 35 && y === 42 && item < 0) hasBarrier = true;
    }
    return {
      cash: latest.park.cash,
      cliffHeight,
      hasPath,
      hasScenery,
      hasBarrier,
    };
  });
}

async function sendSimCommand(page: Page, command: unknown): Promise<void> {
  await page.evaluate((cmd) => {
    const sim = (window as unknown as { __sim?: { command(c: unknown): void } }).__sim;
    if (!sim) throw new Error('Simulation client is not available');
    sim.command(cmd);
  }, command);
}

test.describe('HUD Toolbar Undo & Redo buttons', () => {
  test('reactive Desktop (1280x800 & 960x720) Undo/Redo buttons, dynamic tooltips, 4-window clearance, and Scenario Editor wiring', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    await startStarterPark(page);
    // Pause so exact cash assertions remain deterministic.
    await page.keyboard.press(' ');
    await expect(page.locator('.tool-status')).toContainText('Simulation paused.');

    const toolbar = page.getByRole('navigation', { name: 'Park controls' });
    const undoBtn = toolbar.locator('button[data-action="undo"][data-tool="undo"]');
    const redoBtn = toolbar.locator('button[data-action="redo"][data-tool="redo"]');
    const toast = page.locator('.undo-toast');

    // 1. Desktop 1280x800 single-row layout harmony & initial disabled state
    await expect(undoBtn).toBeVisible();
    await expect(redoBtn).toBeVisible();
    await expect(undoBtn.locator('svg')).toBeVisible();
    await expect(redoBtn.locator('svg')).toBeVisible();
    await expect(undoBtn).toBeDisabled();
    await expect(redoBtn).toBeDisabled();
    await expect(undoBtn).toHaveAttribute('title', /Nothing to undo/i);
    await expect(redoBtn).toHaveAttribute('title', /Nothing to redo/i);

    const desktopLayout = await page.evaluate(() => {
      const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
      const undo = document.querySelector('button[data-action="undo"]')!.getBoundingClientRect();
      const redo = document.querySelector('button[data-action="redo"]')!.getBoundingClientRect();
      const rides = document
        .querySelector('button[data-action="ride-list"]')!
        .getBoundingClientRect();
      const zoo = document.querySelector('button[data-action="zoo"]')!.getBoundingClientRect();
      const saveLoad = document
        .querySelector('button[data-action="save-load"]')!
        .getBoundingClientRect();
      return {
        toolbarHeight: tb.height,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        undoRight: undo.right,
        redoRight: redo.right,
        saveLoadRight: saveLoad.right,
        viewportWidth: window.innerWidth,
        ridesY: rides.y,
        zooY: zoo.y,
        zooGap: zoo.x - rides.right,
      };
    });
    expect(desktopLayout.toolbarHeight).toBeLessThanOrEqual(48);
    expect(desktopLayout.overflow).toBe(false);
    expect(desktopLayout.saveLoadRight).toBeLessThanOrEqual(desktopLayout.viewportWidth + 1);
    expect(desktopLayout.zooY).toBe(desktopLayout.ridesY);
    expect(desktopLayout.zooGap).toBeGreaterThanOrEqual(0);
    expect(desktopLayout.zooGap).toBeLessThan(6);

    const base = await readWorldCheck(page);
    expect(base.cash).toBeGreaterThan(0);

    // 2. Perform 4 distinct undoable edits: terrain raise, footpath, scenery, Zoo barrier
    await sendSimCommand(page, {
      type: 'raiseLand',
      x: 32,
      y: 42,
      width: 1,
      height: 1,
      sheer: true,
    });
    await expect
      .poll(async () => (await readWorldCheck(page)).cliffHeight)
      .toBe(base.cliffHeight + 1);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBeLessThan(base.cash);
    const afterCliffCash = (await readWorldCheck(page)).cash;

    await expect(undoBtn).toBeEnabled();
    await expect(redoBtn).toBeDisabled();
    await expect(undoBtn).toHaveAttribute('aria-label', 'Undo: Raise land (Ctrl+Z)');
    await undoBtn.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Undo: Raise land (Ctrl+Z)');

    await sendSimCommand(page, { type: 'placePath', x: 33, y: 42 });
    await expect.poll(async () => (await readWorldCheck(page)).hasPath).toBe(true);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBeLessThan(afterCliffCash);
    const afterPathCash = (await readWorldCheck(page)).cash;
    await expect(undoBtn).toHaveAttribute('aria-label', 'Undo: Place footpath (Ctrl+Z)');

    await sendSimCommand(page, { type: 'placeScenery', x: 34, y: 42, item: SceneryItem.OakTree });
    await expect.poll(async () => (await readWorldCheck(page)).hasScenery).toBe(true);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBeLessThan(afterPathCash);
    const afterSceneryCash = (await readWorldCheck(page)).cash;
    await expect(undoBtn).toHaveAttribute('aria-label', 'Undo: Place scenery (Ctrl+Z)');

    await sendSimCommand(page, {
      type: 'zoo',
      action: { type: 'placeBarrier', x: 35, y: 42, edge: 0, barrierId: BarrierId.Wood },
    });
    await expect.poll(async () => (await readWorldCheck(page)).hasBarrier).toBe(true);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBeLessThan(afterSceneryCash);
    const afterBarrierCash = (await readWorldCheck(page)).cash;
    await expect(undoBtn).toHaveAttribute('aria-label', 'Undo: Barrier (Ctrl+Z)');

    // 3. Click Undo toolbar button step-by-step and verify revert + Redo enabling
    await undoBtn.click();
    await expect(toast).toBeVisible();
    await expect(toast).toContainText('Undid Barrier');
    await expect.poll(async () => (await readWorldCheck(page)).hasBarrier).toBe(false);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(afterSceneryCash);
    await expect(redoBtn).toBeEnabled();
    await expect(redoBtn).toHaveAttribute('aria-label', 'Redo: Barrier (Ctrl+Shift+Z)');
    await expect(undoBtn).toHaveAttribute('aria-label', 'Undo: Place scenery (Ctrl+Z)');

    await undoBtn.click();
    await expect(toast).toContainText('Undid Place scenery');
    await expect.poll(async () => (await readWorldCheck(page)).hasScenery).toBe(false);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(afterPathCash);
    await expect(redoBtn).toHaveAttribute('aria-label', 'Redo: Place scenery (Ctrl+Shift+Z)');

    await undoBtn.click();
    await expect(toast).toContainText('Undid Place footpath');
    await expect.poll(async () => (await readWorldCheck(page)).hasPath).toBe(false);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(afterCliffCash);
    await expect(redoBtn).toHaveAttribute('aria-label', 'Redo: Place footpath (Ctrl+Shift+Z)');

    await undoBtn.click();
    await expect(toast).toContainText('Undid Raise land');
    await expect.poll(async () => (await readWorldCheck(page)).cliffHeight).toBe(base.cliffHeight);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(base.cash);
    await expect(undoBtn).toBeDisabled();
    await expect(undoBtn).toHaveAttribute('title', /Nothing to undo/i);
    await expect(redoBtn).toBeEnabled();
    await expect(redoBtn).toHaveAttribute('aria-label', 'Redo: Raise land (Ctrl+Shift+Z)');

    // 4. Click Redo toolbar button step-by-step and verify full restoration
    await redoBtn.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Redo: Raise land (Ctrl+Shift+Z)');
    await redoBtn.click();
    await expect(toast).toContainText('Redid Raise land');
    await expect
      .poll(async () => (await readWorldCheck(page)).cliffHeight)
      .toBe(base.cliffHeight + 1);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(afterCliffCash);
    await expect(undoBtn).toBeEnabled();

    await redoBtn.click();
    await expect(toast).toContainText('Redid Place footpath');
    await expect.poll(async () => (await readWorldCheck(page)).hasPath).toBe(true);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(afterPathCash);

    await redoBtn.click();
    await expect(toast).toContainText('Redid Place scenery');
    await expect.poll(async () => (await readWorldCheck(page)).hasScenery).toBe(true);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(afterSceneryCash);

    await redoBtn.click();
    await expect(toast).toContainText('Redid Barrier');
    await expect.poll(async () => (await readWorldCheck(page)).hasBarrier).toBe(true);
    await expect.poll(async () => (await readWorldCheck(page)).cash).toBe(afterBarrierCash);
    await expect(redoBtn).toBeDisabled();
    await expect(redoBtn).toHaveAttribute('title', /Nothing to redo/i);

    // 5. Compact 960x720: 4 simultaneous floating windows clear the two-row toolbar cleanly
    await page.setViewportSize({ width: 960, height: 720 });
    await toolbarAction(page, 'Staff');
    await toolbarAction(page, 'Rides');
    await toolbarAction(page, 'Zoo tools');
    await expect(page.locator('.ui-window')).toHaveCount(4);

    const compactCheck = await page.evaluate(() => {
      const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
      const undo = document.querySelector('button[data-action="undo"]')!.getBoundingClientRect();
      const redo = document.querySelector('button[data-action="redo"]')!.getBoundingClientRect();
      const rides = document
        .querySelector('button[data-action="ride-list"]')!
        .getBoundingClientRect();
      const zoo = document.querySelector('button[data-action="zoo"]')!.getBoundingClientRect();
      return {
        toolbarHeight: tb.height,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        undoInside: undo.right <= window.innerWidth && undo.bottom <= tb.bottom + 1,
        redoInside: redo.right <= window.innerWidth && redo.bottom <= tb.bottom + 1,
        ridesY: rides.y,
        zooY: zoo.y,
        zooGap: zoo.x - rides.right,
        windows: [...document.querySelectorAll<HTMLElement>('.ui-window')].map((w) => ({
          panel: w.dataset.panel,
          headerTop: w.querySelector('.ui-titlebar')!.getBoundingClientRect().top,
          toolbarBottom: tb.bottom,
        })),
      };
    });
    expect(compactCheck.toolbarHeight).toBeGreaterThanOrEqual(80);
    expect(compactCheck.toolbarHeight).toBeLessThanOrEqual(88);
    expect(compactCheck.overflow).toBe(false);
    expect(compactCheck.undoInside).toBe(true);
    expect(compactCheck.redoInside).toBe(true);
    expect(compactCheck.zooY).toBe(compactCheck.ridesY);
    expect(compactCheck.zooGap).toBeGreaterThanOrEqual(0);
    expect(compactCheck.zooGap).toBeLessThan(6);
    for (const win of compactCheck.windows) {
      expect(win.headerTop, `${win.panel} clears two-row toolbar`).toBeGreaterThanOrEqual(
        win.toolbarBottom - 1,
      );
    }

    // 6. Scenario Editor mode: verify Undo & Redo buttons are cleanly wired in .iso-editor-bar
    await page.setViewportSize({ width: 1280, height: 800 });
    await toolbarAction(page, 'Save / Load');
    await page.getByRole('button', { name: 'Back to title' }).click();
    await expect(page.locator('.title-panel')).toBeVisible();
    await page.getByRole('button', { name: 'Scenario Editor' }).click();
    await expect(page.locator('.iso-editor-bar')).toBeVisible();
    await page.waitForFunction(
      () => {
        const sim = (
          window as unknown as {
            __sim?: {
              map: { width: number } | null;
              latest: { scenario?: { editorMode?: boolean } } | null;
            };
          }
        ).__sim;
        return Boolean(sim?.map && sim.map.width === 64 && sim.latest?.scenario?.editorMode);
      },
      undefined,
      { timeout: 15_000 },
    );

    const editorUndo = page.locator('.iso-editor-bar button[data-action="undo"]');
    const editorRedo = page.locator('.iso-editor-bar button[data-action="redo"]');
    await expect(editorUndo).toBeVisible();
    await expect(editorRedo).toBeVisible();
    await expect(editorUndo).toBeDisabled();
    await expect(editorRedo).toBeDisabled();

    // Perform a Step 1 terrain edit via sim command and verify Undo -> Redo roundtrip in editor
    const editorBaseH = await page.evaluate(() => {
      const sim = (
        window as unknown as { __sim?: { map: { width: number; heights: Uint8Array } | null } }
      ).__sim;
      return sim?.map?.heights[30 * sim.map.width + 30] ?? -1;
    });
    await sendSimCommand(page, {
      type: 'raiseLand',
      x: 30,
      y: 30,
      width: 1,
      height: 1,
      sheer: true,
    });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const sim = (
            window as unknown as { __sim?: { map: { width: number; heights: Uint8Array } | null } }
          ).__sim;
          return sim?.map?.heights[30 * sim.map.width + 30] ?? -1;
        }),
      )
      .toBe(editorBaseH + 1);
    await expect(editorUndo).toBeEnabled();
    await editorUndo.click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const sim = (
            window as unknown as { __sim?: { map: { width: number; heights: Uint8Array } | null } }
          ).__sim;
          return sim?.map?.heights[30 * sim.map.width + 30] ?? -1;
        }),
      )
      .toBe(editorBaseH);
    await expect(editorRedo).toBeEnabled();
    await editorRedo.click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const sim = (
            window as unknown as { __sim?: { map: { width: number; heights: Uint8Array } | null } }
          ).__sim;
          return sim?.map?.heights[30 * sim.map.width + 30] ?? -1;
        }),
      )
      .toBe(editorBaseH + 1);
    await expect(editorRedo).toBeDisabled();

    expect(errors).toEqual([]);
  });

  test('Mobile (390x844) exposes immediately visible tappable Undo/Redo buttons with zero overflow or bottom-sheet collision', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    const errors = trackErrors(page);

    try {
      await startStarterPark(page);
      const toolbar = page.getByRole('navigation', { name: 'Park controls' });
      const undoBtn = toolbar.locator('button[data-action="undo"][data-tool="undo"]');
      const redoBtn = toolbar.locator('button[data-action="redo"][data-tool="redo"]');

      // Visible on-screen at scrollLeft = 0 with >=44px touch targets and zero overflow
      await expect(undoBtn).toBeVisible();
      await expect(redoBtn).toBeVisible();
      await expect(undoBtn).toBeDisabled();
      await expect(redoBtn).toBeDisabled();

      const mobileBounds = await page.evaluate(() => {
        const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
        const undo = document.querySelector('button[data-action="undo"]')!.getBoundingClientRect();
        const redo = document.querySelector('button[data-action="redo"]')!.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          toolbarH: tb.height,
          undo: { x: undo.x, right: undo.right, width: undo.width, height: undo.height },
          redo: { x: redo.x, right: redo.right, width: redo.width, height: redo.height },
        };
      });
      expect(mobileBounds.overflow).toBe(false);
      expect(mobileBounds.toolbarH).toBeLessThanOrEqual(52);
      expect(mobileBounds.undo.width).toBeGreaterThanOrEqual(44);
      expect(mobileBounds.undo.height).toBeGreaterThanOrEqual(44);
      expect(mobileBounds.redo.width).toBeGreaterThanOrEqual(44);
      expect(mobileBounds.redo.height).toBeGreaterThanOrEqual(44);
      expect(mobileBounds.undo.x).toBeGreaterThanOrEqual(0);
      expect(mobileBounds.redo.right).toBeLessThanOrEqual(390);

      // Place footpath & scenery, tap Undo, verify revert & Redo enabled, tap Redo, verify restore
      await sendSimCommand(page, { type: 'placePath', x: 33, y: 42 });
      await expect.poll(async () => (await readWorldCheck(page)).hasPath).toBe(true);
      await expect(undoBtn).toBeEnabled();

      await undoBtn.tap();
      await expect(page.locator('.undo-toast')).toBeVisible();
      await expect(page.locator('.undo-toast')).toContainText('Undid Place footpath');
      await expect.poll(async () => (await readWorldCheck(page)).hasPath).toBe(false);
      await expect(redoBtn).toBeEnabled();
      await expect(undoBtn).toBeDisabled();

      await redoBtn.tap();
      await expect(page.locator('.undo-toast')).toContainText('Redid Place footpath');
      await expect.poll(async () => (await readWorldCheck(page)).hasPath).toBe(true);
      await expect(undoBtn).toBeEnabled();
      await expect(redoBtn).toBeDisabled();

      // Open a bottom sheet and verify zero overlap with toolbar or horizontal overflow
      await toolbarAction(page, 'New ride');
      const sheet = page.locator('[data-panel="ride-select"]');
      await expect(sheet).toBeVisible();
      const sheetCheck = await page.evaluate(() => {
        const tb = document.querySelector('.game-toolbar')!.getBoundingClientRect();
        const s = document.querySelector('[data-panel="ride-select"]')!.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          clearsToolbar: s.top >= tb.bottom,
        };
      });
      expect(sheetCheck.overflow).toBe(false);
      expect(sheetCheck.clearsToolbar).toBe(true);

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
