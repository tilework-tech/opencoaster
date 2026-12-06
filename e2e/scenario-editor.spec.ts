import { readFile } from 'node:fs/promises';
import { expect, test } from './support/test';

test('authors, undoes, saves, exports, and plays a custom park in the Isometric Scenario Editor', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.getByRole('button', { name: 'Scenario Editor' }).click();

  // Live isometric editor top wizard bar is visible and title screen is gone.
  const editorBar = page.getByRole('banner', { name: 'Scenario Editor' });
  await expect(editorBar).toBeVisible();
  await expect(page.getByRole('button', { name: '1. Landscape' })).toHaveAttribute(
    'aria-current',
    'step',
  );
  await expect(page.getByRole('button', { name: 'Undo (Ctrl+Z)' })).toBeDisabled();

  // Wait for the live isometric map canvas to be active.
  const canvas = page.locator('#game');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(400);

  // Step 1: Pick a generated landscape preset & sculpt a sheer cliff with the real Land tool ($0).
  await page.getByRole('button', { name: 'New / Terrain Preset…' }).click();
  await page.getByRole('tab', { name: 'Generated Landscape' }).click();
  await page.getByRole('button', { name: /Rolling Hills/ }).click();
  await page.waitForTimeout(300);

  await page.getByRole('button', { name: 'Land (Sloped / Sheer)' }).click();
  const landWindow = page.getByRole('group', { name: 'Land', exact: true });
  await expect(landWindow).toBeVisible();
  await landWindow.getByRole('button', { name: 'Sheer cliffs' }).click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.52, box.y + box.height * 0.56);
  await page.waitForTimeout(200);

  // Step 2: Paint Park Land ownership, test Undo (Ctrl+Z), and place/rotate Park Entrance.
  await page.getByRole('button', { name: '2. Borders & Gate' }).click();
  await expect(page.getByRole('button', { name: 'Park Land (Owned)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const badge = page.locator('[data-role="step2-badge"]');
  await expect(badge).toContainText('Owned:');
  const beforeBadge = await badge.textContent();

  // Paint a strip of Land for Sale so tile count measurably changes, then Undo via Ctrl+Z!
  await page.getByRole('button', { name: 'Land for Sale' }).click();
  await page.getByRole('button', { name: '5×5' }).click();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.54, box.y + box.height * 0.58, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  await expect(page.getByRole('button', { name: 'Undo (Ctrl+Z)' })).toBeEnabled();

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(250);
  await expect(badge).toHaveText(beforeBadge!);

  // Verify Place Park Entrance tool & rotate facing direction with R.
  await page.getByRole('button', { name: 'Place Park Entrance' }).click();
  await expect(page.getByRole('button', { name: /Rotate Gate \(South\)/ })).toBeVisible();
  await page.keyboard.press('r');
  await expect(page.getByRole('button', { name: /Rotate Gate \(West\)/ })).toBeVisible();

  // Step 3: Build Park (Optional) — open Scenery and place a tree for $0.
  await page.getByRole('button', { name: '3. Build Park' }).click();
  await page.getByRole('button', { name: 'Scenery' }).click();
  await expect(page.getByRole('group', { name: 'Scenery', exact: true })).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.48, box.y + box.height * 0.58);
  await page.waitForTimeout(200);

  // Step 4: Rules, Cash & Unlocks.
  await page.getByRole('button', { name: '4. Rules & Cash' }).click();
  await page.getByLabel('Scenario name').fill('Emerald Cliff Oasis');
  await page.getByRole('combobox', { name: 'Objective', exact: true }).selectOption('guests');
  await page.getByLabel('Target guests').fill('222');

  await page.getByRole('tab', { name: 'Finances & Pricing' }).click();
  await page.getByLabel('Starting cash', { exact: true }).fill('4321');

  await page.getByRole('tab', { name: 'Rides & Scenery' }).click();
  await page.getByRole('button', { name: 'Classic Starter' }).click();

  // Step 5: Readiness Checklist, Save to My Scenarios, Export .ocscenario, and Play Now!
  await page.getByRole('button', { name: '5. Save & Play' }).click();
  await expect(page.locator('.iso-check-item.is-ok')).toHaveCount(3);

  await page.getByRole('button', { name: 'Save to My Scenarios' }).click();
  await expect(page.locator('.iso-editor-toast')).toContainText('Emerald Cliff Oasis');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export File (.ocscenario)' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('emerald-cliff-oasis.ocscenario');
  const exportPath = test.info().outputPath('emerald-cliff-oasis.ocscenario');
  await download.saveAs(exportPath);
  const exported = JSON.parse(await readFile(exportPath, 'utf8')) as {
    format: string;
    version: number;
    scenario: { name: string };
    worldSnapshotBase64: string;
  };
  expect(exported.format).toBe('opencoaster-scenario');
  expect(exported.version).toBe(1);
  expect(exported.scenario.name).toBe('Emerald Cliff Oasis');
  expect(exported.worldSnapshotBase64.length).toBeGreaterThan(100);

  // Launch straight into live Day-1 play!
  await page.getByRole('button', { name: 'Play Scenario Now!' }).click();
  await expect(editorBar).toBeHidden();
  await expect(page.getByLabel('Park status')).toContainText('$4,321.00');
  await expect(page.locator('.objective-strip')).toContainText('222');

  // Zoo tools remain enabled in custom scenarios.
  await page.getByRole('button', { name: 'Zoo tools' }).click();
  await expect(
    page.getByRole('group', { name: 'Zoo tools' }).getByRole('button', { name: 'Biome brush' }),
  ).toBeVisible();

  // Return to Title -> New game -> Custom Scenarios tab shows our saved scenario!
  await page.getByRole('button', { name: /Save/i }).click();
  await page.getByRole('button', { name: 'Back to title' }).click();
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('tab', { name: /Custom Scenarios/ }).click();
  await expect(page.getByRole('button', { name: 'Emerald Cliff Oasis' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible();

  expect(errors).toEqual([]);
});
