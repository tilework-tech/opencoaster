import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoasterPanel } from './coaster-panel';
import type { CoasterPanelActions } from './coaster-panel';
import type { WindowManager } from './window-manager';
import { createSnapshot, RideFlag, RideInfo, RIDE_INFO_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { RideType } from '../sim/rides/ride-types';
import { RidePhase, RideState } from '../sim/rides/ride-store';
import { FeedbackDomain } from '../sim/core/feedback';
import { RideResult } from '../sim/rides/ride-results';
import type { Command } from '../sim/core/commands';

class FakeNode {
  readonly tag: string;
  readonly children: FakeNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Array<(e?: unknown) => void>>();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  alt = '';
  src = '';
  readonly classList = {
    classes: new Set<string>(),
    add(...names: string[]) {
      for (const n of names) this.classes.add(n);
    },
    remove(...names: string[]) {
      for (const n of names) this.classes.delete(n);
    },
    toggle(name: string, force?: boolean) {
      if (force === undefined) {
        if (this.classes.has(name)) this.classes.delete(name);
        else this.classes.add(name);
      } else if (force) this.classes.add(name);
      else this.classes.delete(name);
    },
  };
  className = '';
  textContent = '';
  type = '';
  value = '';
  title = '';
  hidden = false;
  disabled = false;

  constructor(tag: string) {
    this.tag = tag;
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
  append(...nodes: Array<FakeNode | string>): void {
    for (const node of nodes) {
      if (typeof node !== 'string') this.children.push(node);
    }
  }
  prepend(...nodes: Array<FakeNode | string>): void {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i]!;
      if (typeof node !== 'string') this.children.unshift(node);
    }
  }
  replaceChildren(...nodes: Array<FakeNode | string>): void {
    this.children.length = 0;
    this.append(...nodes);
  }
  addEventListener(type: string, fn: (e?: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  click(): void {
    for (const fn of this.listeners.get('click') ?? []) fn();
  }
  remove(): void {}
  findButton(label: string): FakeNode | undefined {
    if (this.tag === 'button' && this.textContent === label) return this;
    for (const child of this.children) {
      const found = child.findButton(label);
      if (found) return found;
    }
    return undefined;
  }
}

function makeCoasterSnapshot(opts: {
  rideId?: number;
  state: RideState;
  flags: number;
  entranceX?: number;
  entranceY?: number;
  exitX?: number;
  exitY?: number;
  feedback?: Partial<Snapshot['feedback']>;
}): Snapshot {
  const snap = createSnapshot({
    guests: 0,
    staff: 0,
    vehicles: 0,
    litter: 0,
    rides: 4,
    tracks: 16,
    mapTiles: 16 * 16,
  });
  snap.rides.count = 1;
  const o = 0 * RIDE_INFO_STRIDE;
  snap.rideInfo[o + RideInfo.Id] = opts.rideId ?? 0;
  snap.rideInfo[o + RideInfo.Type] = RideType.WoodenCoaster;
  snap.rideInfo[o + RideInfo.State] = opts.state;
  snap.rideInfo[o + RideInfo.Phase] = RidePhase.Closed;
  snap.rideInfo[o + RideInfo.Flags] = opts.flags;
  snap.rideInfo[o + RideInfo.RideX] = 8;
  snap.rideInfo[o + RideInfo.RideY] = 8;
  snap.rideInfo[o + RideInfo.EntranceX] = opts.entranceX ?? 0;
  snap.rideInfo[o + RideInfo.EntranceY] = opts.entranceY ?? 0;
  snap.rideInfo[o + RideInfo.ExitX] = opts.exitX ?? 0;
  snap.rideInfo[o + RideInfo.ExitY] = opts.exitY ?? 0;
  if (opts.feedback) Object.assign(snap.feedback, opts.feedback);
  return snap;
}

describe('CoasterPanel entrance/exit relocation', () => {
  const originalDocument = globalThis.document;
  const originalOption = globalThis.Option;

  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeNode(tag),
      createElementNS: (_ns: string, tag: string) => new FakeNode(tag),
    });
    vi.stubGlobal(
      'Option',
      class FakeOption extends FakeNode {
        constructor(text = '', value = '') {
          super('option');
          this.textContent = text;
          this.value = value;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalDocument) globalThis.document = originalDocument;
    if (originalOption) globalThis.Option = originalOption;
  });

  function createPanel(initial: Snapshot) {
    let snapshot = initial;
    let lastStatus = '';
    const commands: Command[] = [];
    const paneRoot = new FakeNode('div');
    const windows = {
      mobile: false,
      open: (spec: { id: string }) => ({
        window: {
          spec,
          pane: () => paneRoot,
          setCollapsed: vi.fn(),
          setCollapsedSummary: vi.fn(),
          setMobileQuickActions: vi.fn(),
        },
        created: true,
      }),
      close: vi.fn(),
    } as unknown as WindowManager;
    const actions: CoasterPanelActions = {
      command: (cmd) => commands.push(cmd),
      previewCircuit: async () => null,
      selectTool: vi.fn(),
      snapshot: () => snapshot,
      map: () => ({ width: 16, height: 16, heights: new Uint8Array(16 * 16) }),
      status: (text) => {
        lastStatus = text;
      },
    };
    const panel = new CoasterPanel(windows, actions);
    panel.setTool('track');
    panel.setActiveRide(0);
    return {
      panel,
      paneRoot,
      commands,
      setSnapshot: (next: Snapshot) => {
        snapshot = next;
      },
      getStatus: () => lastStatus,
    };
  }

  it('does not snap back to Track when clicking Entrance or Exit on a completed closed coaster', () => {
    const completed = makeCoasterSnapshot({
      state: RideState.Closed,
      flags:
        RideFlag.CircuitClosed |
        RideFlag.CircuitComplete |
        RideFlag.EntrancePlaced |
        RideFlag.ExitPlaced |
        RideFlag.Tested |
        RideFlag.QueueConnected,
      entranceX: 8,
      entranceY: 9,
      exitX: 9,
      exitY: 9,
      feedback: { seq: 1 },
    });
    const h = createPanel(completed);
    h.panel.update();
    expect(h.panel.boardingPlacement()).toBeNull();

    const entranceBtn = h.paneRoot.findButton('Entrance')!;
    const exitBtn = h.paneRoot.findButton('Exit')!;
    expect(entranceBtn).toBeDefined();
    expect(exitBtn).toBeDefined();

    // Click Entrance -> MUST stay in entrance mode across repeated update() frames!
    entranceBtn.click();
    h.panel.update();
    h.panel.update();
    expect(h.panel.boardingPlacement()).toEqual({
      rideId: 0,
      part: 'entrance',
      relocating: true,
    });
    expect(entranceBtn.getAttribute('aria-pressed')).toBe('true');

    // Click a new tile -> sends placeRideEntrance and returns to track on success.
    expect(h.panel.handleTileClick(8, 7)).toContain('Moving entrance');
    expect(h.commands).toEqual([{ type: 'placeRideEntrance', rideId: 0, x: 8, y: 7 }]);

    const movedEntrance = makeCoasterSnapshot({
      state: RideState.Closed,
      flags:
        RideFlag.CircuitClosed |
        RideFlag.CircuitComplete |
        RideFlag.EntrancePlaced |
        RideFlag.ExitPlaced |
        RideFlag.Tested |
        RideFlag.QueueConnected,
      entranceX: 8,
      entranceY: 7,
      exitX: 9,
      exitY: 9,
      feedback: { seq: 2, domain: FeedbackDomain.Ride, subject: 0, code: RideResult.Ok },
    });
    h.setSnapshot(movedEntrance);
    h.panel.update();
    expect(h.panel.boardingPlacement()).toBeNull();
    expect(h.getStatus()).toBe('Entrance moved.');

    // Now click Exit -> MUST stay in exit mode across repeated update() frames!
    exitBtn.click();
    h.panel.update();
    h.panel.update();
    expect(h.panel.boardingPlacement()).toEqual({
      rideId: 0,
      part: 'exit',
      relocating: true,
    });
    expect(exitBtn.getAttribute('aria-pressed')).toBe('true');

    h.panel.handleTileClick(9, 7);
    const movedExit = makeCoasterSnapshot({
      state: RideState.Closed,
      flags:
        RideFlag.CircuitClosed |
        RideFlag.CircuitComplete |
        RideFlag.EntrancePlaced |
        RideFlag.ExitPlaced |
        RideFlag.Tested |
        RideFlag.QueueConnected,
      entranceX: 8,
      entranceY: 7,
      exitX: 9,
      exitY: 7,
      feedback: { seq: 3, domain: FeedbackDomain.Ride, subject: 0, code: RideResult.Ok },
    });
    h.setSnapshot(movedExit);
    h.panel.update();
    expect(h.panel.boardingPlacement()).toBeNull();
    expect(h.getStatus()).toBe('Exit moved.');
  });

  it('refuses switching to Entrance/Exit mode when the coaster is open or testing', () => {
    const open = makeCoasterSnapshot({
      state: RideState.Open,
      flags:
        RideFlag.CircuitClosed |
        RideFlag.CircuitComplete |
        RideFlag.EntrancePlaced |
        RideFlag.ExitPlaced |
        RideFlag.Tested |
        RideFlag.QueueConnected,
      entranceX: 8,
      entranceY: 9,
      exitX: 9,
      exitY: 9,
    });
    const h = createPanel(open);
    h.panel.update();
    h.paneRoot.findButton('Entrance')!.click();
    expect(h.panel.boardingPlacement()).toBeNull();
    expect(h.getStatus()).toBe('Close the ride first before moving its entrance or exit.');
  });

  it('auto-advances track -> entrance -> exit -> track on new coaster state transitions', () => {
    const openCircuit = makeCoasterSnapshot({
      state: RideState.Closed,
      flags: 0,
    });
    const h = createPanel(openCircuit);
    h.panel.update();
    expect(h.panel.boardingPlacement()).toBeNull();

    // Circuit closes -> auto-switches to entrance.
    h.setSnapshot(
      makeCoasterSnapshot({
        state: RideState.Closed,
        flags: RideFlag.CircuitClosed | RideFlag.CircuitComplete,
      }),
    );
    h.panel.update();
    expect(h.panel.boardingPlacement()).toEqual({
      rideId: 0,
      part: 'entrance',
      relocating: false,
    });

    // Entrance placed -> auto-switches to exit.
    h.setSnapshot(
      makeCoasterSnapshot({
        state: RideState.Closed,
        flags: RideFlag.CircuitClosed | RideFlag.CircuitComplete | RideFlag.EntrancePlaced,
        entranceX: 8,
        entranceY: 9,
      }),
    );
    h.panel.update();
    expect(h.panel.boardingPlacement()).toEqual({
      rideId: 0,
      part: 'exit',
      relocating: false,
    });

    // Exit placed -> auto-switches back to track.
    h.setSnapshot(
      makeCoasterSnapshot({
        state: RideState.Closed,
        flags:
          RideFlag.CircuitClosed |
          RideFlag.CircuitComplete |
          RideFlag.EntrancePlaced |
          RideFlag.ExitPlaced,
        entranceX: 8,
        entranceY: 9,
        exitX: 9,
        exitY: 9,
      }),
    );
    h.panel.update();
    expect(h.panel.boardingPlacement()).toBeNull();
    expect(h.getStatus()).toContain('Test ride to finish setup');
  });
});
