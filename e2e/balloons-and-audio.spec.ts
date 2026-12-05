import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './support/test';
import { forceCanvas2D, openPage, startScenario } from './support/park';

const PROOF_DIR = process.env.BALLOON_PROOF_DIR;

for (const backend of ['webgl2', 'canvas2d'] as const) {
  test(`${backend}: colorful floating balloons hover, pop with colored burst, and consume clicks`, async ({
    browser,
  }) => {
    const page = await openPage(browser, false);
    if (backend === 'canvas2d') await forceCanvas2D(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await startScenario(page, 'Meadowbrook');
    await expect(page.locator('.hud')).toContainText(
      backend === 'canvas2d' ? 'Canvas2D' : 'WebGL2',
    );

    // Wait for sprite atlas to load all 8 balloon sheets
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const { spritePages } = await import('/src/render/sprite-pages.ts');
            return Boolean(
              spritePages.resolve('people/carried/balloon-0') &&
              spritePages.resolve('people/carried/balloon-7'),
            );
          }),
        { timeout: 30_000 },
      )
      .toBe(true);

    // Pause simulation and wait until worker ticks settle so snapshot buffers are not recycled
    await page.evaluate(async () => {
      const win = window as unknown as {
        __sim: { setPaused(p: boolean): void };
        __snapshot?: { tick: number };
      };
      win.__sim.setPaused(true);
      let lastTick = win.__snapshot?.tick ?? -1;
      for (let attempt = 0; attempt < 20; attempt++) {
        await new Promise((r) => setTimeout(r, 60));
        const nowTick = win.__snapshot?.tick ?? -1;
        if (nowTick === lastTick && nowTick >= 0) break;
        lastTick = nowTick;
      }
    });

    // Center camera over Meadowbrook's Merry-Go-Round at 2.4x zoom and spawn all 8 balloon colors
    const targets = await page.locator('#game').evaluate(async (canvas) => {
      const [
        { BALLOON_BULB_OFFSET_Y, forEachReleasedBalloon },
        { project },
        { BALLOON_RELEASE_STRIDE },
        { TILE_UNITS, Z_STEP },
      ] = await Promise.all([
        import('/src/render/people-art.ts'),
        import('/src/render/projection.ts'),
        import('/src/sim/guests/balloon-releases.ts'),
        import('/src/sim/core/constants.ts'),
      ]);
      const win = window as unknown as {
        __camera: { x: number; y: number; zoom: number; rotation: 0 | 1 | 2 | 3 };
        __map: { width: number; height: number; heights: Uint8Array };
        __snapshot: {
          tick: number;
          rideInfo: Int32Array;
          rides: { count: number };
          releasedBalloons: { count: number; data: Int32Array };
        };
      };
      const map = win.__map;
      const snap = win.__snapshot;
      const rx = snap.rides.count > 0 ? snap.rideInfo[16]! : Math.floor(map.width / 2);
      const ry = snap.rides.count > 0 ? snap.rideInfo[17]! : Math.floor(map.height / 2);
      const groundZ = map.heights[ry * map.width + rx]! * Z_STEP;
      const centerX = (rx + 0.5) * TILE_UNITS;
      const centerY = (ry + 0.5) * TILE_UNITS;

      const out = new Float64Array(2);
      project(
        centerX,
        centerY,
        groundZ + Z_STEP * 3.5,
        map.width,
        map.height,
        win.__camera.rotation,
        out,
      );
      win.__camera.x = out[0]!;
      win.__camera.y = out[1]!;
      win.__camera.zoom = 2.4;

      // Well-spaced bouquet of all 8 balloon colors (0..7) rising over the carousel & plaza
      const offsets: readonly (readonly [number, number, number])[] = [
        [-380, -180, 62], // 0: red
        [-190, 200, 74], // 1: yellow
        [20, -240, 82], // 2: green
        [240, -190, 68], // 3: blue
        [360, 120, 78], // 4: purple
        [-20, 10, 86], // 5: pink (center over ride)
        [-310, 140, 58], // 6: orange
        [190, 210, 92], // 7: foam
      ];
      const data = snap.releasedBalloons.data;
      snap.releasedBalloons.count = offsets.length;
      for (let i = 0; i < offsets.length; i++) {
        const [dx, dy, age] = offsets[i]!;
        const o = i * BALLOON_RELEASE_STRIDE;
        data[o] = centerX + dx;
        data[o + 1] = centerY + dy;
        data[o + 2] = groundZ;
        data[o + 3] = snap.tick - age;
        data[o + 4] = 9001 + i;
        data[o + 5] = i;
      }

      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const rect = canvas.getBoundingClientRect();
      const hits: { id: number; color: number; clientX: number; clientY: number }[] = [];
      forEachReleasedBalloon(snap.releasedBalloons, snap.tick, false, (x, y, z, id, color) => {
        project(x, y, z, map.width, map.height, win.__camera.rotation, out);
        const sx = rect.left + rect.width / 2 + (out[0]! - win.__camera.x) * win.__camera.zoom;
        const sy =
          rect.top +
          rect.height / 2 +
          (out[1]! - win.__camera.y) * win.__camera.zoom -
          BALLOON_BULB_OFFSET_Y * win.__camera.zoom;
        hits.push({ id, color, clientX: sx, clientY: sy });
      });
      return hits;
    });

    expect(targets).toHaveLength(8);
    expect(new Set(targets.map((t) => t.color)).size).toBe(8);

    if (PROOF_DIR) {
      mkdirSync(PROOF_DIR, { recursive: true });
      await page.screenshot({ path: join(PROOF_DIR, `${backend}-floating-balloons.png`) });
    }

    // Hover the center pink balloon (color 5) directly over the ride -> pointer cursor
    const first = targets[5]!;
    await page.mouse.move(first.clientX, first.clientY);
    await expect
      .poll(() => page.locator('#game').evaluate((el) => (el as HTMLCanvasElement).style.cursor))
      .toBe('pointer');

    const windowsBefore = await page.locator('.floating-window').count();

    // Click the pink balloon -> instant pop, colored burst renders, click does NOT open the ride underneath
    await page.mouse.click(first.clientX, first.clientY);

    if (PROOF_DIR) {
      if (backend === 'canvas2d') {
        // Grab the live 2D canvas right after the next painted frame so slow software screenshot
        // encoding cannot outlast the 640ms pop burst animation.
        const dataUrl = await page.locator('#game').evaluate(async (canvas) => {
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
          return (canvas as HTMLCanvasElement).toDataURL('image/png');
        });
        const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        writeFileSync(
          join(PROOF_DIR, `${backend}-mid-pop-burst.png`),
          Buffer.from(base64, 'base64'),
        );
      } else {
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
        await page.screenshot({
          path: join(PROOF_DIR, `${backend}-mid-pop-burst.png`),
          animations: 'allow',
        });
      }
    }

    const firstPop = await page.evaluate(
      () =>
        (
          window as unknown as {
            __balloonPops?: { count: number; lastId: number; lastColor: number };
          }
        ).__balloonPops,
    );
    expect(firstPop).toMatchObject({ count: 1, lastId: first.id, lastColor: first.color });
    expect(await page.locator('.floating-window').count()).toBe(windowsBefore);

    // Cursor returns to default once that balloon is popped
    await page.mouse.move(first.clientX, first.clientY);
    await expect
      .poll(() => page.locator('#game').evaluate((el) => (el as HTMLCanvasElement).style.cursor))
      .toBe('');

    // Pop a second balloon of a different color (color 0 = red)
    const second = targets[0]!;
    await page.mouse.click(second.clientX, second.clientY);
    const secondPop = await page.evaluate(
      () =>
        (
          window as unknown as {
            __balloonPops?: { count: number; lastId: number; lastColor: number };
          }
        ).__balloonPops,
    );
    expect(secondPop).toMatchObject({ count: 2, lastId: second.id, lastColor: second.color });
    expect(await page.locator('.floating-window').count()).toBe(windowsBefore);
    expect(errors).toEqual([]);

    await page.context().close();
  });
}
