import { expect, test } from '@playwright/test';
import type * as CanvasModule from '../src/render/canvas2d-renderer';
import type * as WebGLModule from '../src/render/webgl2-renderer';
import type * as Projection from '../src/render/projection';
import type * as Atlas from '../src/render/sprite-pages';
import type * as Styles from '../src/sim/map/styles';

// A saturated texture isolates the terrain fill from the material's plain fallback colour.
test('zoo biome texture follows raised terrain in both renderers', async ({ page }, testInfo) => {
  await page.route('**/texture-alignment-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Biome slope</title>' }),
  );
  await page.goto('/texture-alignment-test');
  const clips = await page.evaluate(async () => {
    const canvasPath = '/src/render/canvas2d-renderer.ts';
    const glPath = '/src/render/webgl2-renderer.ts';
    const projectionPath = '/src/render/projection.ts';
    const atlasPath = '/src/render/sprite-pages.ts';
    const stylesPath = '/src/sim/map/styles.ts';
    const { Canvas2DRenderer } = (await import(canvasPath)) as typeof CanvasModule;
    const { WebGL2Renderer } = (await import(glPath)) as typeof WebGLModule;
    const { worldToScreen } = (await import(projectionPath)) as typeof Projection;
    const { spritePages } = (await import(atlasPath)) as typeof Atlas;
    const { terrainAppearance, TERRAIN_MATERIAL_BY_KEY } = (await import(
      stylesPath
    )) as typeof Styles;
    const source = document.createElement('canvas');
    source.width = source.height = 8;
    const paint = source.getContext('2d')!;
    paint.fillStyle = '#ff00ff';
    paint.fillRect(0, 0, 8, 8);
    const colour = await createImageBitmap(source);
    const name = 'terrain/savanna-grass/surface';
    spritePages.install(
      {
        pages: [{ file: '', depthFile: '', width: 8, height: 8, category: 'world' }],
        categories: { world: { lazy: false, pages: [0] } },
        sprites: {
          [name]: {
            category: 'world',
            frames: [{ page: 0, x: 0, y: 0, width: 8, height: 8 }],
            anchor: { x: 0, y: 0 },
            footprint: { width: 1, height: 1 },
          },
        },
      },
      new Map([[0, colour]]),
    );
    const width = 240;
    const height = 160;
    const results = [];
    for (const [label, renderer] of [
      ['WebGL2', new WebGL2Renderer()],
      ['Canvas2D', new Canvas2DRenderer()],
    ] as const) {
      for (const mask of [0b1111, 0b0001]) {
        const canvas = document.createElement('canvas');
        canvas.style.display = 'block';
        canvas.dataset.fixture = `${label}-${mask}`;
        document.body.append(canvas);
        const terrain = new Uint8Array(9);
        terrain[4] = terrainAppearance(TERRAIN_MATERIAL_BY_KEY['savanna-grass'], 0);
        const slope = new Uint8Array(9);
        slope[4] = mask;
        const map = {
          width: 3,
          height: 3,
          heights: new Uint8Array(9).fill(2),
          slope,
          terrain,
          surface: new Uint8Array(9),
        };
        renderer.attach(canvas);
        renderer.resize(width, height, 1);
        renderer.setMap(map);
        const [x, y] = worldToScreen(1, 1, 3, 0, map);
        renderer.draw(null, { x, y: y + 10, zoom: 2, rotation: 0 });
        const box = canvas.getBoundingClientRect();
        results.push({
          label,
          mask,
          x: Math.floor(box.left + width / 2),
          y: Math.floor(box.top + height / 2 - 12),
        });
        // Copy the completed WebGL frame before moving on to the next fixture.
        const capture = document.createElement('canvas');
        capture.width = width;
        capture.height = height;
        capture.getContext('2d')!.drawImage(canvas, 0, 0);
        canvas.replaceWith(capture);
        capture.style.display = 'block';
        renderer.dispose();
      }
    }
    return results;
  });
  await page.screenshot({ path: testInfo.outputPath('biome-slope.png') });
  for (const { label, mask, x, y } of clips) {
    const image = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
    const rgb = await (await import('sharp')).default(image).removeAlpha().raw().toBuffer();
    expect(rgb[0], `${label} slope ${mask} textured red`).toBeGreaterThan(150);
    expect(rgb[1], `${label} slope ${mask} textured green`).toBeLessThan(80);
    expect(rgb[2], `${label} slope ${mask} textured blue`).toBeGreaterThan(150);
  }
});
