import type { Stats } from '../worker/protocol';
import type { Snapshot } from '../worker/snapshot';
import type { ControlHint } from './control-hint';
import { lightingPresetLabel, type LightingPreset } from './display-options';
import { element, gauge, setText } from './dom';
import { formatDate, formatMoney } from './format';
import { icon } from './icons';
import type { IconName } from './icons';
import type { NewsItem } from './news';
import { MAX_PARK_RATING } from './windows/park-window';

export interface StatusBarActions {
  openFinance(): void;
  openGuests(): void;
  openPark(): void;
  openNews(): void;
  /** Called with the clicked message so the camera/ride window can follow it. */
  followNews(item: NewsItem): void;
  dismissMessage(): void;
  cycleLighting?: () => void;
}

function lightingIconSvg(preset: LightingPreset): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  if (preset === 'day') {
    path.setAttribute(
      'd',
      'M10 6.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6ZM10 1.8v2.2m0 12v2.2M1.8 10H4m12 0h2.2M4.2 4.2l1.6 1.6m8.4 8.4 1.6 1.6M15.8 4.2l-1.6 1.6m-8.4 8.4-1.6 1.6',
    );
    path.setAttribute('fill', '#f5b82e');
    path.setAttribute('stroke', '#9a5b08');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-linecap', 'round');
  } else if (preset === 'golden-hour') {
    path.setAttribute(
      'd',
      'M2.5 14.5h15M5.2 14.5a4.8 4.8 0 0 1 9.6 0M10 4.2v2.4M4.8 7.2l1.7 1.7M15.2 7.2l-1.7 1.7',
    );
    path.setAttribute('fill', '#ff9838');
    path.setAttribute('stroke', '#9c3e08');
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linecap', 'round');
  } else if (preset === 'night') {
    path.setAttribute(
      'd',
      'M13.6 12.6A5.6 5.6 0 0 1 7.4 4.2a6.2 6.2 0 1 0 8.4 8.4 5.5 5.5 0 0 1-2.2 0Z',
    );
    path.setAttribute('fill', '#ffd86b');
    path.setAttribute('stroke', '#223366');
    path.setAttribute('stroke-width', '1.2');
    path.setAttribute('stroke-linejoin', 'round');
  } else {
    // Auto day/night cycle: half-sun + crescent badge
    path.setAttribute(
      'd',
      'M10 3.2a6.8 6.8 0 1 0 0 13.6 6.8 6.8 0 0 0 0-13.6Zm0 1.8v10a5 5 0 0 1 0-10Z',
    );
    path.setAttribute('fill', '#436988');
    path.setAttribute('stroke', '#2a4157');
    path.setAttribute('stroke-width', '1.1');
  }
  svg.append(path);
  return svg;
}

const WEATHER: ReadonlyArray<readonly [IconName, string]> = [
  ['sun', 'Sunny'],
  ['cloud', 'Cloudy'],
  ['rain', 'Rain'],
  ['storm', 'Thunderstorm'],
];

/** Bottom bar: cash, guests, park rating, news ticker, date and weather. */
export class StatusBar {
  readonly root: HTMLElement;
  private readonly cash: HTMLButtonElement;
  private readonly guests: HTMLButtonElement;
  private readonly rating: ReturnType<typeof gauge>;
  private readonly ticker: HTMLButtonElement;
  private readonly dismiss: HTMLButtonElement;
  private readonly date: HTMLElement;
  private readonly weather: HTMLElement;
  private readonly lighting: HTMLButtonElement | null;
  private lightingPreset: LightingPreset | null = null;
  private latest: NewsItem | null = null;
  private rendered = false;
  private weatherKind = -1;

