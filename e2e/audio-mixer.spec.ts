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

test('the audio mixer restores independent levels, music toggles and mute after reload', async ({
  page,
}) => {
  await startStarterPark(page);
  const mixer = await openMixer(page);

  // Classic RCT2 defaults: Ride music is enabled, global Park background music is off.
  const rideMusic = mixer.getByRole('checkbox', { name: 'Ride music', exact: true });
  const parkMusic = mixer.getByRole('checkbox', { name: 'Park background music', exact: true });
  await expect(rideMusic).toBeChecked();
  await expect(parkMusic).not.toBeChecked();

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
  await rideMusic.uncheck();
  await parkMusic.check();
  await mixer.getByRole('checkbox', { name: 'Mute audio' }).check();

  await startStarterPark(page);
  const restored = await openMixer(page);
  const mute = restored.getByRole('checkbox', { name: 'Mute audio' });
  await expect(mute).toBeChecked();
  await expect(
    restored.getByRole('checkbox', { name: 'Ride music', exact: true }),
  ).not.toBeChecked();
  await expect(
    restored.getByRole('checkbox', { name: 'Park background music', exact: true }),
  ).toBeChecked();
  await mute.uncheck();
  for (const [bus, value] of Object.entries(levels)) {
    await expect(restored.getByRole('slider', { name: `${bus} volume`, exact: true })).toHaveValue(
      value,
    );
  }
});

test('the title waits for a trusted gesture, plays the title theme, and silences global park music on entering a park', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const OriginalAudioContext = window.AudioContext;
    const targets: Array<{ gain: GainNode; lastTarget: number; isParkTheme: boolean }> = [];
    (window as unknown as { __parkThemeGain?: () => number }).__parkThemeGain = () => {
      const entry = targets.find((t) => t.isParkTheme);
      return entry ? entry.lastTarget : -1;
    };
    window.AudioContext = class extends OriginalAudioContext {
      constructor() {
        super();
        const reportState = () => (document.documentElement.dataset.audioState = this.state);
        this.addEventListener('statechange', reportState);
        reportState();
      }
      override createGain(): GainNode {
        const gain = super.createGain();
        const entry = { gain, lastTarget: gain.gain.value, isParkTheme: false };
        targets.push(entry);
        const origSetTarget = gain.gain.setTargetAtTime.bind(gain.gain);
        gain.gain.setTargetAtTime = (target: number, startTime: number, timeConstant: number) => {
          entry.lastTarget = target;
          return origSetTarget(target, startTime, timeConstant);
        };
        const valueDesc = Object.getOwnPropertyDescriptor(AudioParam.prototype, 'value');
        if (valueDesc?.get && valueDesc?.set) {
          Object.defineProperty(gain.gain, 'value', {
            get: () => valueDesc.get!.call(gain.gain),
            set: (v: number) => {
              entry.lastTarget = v;
              valueDesc.set!.call(gain.gain, v);
            },
          });
        }
        return gain;
      }
      override createBufferSource(): AudioBufferSourceNode {
        const src = super.createBufferSource();
        const origConnect = src.connect.bind(src);
        src.connect = ((dest: AudioNode, ...rest: unknown[]) => {
          // The title/park theme is the longest looping buffer (>20s) connected directly to its GainNode.
          const entry = targets.find((t) => t.gain === dest);
          if (entry && src.buffer && src.buffer.duration > 20) {
            entry.isParkTheme = true;
          }
          return (origConnect as (...args: unknown[]) => AudioNode)(dest, ...rest);
        }) as AudioBufferSourceNode['connect'];
        return src;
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

  // Title theme plays while on the title screen.
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (window as unknown as { __parkThemeGain: () => number }).__parkThemeGain(),
      ),
    )
    .toBeGreaterThan(0);

  // Entering a park fades global park background music to 0 by default.
  await page
    .locator('.scenario-card')
    .filter({ hasText: 'Starter Park' })
    .getByRole('button', { name: 'Start', exact: true })
    .click();
  await expect(page.locator('.game-toolbar')).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (window as unknown as { __parkThemeGain: () => number }).__parkThemeGain(),
      ),
    )
    .toBe(0);

  // Enabling Park background music in Sound settings brings it back immediately.
  const mixer = await openMixer(page);
  await mixer.getByRole('checkbox', { name: 'Park background music', exact: true }).check();
  await expect
    .poll(async () =>
      page.evaluate(() =>
        (window as unknown as { __parkThemeGain: () => number }).__parkThemeGain(),
      ),
    )
    .toBeGreaterThan(0);
});
