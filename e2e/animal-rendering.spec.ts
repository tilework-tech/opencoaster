import { expect, test } from './support/test';
import type * as CanvasModule from '../src/render/canvas2d-renderer';
import type * as WebGLModule from '../src/render/webgl2-renderer';
import type * as SnapshotModule from '../src/worker/snapshot';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import type * as ProjectionModule from '../src/render/projection';

test('both renderers draw and pick the same posed juvenile animal', async ({ page }, testInfo) => {
  await page.route('**/animal-rendering-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Animal rendering</title><style>body{display:flex;margin:0;font:14px system-ui}figure{margin:0;padding:8px}figcaption{margin:4px 0}</style>',
    }),
  );
  await page.goto('/animal-rendering-test');
  const draw = await page.evaluate(async (playState) => {
    const glPath = '/src/render/webgl2-renderer.ts';
    const canvasPath = '/src/render/canvas2d-renderer.ts';
    const snapshotPath = '/src/worker/snapshot.ts';
    const projectionPath = '/src/render/projection.ts';
    const { WebGL2Renderer } = (await import(glPath)) as typeof WebGLModule;
    const { Canvas2DRenderer } = (await import(canvasPath)) as typeof CanvasModule;
    const { createSnapshot } = (await import(snapshotPath)) as typeof SnapshotModule;
    const { project } = (await import(projectionPath)) as typeof ProjectionModule;
    const width = 240;
    const height = 160;
    const worldX = 896;
    const worldY = 896;
    const worldZ = 64;
    const map = {
      width: 8,
      height: 8,
      heights: new Uint8Array(64),
      surface: new Uint8Array(64),
      slope: new Uint8Array(64),
    };
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, animals: 1 });
    snapshot.animals.count = 1;
    snapshot.animalIds[0] = 42;
    snapshot.animals.data.set([worldX, worldY, worldZ]);
    const rotation = 2;
    const centre = new Float64Array(2);
    project(worldX, worldY, worldZ, map.width, map.height, rotation, centre);
    const camera = { x: centre[0]!, y: centre[1]! - 8, zoom: 2, rotation } as const;
    const viewport = { width, height };
    const results = [];
    for (const renderer of [new WebGL2Renderer(), new Canvas2DRenderer()]) {
      const figure = document.createElement('figure');
      const caption = document.createElement('figcaption');
      caption.textContent = renderer instanceof WebGL2Renderer ? 'WebGL2' : 'Canvas2D';
      const canvas = document.createElement('canvas');
      figure.append(caption, canvas);
      document.body.append(figure);
      renderer.attach(canvas);
      renderer.resize(width, height, 1);
      renderer.setMap(map);
      snapshot.tick = 9;
      snapshot.animals.data[3] = (1 << 16) | (2 << 8) | (1 << 2) | 1;

      let target;
      const deadline = performance.now() + 10_000;
      while (performance.now() < deadline) {
        renderer.draw(snapshot, camera);
        target = renderer
          .objectTargets(snapshot, camera, viewport)
          .find(({ kind }) => kind === 'animal');
        if (target) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!target) {
        results.push(null);
        continue;
      }
      renderer.draw(snapshot, camera);
      const captured = renderer.captureObjectIds(snapshot, camera);
      const index = captured.ids.findIndex(
        (id, pixel) =>
          captured.kinds.get(id) === 'animal' &&
          captured.ids[pixel - 1] === id &&
          captured.ids[pixel + 1] === id &&
          captured.ids[pixel - width] === id &&
          captured.ids[pixel + width] === id,
      );
      const pick =
        index < 0
          ? null
          : renderer.pickObject(
              snapshot,
              camera,
              (index % width) + 0.5,
              Math.floor(index / width) + 0.5,
              viewport,
            );
      snapshot.animals.data[3] = (1 << 16) | (playState << 8) | (1 << 2) | 1;
      const play = [0, 7].map((tick) => {
        snapshot.tick = tick;
        snapshot.revision++;
        renderer.draw(snapshot, camera);
        const output = renderer.captureObjectIds(snapshot, camera);
        const playTarget = renderer
          .objectTargets(snapshot, camera, viewport)
          .find(({ kind }) => kind === 'animal');
        return {
          sprite: playTarget?.sprite,
          hasPixels: output.ids.some((id) => output.kinds.get(id) === 'animal'),
        };
      });
      snapshot.tick = 9;
      results.push({
        play,
        id: pick?.id,
        anchorHeight: captured.sprites.find(({ id }) => id === captured.ids[index])?.anchorHeight,
        sprite: target.sprite,
        width: target.width,
        height: target.height,
      });
      renderer.draw(snapshot, camera);
    }
    return results;
  }, AnimalPoseState.Playing);
  expect(draw[0]).toMatchObject({
    play: [
      { sprite: 'animals/zebra/juvenile/play/direction-3#0', hasPixels: true },
      { sprite: 'animals/zebra/juvenile/play/direction-3#1', hasPixels: true },
    ],
    id: 'animal:42',
    anchorHeight: 1,
    sprite: 'animals/zebra/juvenile/eat/direction-3#1',
  });
  expect(draw[1]).toEqual(draw[0]);
  await page.locator('body').screenshot({ path: testInfo.outputPath('animal-rendering.png') });
});
