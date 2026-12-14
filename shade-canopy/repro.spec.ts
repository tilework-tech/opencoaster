import { expect, test } from '@playwright/test';
import { wildlifePark } from '../src/sim/integration/wildlife-award-fixture';
import { LandMaterial } from '../src/sim/map/styles';
import { serialize } from '../src/save/save';
import { mkdirSync, writeFileSync } from 'node:fs';
const stage = process.env.STAGE ?? 'before';
const out = '.local/shade-canopy';
mkdirSync(out, { recursive: true });
for (const renderer of ['WebGL2', 'Canvas2D'])
  for (const habitat of ['Savanna', 'Arctic', 'Mixed']) {
    test(renderer + ' ' + habitat, async ({ page: p }) => {
      test.setTimeout(120000);
      const w = wildlifePark(false).world;
      w.map.terrain.fill(
        habitat === 'Arctic' ? LandMaterial.TundraSnow : LandMaterial.SavannaGrass,
      );
      if (habitat === 'Arctic') w.animals.cols.species.fill(11);
      if (habitat === 'Mixed') w.animals.cols.species[1] = 3;
      const name = stage + '-' + renderer + '-' + habitat;
      const log: any[] = [];
      const btn = (name: string) => p.getByRole('button', { name, exact: true });
      if (renderer === 'Canvas2D')
        await p.addInitScript(() => {
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (id, ...args) {
            return id === 'webgl2' ? null : original.call(this, id, ...args);
          };
        });
      p.on('pageerror', (e) => console.log('error', e.message));
      await p.goto('/', { waitUntil: 'networkidle' });
      const [f] = await Promise.all([
        p.waitForEvent('filechooser'),
        btn('Import save file').click(),
      ]);
      await f.setFiles({
        name: habitat + '.ocsave',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(serialize(w)),
      });
      await p.waitForFunction(() => window.__sim?.latest?.zoo?.exhibits.length > 0);
      await p.evaluate(() => {
        window.__sim.setPaused(true);
        Object.assign(window.__camera, { x: 0, y: 112, zoom: 2.4, rotation: 0 });
      });
      expect(await p.evaluate(() => window.__renderer.backend)).toBe(renderer);
      await btn('Zoo tools').click();
      await btn('Exhibit 1').click();
      await btn('Habitat features').click();
      const canopy = btn('Shade canopy, $12.00');
      for (const [label, visible] of [
        ['All', true],
        ['Arctic', false],
        ['Rainforest', false],
        ['Desert', true],
        ['Savanna', true],
        ['All', true],
      ] as const) {
        await btn(label).click();
        expect(await canopy.count()).toBe(+visible);
      }
      await canopy.click();
      const read = () =>
        p.evaluate(() => {
          const exhibit = window.__sim.latest.zoo.exhibits[0];
          return {
            renderer: window.__renderer.backend,
            shelter: exhibit.composition.shelterCapacity,
            suitability: exhibit.suitability,
            label: document.querySelector('.placement-label:not([hidden])')?.textContent,
            window: document.body.innerText.match(/Shelter capacity\s+[^\n]+/g),
          };
        });
      const snap = (suffix: string) =>
        p.screenshot({ path: out + '/' + name + '-' + suffix + '.png' });
      const positions = {
        outside: [[1, 4]],
        cross: [
          [2, 5],
          [5, 2],
          [8, 5],
          [5, 8],
        ],
        edge: [
          [3, 5],
          [5, 3],
          [7, 5],
          [5, 7],
        ],
        inside: [
          [4, 5],
          [5, 4],
          [6, 5],
          [5, 6],
        ],
      };
      await p.waitForTimeout(500);
      console.log(name, await read());
      for (let rotation = 0; rotation < (habitat === 'Savanna' ? 4 : 1); rotation++) {
        if (rotation) await btn('Rotate scenery piece').click();
        for (const [spot, points] of Object.entries(positions)) {
          if (!points[rotation] || (habitat !== 'Savanna' && spot !== 'inside')) continue;
          const [x, y] = points[rotation];
          const sx = 720 + (x - y) * 76.8,
            sy = 475 + (x + y - 10) * 38.4;
          await p.mouse.move(sx, sy);
          await p.waitForTimeout(300);
          const before = await read();
          if ((spot === 'cross' && rotation === 0) || spot === 'outside')
            await snap(spot + '-hover');
          await p.mouse.click(sx, sy);
          await p.mouse.move(1140, 700);
          await p.waitForTimeout(400);
          const after = await read();
          console.log(name, rotation, spot, before.label, after.shelter, after.suitability);
          log.push({ rotation, spot, x, y, before, after });
          writeFileSync(out + '/' + name + '.json', JSON.stringify(log, null, 2) + '\n');
          if (spot === 'cross' || spot === 'inside') {
            if (!rotation) await p.waitForTimeout(1100);
            await snap(spot + rotation);
          }
          if(stage==='after' && spot === 'outside') expect(before.label).toMatch(/outside/i);
          if(stage==='after' && spot !== 'outside') expect(after.window).toEqual(Array(habitat==='Mixed'?2:1).fill('Shelter capacity\n4 / ≥ 2'));
          const blocked = before.label === 'Something is in the way.';
          if (!blocked) {
            await p.keyboard.press('Control+z');
            await p.waitForFunction(
              () => window.__sim.latest.zoo.exhibits[0]?.composition.shelterCapacity === 0,
            );
            await p.waitForTimeout(180);
          }
          expect(after.shelter).toBe(
            spot === 'outside' || (stage === 'before' && spot !== 'inside') ? 0 : 4,
          );
          if (stage === 'after' && spot !== 'outside') {
            expect(before.label).toContain('Exhibit 1');
            expect(after.suitability).toBeGreaterThan(before.suitability);
          }
        }
      }
    });
  }
