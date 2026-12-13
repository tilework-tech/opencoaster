import { expect, test } from './support/test';
import type * as CanvasModule from '../src/render/canvas2d-renderer';
import type * as WebGLModule from '../src/render/webgl2-renderer';
import type * as SnapshotModule from '../src/worker/snapshot';
import { AnimalPoseState } from '../src/sim/zoo/animal-presentation';
import type * as ProjectionModule from '../src/render/projection';
import type * as PagesModule from '../src/render/sprite-pages';
import type * as SceneryModule from '../src/sim/map/scenery';
import type * as BarriersModule from '../src/sim/zoo/barriers';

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
      const backend = renderer instanceof WebGL2Renderer ? 'WebGL2' : 'Canvas2D';
      caption.textContent = `${backend} baby`;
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
      const animalPixels = (output: typeof captured) =>
        output.ids.reduce((count, id) => count + Number(output.kinds.get(id) === 'animal'), 0);
      const juvenilePixels = animalPixels(captured);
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
      snapshot.animals.data[3] &= ~1;
      snapshot.revision++;
      let adultPixels = 0;
      const adultDeadline = performance.now() + 10_000;
      while (performance.now() < adultDeadline) {
        renderer.draw(snapshot, camera);
        adultPixels = animalPixels(renderer.captureObjectIds(snapshot, camera));
        if (adultPixels > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const adult = document.createElement('figure');
      const adultCaption = document.createElement('figcaption');
      adultCaption.textContent = `${backend} adult`;
      const adultCanvas = document.createElement('canvas');
      adultCanvas.width = width;
      adultCanvas.height = height;
      adultCanvas.getContext('2d')!.drawImage(canvas, 0, 0);
      adult.append(adultCaption, adultCanvas);
      document.body.append(adult);
      snapshot.animals.data[3] = (1 << 16) | (playState << 8) | (1 << 2) | 1;
      const play = [];
      for (const tick of [0, 7]) {
        snapshot.tick = tick;
        snapshot.revision++;
        let output = renderer.captureObjectIds(snapshot, camera);
        let playTarget = renderer
          .objectTargets(snapshot, camera, viewport)
          .find(({ kind }) => kind === 'animal');
        const playDeadline = performance.now() + 10_000;
        while (performance.now() < playDeadline) {
          renderer.draw(snapshot, camera);
          output = renderer.captureObjectIds(snapshot, camera);
          playTarget = renderer
            .objectTargets(snapshot, camera, viewport)
            .find(({ kind }) => kind === 'animal');
          if (playTarget && output.ids.some((id) => output.kinds.get(id) === 'animal')) break;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        play.push({
          sprite: playTarget?.sprite,
          hasPixels: output.ids.some((id) => output.kinds.get(id) === 'animal'),
        });
      }
      snapshot.tick = 9;
      snapshot.animals.data[3] = (1 << 16) | (2 << 8) | (1 << 2) | 1;
      snapshot.revision++;
      results.push({
        play,
        id: pick?.id,
        anchorHeight: captured.sprites.find(({ id }) => id === captured.ids[index])?.anchorHeight,
        sprite: target.sprite,
        width: target.width,
        height: target.height,
        juvenilePixels,
        adultPixels,
      });
      renderer.draw(snapshot, camera);
    }
    return results;
  }, AnimalPoseState.Playing);
  expect(draw[0]).toMatchObject({
    id: 'animal:42',
    anchorHeight: 1,
    sprite: 'animals/zebra/juvenile/eat/direction-3#1',
  });
  const frames = draw[0]!.play;
  expect(frames).toHaveLength(2);
  for (const frame of frames) {
    expect(frame.sprite).toMatch(/^animals\/zebra\/juvenile\/play\/direction-3#/);
    expect(frame.hasPixels).toBe(true);
  }
  expect(new Set(frames.map(({ sprite }) => sprite)).size).toBe(2);
  for (const result of draw) {
    expect(result?.juvenilePixels).toBeGreaterThan(0);
    expect(result!.juvenilePixels).toBeLessThan(result!.adultPixels * 0.8);
  }
  expect(draw[1]).toMatchObject({
    id: draw[0]!.id,
    anchorHeight: draw[0]!.anchorHeight,
    sprite: draw[0]!.sprite,
    play: draw[0]!.play,
    width: draw[0]!.width,
    height: draw[0]!.height,
  });
  await page.locator('body').screenshot({ path: testInfo.outputPath('animal-rendering.png') });
});

