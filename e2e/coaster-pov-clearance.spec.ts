import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { startStarterPark, toolbarTool } from './footpath-helpers';

/**
 * Coaster Cam must never draw supports, scaffolding, scenery, trees, buildings or other rides
 * inside a coaster's track, train or rider path. Imports trailer and dense-forest parks through
 * the real save menu and audits what each backend draws for the live game state.
 */
const PARKS = [
  {
    name: 'trailer-tropical',
    file: 'src/render/fixtures/pov-clearance/trailer-tropical.ocsave.gz',
    coasters: 4,
  },
  {
    name: 'bramblewood-hollow',
    file: 'src/save/fixtures/bramblewood-hollow-v25.ocsave',
    coasters: 2,
  },
] as const;

function parkBytes(file: string): Buffer {
  const raw = readFileSync(file);
  return file.endsWith('.gz') ? gunzipSync(raw) : raw;
}

async function importPark(page: Page, name: string, bytes: Buffer): Promise<void> {
  await startStarterPark(page);
  await toolbarTool(page, 'Save / Load');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await page.locator('.save-menu input[type="file"]').setInputFiles({
    name: `${name}.ocsave`,
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await expect(page.locator('.save-menu')).toBeHidden();
  await expect(page.locator('.hud')).toContainText('tick');
}

for (const backend of ['webgl2', 'canvas2d'] as const) {
  for (const park of PARKS) {
    test(`Coaster Cam ${backend}: nothing intersects coaster track or trains in ${park.name}`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.setViewportSize({ width: 1280, height: 720 });
      if (backend === 'canvas2d') {
        await page.addInitScript(() => {
          const orig = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (
            type: string,
            ...args: unknown[]
          ): RenderingContext | null {
            if (type === 'webgl2' && this.classList?.contains('coaster-pov-canvas')) return null;
            return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
          } as typeof orig;
        });
      }
      await importPark(page, park.name, parkBytes(park.file));

      // Open the first coaster with a train (opening any other ride closes Coaster Cam again)
      let opened = false;
      for (let id = 0; id < 32 && !opened; id++) {
        opened = await page.evaluate((rideId) => {
          const pov = window.__coasterPov!;
          if (!pov.open(rideId, { hud: false })) return false;
          const state = pov.getState();
          return state.active && state.rideId === rideId && state.trainCount > 0;
        }, id);
      }
      expect(opened).toBe(true);
      await expect
        .poll(() => page.evaluate(() => window.__coasterPov!.getState().backend))
        .toBe(backend);

      const after = await page.evaluate(() => window.__coasterPov!.auditClearance());
      expect(after, JSON.stringify(after)).not.toBeNull();
      expect(after!.rides).toBe(park.coasters);
      expect(after!.remaining, JSON.stringify(after)).toBe(0);

      const before = await page.evaluate(() =>
        window.__coasterPov!.auditClearance({ unfiltered: true }),
      );
      // The unfiltered scene of these parks does intersect: the audit is not vacuous
      expect(before!.remaining).toBeGreaterThan(0);

      await page.evaluate(() => window.__coasterPov!.close());
      expect(errors).toEqual([]);
    });
  }
}
