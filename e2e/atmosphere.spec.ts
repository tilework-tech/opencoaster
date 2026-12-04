import { expect, test } from './support/test';
import type { Page } from './support/test';
import { starterWorld, toolbarAction } from './support/park';
import { serialize } from '../src/save/save';
import { WeatherKind } from '../src/sim/weather/weather';
import { TICKS_PER_NIGHT_CYCLE } from '../src/render/night-lighting';

test.use({ serviceWorkers: 'block', viewport: { width: 960, height: 720 } });

async function openStorm(page: Page, park: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import save file' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'storm.ocsave',
    mimeType: 'application/octet-stream',
    buffer: park,
  });
  await expect(page.locator('.game-toolbar')).toBeVisible();
}

test('keeps rain visible with reduced motion and remembers the Display cycle choice', async ({
  page,
}) => {
  const world = starterWorld();
  world.tick = Math.round((16 / 24) * TICKS_PER_NIGHT_CYCLE);
  world.weather.kind = WeatherKind.Storm;
  world.weather.ticksUntilChange = 30_000;
  const park = Buffer.from(serialize(world));

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await openStorm(page, park);
  const rain = page.locator<HTMLCanvasElement>('canvas.weather-overlay');
  const image = () => rain.evaluate((canvas) => canvas.toDataURL());
  await expect(rain).toBeVisible();
  const moving = await image();
  await expect.poll(image).not.toBe(moving);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(image).not.toBe(moving);
  const sample = () =>
    rain.evaluate(async (canvas) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      return {
        hasStreaks: pixels.data.some((value, i) => i % 4 === 3 && value > 0),
        image: canvas.toDataURL(),
      };
    });
  const still = await sample();
  expect(still.hasStreaks).toBe(true);
  expect((await sample()).image).toBe(still.image);

  const openDisplay = async () => {
    await toolbarAction(page, 'Game options');
    await page.getByRole('tab', { name: 'Display' }).click();
    return page.getByRole('checkbox', { name: 'Day and night' });
  };
  const cycle = await openDisplay();
  await expect(cycle).toBeChecked();
  await cycle.uncheck();
  await page.reload();
  await openStorm(page, park);
  await expect(await openDisplay()).not.toBeChecked();
});
