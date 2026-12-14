import { expect, test } from '@playwright/test';
import sharp from 'sharp';

test.use({ launchOptions: { args: ['--disable-gpu'] } });

test(`Coaster Cam stays enclosed around Bramblewood's underground turn in canvas2d`, async ({
  page,
  baseURL,
}) => {
  test.skip(new URL(baseURL!).pathname !== '/', 'The fixed camera fixture is dev-only.');
  await page.goto(
    `/pov-clearance-fixture.html?renderer=canvas2d&park=bramblewood&ride=13&arc=145&car=0&w=640&h=360`,
  );
  await page.waitForFunction(() => Reflect.get(window, '__ready'));
  const canvas = page.locator('#pov');
  const brightness = async () => {
    const bytes = await canvas.screenshot();
    const rgb = await sharp(bytes)
      .extract({ left: 0, top: 0, width: 640, height: 90 })
      .removeAlpha()
      .raw()
      .toBuffer();
    return rgb.reduce((sum, n) => sum + n, 0) / rgb.length;
  };
  const underground = await brightness();
  await page.evaluate(() => Reflect.get(window, '__view')('arc=110&car=0'));
  expect(underground).toBeLessThan((await brightness()) * 0.65);
});
