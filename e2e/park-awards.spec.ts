import { serialize } from '../src/save/save';
import { TICKS_PER_MONTH } from '../src/sim/economy/calendar';
import { wildlifePark } from '../src/sim/integration/wildlife-award-fixture';
import { importWorld, startStarterPark, toolbarAction } from './support/park';
import { expect, test } from './support/test';

test('Park Info shows the wildlife award and its remaining term when the park earns it', async ({
  page,
}, testInfo) => {
  const { world } = wildlifePark();
  world.tick = TICKS_PER_MONTH - 240;
  await startStarterPark(page);
  await importWorld(page, serialize(world));
  await toolbarAction(page, 'Park');
  const park = page.getByRole('group', { name: 'Park', exact: true });
  await park.getByRole('tab', { name: 'Awards' }).click();
  const badge = park.getByRole('listitem').filter({ hasText: 'Best Wildlife Reserve' });
  await expect(badge).toBeVisible({ timeout: 20_000 });
  await expect(badge).toContainText('5 months remaining');
  await testInfo.attach('Park Info wildlife award badge', {
    body: await park.screenshot(),
    contentType: 'image/png',
  });

  await page.getByRole('button', { name: 'Recent messages' }).click();
  await expect(page.getByRole('group', { name: 'Recent messages', exact: true })).toContainText(
    'Best Wildlife Reserve',
  );
});
