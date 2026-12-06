import type { Stats } from '../worker/protocol';
import type { Snapshot } from '../worker/snapshot';
import type { ControlHint } from './control-hint';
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
    statusBox.append(this.cash, this.guests, ratingButton);
    situationBox.append(this.date, this.weather);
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
