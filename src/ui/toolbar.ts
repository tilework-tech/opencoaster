import type { ControlHint } from './control-hint';
import { element, iconButton } from './dom';
import type { IconName } from './icons';

export interface ToolbarButton {
  id: string;
  icon: IconName;
  label: string;
  caption?: string;
  tooltip?: string;
  disabledReason?: string;
  onClick(): void;
}

/** A toolbar slot filled by a custom control, e.g. the speed selector. */
export interface ToolbarControl {
  id: string;
  control: HTMLElement;
}

export type ToolbarItem = ToolbarButton | ToolbarControl;

/** Top bar. Left: game controls. Right: construction and information windows. */
export class Toolbar {
  readonly root: HTMLElement;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly actionsButton: HTMLButtonElement;
  private readonly menu: HTMLElement;
  private readonly compass: HTMLElement;
  private readonly scrollObserver: ResizeObserver;
  private readonly onScroll = (): void => this.syncScrollFade();

  constructor(
    parent: HTMLElement,
    left: readonly ToolbarItem[],
    right: readonly ToolbarItem[],
    private readonly hints: ControlHint,
  ) {
    this.root = element('nav', 'game-toolbar');
    this.root.setAttribute('aria-label', 'Park controls');
    this.actionsButton = element('button', 'toolbar-actions', 'Actions');
    this.actionsButton.type = 'button';
    this.actionsButton.setAttribute('aria-expanded', 'false');
    this.actionsButton.addEventListener('click', () => this.toggleMenu());
    this.menu = element('div', 'toolbar-menu');
    this.menu.id = 'toolbar-actions-menu';
    this.actionsButton.setAttribute('aria-controls', this.menu.id);
    const leftGroup = element('div', 'toolbar-group toolbar-left');
    const rightGroup = element('div', 'toolbar-group toolbar-right');
    for (const [group, items] of [
      [leftGroup, left],
      [rightGroup, right],
    ] as const) {
      for (const item of items) {
        if ('control' in item) {
          item.control.dataset.action = item.id;
          for (const button of item.control.querySelectorAll<HTMLButtonElement>('button[title]'))
            this.hints.watch(button, button.title, 'below', this.root);
          group.append(item.control);
          continue;
        }
        const b = iconButton(
          item.icon,
          item.label,
          item.onClick,
          'toolbar-button',
          item.caption ?? item.label,
        );

        b.dataset.action = item.id;
        b.setAttribute('aria-pressed', 'false');
        if (item.disabledReason) {
          b.disabled = true;
          b.title = item.disabledReason;
        } else {
          this.hints.watch(b, item.tooltip ?? item.label, 'below', this.root);
        }
        this.buttons.set(item.id, b);
        b.addEventListener('click', () => this.closeMenu());
        group.append(b);
      }
    }
    this.menu.append(leftGroup, rightGroup);
    this.compass = element('div', 'camera-compass');
    this.compass.setAttribute('role', 'img');
    this.compass.setAttribute('aria-label', 'North is up');
    this.compass.append(
      element('span', 'camera-compass-arrow', '↑'),
      element('span', undefined, 'N'),
    );
    this.root.append(this.actionsButton, this.menu, this.compass);
    parent.append(this.root);
    this.menu.addEventListener('scroll', this.onScroll, { passive: true });
    this.scrollObserver = new ResizeObserver(this.onScroll);
    this.scrollObserver.observe(this.menu);
    this.syncScrollFade();
  }

  private syncScrollFade(): void {
    const left = this.menu.scrollLeft > 4;
    const right = this.menu.scrollLeft + this.menu.clientWidth < this.menu.scrollWidth - 4;
    this.root.classList.toggle('can-scroll-left', left);
    this.root.classList.toggle('can-scroll-right', right);
  }

  private toggleMenu(): void {
    const open = this.actionsButton.getAttribute('aria-expanded') !== 'true';
    this.actionsButton.setAttribute('aria-expanded', String(open));
    this.menu.classList.toggle('open', open);
  }

  private closeMenu(): void {
    this.actionsButton.setAttribute('aria-expanded', 'false');
    this.menu.classList.remove('open');
  }

  setPressed(id: string, pressed: boolean): void {
    this.buttons.get(id)?.setAttribute('aria-pressed', String(pressed));
  }

  /** Shows or clears a live status indicator badge on a toolbar button (e.g. Multiplayer live dot or View filter count). */
  setBadge(id: string, state: 'idle' | 'live' | 'warn', tooltip?: string, count?: number): void {
    const b = this.buttons.get(id);
    if (!b) return;
    if (state === 'idle') {
      delete b.dataset.badge;
      delete b.dataset.badgeCount;
    } else {
      b.dataset.badge = state;
      if (count !== undefined && count > 0) b.dataset.badgeCount = String(count);
      else delete b.dataset.badgeCount;
    }
    if (tooltip) this.hints.setText(b, tooltip);
  }

  setRotation(rotation: number): void {
    const direction = ((rotation % 4) + 4) % 4;
    const names = ['up', 'right', 'down', 'left'];
    this.compass.setAttribute('aria-label', `North is ${names[direction]}`);
    this.compass.dataset.rotation = String(direction);
    const arrow = this.compass.firstElementChild as HTMLElement | null;
    if (arrow) arrow.style.transform = `rotate(${direction * 90}deg)`;
  }

  /** Replaces a button's icon and name, e.g. Pause ↔ Resume. */
  relabel(id: string, label: string, icon: Node, caption?: string, tooltip = label): void {
    const b = this.buttons.get(id);
    if (!b) return;
    this.hints.setText(b, tooltip);
    b.setAttribute('aria-label', label);
    b.replaceChildren(icon);
    if (caption) b.append(element('span', 'icon-caption', caption));
  }

  dispose(): void {
    this.menu.removeEventListener('scroll', this.onScroll);
    this.scrollObserver.disconnect();
    this.root.remove();
  }
}
