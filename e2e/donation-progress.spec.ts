import { readFileSync } from 'node:fs';
import { serialize } from '../src/save/save';
import { World } from '../src/sim/core/world';
import { TICKS_PER_MONTH } from '../src/sim/economy/calendar';
import { LedgerCategory, post, rollMonth } from '../src/sim/economy/ledger';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import { prepareScenarioPark } from '../src/sim/scenario/scenario-layout';
import { expect, importWorld, startScenario, toolbarAction } from './support/park';
import { test } from './support/test';

test('Acacia Reserve separates live donations from the completed month after reload', async ({
  page,
}) => {
  const def = parseScenarioFile(
    JSON.parse(
      readFileSync(
        new URL('../src/sim/scenario/scenarios/acacia-reserve.json', import.meta.url),
        'utf8',
      ),
    ),
  );
  const world = new World({ seed: def.seed, width: def.mapWidth, height: def.mapHeight });
  prepareScenarioPark(world, def);
  post(world.economy, LedgerCategory.Donations, 7036);
  rollMonth(world.economy);
  world.tick = TICKS_PER_MONTH + 1;
  post(world.economy, LedgerCategory.Donations, 23);

  await startScenario(page, def.name);
  await toolbarAction(page, 'Pause');
  await importWorld(page, serialize(world));
  await toolbarAction(page, 'Finances');
  const finance = page.getByRole('group', { name: 'Finances', exact: true });
  const donations = finance.getByRole('row', { name: /Zoo donations/ });
  const cells = donations.getByRole('cell');
  await expect(cells.nth(0)).toHaveText('$0.23');
  await expect(cells.nth(1)).toHaveText('$70.36');
  await finance.getByRole('button', { name: 'Close Finances' }).click();
  await toolbarAction(page, 'Park');
  const park = page.getByRole('group', { name: 'Park', exact: true });
  await park.getByRole('tab', { name: 'Objectives' }).click();
  for (const display of [page.locator('.objective-strip'), park.getByRole('tabpanel')]) {
    await expect(display).toContainText('$70.36 / $1,250.00');
    await expect(display).toContainText(/this month so far.*\$0\.23/i);
  }
});
