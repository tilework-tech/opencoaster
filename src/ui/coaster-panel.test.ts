import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { World } from '../sim/core/world';
import { OWNED } from '../sim/map/tile-map';
import { RideType } from '../sim/rides/ride-types';
import { createRide } from '../sim/rides/ride-operations';
import { placeTrack } from '../sim/track/construction';
import { PieceId } from '../sim/track/catalog';
import { Bank, PieceMode, Slope } from '../sim/track/track-types';
import { TRACK_STEPS_PER_LEVEL } from '../sim/core/constants';
import { createSnapshot, writeSnapshot } from '../worker/snapshot';
import { CoasterPanel, rideTrackPalette } from './coaster-panel';
import type { WindowManager } from './window-manager';

class FakeClassList {
  private readonly set = new Set<string>();
  add(...tokens: string[]): void {
    for (const token of tokens) if (token) this.set.add(token);
  }
  remove(...tokens: string[]): void {
    for (const token of tokens) this.set.delete(token);
  }
  toggle(token: string, force?: boolean): boolean {
    const next = force ?? !this.set.has(token);
    if (next) this.set.add(token);
    else this.set.delete(token);
    return next;
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class FakeElement {
  readonly tagName: string;
  readonly classList = new FakeClassList();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Array<(event?: unknown) => void>>();
  hidden = false;
  disabled = false;
  type = '';
  title = '';
  src = '';
  alt = '';
  width = 0;
  height = 0;
  private _textContent = '';
  value = '';
  className = '';

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get textContent(): string {
    if (this.children.length > 0 && !this._textContent) {
      return this.children.map((c) => c.textContent).join('');
    }
    return this._textContent;
  }

  set textContent(v: string) {
    this._textContent = v;
  }

  get options(): FakeOption[] {
    return this.children as unknown as FakeOption[];
  }

  append(...nodes: Array<FakeElement | string>): void {
    for (const node of nodes) {
      if (typeof node === 'string') this._textContent += node;
      else this.children.push(node);
    }
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children.length = 0;
    this.children.push(...nodes);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, fn: (event?: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  click(): void {
    if (this.disabled) return;
    for (const fn of this.listeners.get('click') ?? []) fn({});
  }

  remove(): void {}

  matches(): boolean {
    return false;
  }
}

class FakeOption extends FakeElement {
  constructor(text = '', value = '') {
    super('option');
    this.textContent = text;
    this.value = value;
  }
}

function findAll(root: FakeElement, pred: (el: FakeElement) => boolean): FakeElement[] {
  const out: FakeElement[] = [];
  const walk = (node: FakeElement) => {
    if (pred(node)) out.push(node);
    for (const child of node.children) walk(child);
  };
  walk(root);
  return out;
}

function makePanelHarness(world: World) {
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, mapTiles: 256 });
  const sync = () => writeSnapshot(world, snapshot);
  sync();
  const pane = new FakeElement('div');
  const quickActionsHistory: Array<readonly { id: string; label: string }[]> = [];
  const win = {
    spec: { id: 'construction' },
    pane: () => pane,
    setCollapsed: vi.fn(),
    setCollapsedSummary: vi.fn(),
    setMobileQuickActions: vi.fn((actions: readonly { id: string; label: string }[]) => {
      quickActionsHistory.push(actions);
    }),
  };
  const windows = {
    mobile: false,
    open: vi.fn(() => ({ window: win })),
    close: vi.fn(),
  } as unknown as WindowManager;
  const commands: unknown[] = [];
  const panel = new CoasterPanel(windows, {
    command: (cmd) => commands.push(cmd),
    previewCircuit: async () => null,
    selectTool: vi.fn(),
    snapshot: () => snapshot,
    map: () =>
      ({
        width: world.map.width,
        height: world.map.height,
        heights: world.map.heights,
        slope: world.map.slope,
        waterLevel: world.map.waterLevel,
        surface: world.map.surface,
      }) as unknown as { width: number; height: number; heights: Uint8Array },
    status: vi.fn(),
  });
  panel.setTool('track');
  panel.update();
  return { panel, pane, sync, commands, quickActionsHistory, win };
}

describe('CoasterPanel station UX, shortcuts, and universal piece filtering', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
      activeElement: null,
    });
    vi.stubGlobal('Option', FakeOption);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function flatWorld(): World {
    const world = new World({ seed: 1, width: 16, height: 16 });
    world.map.fillFlat(4);
    world.map.waterLevel.fill(0);
    world.map.ownership.fill(OWNED);
    world.economy.cash = 10_000_000;
    return world;
  }

