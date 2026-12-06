import type { ControlHint } from './control-hint';
import { element, iconButton } from './dom';
import type { IconName } from './icons';

export interface ToolbarButton {
  id: string;
  icon?: IconName;
  /** Custom inline icon element (e.g. crisp inline SVG for Undo/Redo) instead of a sprite icon. */
  iconElement?: Node;
  label: string;
  caption?: string;
  tooltip?: string;
  /** Optional semantic `data-tool` attribute alongside `data-action`. */
  tool?: string;
  disabledReason?: string;
  onClick(): void;
}

/** Crisp inline SVG curved arrow icon for Undo (counter-clockwise) and Redo (clockwise). */
export function historyArrowSvg(direction: 'undo' | 'redo', size = 20): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ui-icon', 'toolbar-svg-icon', `toolbar-svg-${direction}`);
  const g = document.createElementNS(ns, 'g');
  if (direction === 'redo') g.setAttribute('transform', 'translate(24 0) scale(-1 1)');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute(
    'd',
    'M9.6 5.4L3.7 10.6L9.6 15.8V12.6H13.6C16.3 12.6 17.8 14.2 17.8 16.4C17.8 17.4 17.3 18.4 16.5 19.1C19.2 18.3 20.6 16.2 20.6 13.7C20.6 10.2 17.9 8.2 13.7 8.2H9.6V5.4Z',
  );
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('stroke', 'rgba(255, 250, 236, 0.72)');
  path.setAttribute('stroke-width', '0.75');
  path.setAttribute('stroke-linejoin', 'round');
  g.append(path);
  svg.append(g);
  return svg;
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
        let b: HTMLButtonElement;
        if (item.iconElement) {
          b = element('button', 'toolbar-button');
          b.type = 'button';
          b.setAttribute('aria-label', item.label);
          b.append(item.iconElement);
          const caption = item.caption ?? item.label;
          if (caption) b.append(element('span', 'icon-caption', caption));
          b.addEventListener('click', item.onClick);
        } else {
          b = iconButton(
            item.icon!,
            item.label,
            item.onClick,
            'toolbar-button',
            item.caption ?? item.label,
          );
        }

        b.dataset.action = item.id;
        if (item.tool) b.dataset.tool = item.tool;
        b.setAttribute('aria-pressed', 'false');
        this.hints.watch(b, item.tooltip ?? item.disabledReason ?? item.label, 'below', this.root);
        if (item.disabledReason) {
          b.disabled = true;
          b.title = item.disabledReason;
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

  /** Enables or disables a button and updates its live tooltip & accessible label. */
  setActionState(
    id: string,
    enabled: boolean,
    options: { tooltip: string; ariaLabel?: string },
  ): void {
    const b = this.buttons.get(id);
    if (!b) return;
    b.disabled = !enabled;
    if (options.ariaLabel) b.setAttribute('aria-label', options.ariaLabel);
    this.hints.setText(b, options.tooltip);
    if (enabled) {
      b.removeAttribute('title');
    } else {
      this.hints.dismissIf(b);
      b.title = options.tooltip;
    }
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
