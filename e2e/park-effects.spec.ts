import { expect, test } from '@playwright/test';
import type { renderEffectScene } from './support/park-effect-scene';

type RenderEffectScene = typeof renderEffectScene;

type SceneWindow = Window & { parkEffects: Awaited<ReturnType<typeof renderEffectScene>> };

for (const backend of ['webgl2', 'canvas2d'] as const) {
  test(`${backend} draws a matched water, receipts and dusk scene`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 1020, height: 640 });
    await page.route('**/park-effect-scene', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><style>body{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas>',
      }),
    );
    await page.goto('/park-effect-scene');
    const active = await page.evaluate(async (backend) => {
      const modulePath = '/e2e/support/park-effect-scene.ts';
      const { renderEffectScene } = (await import(modulePath)) as {
        renderEffectScene: RenderEffectScene;
      };
      const scene = await renderEffectScene(document.querySelector('canvas')!, backend);
      (window as SceneWindow).parkEffects = scene;
      return scene.backend;
    }, backend);
    expect(active.toLowerCase()).toBe(backend);
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
    await page.evaluate(() => (window as SceneWindow).parkEffects.showDay());
    await page.clock.runFor(250);
    await page.evaluate(() => (window as SceneWindow).parkEffects.showDay());
    await page.screenshot({ path: info.outputPath(`${backend}-water-and-cash.png`) });

    await page.clock.runFor(1100);
    await page.evaluate(() => (window as SceneWindow).parkEffects.showDusk());
    const dusk = await page.screenshot({ path: info.outputPath(`${backend}-dusk.png`) });
    await page.evaluate(() => (window as SceneWindow).parkEffects.showDusk(9));
    expect(await page.screenshot()).not.toEqual(dusk);
    expect(errors).toEqual([]);
  });
}