  it('rotates startDir on Z and R before the first piece and passes them through once track exists', () => {
    const world = flatWorld();
    const rideId = createRide(world, RideType.WoodenCoaster, 6, 6, 0);
    const { panel, pane, sync, quickActionsHistory } = makePanelHarness(world);
    panel.setActiveRide(rideId);
    panel.update();

    expect(panel.getStartDir()).toBe(0);
    // Selection guidance tells player how to place and rotate station
    const selectionLine = findAll(pane, (e) => e.className === 'coaster-selection-line')[0]!;
    expect(selectionLine.textContent).toBe('Click a tile to place the station (Z or R to rotate).');

    // Rotate button has rotate icon, readable label, shortcut hint, and aria-keyshortcuts
    const rotateBtn = findAll(pane, (e) => e.classList.contains('coaster-rotate-button'))[0]!;
    expect(rotateBtn.hidden).toBe(false);
    expect(rotateBtn.textContent).toContain('Rotate station (Z)');
    expect(rotateBtn.getAttribute('aria-keyshortcuts')).toBe('Z R');
    expect(findAll(rotateBtn, (e) => e.dataset.iconId === 'rotateRight')).toHaveLength(1);

    // Mobile quick actions include Rotate when track is empty
    const latestQuick = quickActionsHistory[quickActionsHistory.length - 1]!;
    expect(latestQuick.some((a) => a.id === 'coaster-rotate')).toBe(true);

    // Z and R rotate startDir (ignoring key repeat)
    expect(panel.handleShortcut('z', false)).toBe(true);
    expect(panel.getStartDir()).toBe(1);
    expect(panel.handleShortcut('z', true)).toBe(true);
    expect(panel.getStartDir()).toBe(1);
    expect(panel.handleShortcut('r', false)).toBe(true);
    expect(panel.getStartDir()).toBe(2);

    // Once track exists, Z and R return false so camera rotation / other shortcuts work
    placeTrack(world, {
      rideId,
      pieceType: PieceId.Station,
      x: 6,
      y: 6,
      z: 4 * TRACK_STEPS_PER_LEVEL,
      dir: 2,
      mode: PieceMode.Normal,
    });
    sync();
    panel.update();
    expect(rotateBtn.hidden).toBe(true);
    expect(panel.handleShortcut('z', false)).toBe(false);
    expect(panel.handleShortcut('r', false)).toBe(false);
    expect(panel.getStartDir()).toBe(2);
    const afterQuick = quickActionsHistory[quickActionsHistory.length - 1]!;
    expect(afterQuick.some((a) => a.id === 'coaster-rotate')).toBe(false);
  });