test('both renderers animate a planted exhibit at normal and close zoom', async ({
  page,
}, testInfo) => {
  await page.route('**/zoo-exhibit-rendering-test', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Zoo exhibit rendering</title><style>body{margin:0;background:#222}canvas{display:block}canvas[hidden]{display:none}</style>',
    }),
  );
  await page.goto('/zoo-exhibit-rendering-test');
  await page.evaluate(async () => {
    const glPath = '/src/render/webgl2-renderer.ts';
    const canvasPath = '/src/render/canvas2d-renderer.ts';
    const snapshotPath = '/src/worker/snapshot.ts';
    const projectionPath = '/src/render/projection.ts';
    const sceneryPath = '/src/sim/map/scenery.ts';
    const barriersPath = '/src/sim/zoo/barriers.ts';
    const pagesPath = '/src/render/sprite-pages.ts';
    const { WebGL2Renderer } = (await import(glPath)) as typeof WebGLModule;
    const { Canvas2DRenderer } = (await import(canvasPath)) as typeof CanvasModule;
    const { createSnapshot } = (await import(snapshotPath)) as typeof SnapshotModule;
    const { project } = (await import(projectionPath)) as typeof ProjectionModule;
    const { SceneryItem } = (await import(sceneryPath)) as typeof SceneryModule;
    const { newBarrierData, BarrierId } = (await import(barriersPath)) as typeof BarriersModule;
    const { spritePages } = (await import(pagesPath)) as typeof PagesModule;
    const width = 900;
    const height = 580;
    const size = 12;
    const decoration: number[][] = [
      [4, 4, 0, 0, SceneryItem.SavannaAcacia],
      [3, 5, 0, 0, SceneryItem.DesertAgave],
      [5, 3, 0, 0, SceneryItem.SandstoneOutcrop],
      [5, 4, 0, 0, SceneryItem.ShadeCanopy],
      [6, 3, 0, 0, SceneryItem.TimberDen],
      [7, 4, 0, 0, SceneryItem.WetlandRushes],
      [2, 6, 0, 0, SceneryItem.TundraWillow],
      [4, 7, 0, 0, SceneryItem.BroadleafFern],
      [7, 6, 0, 0, SceneryItem.ExhibitFeeder],
      [5, 8, 0, 0, SceneryItem.ExhibitInfoSign],
      [6, 8, 0, 1, SceneryItem.DonationBox],
      [3, 8, 0, 0, SceneryItem.DesertAgave],
      [8, 6, 0, 0, SceneryItem.SavannaAcacia],
    ];
    for (let index = 3; index < 8; index++) {
      decoration.push([
        index,
        7,
        0,
        1,
        -1 - newBarrierData(BarrierId.Wood, index === 6, index === 6),
      ]);
      decoration.push([7, index, 0, 0, -1 - newBarrierData(BarrierId.ChainLink, false, false)]);
    }
    const walkway = Array.from({ length: 6 }, (_, x) => [x + 2, 9, 0, 0b0101, 0, 0]);
    const map = {
      width: size,
      height: size,
      heights: new Uint8Array(size ** 2),
      surface: new Uint8Array(size ** 2),
      slope: new Uint8Array(size ** 2),
      sceneryElements: Int32Array.from(decoration.flat()),
      sceneryCount: decoration.length,
      pathElements: Int32Array.from(walkway.flat()),
      pathCount: walkway.length,
    };
    const animals = [
      [4.25, 5.55, 3, 1, 0], // giraffe walking
      [5.35, 5.3, 2, 0, 1], // elephant breathing
      [5.75, 6.45, 1, 1, 1], // zebra walking
      [3.8, 6.7, 0, 3, 0], // lion asleep
      [6.35, 5.9, 10, 2, 0], // ostrich eating
      [5.0, 7.17, 8, 1, 2], // fox walking
    ];
    const centre = new Float64Array(2);
    project(5.48 * 256, 5.85 * 256, 0, size, size, 0, centre);
    const viewport = { width, height };
    const renderers = [new WebGL2Renderer(), new Canvas2DRenderer()].map((renderer) => {
      const canvas = document.createElement('canvas');
      canvas.id = renderer instanceof WebGL2Renderer ? 'webgl2' : 'canvas2d';
      document.body.append(canvas);
      renderer.attach(canvas);
      renderer.resize(width, height, 1);
      renderer.setMap(map);
      return { canvas, renderer };
    });

    Reflect.set(window, 'drawZooExhibit', async (backend: number, tick: number, zoom: number) => {
      const snapshot = createSnapshot({
        guests: 0,
        staff: 0,
        vehicles: 0,
        litter: 0,
        animals: animals.length,
      });
      snapshot.animals.count = animals.length;
      snapshot.tick = tick;
      for (const [id, [x, y, species, state, direction]] of animals.entries()) {
        snapshot.animalIds[id] = id;
        snapshot.animals.data.set(
          [
            Math.round(x * 256),
            Math.round(y * 256),
            0,
            (species << 16) | (state << 8) | (direction << 2),
          ],
          id * 4,
        );
      }
      const camera = { x: centre[0]!, y: centre[1]! - 6, zoom, rotation: 0 } as const;
      const { renderer } = renderers[backend];
      for (const [i, { canvas }] of renderers.entries()) canvas.hidden = i !== backend;
      const deadline = performance.now() + 20_000;
      while (performance.now() < deadline) {
        renderer.draw(snapshot, camera);
        const targets = renderer.objectTargets(snapshot, camera, viewport);
        const sprites = targets.filter(({ kind }) => kind === 'animal').map(({ sprite }) => sprite);
        if (
          sprites.length === animals.length &&
          spritePages.isLoaded('world') &&
          !spritePages.hasPendingLoads() &&
          !(renderer instanceof WebGL2Renderer && renderer.hasPendingArt())
        ) {
          const capture = renderer.captureObjectIds(snapshot, camera);
          const visibleAnimals = new Set(
            capture.ids.filter((id) => capture.kinds.get(id) === 'animal'),
          );
          renderer.draw(snapshot, camera);
          return { sprites, visible: visibleAnimals.size };
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('The zoo atlas pages did not become ready');
    });
  });

  const draw = (backend: number, tick: number, zoom: number) =>
    page.evaluate(
      async ({ backend, tick, zoom }) => {
        const render = Reflect.get(window, 'drawZooExhibit') as (
          backend: number,
          tick: number,
          zoom: number,
        ) => Promise<{ sprites: string[]; visible: number }>;
        return render(backend, tick, zoom);
      },
      { backend, tick, zoom },
    );

  const proof = [];
  for (const [backend, name] of ['webgl2', 'canvas2d'].entries()) {
    const frames = [];
    for (const [label, tick, zoom] of [
      ['normal', 3, 1],
      ['close-a', 3, 2.2],
      ['close-b', 17, 2.2],
    ] as const) {
      frames.push(await draw(backend, tick, zoom));
      await page
        .locator(`#${name}`)
        .screenshot({ path: testInfo.outputPath(`zoo-${name}-${label}.png`) });
    }
    proof.push(frames);
  }
  expect(proof[0]).toEqual(proof[1]);
  expect(proof[0].every(({ visible }) => visible === 6)).toBe(true);
  for (const species of ['elephant', 'giraffe', 'zebra', 'ostrich']) {
    const frame = ({ sprites }: (typeof proof)[number][number]) =>
      sprites.find((key) => key?.includes(`/${species}/`));
    expect(frame(proof[0][1]), species).toBeDefined();
    expect(frame(proof[0][2]), species).toBeDefined();
    expect(frame(proof[0][1]), species).not.toEqual(frame(proof[0][2]));
  }
});
