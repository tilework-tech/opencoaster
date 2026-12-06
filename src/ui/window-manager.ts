import { button, element, iconButton } from './dom';
import type { IconName } from './icons';
import {
  MOBILE_QUERY,
  MIN_WINDOW_HEIGHT,
  cascadePosition,
  clampPosition,
  overlaps,
  positionAwayFromPoint,
} from './window-layout';
import type { DesktopArea, Point, WindowBounds, WindowPlacement } from './window-layout';

const TOP_CHROME = '.game-toolbar, .camera-compass, .objective-strip, .hud, .park-incidents';
const BOTTOM_CHROME = '.status-left, .status-right';

let activeDragCount = 0;

/** True while any desktop floating window is actively being dragged or resized. */
export function isAnyWindowDragging(): boolean {
  return activeDragCount > 0;
}

function windowBounds(rect: DOMRect): WindowBounds {
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

/** Selects the title-bar and body colour scheme. */
export type WindowKind =
  'ride' | 'park' | 'finance' | 'guest' | 'staff' | 'research' | 'map' | 'build' | 'tool' | 'zoo';

export interface TabSpec {
  id: string;
  label: string;
  icon?: IconName;
  textOnly?: boolean;
}

export interface WindowSpec {
  id: string;
  title: string;
  kind: WindowKind;
  tabs?: readonly TabSpec[];
  /** Desktop width in px. */
  width?: number;
  onClose?(): void;
  onTab?(tabId: string): void;
}

/** A floating window: bevelled title bar with pin and close, optional tab strip, one pane per tab. */
export class UiWindow {
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  readonly header: HTMLElement;
  readonly panes = new Map<string, HTMLElement>();
  private readonly titleText: HTMLElement;
  private readonly pinButton: HTMLButtonElement;
  private readonly tabButtons = new Map<string, HTMLButtonElement>();
  private tab = '';
  pinned = false;

  constructor(
    readonly spec: WindowSpec,
    manager: WindowManager,
  ) {
    this.root = element('section', `ui-window kind-${spec.kind}`);
    this.root.dataset.panel = spec.id;
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', spec.title);
    if (spec.width) this.root.style.setProperty('--w', `${spec.width}px`);

    const header = (this.header = element('header', 'ui-titlebar'));
    this.titleText = element('strong', 'ui-title', spec.title);
    const pin = (this.pinButton = iconButton(
      'pin',
      `Pin ${spec.title}`,
      () => this.setPinned(!this.pinned),
      'ui-titlebtn',
      undefined,
      16,
    ));
    pin.setAttribute('aria-pressed', 'false');
    pin.dataset.action = `pin-${spec.id}`;
    const close = iconButton(
      'close',
      `Close ${spec.title}`,
      () => manager.close(spec.id),
      'ui-titlebtn',
      undefined,
      16,
    );
    close.dataset.action = `close-${spec.id}`;
    header.append(this.titleText, pin, close);
    const resize = element('button', 'ui-resize-handle', '◢');
    resize.type = 'button';
    resize.setAttribute('aria-label', `Resize ${spec.title} window`);
    resize.dataset.action = `resize-${spec.id}`;
    resize.addEventListener('pointerdown', (event) => {
      if (manager.mobile || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      resize.setPointerCapture(event.pointerId);
      const rect = this.root.getBoundingClientRect();
      this.root.classList.add('dragging');
      activeDragCount++;
      let rafId = 0;
      let pendingW = rect.width;
      let pendingH = rect.height;
      let hasPending = false;
      const applySize = (): void => {
        rafId = 0;
        if (!hasPending) return;
        hasPending = false;
        this.root.style.setProperty('--w', `${pendingW}px`);
        this.root.style.setProperty('--h', `${pendingH}px`);
      };
      const move = (next: PointerEvent): void => {
        pendingW = Math.max(
          220,
          Math.min(window.innerWidth - rect.left - 4, rect.width + next.clientX - event.clientX),
        );
        pendingH = Math.min(
          manager.bottom - rect.top - 4,
          Math.max(MIN_WINDOW_HEIGHT, rect.height + next.clientY - event.clientY),
        );
        hasPending = true;
        if (!rafId) rafId = requestAnimationFrame(applySize);
      };
      const end = (): void => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        applySize();
        this.root.classList.remove('dragging');
        activeDragCount = Math.max(0, activeDragCount - 1);
        resize.removeEventListener('pointermove', move);
        resize.removeEventListener('pointerup', end);
        resize.removeEventListener('pointercancel', end);
      };
      resize.addEventListener('pointermove', move);
      resize.addEventListener('pointerup', end);
      resize.addEventListener('pointercancel', end);
    });

    this.body = element('div', 'ui-body');
    if (spec.tabs?.length) {
      const strip = element('div', 'ui-tabs');
      strip.setAttribute('role', 'tablist');
      for (const tab of spec.tabs) {
        const select = () => this.showTab(tab.id);
        const control = tab.textOnly
          ? button(tab.label, select, 'ui-tab ui-tab-text')
          : iconButton(tab.icon ?? 'info', tab.label, select, 'ui-tab');
        control.setAttribute('role', 'tab');
        control.dataset.tab = tab.id;
        this.tabButtons.set(tab.id, control);
        strip.append(control);
        const pane = element('div', 'ui-pane');
        pane.dataset.tab = tab.id;
        pane.setAttribute('role', 'tabpanel');
        this.panes.set(tab.id, pane);
        this.body.append(pane);
      }
      this.root.append(header, strip, this.body, resize);
      this.showTab(spec.tabs[0].id);
    } else {
      const pane = element('div', 'ui-pane active');
      this.panes.set('main', pane);
      this.body.append(pane);
      this.root.append(header, this.body, resize);
    }
    manager.attachDrag(this, header);
  }

  get activeTab(): string {
    return this.tab;
  }

  pane(id = 'main'): HTMLElement {
    const pane = this.panes.get(id);
    if (!pane) throw new Error(`Window ${this.spec.id} has no pane ${id}`);
    return pane;
  }

  setTabVisible(id: string, visible: boolean): void {
    const button = this.tabButtons.get(id);
    if (!button || button.hidden === !visible) return;
    button.hidden = !visible;
    if (!visible && this.tab === id) {
      for (const [next, tab] of this.tabButtons) {
        if (!tab.hidden) {
          this.showTab(next);
          break;
        }
      }
    }
  }

  setTitle(title: string): void {
    if (this.titleText.textContent !== title) this.titleText.textContent = title;
  }

  showTab(id: string): void {
    if (!this.panes.has(id)) return;
    this.tab = id;
    for (const [paneId, pane] of this.panes) pane.classList.toggle('active', paneId === id);
    for (const [tabId, button] of this.tabButtons) {
      button.setAttribute('aria-selected', String(tabId === id));
      button.classList.toggle('active', tabId === id);
    }
    this.spec.onTab?.(id);
  }

  setPinned(pinned: boolean): void {
    this.pinned = pinned;
    this.root.classList.toggle('pinned', pinned);
    this.pinButton.setAttribute('aria-pressed', String(pinned));
  }
}

/** Owns every open window: stacking order, dragging, and the mobile bottom-sheet layout. */
export class WindowManager {
  readonly layer: HTMLElement;
  private readonly windows = new Map<string, UiWindow>();
  private readonly media = window.matchMedia(MOBILE_QUERY);
  private readonly lifecycle = new AbortController();
  private readonly chromeResize = new ResizeObserver(() => this.relayout());
  private readonly chromeMutation = new MutationObserver(() => this.observeChrome());
  private topChrome: Element[] = [];
  private bottomChrome: Element[] = [];
  private area: DesktopArea = {
    width: window.innerWidth,
    height: window.innerHeight,
    top: 0,
    bottom: 0,
  };
  private z = 10;
  private opened = 0;
  private readonly positions = new Map<string, { x: number; y: number }>();
  private pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };

  constructor(private readonly parent: HTMLElement) {
    this.layer = element('div', 'ui-windows');
    parent.append(this.layer);
    const signal = this.lifecycle.signal;
    this.media.addEventListener('change', () => this.relayout(true), { signal });
    window.addEventListener('resize', () => this.relayout(true), { signal });
    for (const event of ['pointermove', 'pointerdown'] as const) {
      window.addEventListener(
        event,
        (pointer) => {
          this.pointer = { x: pointer.clientX, y: pointer.clientY };
        },
        { signal },
      );
    }
    this.chromeMutation.observe(parent, {
      attributes: true,
      attributeFilter: ['class'],
      childList: true,
    });
    this.observeChrome();
  }

  get mobile(): boolean {
    return this.media.matches;
  }

  get bottom(): number {
    return this.area.height - this.area.bottom;
  }

  get(id: string): UiWindow | undefined {
    return this.windows.get(id);
  }

  ids(): string[] {
    return [...this.windows.keys()];
  }

  /** Opens the window, or raises it when already open. */
  open(spec: WindowSpec): { window: UiWindow; created: boolean } {
    const existing = this.windows.get(spec.id);
    if (existing) {
      this.focus(existing);
      return { window: existing, created: false };
    }
    const win = new UiWindow(spec, this);
    this.windows.set(spec.id, win);
    this.layer.append(win.root);
    const index = this.opened++;
    const remembered = this.positions.get(spec.id);
    const openingPointer = this.pointer;
    const place = (): void => {
      if (!win.root.isConnected || this.mobile) return;
      this.measureDesktopArea();
      win.root.style.removeProperty('--open-height');
      const bounds = win.root.getBoundingClientRect();
      const minimumSpace =
        Number.parseFloat(getComputedStyle(win.root).getPropertyValue('--window-min-space')) ||
        MIN_WINDOW_HEIGHT;
      const size = {
        width: bounds.width || spec.width || 340,
        // The vertical CSS clamp reserves space for each pane to grow after opening.
        height: Math.max(bounds.height || 260, minimumSpace),
      };
      const occupied: WindowBounds[] = [];
      const titles: WindowBounds[] = [];
      for (const other of this.windows.values()) {
        if (other === win) continue;
        const body = windowBounds(other.root.getBoundingClientRect());
        occupied.push(body);
        titles.push(other.pinned ? body : windowBounds(other.header.getBoundingClientRect()));
      }
      const toolStatus = this.parent.querySelector('.tool-status')?.getBoundingClientRect();
      if (toolStatus?.width && toolStatus.height) occupied.push(windowBounds(toolStatus));
      const rememberedAt = remembered
        ? clampPosition(remembered.x, remembered.y, size, this.area)
        : undefined;
      const at: WindowPlacement =
        rememberedAt && !occupied.some((rect) => overlaps({ ...rememberedAt, ...size }, rect))
          ? rememberedAt
          : positionAwayFromPoint(
              cascadePosition(index, this.area, size.width),
              size,
              openingPointer,
              this.area,
              occupied,
              titles,
              Math.max(110, Math.ceil(bounds.height)),
            );
      this.setPosition(win, at);
      this.updateMaxHeight(win, at.y);
      if (at.height !== undefined) win.root.style.setProperty('--open-height', `${at.height}px`);
    };
    place();
    win.root.addEventListener('pointerdown', () => this.focus(win, true), true);
    this.focus(win);
    requestAnimationFrame(() => requestAnimationFrame(place));
    return { window: win, created: true };
  }

  close(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    if (!this.mobile) {
      this.positions.set(id, {
        x: Number.parseFloat(win.root.style.getPropertyValue('--x')),
        y: Number.parseFloat(win.root.style.getPropertyValue('--y')),
      });
    }
    this.windows.delete(id);
    win.root.remove();
    win.spec.onClose?.();
    this.relayout();
  }

  toggle(spec: WindowSpec): boolean {
    if (this.windows.has(spec.id)) {
      this.close(spec.id);
      return false;
    }
    this.open(spec);
    return true;
  }

  closeUnpinned(): void {
    for (const [id, win] of [...this.windows]) if (!win.pinned) this.close(id);
  }

  dispose(): void {
    this.chromeMutation.disconnect();
    this.chromeResize.disconnect();
    this.lifecycle.abort();
    this.layer.remove();
    this.windows.clear();
  }

  focus(win: UiWindow, preserveCollapsed = false): void {
    const wasCollapsed = preserveCollapsed && win.root.classList.contains('collapsed');
    win.root.style.zIndex = String(win.pinned ? 1000 + ++this.z : ++this.z);
    for (const other of this.windows.values()) other.root.classList.toggle('front', other === win);
    if (this.mobile) this.relayout();
    if (wasCollapsed && !win.pinned) win.root.classList.add('collapsed');
  }

  attachDrag(win: UiWindow, handle: HTMLElement): void {
    handle.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      if (this.mobile) return;
      event.preventDefault();
      const rect = win.root.getBoundingClientRect();
      const grabX = event.clientX - rect.left;
      const grabY = event.clientY - rect.top;
      handle.setPointerCapture(event.pointerId);
      win.root.classList.add('dragging');
      activeDragCount++;
      let rafId = 0;
      let pending: Point | null = null;
      let lastApplied: Point = { x: rect.left, y: rect.top };
      const applyDrag = (): void => {
        rafId = 0;
        if (!pending) return;
        lastApplied = pending;
        pending = null;
        this.setPosition(win, lastApplied);
      };
      const move = (e: PointerEvent): void => {
        pending = clampPosition(e.clientX - grabX, e.clientY - grabY, rect, this.area);
        if (!rafId) rafId = requestAnimationFrame(applyDrag);
      };
      const end = (): void => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        applyDrag();
        win.root.classList.remove('dragging');
        activeDragCount = Math.max(0, activeDragCount - 1);
        this.updateMaxHeight(win, lastApplied.y);
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
    handle.addEventListener('click', (event) => {
      if (!this.mobile || (event.target as HTMLElement).closest('button')) return;
      win.root.classList.toggle('collapsed');
    });
  }

  private setPosition(win: UiWindow, at: Point): void {
    win.root.style.setProperty('--x', `${at.x}px`);
    win.root.style.setProperty('--y', `${at.y}px`);
  }

  private updateMaxHeight(win: UiWindow, y: number): void {
    const clampedTop = Math.max(this.area.top, Math.round(y));
    win.root.style.setProperty(
      '--window-max-height',
      `calc(100dvh - ${clampedTop}px - var(--window-bottom-inset))`,
    );
  }

  private observeChrome(): void {
    this.topChrome = [...this.parent.querySelectorAll(TOP_CHROME)];
    this.bottomChrome = [...this.parent.querySelectorAll(BOTTOM_CHROME)];
    for (const element of [...this.topChrome, ...this.bottomChrome])
      this.chromeResize.observe(element);
    this.relayout();
  }

  private measureDesktopArea(): boolean {
    const { innerWidth: width, innerHeight: height } = window;
    let top = 0;
    let bottom = 0;
    for (const element of this.topChrome) {
      if (element.classList.contains('hud') && !this.parent.classList.contains('hud-visible'))
        continue;
      const rect = element.getBoundingClientRect();
      if (rect.height > 0) top = Math.max(top, Math.ceil(rect.bottom) + 6);
    }
    for (const element of this.bottomChrome) {
      const rect = element.getBoundingClientRect();
      if (rect.height > 0) bottom = Math.max(bottom, height - Math.floor(rect.top));
    }
    if (this.area.top !== top) this.layer.style.setProperty('--desktop-window-top', `${top}px`);
    if (this.area.bottom !== bottom)
      this.layer.style.setProperty('--desktop-window-bottom', `${bottom}px`);
    const old = this.area;
    if (old.width === width && old.height === height && old.top === top && old.bottom === bottom)
      return false;
    this.area = { width, height, top, bottom };
    return true;
  }

  /** Mobile: only the front (or pinned) sheet is expanded; desktop: pull strays back on screen. */
  private relayout(force = false): void {
    if (!this.mobile && !this.measureDesktopArea() && !force) return;
    for (const win of this.windows.values()) {
      if (this.mobile) {
        const expanded = win.root.classList.contains('front') || win.pinned;
        if (win.root.classList.contains('front')) win.root.classList.remove('collapsed');
        else win.root.classList.toggle('collapsed', !expanded);
      } else {
        win.root.classList.remove('collapsed');
        const rect = win.root.getBoundingClientRect();
        if (rect.width === 0) continue;
        const at = clampPosition(rect.left, rect.top, rect, this.area);
        this.setPosition(win, at);
        this.updateMaxHeight(win, at.y);
      }
    }
  }
}
