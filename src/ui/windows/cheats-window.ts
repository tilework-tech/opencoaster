import { TimeOfDayFreeze } from '../../sim/core/cheats';
import { FeedbackDomain } from '../../sim/core/feedback';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import { WeatherKind } from '../../sim/weather/weather';
import { RIDE_INFO_STRIDE, RideInfo } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { button, element, setText } from '../dom';
import { formatMoney } from '../format';
import { GAME_SPEEDS } from '../settings';
import type { GameSpeed } from '../settings';
import type { UiContext, WindowController } from '../ui-types';
import type { TabSpec } from '../window-manager';

export const CHEATS_TABS: readonly TabSpec[] = [
  { id: 'park', label: 'Park & Build', icon: 'cheats' },
  { id: 'maintenance', label: 'Rides & Guests', icon: 'mechanic' },
  { id: 'climate', label: 'Climate & Time', icon: 'sun' },
];

const WEATHER_CHOICES: ReadonlyArray<readonly [WeatherKind, string]> = [
  [WeatherKind.Sunny, 'Sunny'],
  [WeatherKind.Cloudy, 'Cloudy'],
  [WeatherKind.Rain, 'Rain'],
  [WeatherKind.Storm, 'Storm'],
];

const TIME_CHOICES: ReadonlyArray<readonly [TimeOfDayFreeze, string]> = [
  [TimeOfDayFreeze.None, 'Auto'],
  [TimeOfDayFreeze.Day, 'Day'],
  [TimeOfDayFreeze.GoldenHour, 'Golden Hour'],
  [TimeOfDayFreeze.Night, 'Night'],
];

