import { expect as baseExpect, test } from './support/test';
import type { Page } from './support/test';
import { centerCameraOn } from './footpath-helpers';
import type * as SpritePagesModule from '../src/render/sprite-pages';
import { breakdownScene } from './support/breakdown-scene';
import { serialize } from '../src/save/save';
import type { Command } from '../src/sim/core/commands';
import { GuestState, Souvenir } from '../src/sim/guests/guest-store';
import { guestAt } from '../src/sim/integration/fixtures';
import { spawnAnimal } from '../src/sim/zoo/animal-placement';
import { AnimalSex } from '../src/sim/zoo/animal-store';
import { BarrierId, withBarrierCondition } from '../src/sim/zoo/barriers';
import { ZooResult } from '../src/sim/zoo/commands';
import { SPECIES_CATALOG } from '../src/sim/zoo/species';
import { SETTINGS_KEY } from '../src/ui/settings';
import type { SimClient } from '../src/worker/sim-client';

test.use({ serviceWorkers: 'block', reducedMotion: 'no-preference' });

const expect = baseExpect.configure({ timeout: 15_000 });
const BREACH = { x: 30, y: 44, edge: 2 };
const ALERTS = [
  ['1 broken ride', 'ride'],
  ['1 escaped animal', 'animal'],
  ['1 weak barrier', 'weak-barrier'],
  ['1 breached barrier', 'breached-barrier'],
] as const;

function incidentPark() {
  const { sim, rideId } = breakdownScene();
  const { world } = sim;
  const { map, park, guests, animals } = world;
  function fence(x: number, y: number, edge: number) {
    sim.enqueue({
      type: 'zoo',
      action: { type: 'placeBarrier', x, y, edge, barrierId: BarrierId.Wood },
    });
    sim.applyPendingCommands();
    expect(world.feedback.code).toBe(ZooResult.Ok);
  }
  for (let x = 22; x <= 26; x++) {
    fence(x, 37, 3);
    fence(x, 40, 1);
  }
  for (let y = 37; y <= 40; y++) {
    fence(22, y, 2);
    fence(26, y, 0);
  }
  const pen = map.index(24, 39);
  const exhibitId = world.exhibits.exhibitOf(pen);
  expect(exhibitId).toBeGreaterThan(0);
  const lion = spawnAnimal(world, SPECIES_CATALOG[0]!, exhibitId, pen, AnimalSex.Male, 0);
  const zebra = spawnAnimal(world, SPECIES_CATALOG[1]!, 0, map.index(30, 40), AnimalSex.Female, 0);

  fence(BREACH.x, BREACH.y, BREACH.edge);
  const tile = map.index(BREACH.x, BREACH.y);
  const wall = map.firstElement(tile);
  map.setBarrierData(tile, wall, withBarrierCondition(map.elData[wall]!, 0));

  const guest = guestAt(world, park.entranceX, park.entranceY);
  guests.cols.state[guest] = GuestState.Leaving;
  guests.cols.happiness[guest] = 240;
  guests.cols.happinessTarget[guest] = 240;
  guests.cols.souvenirs[guest] = Souvenir.Balloon;
  const resolved: Command[] = [
    { type: 'zoo', action: { type: 'adoptOutAnimal', animalId: animals.slotToId[lion]! } },
    {
      type: 'zoo',
      action: { type: 'captureAnimal', animalId: animals.slotToId[zebra]!, exhibitId },
    },
    { type: 'zoo', action: { type: 'removeBarrier', ...BREACH } },
    { type: 'demolishRide', rideId },
  ];
  return { world, resolved };
}

async function importPark(page: Page, world: ReturnType<typeof incidentPark>['world']) {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import save file', exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: 'gameplay-polish.ocsave',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(serialize(world)),
  });
}

for (const backend of ['WebGL2', 'Canvas2D']) {
  for (const [width, height] of [
    [1280, 800],
    [960, 720],
  ] as const) {
    test(`live event pins and an exit balloon on ${backend} at ${width}×${height}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript(
        ({ settings, canvas2d }) => {
          localStorage.setItem(settings, JSON.stringify({ paused: true }));
          if (!canvas2d) return;
          const getContext = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
            if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
            return getContext.call(this, type as '2d', ...(args as []));
          } as typeof getContext;
        },
        { settings: SETTINGS_KEY, canvas2d: backend === 'Canvas2D' },
      );
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const { world, resolved } = incidentPark();
      await importPark(page, world);
      await expect(page.locator('.hud')).toContainText(backend);
      const toolbar = page.getByRole('navigation', { name: 'Park controls' });
      const hud = page.getByRole('region', { name: 'Urgent park events' });
      await expect(hud).toBeVisible();
      for (const [label, kind] of ALERTS) {
        await hud.getByRole('button', { name: label, exact: true }).click();
        const pin = page.locator(`.park-incident-marker[data-kind="${kind}"] .park-incident-pin`);
        await expect(pin).toBeVisible();
        await expect
          .poll(async () => {
            const box = await pin.boundingBox();
            return box ? Math.abs(box.x + box.width / 2 - width / 2) : Infinity;
          })
          .toBeLessThan(3);
      }

      await centerCameraOn(page, world, { x: 25, y: 40 }, 1.45);
      await page.waitForFunction(
        async () => {
          const path = '/src/render/sprite-pages.ts';
          const { spritePages } = (await import(path)) as typeof SpritePagesModule;
          const icons = document.querySelectorAll<HTMLImageElement>(
            '.game-toolbar img, .park-incidents img',
          );
          return (
            ['world', 'people', 'animals', 'zoo-walls', 'flat-rides-merry-go-round'].every(
              (category) => spritePages.isLoaded(category),
            ) && [...icons].every((image) => image.complete && image.naturalWidth > 0)
          );
        },
        undefined,
        { timeout: 35_000, polling: 250 },
      );
      await toolbar.getByRole('button', { name: 'Resume', exact: true }).click();
      await page.waitForFunction(
        () => {
          const { latest } = (window as unknown as { __sim: SimClient }).__sim;
          const effect = latest?.releasedBalloons;
          if (!latest || !effect?.count || latest.tick - effect.data[3]! < 72) return false;
          document.querySelector<HTMLButtonElement>('button[aria-label="Pause"]')!.click();
          return true;
        },
        undefined,
        { timeout: 12_000 },
      );
      await expect(toolbar.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
      await page.mouse.move(width - 16, height / 2);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const { latest } = (window as unknown as { __sim: SimClient }).__sim;
            return latest?.releasedBalloons.count;
          }),
        )
        .toBe(1);
      await page.screenshot({
        path: testInfo.outputPath(`${backend}-${width}x${height}-incidents.png`),
      });

      await page.evaluate((commands) => {
        const { __sim } = window as unknown as { __sim: SimClient };
        for (const command of commands) __sim.command(command);
      }, resolved);
      await toolbar.getByRole('button', { name: 'Resume', exact: true }).click();
      await expect(hud).toBeHidden();
      await expect(page.locator('.park-incident-marker')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
}
