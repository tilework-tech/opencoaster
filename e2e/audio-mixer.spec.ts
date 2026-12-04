import { expect, test } from './support/test';
import type { Page } from './support/test';
import { startStarterPark, toolbarAction } from './support/park';

test.use({ launchOptions: { args: ['--disable-webgl'] } });

async function openMixer(page: Page) {
  await toolbarAction(page, 'Game options');
  const options = page.locator('[data-panel="options"]');
  await options.getByRole('tab', { name: 'Sound', exact: true }).click();
  return options;
}

test('the audio mixer restores independent levels and mute after reload', async ({ page }) => {
  await startStarterPark(page);
  const mixer = await openMixer(page);
  const master = mixer.getByRole('slider', { name: 'Master volume', exact: true });
  await master.press('Home');
  await expect(master).toHaveValue('0');
  await master.press('ArrowRight');
  await expect(master).toHaveValue('0.05');
  const levels = { Master: '0.35', Music: '0.25', SFX: '0.6', Ambience: '0.45' };
  for (const [bus, value] of Object.entries(levels)) {
    const slider = mixer.getByRole('slider', { name: `${bus} volume`, exact: true });
    await slider.fill(value);
    await expect(slider).toHaveValue(value);
  }
  await mixer.getByRole('checkbox', { name: 'Mute audio' }).check();

  await startStarterPark(page);
  const restored = await openMixer(page);
  const mute = restored.getByRole('checkbox', { name: 'Mute audio' });
  await expect(mute).toBeChecked();
  await mute.uncheck();
  for (const [bus, value] of Object.entries(levels)) {
    await expect(restored.getByRole('slider', { name: `${bus} volume`, exact: true })).toHaveValue(
      value,
    );
  }
});

test('the title waits for a trusted gesture before starting Web Audio', async ({ page }) => {
  await page.addInitScript(() => {
    const OriginalAudioContext = window.AudioContext;
    window.AudioContext = class extends OriginalAudioContext {
      constructor() {
        super();
        const reportState = () => (document.documentElement.dataset.audioState = this.state);
        this.addEventListener('statechange', reportState);
        reportState();
      }
    };
  });
  await page.goto('/');
  const newGame = page.getByRole('button', { name: 'New game' });
  await expect(newGame).toBeVisible();
  await newGame.dispatchEvent('click');
  await expect(page.locator('html')).not.toHaveAttribute('data-audio-state', /.+/);

  await page.reload();
  await newGame.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-audio-state', 'running');
});