  constructor(
    parent: HTMLElement,
    actions: StatusBarActions,
    private readonly hints: ControlHint,
  ) {
    this.root = element('footer', 'status-bar');
    this.root.setAttribute('aria-label', 'Park status');
    const statusBox = element('div', 'status-box status-left');
    const situationBox = element('div', 'status-box status-right');

    this.cash = this.chip('cash', 'Cash', actions.openFinance);
    this.cash.classList.add('status-cash');
    this.guests = this.chip('guests', 'Guests', actions.openGuests);
    this.guests.classList.add('status-guests');
    this.rating = gauge('Rating');
    const ratingButton = element('button', 'status-chip status-rating');
    ratingButton.type = 'button';
    ratingButton.setAttribute('aria-label', 'Park rating');
    ratingButton.addEventListener('click', actions.openPark);
    ratingButton.append(this.rating.row);

    this.ticker = element('button', 'status-ticker');
    this.ticker.type = 'button';
    this.ticker.setAttribute('aria-live', 'polite');
    hints.watch(this.ticker, '', 'above');
    this.ticker.addEventListener('click', () => {
      if (this.latest?.target) actions.followNews(this.latest);
      else actions.openNews();
    });
    this.dismiss = element('button', 'status-ticker-dismiss', '×');
    this.dismiss.type = 'button';
    this.dismiss.title = 'Dismiss message';
    this.dismiss.setAttribute('aria-label', 'Dismiss message');
    this.dismiss.replaceChildren(icon('close', 16));
    this.dismiss.addEventListener('click', actions.dismissMessage);
    let touchStart: { pointerId: number; x: number; y: number } | null = null;
    this.ticker.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'touch') return;
      touchStart = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      this.ticker.setPointerCapture(event.pointerId);
    });
    this.ticker.addEventListener('pointerup', (event) => {
      if (!touchStart || event.pointerId !== touchStart.pointerId) return;
      const deltaX = event.clientX - touchStart.x;
      const deltaY = event.clientY - touchStart.y;
      touchStart = null;
      if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
      event.preventDefault();
      actions.dismissMessage();
    });
    this.ticker.addEventListener('pointercancel', () => {
      touchStart = null;
    });
    const history = element('button', 'status-chip status-news');
    history.type = 'button';
    history.title = 'Recent messages';
    history.setAttribute('aria-label', 'Recent messages');
    history.append(icon('news'));
    history.addEventListener('click', actions.openNews);

    this.date = element('button', 'status-date');
    (this.date as HTMLButtonElement).type = 'button';
    this.date.addEventListener('click', actions.openNews);
    this.weather = element('div', 'status-weather');
    if (actions.cycleLighting) {
      this.lighting = element('button', 'status-lighting');
      this.lighting.type = 'button';
      this.lighting.addEventListener('click', actions.cycleLighting);
      hints.watch(this.lighting, 'Switch lighting (Day / Golden Hour / Night / Auto)', 'above');
      situationBox.append(this.date, this.lighting, this.weather);
    } else {
      this.lighting = null;
      situationBox.append(this.date, this.weather);
    }
    statusBox.append(this.cash, this.guests, ratingButton);
    const message = element('div', 'status-message');
    message.append(this.ticker, this.dismiss, history);
    this.root.append(message, statusBox, situationBox);
    parent.append(this.root);
  }

  setMessage(item: NewsItem | null): void {
    if (this.rendered && item === this.latest) return;
    this.rendered = true;
    this.latest = item;
    this.root.classList.toggle('has-message', item !== null);
    this.ticker.classList.toggle('has-target', !!item?.target);
    this.ticker.dataset.category = item?.category ?? 'park';
    const message = item?.text ?? 'Welcome to your park';
    setText(this.ticker, message);
    this.hints.setText(this.ticker, message);
    this.dismiss.hidden = item === null;
  }

  update(snapshot: Snapshot | null, stats: Stats | null): void {
    if (!snapshot) return;
    const noMoney = snapshot.cheats?.noMoney === true;
    const cashCents = snapshot.park.cash;
    this.cash.lastElementChild!.textContent = noMoney
      ? `${formatMoney(cashCents)} (Free)`
      : formatMoney(cashCents);
    const isNegative = !noMoney && cashCents < 0;
    this.cash.classList.toggle('negative', isNegative);
    this.cash.dataset.tone = noMoney
      ? 'positive'
      : isNegative
        ? 'negative'
        : cashCents < 50_000
          ? 'low'
          : 'positive';
    this.guests.lastElementChild!.textContent = String(stats?.guests ?? snapshot.guests.count);
    const rating = snapshot.scenario.parkRating;
    const ratingTone =
      rating <= 0 ? 'neutral' : rating >= 600 ? 'good' : rating >= 350 ? 'warn' : 'bad';
    this.rating.set(rating / MAX_PARK_RATING, String(rating), ratingTone);
    setText(this.date, formatDate(snapshot.tick));
    this.date.dataset.tick = String(snapshot.tick);
    if (snapshot.weather.kind !== this.weatherKind) {
      this.weatherKind = snapshot.weather.kind;
      const [name, label] = WEATHER[snapshot.weather.kind] ?? WEATHER[0];
      this.weather.replaceChildren(icon(name, 16));
      this.weather.title = label;
      this.weather.setAttribute('aria-label', label);
    }
    this.weather.dataset.temperature = `${snapshot.weather.temperature}°C`;
  }

  setLightingPreset(preset: LightingPreset): void {
    if (!this.lighting || this.lightingPreset === preset) return;
    this.lightingPreset = preset;
    this.lighting.dataset.preset = preset;
    const label = lightingPresetLabel(preset);
    const tip = `Lighting: ${label} (click to cycle)`;
    this.lighting.title = tip;
    this.lighting.setAttribute('aria-label', tip);
    this.hints.setText(this.lighting, tip);
    this.lighting.replaceChildren(lightingIconSvg(preset));
  }

  dispose(): void {
    this.root.remove();
  }

  private chip(name: IconName, label: string, click: () => void): HTMLButtonElement {
    const chip = element('button', 'status-chip');
    chip.type = 'button';
    chip.setAttribute('aria-label', label);
    chip.title = label;
    chip.append(icon(name, 16), element('span', 'status-value'));
    chip.addEventListener('click', click);
    return chip;
  }
}
