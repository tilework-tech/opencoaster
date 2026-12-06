import { expect, test } from '@playwright/test';

test('loads every asset, the manifest and the service worker from the deployed base', async ({
  page,
}) => {
  const failedResponses: string[] = [];
  const spriteResponses: string[] = [];
  const pageErrors: string[] = [];
  page.on('response', (response) => {
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
    if (response.url().includes('/sprites/')) spriteResponses.push(response.url());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const spriteManifestResponse = page.waitForResponse((response) =>
    /\/sprites\/(?:[a-f0-9]{20}\/)?manifest\.json$/.test(new URL(response.url()).pathname),
  );
  await page.goto('./');
  const base = page.url();

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).not.toBeNull();
  const manifestUrl = new URL(manifestHref ?? '', base).href;
  const manifestResponse = await page.request.get(manifestUrl);
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    start_url: string;
    scope: string;
    icons: { src: string }[];
  };
  expect(new URL(manifest.start_url, manifestUrl).href).toBe(base);
  expect(new URL(manifest.scope, manifestUrl).href).toBe(base);
  for (const icon of manifest.icons) {
    expect((await page.request.get(new URL(icon.src, manifestUrl).href)).ok()).toBe(true);
  }

  const appleIconHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect((await page.request.get(new URL(appleIconHref ?? '', base).href)).ok()).toBe(true);

  await page.getByRole('button', { name: 'Sandbox' }).click();
  await expect(page.locator('.hud')).toContainText('WebGL2', { timeout: 20_000 });
  const spriteResponse = await spriteManifestResponse;
  expect(spriteResponse.headers()['content-type']).toContain('application/json');
  const spriteBase = new URL('.', spriteResponse.url());
  const spriteManifest = (await spriteResponse.json()) as {
    pages: { file: string; depthFile: string }[];
    categories: { world: { pages: number[] } };
  };
  const world = spriteManifest.pages[spriteManifest.categories.world.pages[0]];
  await expect.poll(() => spriteResponses).toContain(new URL(world.file, spriteBase).href);
  await expect.poll(() => spriteResponses).toContain(new URL(world.depthFile, spriteBase).href);

  // The dev server's worker only precaches the shell; production builds precache every sprite page.
  if (new URL(base).pathname !== '/') {
    const spritePath = spriteBase.href.slice(base.length);
    expect(spritePath).toMatch(/^sprites\/[a-f0-9]{20}\/$/);
    const workerSource = await (await page.request.get(`${base}service-worker.js`)).text();
    expect(workerSource).toContain(`${spritePath}manifest.json`);
    for (const atlasPage of spriteManifest.pages) {
      expect(workerSource).toContain(`${spritePath}${atlasPage.file}`);
      if (atlasPage.depthFile)
        expect(workerSource).toContain(`${spritePath}${atlasPage.depthFile}`);
    }
    const icon = await page.locator('.game-toolbar img.ui-icon').first().getAttribute('src');
    expect(new URL(icon!, base).pathname).toContain(`/${spritePath}ui-icons/`);
    expect(workerSource).toContain(new URL(icon!, base).href.slice(base.length));
  }

  const serviceWorkerScope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  expect(serviceWorkerScope).toBe(base);

  expect(failedResponses).toEqual([]);
  expect(pageErrors).toEqual([]);
});