  it('has a dedicated Station button and auto-resets choice to station for empty rides', () => {
    const world = flatWorld();
    const ride1 = createRide(world, RideType.WoodenCoaster, 4, 4, 0);
    placeTrack(world, {
      rideId: ride1,
      pieceType: PieceId.Station,
      x: 4,
      y: 4,
      z: 4 * TRACK_STEPS_PER_LEVEL,
      dir: 0,
      mode: PieceMode.Normal,
    });
    const ride2 = createRide(world, RideType.SteelLoopingCoaster, 10, 10, 0);
    const { panel, pane } = makePanelHarness(world);

    // Select ride1 (has track) and choose Straight
    panel.setActiveRide(ride1);
    panel.update();
    const straightBtn = findAll(
      pane,
      (e) => e.tagName === 'BUTTON' && e.getAttribute('aria-label') === 'Straight',
    )[0]!;
    straightBtn.click();
    panel.update();
    expect(straightBtn.getAttribute('aria-pressed')).toBe('true');

    // Dedicated Station button is present and Station is NOT hidden inside Special elements
    const stationBtn = findAll(
      pane,
      (e) => e.tagName === 'BUTTON' && e.getAttribute('aria-label') === 'Station',
    )[0]!;
    expect(stationBtn).toBeDefined();
    expect(stationBtn.hidden).toBe(false);
    const specialSelect = findAll(
      pane,
      (e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'Special elements',
    )[0]!;
    expect(specialSelect.options.some((o) => o.value === 'station')).toBe(false);

    // Switch to ride2 (0 track pieces): choice MUST auto-reset to 'station'!
    panel.setActiveRide(ride2);
    panel.update();
    expect(stationBtn.getAttribute('aria-pressed')).toBe('true');
    expect(straightBtn.getAttribute('aria-pressed')).toBe('false');
    panel.setHover([10, 10]);
    expect(panel.ghost()?.piece.shape).toBe('station');
  });

  it('filters slopes, banks, turns, special elements, and drive modes for EVERY tracked ride type', () => {
    const world = flatWorld();
    const flumeId = createRide(world, RideType.LogFlume, 3, 3, 0);
    const rapidsId = createRide(world, RideType.RiverRapids, 4, 3, 0);
    const woodId = createRide(world, RideType.WoodenCoaster, 5, 3, 0);
    const steelId = createRide(world, RideType.SteelLoopingCoaster, 6, 3, 0);
    const kartsId = createRide(world, RideType.GoKarts, 7, 3, 0);
    const golfId = createRide(world, RideType.PocketPutt, 8, 3, 0);
    const liftId = createRide(world, RideType.TerraceLift, 9, 3, 0);
    const hireId = createRide(world, RideType.HarborBoatHire, 10, 3, 0);

    const { panel, pane } = makePanelHarness(world);
    const buttonByLabel = (label: string) =>
      findAll(pane, (e) => e.tagName === 'BUTTON' && e.getAttribute('aria-label') === label)[0]!;
    const specialSelect = findAll(
      pane,
      (e) => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'Special elements',
    )[0]!;
    const grids = findAll(pane, (e) => e.className === 'build-grid');
    const slopesRow = grids[0]!;
    const banksRow = grids[1]!;

    // 1. Water rides (Log Flume & River Rapids): no steep/vertical slopes, no banks, no loops/corkscrews/golf
    for (const waterId of [flumeId, rapidsId]) {
      panel.setActiveRide(waterId);
      panel.update();
      expect(slopesRow.hidden).toBe(false);
      expect(buttonByLabel('Down').hidden).toBe(false);
      expect(buttonByLabel('Level').hidden).toBe(false);
      expect(buttonByLabel('Up').hidden).toBe(false);
      expect(buttonByLabel('Steep up').hidden).toBe(true);
      expect(buttonByLabel('Vertical up').hidden).toBe(true);
      expect(buttonByLabel('Steep down').hidden).toBe(true);
      expect(buttonByLabel('Vertical down').hidden).toBe(true);
      expect(banksRow.hidden).toBe(true);
      const specialValues = specialSelect.options.map((o) => o.value).filter(Boolean);
      expect(specialValues).toEqual(['waterSplashDrop']);
    }

    // 2. Wooden Coaster: no steep/vertical slopes, no upside down, no loops/corkscrews/water splash
    panel.setActiveRide(woodId);
    panel.update();
    expect(slopesRow.hidden).toBe(false);
    expect(buttonByLabel('Up').hidden).toBe(false);
    expect(buttonByLabel('Down').hidden).toBe(false);
    expect(buttonByLabel('Steep up').hidden).toBe(true);
    expect(buttonByLabel('Vertical up').hidden).toBe(true);
    expect(buttonByLabel('Vertical down').hidden).toBe(true);
    expect(banksRow.hidden).toBe(false);
    expect(buttonByLabel('Bank left').hidden).toBe(false);
    expect(buttonByLabel('Upside down').hidden).toBe(true);
    const woodSpecials = specialSelect.options.map((o) => o.value).filter(Boolean);
    expect(woodSpecials).not.toContain('loopRight');
    expect(woodSpecials).not.toContain('corkscrewRight');
    expect(woodSpecials).not.toContain('waterSplashDrop');

    // 3. Steel Looping Coaster: loops, corkscrews, steep slopes, banks remain visible
    panel.setActiveRide(steelId);
    panel.update();
    expect(slopesRow.hidden).toBe(false);
    expect(buttonByLabel('Steep up').hidden).toBe(false);
    expect(banksRow.hidden).toBe(false);
    expect(buttonByLabel('Bank left').hidden).toBe(false);
    expect(buttonByLabel('Upside down').hidden).toBe(false);
    const steelSpecials = specialSelect.options.map((o) => o.value).filter(Boolean);
    expect(steelSpecials).toContain('loopRight');
    expect(steelSpecials).toContain('corkscrewRight');
    expect(steelSpecials).not.toContain('waterSplashDrop');

    // 4. Go-Karts: unbanked, no inversions, no steep/vertical slopes, only S-bends in specials
    panel.setActiveRide(kartsId);
    panel.update();
    expect(banksRow.hidden).toBe(true);
    expect(buttonByLabel('Steep up').hidden).toBe(true);
    expect(buttonByLabel('Vertical up').hidden).toBe(true);
    const kartSpecials = specialSelect.options.map((o) => o.value).filter(Boolean);
    expect(kartSpecials).toEqual(['sBendLeft', 'sBendRight']);

    // 5. Pocket Putt: flat only (slopes & banks hidden), no specialSelect (golf holes in golfHoleSection)
    panel.setActiveRide(golfId);
    panel.update();
    expect(slopesRow.hidden).toBe(true);
    expect(banksRow.hidden).toBe(true);
    expect(specialSelect.hidden).toBe(true);

    // 6. Terrace Lift: single platform only (slopes, banks, specials, straight/curves hidden)
    panel.setActiveRide(liftId);
    panel.update();
    expect(slopesRow.hidden).toBe(true);
    expect(banksRow.hidden).toBe(true);
    expect(specialSelect.hidden).toBe(true);
    expect(buttonByLabel('Station').hidden).toBe(false);
    expect(buttonByLabel('Straight').hidden).toBe(true);

    // 7. Harbor Boat Hire: flat water dock & small turns only
    panel.setActiveRide(hireId);
    panel.update();
    expect(slopesRow.hidden).toBe(true);
    expect(banksRow.hidden).toBe(true);
    expect(specialSelect.hidden).toBe(true);
    expect(buttonByLabel('Station').hidden).toBe(false);
    expect(buttonByLabel('Straight').hidden).toBe(false);
    expect(buttonByLabel('Left small').hidden).toBe(false);
    expect(buttonByLabel('Left large').hidden).toBe(true);

    // Sanity check cached palette directly
    expect(rideTrackPalette(RideType.LogFlume).banks).toEqual(new Set([Bank.None]));
    expect(rideTrackPalette(RideType.LogFlume).slopes).toEqual(
      new Set([Slope.Down25, Slope.Flat, Slope.Up25]),
    );
  });

  it('removes the last track piece on Backspace when track exists, and lets Backspace close when empty', () => {
    const world = flatWorld();
    const emptyId = createRide(world, RideType.SteelLoopingCoaster, 4, 4, 0);
    const builtId = createRide(world, RideType.SteelLoopingCoaster, 6, 6, 0);
    placeTrack(world, {
      rideId: builtId,
      pieceType: PieceId.Station,
      x: 6,
      y: 6,
      z: 4 * TRACK_STEPS_PER_LEVEL,
      dir: 0,
      mode: PieceMode.Normal,
    });

    const { panel, commands, sync } = makePanelHarness(world);
    sync();
    panel.setTool('track');

    panel.setActiveRide(emptyId);
    panel.update();
    expect(panel.handleShortcut('backspace', false)).toBe(false);
    expect(commands).toHaveLength(0);

    panel.setActiveRide(builtId);
    panel.update();
    expect(panel.handleShortcut('backspace', false)).toBe(true);
    expect(commands).toContainEqual({ type: 'removeTrack', rideId: builtId, pieceId: -1 });
  });
});
