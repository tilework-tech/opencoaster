import { element, setText } from './dom';

interface Hint {
  text: string;
  side: 'above' | 'below';
  boundary: HTMLElement;
}

/** One shared tooltip for the park toolbar and status ticker. */
export class ControlHint {
  private readonly root = element('div', 'control-hint');
  private readonly hints = new Map<HTMLButtonElement, Hint>();
  private readonly lifecycle = new AbortController();
  private active: HTMLButtonElement | null = null;
  private focused: HTMLButtonElement | null = null;
  private hovered: HTMLButtonElement | null = null;

  constructor(parent: HTMLElement) {
    this.root.id = 'park-control-hint';
    this.root.hidden = true;
    this.root.setAttribute('role', 'tooltip');
    parent.append(this.root);
    const signal = this.lifecycle.signal;
    this.root.addEventListener(
      'pointerleave',
      (event) => {
        if (event.relatedTarget instanceof Node && this.active?.contains(event.relatedTarget))
          return;
        this.hovered = null;
        this.showFocused();
      },
      { signal },
    );
    window.addEventListener('resize', () => this.dismiss(), { signal });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !this.active || !this.root.getClientRects().length) return;
        this.dismiss();
        event.preventDefault();
        event.stopPropagation();
      },
      { capture: true, signal },
    );
  }

  watch(
    button: HTMLButtonElement,
    text: string,
    side: Hint['side'],
    boundary: HTMLElement = button,
  ): void {
    this.hints.set(button, { text, side, boundary });
    button.removeAttribute('title');
    const signal = this.lifecycle.signal;
    button.addEventListener(
      'pointerenter',
      (event) => {
        if (event.pointerType === 'touch') return;
        this.hovered = button;
        this.show(button);
      },
      { signal },
    );
    button.addEventListener(
      'pointerleave',
      (event) => {
        if (this.hovered !== button || event.relatedTarget === this.root) return;
        this.hovered = null;
        this.showFocused();
      },
      { signal },
    );
    button.addEventListener(
      'focus',
      () => {
        this.focused = button;
        this.show(button);
      },
      { signal },
    );
    button.addEventListener(
      'blur',
      () => {
        if (this.focused === button) this.focused = null;
        if (this.hovered) this.show(this.hovered);
        else this.hide();
      },
      { signal },
    );
    button.addEventListener('click', () => this.dismiss(), { signal });
  }

  setText(button: HTMLButtonElement, text: string): void {
    const hint = this.hints.get(button);
    if (!hint || hint.text === text) return;
    hint.text = text;
    if (this.active === button) this.show(button);
  }

  /** Dismisses the tooltip if it is currently anchored to `button` (e.g. when disabled). */
  dismissIf(button: HTMLButtonElement): void {
    if (this.active === button) this.dismiss();
  }

  dispose(): void {
    this.dismiss();
    this.lifecycle.abort();
    this.root.remove();
  }

  private show(button: HTMLButtonElement): void {
    const hint = this.hints.get(button);
    if (!hint) return;
    if (this.active !== button) this.hide();
    this.active = button;
    this.root.dataset.side = hint.side;
    this.root.hidden = false;
    setText(this.root, hint.text);
    button.setAttribute('aria-describedby', this.root.id);
    const rect = button.getBoundingClientRect();
    const boundary = hint.boundary.getBoundingClientRect();
    const left = rect.left + (rect.width - this.root.offsetWidth) / 2;
    this.root.style.left = `${Math.max(4, Math.min(window.innerWidth - this.root.offsetWidth - 4, left))}px`;
    const top =
      hint.side === 'below'
        ? Math.max(boundary.bottom, rect.bottom) + 4
        : rect.top - this.root.offsetHeight - 4;
    this.root.style.top = `${Math.max(4, top)}px`;
  }

  private showFocused(): void {
    if (this.focused) this.show(this.focused);
    else this.hide();
  }

  private dismiss(): void {
    this.focused = null;
    this.hovered = null;
    this.hide();
  }

  private hide(): void {
    this.active?.removeAttribute('aria-describedby');
    this.active = null;
    this.root.hidden = true;
  }
}
