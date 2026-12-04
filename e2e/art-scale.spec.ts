import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { devices, expect, test } from './support/test';
import type { Browser, Page, TestInfo } from './support/test';
import sharp from 'sharp';
import { createTestContext } from './support/test-contexts';
import {
  centerMapOnTile,
  footprintRing,
  footprintTiles,
  MAP_CENTER,
  startStarterPark,
  toolbarAction,
  unlockRides,
} from './support/footprints';
import { expectRingCandidates, tilePickPoint } from './support/shots';

/** One tile's diamond at the default zoom: 64 x 32 CSS px. */
const TILE_AREA = (64 * 32) / 2;

/** Head-room above the footprint's top candidate that a standing sprite may reach, in CSS px. */
const SPRITE_HEIGHT_ALLOWANCE = 90;

interface Shot {
  data: Buffer;
  width: number;
  height: number;
}

async function capture(page: Page, testInfo: TestInfo, name: string): Promise<Shot> {
  const path = testInfo.outputPath(`${name}.png`);
  await mkdir(dirname(path), { recursive: true });
  const bytes = await page.screenshot({ path, timeout: 30_000 });
  await testInfo.attach(name, { path, contentType: 'image/png' });
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function changed(a: Shot, b: Shot, x: number, y: number): boolean {
  const i = (y * a.width + x) * 4;
  return (
    Math.abs(a.data[i] - b.data[i]) +
      Math.abs(a.data[i + 1] - b.data[i + 1]) +
      Math.abs(a.data[i + 2] - b.data[i + 2]) >
    24
  );
}

async function openPage(browser: Browser, mobile: boolean): Promise<Page> {
  const { defaultBrowserType: _browserType, ...options } = mobile ? devices['Pixel 8'] : {};
  void _browserType;
  const context = await createTestContext(browser, { ...options, serviceWorkers: 'allow' });
  return context.newPage();
}

interface ArtScaleRide {
  name: string;
  tab: string;
  type: number;
  anchor: readonly [number, number];
}

const RIDES: readonly ArtScaleRide[] = [
  { name: 'Swinging Ship', tab: 'Thrill rides', type: 2, anchor: [28, 42] },
  { name: 'Top Spin', tab: 'Thrill rides', type: 13, anchor: [27, 42] },
];

for (const profile of ['desktop', 'pixel-8'] as const) {
  const mobile = profile === 'pixel-8';
  test.describe(`art scale on ${profile}`, () => {
    for (const ride of RIDES) {
      test(`${ride.name} covers its tile footprint`, async ({ browser }, testInfo) => {
        test.setTimeout(120_000);
        const page = await openPage(browser, mobile);
        page.setDefaultTimeout(8_000);
        await startStarterPark(page);
        await unlockRides(page, testInfo, [ride.type], mobile);
        const viewport = (await page.locator('#game').boundingBox())!;
        await toolbarAction(page, 'Pause', mobile);
        await centerMapOnTile(page, MAP_CENTER, mobile);
        const before = await capture(page, testInfo, `${profile}-${ride.type}-before`);

        await toolbarAction(page, 'Resume', mobile);
        await toolbarAction(page, 'New ride', mobile);
        await page.getByRole('tab', { name: ride.tab }).click();
        await page.locator(`.ride-card[data-ride-type="${ride.type}"]`).click();
        await centerMapOnTile(page, MAP_CENTER, mobile);
        const point = await tilePickPoint(page, ride.anchor);
        await page.mouse.click(point.x, point.y);
        const footprint = footprintTiles(ride.type, ride.anchor);
        const ring = footprintRing(ride.type, ride.anchor);
        const candidates = page.getByRole('button', { name: /Place entrance at tile/ });
        await expect(candidates).not.toHaveCount(0);
        await expectRingCandidates(page, candidates, ring);
        await toolbarAction(page, 'Pause', mobile);
        const boxes = await candidates.evaluateAll((nodes) =>
          nodes.map((node) => {
            const r = node.getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
          }),
        );
        await page.addStyleTag({
          content:
            '.ride-placement-preview, .ride-placement-targets { visibility: hidden !important; }',
        });
        const after = await capture(page, testInfo, `${profile}-${ride.type}-after`);
        await page.context().close();

        const left = Math.min(...boxes.map((b) => b.x)) - 32;
        const right = Math.max(...boxes.map((b) => b.x)) + 32;
        const top = Math.min(...boxes.map((b) => b.y)) - SPRITE_HEIGHT_ALLOWANCE;
        const bottom = Math.max(...boxes.map((b) => b.y)) + 16;
        const scale = after.width / viewport.width;
        let area = 0;
        for (let y = Math.max(0, Math.round(top * scale)); y < Math.round(bottom * scale); y++)
          for (let x = Math.max(0, Math.round(left * scale)); x < Math.round(right * scale); x++)
            if (x < after.width && y < after.height && changed(before, after, x, y)) area++;
        const cssArea = area / (scale * scale);
        expect(cssArea, `${ride.name} on-screen area in CSS px²`).toBeGreaterThan(
          footprint.length * TILE_AREA,
        );
      });
    }
  });
}
