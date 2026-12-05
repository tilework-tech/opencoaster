import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setPersonPosition } from '../../src/sim/core/person-position';
import { serialize } from '../../src/save/save';
import { spawnGuest } from '../../src/sim/guests/guest-store';
import { setParkEntrance } from '../../src/sim/guests/park';
import { layPath, row } from '../../src/sim/integration/fixtures';
import { LandMaterial, terrainAppearance } from '../../src/sim/map/styles';
import {
  buildCircuit,
  connectStation,
  createCoaster,
  flatOwnedSim,
} from '../../src/sim/rides/coaster-fixtures';
import { BarrierId } from '../../src/sim/zoo/barriers';
import { applyZooCommand, ZooResult } from '../../src/sim/zoo/commands';
import type { ZooAction } from '../../src/sim/zoo/commands';
import { refreshExhibits } from '../../src/sim/zoo/exhibits';
import { SPECIES_CATALOG } from '../../src/sim/zoo/species';
import { importWorld, startStarterPark, toolbarAction } from './park';

export function inspectionPark() {
  const sim = flatOwnedSim(19);
  const { world } = sim;
  const rideId = createCoaster(sim);
  buildCircuit(sim, rideId);
  connectStation(sim, rideId);
  sim.enqueue({ type: 'setRideStatus', rideId, status: 'test' });
  sim.step();
  expect(world.vehicles.count).toBeGreaterThan(0);
  // The same entry path passes the enclosure, with a distinct sand patch to the west.
  layPath(world, row(30, 4, 24));
  setParkEntrance(world, 5, 30);
  spawnGuest(world);
  const guestId = world.guests.slotToId[world.guests.count - 1];
  expect(setPersonPosition(world, 'guest', guestId, 6, 30)).toBe(true);
  for (let y = 26; y <= 33; y++)
    for (let x = 4; x <= 12; x++)
      world.map.terrain[world.map.index(x, y)] = terrainAppearance(LandMaterial.DesertSand, 0);
  const zoo = (action: ZooAction) => {
    applyZooCommand(world, action);
    expect(world.feedback.code, action.type).toBe(ZooResult.Ok);
  };
  const fence = (x: number, y: number, edge: number) =>
    zoo({ type: 'placeBarrier', x, y, edge, barrierId: BarrierId.ChainLink });
  for (let x = 14; x <= 18; x++) {
    fence(x, 25, 3);
    fence(x, 29, 1);
    for (let y = 25; y <= 29; y++)
      world.map.terrain[world.map.index(x, y)] = terrainAppearance(LandMaterial.SavannaGrass, 0);
  }
  for (let y = 25; y <= 29; y++) {
    fence(14, y, 2);
    fence(18, y, 0);
  }
  zoo({ type: 'setGate', x: 16, y: 29, edge: 1, gate: true, open: false });
  refreshExhibits(world);
  const exhibitId = world.exhibits.exhibitOf(world.map.index(16, 27));
  const speciesId = SPECIES_CATALOG.find(({ name }) => name === 'Plains zebra')!.id;
  zoo({ type: 'buyAnimal', speciesId, exhibitId });
  const animalId = world.animals.slotToId[0];

  return { world, rideId, guestId, exhibitId, animalId };
}

export async function openInspectionPark(page: Page) {
  const park = inspectionPark();
  await startStarterPark(page);
  await toolbarAction(page, 'Pause');
  await importWorld(page, serialize(park.world));
  return park;
}

export async function openInspectors(page: Page, park: ReturnType<typeof inspectionPark>) {
  await toolbarAction(page, 'Rides');
  const rides = page.getByRole('group', { name: 'Rides and attractions' });
  await rides
    .getByRole('button', { name: `Wooden Coaster ${park.rideId + 1}`, exact: true })
    .click();
  await rides.getByRole('button', { name: 'Close Rides and attractions' }).click();

  await toolbarAction(page, 'Guests');
  const guests = page.getByRole('group', { name: 'Guests', exact: true });
  await guests.getByRole('button', { name: new RegExp(`^Guest ${park.guestId} ·`) }).click();
  await guests.getByRole('button', { name: 'Close Guests' }).click();

  await toolbarAction(page, 'Zoo tools');
  const zoo = page.getByRole('group', { name: 'Zoo tools', exact: true });
  await zoo.getByRole('button', { name: `Exhibit ${park.exhibitId}`, exact: true }).click();
  await zoo.getByRole('button', { name: 'Close Zoo tools' }).click();
  const exhibit = page.getByRole('group', { name: `Exhibit ${park.exhibitId}`, exact: true });
  await exhibit.getByRole('button', { name: `Plains zebra ${park.animalId + 1}` }).click();

  const ride = page.getByRole('group', { name: `Ride ${park.rideId + 1}`, exact: true });
  const guest = page.getByRole('group', { name: `Guest ${park.guestId}`, exact: true });
  const animal = page.getByRole('group', { name: 'Animal', exact: true });
  // A fixed arrangement makes the before/after captures readable and leaves the titles clear.
  const { width } = page.viewportSize()!;
  await page.evaluate(
    ({ width, guestId, exhibitId, rideId, animalId }) => {
      const locations = [
        [`ride-${rideId}`, 12, 118, 350],
        [`guest-${guestId}`, width - 351, 118, 252],
        [`exhibit-${exhibitId}`, 12, 480, 198],
        [`animal-${animalId}`, width - 335, 378, 292],
      ] as const;
      for (const [id, x, y, height] of locations) {
        const panel = document.querySelector<HTMLElement>(`[data-panel="${id}"]`)!;
        panel.style.setProperty('--x', `${x}px`);
        panel.style.setProperty('--y', `${y}px`);
        panel.style.setProperty('--h', `${height}px`);
      }
    },
    {
      width,
      guestId: park.guestId,
      exhibitId: park.exhibitId,
      rideId: park.rideId,
      animalId: park.animalId,
    },
  );
  return { ride, guest, exhibit, animal };
}
