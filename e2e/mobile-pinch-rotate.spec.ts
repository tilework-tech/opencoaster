import { expect, test } from './support/test';
import type { Page } from './support/test';
import { createTestContext } from './support/test-contexts';

interface CdpSession {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
}

interface CameraState {
  x: number;
  y: number;
  zoom: number;
  rotation: 0 | 1 | 2 | 3;
}

interface TouchPoint {
  id: number;
  x: number;
  y: number;
}

const MOBILE_VIEWPORT = { width: 390, height: 844 } as const;
const COMPASS_LABELS = ['North is up', 'North is right', 'North is down', 'North is left'] as const;

async function dispatchTouches(
  cdp: CdpSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  points: TouchPoint[],
): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p) => ({
      id: p.id,
      x: Math.round(p.x),
      y: Math.round(p.y),
      radiusX: 1,
      radiusY: 1,
      force: 1,
    })),
  });
}

async function readCamera(page: Page): Promise<CameraState> {
  return page.evaluate(() => {
    const c = (window as unknown as { __camera: CameraState }).__camera;
    return { x: c.x, y: c.y, zoom: c.zoom, rotation: c.rotation };
  });
}

async function readMapCounts(page: Page): Promise<{ pathCount: number; sceneryCount: number }> {
  return page.evaluate(() => {
    const map = (window as unknown as { __map?: { pathCount?: number; sceneryCount?: number } })
      .__map;
    return {
      pathCount: map?.pathCount ?? 0,
      sceneryCount: map?.sceneryCount ?? 0,
    };
  });
}

async function toolbarTap(page: Page, label: string): Promise<void> {
  const button = page.locator('.game-toolbar').getByRole('button', { name: label, exact: true });
  await button.scrollIntoViewIfNeeded();
  await button.tap();
}

function worldUnderScreen(
  camera: CameraState,
  screenX: number,
  screenY: number,
  viewport: { width: number; height: number },
): [number, number] {
  return [
    camera.x + (screenX - viewport.width / 2) / camera.zoom,
    camera.y + (screenY - viewport.height / 2) / camera.zoom,
  ];
}