/** Compact 3-tab Creative / Cheats ("Golden Shovel") power tools floating window. */
export function openCheatsWindow(ctx: UiContext): WindowController {
  const { window: win, created } = ctx.windows.open({
    id: 'cheats',
    title: 'Creative & Cheats',
    kind: 'tool',
    width: 328,
    tabs: CHEATS_TABS,
  });

  if (!created) {
    return (
      (win.root as unknown as { __cheatsController?: WindowController }).__cheatsController ?? {
        update() {},
      }
    );
  }

  const guardBanner = element(
    'p',
    'cheats-guard-banner',
    'Creative & Cheats tools are disabled in multiplayer sessions.',
  );
  guardBanner.hidden = true;

  const feedbackLine = element('p', 'ui-help cheats-feedback');
  feedbackLine.setAttribute('aria-live', 'polite');

  const speedButtons = new Map<GameSpeed, HTMLButtonElement>();
  const weatherButtons = new Map<WeatherKind, HTMLButtonElement>();
  const timeButtons = new Map<TimeOfDayFreeze, HTMLButtonElement>();
  const cheatInputs: Array<HTMLButtonElement | HTMLInputElement> = [];

  const sendCheat = (action: Parameters<typeof ctx.actions.command>[0]) => {
    if (ctx.actions.canUseCheats?.() === false) return;
    ctx.actions.command(action);
  };

  const trackControl = <T extends HTMLButtonElement | HTMLInputElement>(el: T): T => {
    cheatInputs.push(el);
    return el;
  };

  // --- Tab 1: Park & Build ---
  const cashSummary = element('span', 'cheats-stat-pill', '$0.00');
  const cashRow = element('div', 'cheats-section-head');
  cashRow.append(element('span', 'cheats-section-title', 'Park & Money'), cashSummary);

  const add10k = trackControl(
    button(
      '+$10,000',
      () => sendCheat({ type: 'cheat', action: { type: 'addCash', cents: 1_000_000 } }),
      'ui-button cheats-action',
    ),
  );
  const add100k = trackControl(
    button(
      '+$100,000',
      () => sendCheat({ type: 'cheat', action: { type: 'addCash', cents: 10_000_000 } }),
      'ui-button cheats-action',
    ),
  );
  const clearLoan = trackControl(
    button(
      'Clear Loan',
      () => sendCheat({ type: 'cheat', action: { type: 'clearLoan' } }),
      'ui-button cheats-action',
    ),
  );
  const cashButtonsRow = element('div', 'button-row cheats-btn-row');
  cashButtonsRow.append(add10k, add100k, clearLoan);

  const setCashInput = trackControl(element('input', 'cheats-cash-input'));
  setCashInput.type = 'number';
  setCashInput.min = '0';
  setCashInput.max = '10000000';
  setCashInput.step = '1000';
  setCashInput.value = '50000';
  setCashInput.setAttribute('aria-label', 'Set cash amount in dollars');
  const applySetCash = (): void => {
    const dollars = Number(setCashInput.value);
    if (!Number.isFinite(dollars) || dollars < 0) return;
    sendCheat({
      type: 'cheat',
      action: { type: 'setCash', cents: Math.round(dollars * 100) },
    });
  };
  const setCashBtn = trackControl(button('Set Cash', applySetCash, 'ui-button'));
  setCashInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applySetCash();
  });
  const setCashRow = element('div', 'button-row cheats-set-cash-row');
  setCashRow.append(element('span', 'cheats-dollar-prefix', '$'), setCashInput, setCashBtn);

  const noMoneyCheck = trackControl(element('input'));
  noMoneyCheck.type = 'checkbox';
  noMoneyCheck.addEventListener('change', () =>
    sendCheat({
      type: 'cheat',
      action: { type: 'setNoMoney', enabled: noMoneyCheck.checked },
    }),
  );
  const noMoneyLabel = element('label', 'cheats-toggle-row');
  noMoneyLabel.append(noMoneyCheck, element('span', undefined, 'No Money Mode (free building)'));

  const unlockAllBtn = trackControl(
    button(
      'Unlock All Rides, Scenery & Zoo',
      () => sendCheat({ type: 'cheat', action: { type: 'unlockAll' } }),
      'ui-button build-action cheats-wide-btn',
    ),
  );

  // Zero Clearance prominent power toggle
  const zeroClearanceCheck = trackControl(element('input'));
  zeroClearanceCheck.type = 'checkbox';
  zeroClearanceCheck.addEventListener('change', () =>
    sendCheat({
      type: 'cheat',
      action: { type: 'setZeroClearance', enabled: zeroClearanceCheck.checked },
    }),
  );
  const zeroClearancePill = element('span', 'cheats-zc-pill', 'OFF');
  const zeroClearanceCard = element('label', 'cheats-zc-card');
  const zeroClearanceHead = element('div', 'cheats-zc-head');
  zeroClearanceHead.append(
    zeroClearanceCheck,
    element('span', 'cheats-zc-title', 'Zero Clearance'),
    zeroClearancePill,
  );
  const zeroClearanceHint = element(
    'span',
    'cheats-zc-hint',
    'Merge scenery, walls, roofs, paths & tracks freely (Ctrl+Z supported).',
  );
  zeroClearanceCard.append(zeroClearanceHead, zeroClearanceHint);

  // Hyper-Speed selector row
  const speedHead = element('div', 'cheats-section-head');
  speedHead.append(
    element('span', 'cheats-section-title', 'Hyper-Speed'),
    element('span', 'cheats-stat-pill', 'up to 16×'),
  );
  const speedRow = element('div', 'button-row cheats-speed-row');
  for (const speed of GAME_SPEEDS) {
    const b = button(
      `${speed}×`,
      () => ctx.setSpeed?.(speed),
      speed >= 8 ? 'ui-button cheats-hyper-btn' : 'ui-button',
    );
    b.setAttribute('aria-label', `Cheats speed ${speed}×`);
    speedButtons.set(speed, b);
    speedRow.append(b);
  }

  // --- Tab 2: Rides & Guests ---
  const rideCounts = element('span', 'cheats-stat-pill', '0 broken');
  const ridesHead = element('div', 'cheats-section-head');
  ridesHead.append(element('span', 'cheats-section-title', 'Park Maintenance'), rideCounts);

  const fixRidesBtn = trackControl(
    button(
      'Fix All Broken Rides',
      () => sendCheat({ type: 'cheat', action: { type: 'fixAllRides' } }),
      'ui-button cheats-wide-btn',
    ),
  );
  const renewRidesBtn = trackControl(
    button(
      'Renew All Rides (Reset Age & 100% Rel.)',
      () => sendCheat({ type: 'cheat', action: { type: 'renewAllRides' } }),
      'ui-button cheats-wide-btn',
    ),
  );
  const clearLitterBtn = trackControl(
    button(
      'Clear All Litter & Vomit',
      () => sendCheat({ type: 'cheat', action: { type: 'clearAllLitter' } }),
      'ui-button cheats-wide-btn',
    ),
  );

  const guestCountPill = element('span', 'cheats-stat-pill', '0 guests');
  const guestsHead = element('div', 'cheats-section-head');
  guestsHead.append(element('span', 'cheats-section-title', 'Guest Boosts'), guestCountPill);

  const happyGuestsBtn = trackControl(
    button(
      'Make All Guests Happy',
      () => sendCheat({ type: 'cheat', action: { type: 'happyGuests' } }),
      'ui-button cheats-wide-btn',
    ),
  );
  const energyGuestsBtn = trackControl(
    button(
      'Full Guest Energy',
      () => sendCheat({ type: 'cheat', action: { type: 'fullEnergyGuests' } }),
      'ui-button cheats-action',
    ),
  );
  const cashGuestsBtn = trackControl(
    button(
      'Give Guests +$100',
      () => sendCheat({ type: 'cheat', action: { type: 'giveGuestsCash', cents: 10_000 } }),
      'ui-button cheats-action',
    ),
  );
  const guestRow = element('div', 'button-row cheats-btn-row');
  guestRow.append(energyGuestsBtn, cashGuestsBtn);

  // --- Tab 3: Climate & Time ---
  const weatherPill = element('span', 'cheats-stat-pill', 'Sunny');
  const weatherHead = element('div', 'cheats-section-head');
  weatherHead.append(element('span', 'cheats-section-title', 'Weather & Climate'), weatherPill);

  const weatherRow = element('div', 'button-row cheats-btn-row');
  for (const [kind, label] of WEATHER_CHOICES) {
    const b = trackControl(
      button(
        label,
        () => sendCheat({ type: 'cheat', action: { type: 'setWeather', kind } }),
        'ui-button cheats-action',
      ),
    );
    weatherButtons.set(kind, b);
    weatherRow.append(b);
  }
  const freezeWeatherCheck = trackControl(element('input'));
  freezeWeatherCheck.type = 'checkbox';
  freezeWeatherCheck.addEventListener('change', () =>
    sendCheat({
      type: 'cheat',
      action: { type: 'setFreezeWeather', enabled: freezeWeatherCheck.checked },
    }),
  );
  const freezeWeatherLabel = element('label', 'cheats-toggle-row');
  freezeWeatherLabel.append(freezeWeatherCheck, element('span', undefined, 'Freeze Weather'));

  const timePill = element('span', 'cheats-stat-pill', 'Auto');
  const timeHead = element('div', 'cheats-section-head');
  timeHead.append(element('span', 'cheats-section-title', 'Freeze Time of Day'), timePill);

  const timeRow = element('div', 'button-row cheats-btn-row');
  for (const [mode, label] of TIME_CHOICES) {
    const b = trackControl(
      button(
        label,
        () => sendCheat({ type: 'cheat', action: { type: 'setTimeOfDayFreeze', mode } }),
        'ui-button cheats-action',
      ),
    );
    timeButtons.set(mode, b);
    timeRow.append(b);
  }

  if (created) {
    win
      .pane('park')
      .append(
        guardBanner,
        speedHead,
        speedRow,
        zeroClearanceCard,
        cashRow,
        cashButtonsRow,
        setCashRow,
        noMoneyLabel,
        unlockAllBtn,
        feedbackLine,
      );
    win
      .pane('maintenance')
      .append(
        ridesHead,
        fixRidesBtn,
        renewRidesBtn,
        clearLitterBtn,
        guestsHead,
        happyGuestsBtn,
        guestRow,
      );
    win.pane('climate').append(weatherHead, weatherRow, freezeWeatherLabel, timeHead, timeRow);
  }

  let lastFeedbackSeq = -1;
  let lastZc: boolean | null = null;
  let lastNm: boolean | null = null;
  let lastFw: boolean | null = null;

  const controller: WindowController = {
    update(snapshot: Snapshot | null) {
      const blocked = ctx.actions.canUseCheats?.() === false;
      guardBanner.hidden = !blocked;
      for (const ctrl of cheatInputs) ctrl.disabled = blocked;

      const curSpeed = ctx.currentSpeed?.() ?? 1;
      for (const [sp, btn] of speedButtons) {
        btn.setAttribute('aria-pressed', String(sp === curSpeed));
        btn.disabled = ctx.actions.canControlTime?.() === false;
      }

      if (!snapshot) return;
      const cheats = snapshot.cheats;
      const zc = cheats?.zeroClearance === true;
      const nm = cheats?.noMoney === true;
      const fw = cheats?.freezeWeather === true;
      const tod = cheats?.timeOfDayFreeze ?? TimeOfDayFreeze.None;

      if (zc !== lastZc) {
        lastZc = zc;
        zeroClearanceCheck.checked = zc;
      }
      zeroClearanceCard.classList.toggle('is-active', zc);
      setText(zeroClearancePill, zc ? 'ACTIVE' : 'OFF');

      if (nm !== lastNm) {
        lastNm = nm;
        noMoneyCheck.checked = nm;
      }
      setText(
        cashSummary,
        nm ? `${formatMoney(snapshot.park.cash)} · Free` : formatMoney(snapshot.park.cash),
      );
      clearLoan.disabled = blocked || snapshot.park.loan === 0;

      // Count broken rides & litter
      let broken = 0;
      for (let i = 0; i < snapshot.rides.count; i++) {
        const o = i * RIDE_INFO_STRIDE;
        if (
          snapshot.rideInfo[o + RideInfo.State] === RideState.Broken ||
          snapshot.rideInfo[o + RideInfo.Phase] === RidePhase.Broken
        ) {
          broken++;
        }
      }
      setText(rideCounts, `${broken} broken · ${snapshot.litter.count} litter`);
      setText(guestCountPill, `${snapshot.guests.count} guests`);

      const weatherNames = ['Sunny', 'Cloudy', 'Rain', 'Storm'];
      setText(
        weatherPill,
        `${weatherNames[snapshot.weather.kind] ?? 'Sunny'}${fw ? ' (Frozen)' : ''}`,
      );
      if (fw !== lastFw) {
        lastFw = fw;
        freezeWeatherCheck.checked = fw;
      }
      for (const [kind, btn] of weatherButtons) {
        btn.setAttribute('aria-pressed', String(snapshot.weather.kind === kind));
      }

      const timeNames = ['Auto', 'Day', 'Golden Hour', 'Night'];
      setText(timePill, timeNames[tod] ?? 'Auto');
      for (const [mode, btn] of timeButtons) {
        btn.setAttribute('aria-pressed', String(tod === mode));
      }

      if (
        snapshot.feedback.seq !== lastFeedbackSeq &&
        snapshot.feedback.domain === FeedbackDomain.Cheat &&
        snapshot.feedback.detail
      ) {
        lastFeedbackSeq = snapshot.feedback.seq;
        setText(feedbackLine, snapshot.feedback.detail);
      }
    },
  };
  (win.root as unknown as { __cheatsController?: WindowController }).__cheatsController =
    controller;
  return controller;
}