for (const rendererMode of ['WebGL2', 'Canvas2D'] as const) {
  test(`mobile (390×844) pinch-zoom, two-finger pan, twist-rotate & build-tool suppression in ${rendererMode}`, async ({
    browser,
  }) => {
    const context = await createTestContext(browser, {
      viewport: MOBILE_VIEWPORT,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    if (rendererMode === 'Canvas2D') {
      await page.addInitScript(() => {
        const originalGetContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
          if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
          return originalGetContext.call(this, type as '2d', ...(args as []));
        } as typeof HTMLCanvasElement.prototype.getContext;
      });
    }

    const cdp = await context.newCDPSession(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox' }).click();
    const hud = page.locator('.hud');
    await expect(hud).toContainText(rendererMode, { timeout: 25_000 });
    await expect(hud).toContainText(/rot [0-3]/, { timeout: 25_000 });

    // Close the opening Park sheet so the canvas is wide open; verify touch-action rules first.
    const touchStyles = await page.evaluate(() => {
      const canvas = document.querySelector('#game');
      const sheetBody = document.querySelector('.ui-window .ui-body');
      return {
        canvasTouchAction: canvas ? getComputedStyle(canvas).touchAction : null,
        sheetTouchAction: sheetBody ? getComputedStyle(sheetBody).touchAction : null,
      };
    });
    expect(touchStyles.canvasTouchAction).toBe('none');
    expect(touchStyles.sheetTouchAction).not.toBe('none');

    const closePark = page.locator('.ui-window button[aria-label^="Close"]');
    while (await closePark.count()) await closePark.first().tap();

    const bounds = await page.locator('#game').boundingBox();
    expect(bounds).not.toBeNull();
    const view = { width: bounds!.width, height: bounds!.height };

    // 1. Smooth continuous pinch-out + simultaneous two-finger pan with midpoint anchoring
    const initialCam = await readCamera(page);
    const startMid = { x: bounds!.x + 165, y: bounds!.y + 340 };
    const pinnedWorld = worldUnderScreen(
      initialCam,
      startMid.x - bounds!.x,
      startMid.y - bounds!.y,
      view,
    );

    await dispatchTouches(cdp, 'touchStart', [
      { id: 1, x: startMid.x - 45, y: startMid.y },
      { id: 2, x: startMid.x + 45, y: startMid.y },
    ]);
    // Smooth 1.38x pinch-out (continuous intermediate zoom, NOT snapped to 1 or 2)
    await dispatchTouches(cdp, 'touchMove', [
      { id: 1, x: startMid.x - 62, y: startMid.y },
      { id: 2, x: startMid.x + 62, y: startMid.y },
    ]);
    const midZoomCam = await readCamera(page);
    expect(midZoomCam.zoom).toBeGreaterThan(1.25);
    expect(midZoomCam.zoom).toBeLessThan(1.55);

    // Continue pinching out while simultaneously panning midpoint by (+25, -20)
    const pannedMid = { x: startMid.x + 25, y: startMid.y - 20 };
    await dispatchTouches(cdp, 'touchMove', [
      { id: 1, x: pannedMid.x - 80, y: pannedMid.y },
      { id: 2, x: pannedMid.x + 80, y: pannedMid.y },
    ]);
    // Staggered lift: lift finger 2 first, nudge finger 1, then lift finger 1
    await dispatchTouches(cdp, 'touchEnd', [{ id: 1, x: pannedMid.x - 80, y: pannedMid.y }]);
    await dispatchTouches(cdp, 'touchMove', [{ id: 1, x: pannedMid.x - 60, y: pannedMid.y + 15 }]);
    await dispatchTouches(cdp, 'touchEnd', []);

    const afterPinchOut = await readCamera(page);
    expect(afterPinchOut.zoom).toBeGreaterThan(midZoomCam.zoom);
    expect(afterPinchOut.zoom).toBeLessThan(2.0);
    const worldAfterPinchOut = worldUnderScreen(
      afterPinchOut,
      pannedMid.x - bounds!.x,
      pannedMid.y - bounds!.y,
      view,
    );
    expect(
      Math.hypot(worldAfterPinchOut[0] - pinnedWorld[0], worldAfterPinchOut[1] - pinnedWorld[1]),
    ).toBeLessThan(3);

    // Smooth pinch-in zooms back out cleanly
    const pinchInMid = { x: bounds!.x + 195, y: bounds!.y + 380 };
    await dispatchTouches(cdp, 'touchStart', [
      { id: 3, x: pinchInMid.x - 90, y: pinchInMid.y },
      { id: 4, x: pinchInMid.x + 90, y: pinchInMid.y },
    ]);
    await dispatchTouches(cdp, 'touchMove', [
      { id: 3, x: pinchInMid.x - 45, y: pinchInMid.y },
      { id: 4, x: pinchInMid.x + 45, y: pinchInMid.y },
    ]);
    await dispatchTouches(cdp, 'touchEnd', []);
    const afterPinchIn = await readCamera(page);
    expect(afterPinchIn.zoom).toBeLessThan(afterPinchOut.zoom * 0.65);

    // 2. Two-finger twist-to-rotate CW and CCW + HUD compass sync + hysteresis
    const rotStart = (await readCamera(page)).rotation;
    const twistCenter = { x: bounds!.x + 170, y: bounds!.y + 370 };
    const radius = 65;

    // 42° CW twist -> rotates +1 and updates compass synchronously
    await dispatchTouches(cdp, 'touchStart', [
      { id: 10, x: twistCenter.x - radius, y: twistCenter.y },
      { id: 11, x: twistCenter.x + radius, y: twistCenter.y },
    ]);
    for (const deg of [15, 30, 42]) {
      const rad = (deg * Math.PI) / 180;
      await dispatchTouches(cdp, 'touchMove', [
        {
          id: 10,
          x: twistCenter.x - Math.cos(rad) * radius,
          y: twistCenter.y - Math.sin(rad) * radius,
        },
        {
          id: 11,
          x: twistCenter.x + Math.cos(rad) * radius,
          y: twistCenter.y + Math.sin(rad) * radius,
        },
      ]);
    }
    const expectedCw = ((rotStart + 1) % 4) as 0 | 1 | 2 | 3;
    expect((await readCamera(page)).rotation).toBe(expectedCw);
    await expect(page.locator('.camera-compass')).toHaveAttribute(
      'aria-label',
      COMPASS_LABELS[expectedCw],
    );
    await expect(hud).toContainText(`rot ${expectedCw}`);

    // Small wobble back 20° stays steady (hysteresis!)
    const wobbleRad = (22 * Math.PI) / 180;
    await dispatchTouches(cdp, 'touchMove', [
      {
        id: 10,
        x: twistCenter.x - Math.cos(wobbleRad) * radius,
        y: twistCenter.y - Math.sin(wobbleRad) * radius,
      },
      {
        id: 11,
        x: twistCenter.x + Math.cos(wobbleRad) * radius,
        y: twistCenter.y + Math.sin(wobbleRad) * radius,
      },
    ]);
    expect((await readCamera(page)).rotation).toBe(expectedCw);
    await dispatchTouches(cdp, 'touchEnd', []);

    // Fresh 42° CCW twist -> rotates back to rotStart and syncs compass
    await dispatchTouches(cdp, 'touchStart', [
      { id: 12, x: twistCenter.x - radius, y: twistCenter.y },
      { id: 13, x: twistCenter.x + radius, y: twistCenter.y },
    ]);
    for (const deg of [-15, -30, -42]) {
      const rad = (deg * Math.PI) / 180;
      await dispatchTouches(cdp, 'touchMove', [
        {
          id: 12,
          x: twistCenter.x - Math.cos(rad) * radius,
          y: twistCenter.y - Math.sin(rad) * radius,
        },
        {
          id: 13,
          x: twistCenter.x + Math.cos(rad) * radius,
          y: twistCenter.y + Math.sin(rad) * radius,
        },
      ]);
    }
    await dispatchTouches(cdp, 'touchEnd', []);
    expect((await readCamera(page)).rotation).toBe(rotStart);
    await expect(page.locator('.camera-compass')).toHaveAttribute(
      'aria-label',
      COMPASS_LABELS[rotStart],
    );
    await expect(hud).toContainText(`rot ${rotStart}`);

    // 3. Zero stray placement when pinching/rotating with Footpaths tool selected
    await toolbarTap(page, 'Footpaths');
    const pathsWindow = page.locator('[data-panel="paths"]');
    await expect(pathsWindow).toBeVisible();
    if (!(await pathsWindow.evaluate((el) => el.classList.contains('collapsed'))))
      await pathsWindow.getByRole('button', { name: 'Collapse Footpaths' }).tap();

    const beforePathCounts = await readMapCounts(page);
    const buildCenter = { x: bounds!.x + 195, y: bounds!.y + 320 };
    // Finger 1 lands and nudges 10px (starting path drag preview) before finger 2 lands!
    await dispatchTouches(cdp, 'touchStart', [{ id: 20, x: buildCenter.x - 45, y: buildCenter.y }]);
    await dispatchTouches(cdp, 'touchMove', [{ id: 20, x: buildCenter.x - 35, y: buildCenter.y }]);
    await dispatchTouches(cdp, 'touchStart', [
      { id: 20, x: buildCenter.x - 35, y: buildCenter.y },
      { id: 21, x: buildCenter.x + 55, y: buildCenter.y },
    ]);
    // Pinch + 42° CW twist
    const twistRad = (42 * Math.PI) / 180;
    await dispatchTouches(cdp, 'touchMove', [
      {
        id: 20,
        x: buildCenter.x - Math.cos(twistRad) * 65,
        y: buildCenter.y - Math.sin(twistRad) * 65,
      },
      {
        id: 21,
        x: buildCenter.x + Math.cos(twistRad) * 65,
        y: buildCenter.y + Math.sin(twistRad) * 65,
      },
    ]);
    // Staggered release: lift finger 2 first, move finger 1 slightly, then lift finger 1
    await dispatchTouches(cdp, 'touchEnd', [
      {
        id: 20,
        x: buildCenter.x - Math.cos(twistRad) * 65,
        y: buildCenter.y - Math.sin(twistRad) * 65,
      },
    ]);
    await dispatchTouches(cdp, 'touchMove', [
      { id: 20, x: buildCenter.x - 40, y: buildCenter.y - 20 },
    ]);
    await dispatchTouches(cdp, 'touchEnd', []);
    await page.waitForTimeout(300);

    const afterPathCounts = await readMapCounts(page);
    expect(afterPathCounts.pathCount).toBe(beforePathCounts.pathCount);

    // 4. Zero stray placement when pinching/rotating with Scenery tool selected
    await toolbarTap(page, 'Scenery');
    const sceneryWindow = page.locator('[data-panel="scenery"]');
    await expect(sceneryWindow).toBeVisible();
    if (!(await sceneryWindow.evaluate((el) => el.classList.contains('collapsed'))))
      await sceneryWindow.getByRole('button', { name: 'Collapse Scenery' }).tap();

    const beforeSceneryCounts = await readMapCounts(page);
    await dispatchTouches(cdp, 'touchStart', [{ id: 30, x: buildCenter.x - 50, y: buildCenter.y }]);
    await dispatchTouches(cdp, 'touchStart', [
      { id: 30, x: buildCenter.x - 50, y: buildCenter.y },
      { id: 31, x: buildCenter.x + 50, y: buildCenter.y },
    ]);
    await dispatchTouches(cdp, 'touchMove', [
      { id: 30, x: buildCenter.x - 75, y: buildCenter.y - 25 },
      { id: 31, x: buildCenter.x + 75, y: buildCenter.y + 25 },
    ]);
    await dispatchTouches(cdp, 'touchEnd', [
      { id: 30, x: buildCenter.x - 75, y: buildCenter.y - 25 },
    ]);
    await dispatchTouches(cdp, 'touchEnd', []);
    await page.waitForTimeout(300);

    const afterSceneryCounts = await readMapCounts(page);
    expect(afterSceneryCounts.sceneryCount).toBe(beforeSceneryCounts.sceneryCount);

    // Confirm browser viewport was never pinch-zoomed or scrolled
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    await context.close();
  });
}
