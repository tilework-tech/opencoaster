import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRideSetup } from './index';
import type { RideSetupDependencies } from './index';
import { createSnapshot, RideFlag, RideInfo, RIDE_INFO_STRIDE } from '../../worker/snapshot';
import type { Snapshot } from '../../worker/snapshot';
import { RideType } from '../../sim/rides/ride-types';
import { RidePhase, RideState } from '../../sim/rides/ride-store';
import { FeedbackDomain } from '../../sim/core/feedback';
import { RideResult } from '../../sim/rides/ride-results';
import type { Command } from '../../sim/core/commands';
import type { ToolMode } from '../../ui/game-ui';

class FakeNode {
  readonly tag: string;
  readonly children: FakeNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Array<(e?: unknown) => void>>();
  readonly dataset: Record<string, string> = {};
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
  parentElement: FakeNode | null = null;
  className = '';
  textContent = '';
  type = '';
  value = '';
  hidden = false;
  disabled = false;
  width = 800;
  height = 600;
  clientWidth = 800;
  clientHeight = 600;

  constructor(tag: string) {
    this.tag = tag;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  append(...nodes: Array<FakeNode | string>): void {
    for (const node of nodes) {
      if (typeof node !== 'string') {
        node.parentElement = this;
        this.children.push(node);
      }
    }
  }
  replaceChildren(...nodes: Array<FakeNode | string>): void {
    this.children.length = 0;
    this.append(...nodes);
  }
  add(option: FakeNode): void {
    this.children.push(option);
  }
  addEventListener(type: string, fn: (e?: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  click(): void {
    for (const fn of this.listeners.get('click') ?? []) fn();
  }
  getContext(): null {
    return null;
  }
}

function makeSnapshot(opts: {
  rideId: number;
  rideType: RideType;
  state: RideState;
  phase?: RidePhase;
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
  snap.rideInfo[o + RideInfo.Id] = opts.rideId;
  snap.rideInfo[o + RideInfo.Type] = opts.rideType;
  snap.rideInfo[o + RideInfo.State] = opts.state;
  snap.rideInfo[o + RideInfo.Phase] = opts.phase ?? RidePhase.Closed;
  snap.rideInfo[o + RideInfo.Flags] = opts.flags;
  snap.rideInfo[o + RideInfo.RideX] = 6;
  snap.rideInfo[o + RideInfo.RideY] = 6;
  snap.rideInfo[o + RideInfo.EntranceX] = opts.entranceX ?? 0;
  snap.rideInfo[o + RideInfo.EntranceY] = opts.entranceY ?? 0;
  snap.rideInfo[o + RideInfo.ExitX] = opts.exitX ?? 0;
  snap.rideInfo[o + RideInfo.ExitY] = opts.exitY ?? 0;
  if (opts.feedback) Object.assign(snap.feedback, opts.feedback);
  return snap;
}

describe('createRideSetup entrance/exit relocation', () => {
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

  function createHarness(initialSnapshot: Snapshot) {
    let tool: ToolMode = 'select';
    let lastStatus = '';
    const openedRides: number[] = [];
    const openedWindows: string[] = [];
    const commands: Command[] = [];
    const sim = {
      latest: initialSnapshot as Snapshot | null,
      map: null,
      sharedPark: false,
      isRemote: false,
      rideCreation: null,
      command: (cmd: Command) => commands.push(cmd),
      commandBatch: vi.fn(),
    };
    const gameUi = {
      selectTool: (next: ToolMode) => {
        tool = next;
      },
      setToolStatus: (msg: string) => {
        lastStatus = msg;
      },
      openRide: (id: number) => openedRides.push(id),
      openWindow: (id: string) => openedWindows.push(id),
      openMazeConstruction: vi.fn(),
      collapseForPlacement: vi.fn(),
    };
    const parent = new FakeNode('div');
    const preview = new FakeNode('canvas');
    parent.append(preview);
    const targets = new FakeNode('svg');
    const deps = {
      sim,
      gameUi,
      coasterPanel: {
        rideType: RideType.MerryGoRound,
        setActiveRide: vi.fn(),
        createRideAt: vi.fn(() => ''),
        boardingPlacement: () => null,
        handleTileClick: vi.fn(() => ''),
      },
      camera: { x: 0, y: 0, zoom: 1, rotation: 0 },
      selectedTool: () => tool,
      preview,
      targets,
      setPlacementHover: vi.fn(),
      footpath: { setMode: vi.fn(), setQueue: vi.fn() },
      editMaze: vi.fn(),
    } as unknown as RideSetupDependencies;
    const setup = createRideSetup(deps);
    return {
      setup,
      sim,
      commands,
      openedRides,
      openedWindows,
      getTool: () => tool,
      setTool: (next: ToolMode) => {
        tool = next;
      },
      getStatus: () => lastStatus,
    };
  }

  it('keeps placement active across frames when relocating an already-placed entrance or exit', () => {
    const initial = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced | RideFlag.QueueConnected,
      entranceX: 6,
      entranceY: 8,
      exitX: 8,
      exitY: 6,
      feedback: { seq: 1 },
    });
    const h = createHarness(initial);

    // Start relocating entrance on a closed ride that already has entrance & exit.
    h.setup.placeRidePart(0, 'entrance');
    expect(h.setup.hasPlacement()).toBe(true);
    expect(h.getTool()).toBe('ride');

    // Simulate multiple animation frames before the player clicks a new tile — MUST NOT auto-cancel or switch to exit!
    h.setup.advance(initial);
    h.setup.advance(initial);
    expect(h.setup.hasPlacement()).toBe(true);
    expect(h.openedRides).toEqual([]);
    expect(h.getStatus()).toContain('Move entrance');

    // Player clicks a new valid tile (6, 4).
    h.setup.rideTileClick(6, 4);
    expect(h.commands).toEqual([{ type: 'placeRideEntrance', rideId: 0, x: 6, y: 4 }]);

    // Worker confirms move with new tile (queue still connected).
    const movedEntrance = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced | RideFlag.QueueConnected,
      entranceX: 6,
      entranceY: 4,
      exitX: 8,
      exitY: 6,
      feedback: { seq: 2, domain: FeedbackDomain.Ride, subject: 0, code: RideResult.Ok },
    });
    h.sim.latest = movedEntrance;
    h.setup.advance(movedEntrance);

    // Relocation finishes cleanly, reopens Ride Window, does NOT force moving exit.
    expect(h.setup.hasPlacement()).toBe(false);
    expect(h.openedRides).toEqual([0]);
    expect(h.getStatus()).toBe('Entrance moved.');

    // Now relocate exit on the same ride.
    h.setup.placeRidePart(0, 'exit');
    expect(h.setup.hasPlacement()).toBe(true);
    h.setup.advance(movedEntrance);
    h.setup.advance(movedEntrance);
    expect(h.setup.hasPlacement()).toBe(true);
    expect(h.getStatus()).toContain('Move exit');

    h.setup.rideTileClick(4, 6);
    const movedExit = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced | RideFlag.QueueConnected,
      entranceX: 6,
      entranceY: 4,
      exitX: 4,
      exitY: 6,
      feedback: { seq: 3, domain: FeedbackDomain.Ride, subject: 0, code: RideResult.Ok },
    });
    h.sim.latest = movedExit;
    h.setup.advance(movedExit);
    expect(h.setup.hasPlacement()).toBe(false);
    expect(h.openedRides).toEqual([0, 0]);
    expect(h.getStatus()).toBe('Exit moved.');
  });

  it('prompts queue cleanly when relocating an entrance disconnects its queue', () => {
    const initial = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced | RideFlag.QueueConnected,
      entranceX: 6,
      entranceY: 8,
      exitX: 8,
      exitY: 6,
      feedback: { seq: 1 },
    });
    const h = createHarness(initial);
    h.setup.placeRidePart(0, 'entrance');
    h.setup.rideTileClick(6, 4);

    const movedDisconnected = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced,
      entranceX: 6,
      entranceY: 4,
      exitX: 8,
      exitY: 6,
      feedback: { seq: 2, domain: FeedbackDomain.Ride, subject: 0, code: RideResult.Ok },
    });
    h.sim.latest = movedDisconnected;
    h.setup.advance(movedDisconnected);

    expect(h.setup.hasPlacement()).toBe(false);
    expect(h.openedRides).toEqual([0]);
    expect(h.openedWindows).toContain('paths');
    expect(h.getTool()).toBe('path');
    expect(h.getStatus()).toContain('Build the queue');
  });

  it('warns immediately instead of entering placement mode when the ride is open or testing', () => {
    for (const state of [RideState.Open, RideState.Testing]) {
      const snap = makeSnapshot({
        rideId: 0,
        rideType: RideType.MerryGoRound,
        state,
        flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced | RideFlag.QueueConnected,
        entranceX: 6,
        entranceY: 8,
        exitX: 8,
        exitY: 6,
      });
      const h = createHarness(snap);
      h.setup.placeRidePart(0, 'entrance');
      expect(h.setup.hasPlacement()).toBe(false);
      expect(h.getStatus()).toBe('Close the ride first before moving its entrance or exit.');
    }
  });

  it('cancels relocation when switching to another tool (e.g. Esc -> select)', () => {
    const snap = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced | RideFlag.QueueConnected,
      entranceX: 6,
      entranceY: 8,
      exitX: 8,
      exitY: 6,
    });
    const h = createHarness(snap);
    h.setup.placeRidePart(0, 'entrance');
    expect(h.setup.hasPlacement()).toBe(true);
    h.setTool('select');
    h.setup.advance(snap);
    expect(h.setup.hasPlacement()).toBe(false);
  });

  it('preserves guided entrance -> exit -> queue auto-advance for a brand-new ride', () => {
    const empty = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: 0,
      feedback: { seq: 1 },
    });
    const h = createHarness(empty);

    h.setup.placeRidePart(0, 'entrance');
    h.setup.advance(empty);
    expect(h.setup.hasPlacement()).toBe(true);
    expect(h.getStatus()).toBe('Place entrance next to the ride.');

    // Entrance gets placed -> auto-advances to exit!
    const withEntrance = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced,
      entranceX: 6,
      entranceY: 8,
      feedback: { seq: 2, domain: FeedbackDomain.Ride, subject: 0, code: RideResult.Ok },
    });
    h.sim.latest = withEntrance;
    h.setup.advance(withEntrance);
    expect(h.setup.hasPlacement()).toBe(true);
    expect(h.getStatus()).toBe('Place exit next to the ride.');

    // Exit gets placed (queue not yet connected) -> opens ride window & prompts queue!
    const withBoth = makeSnapshot({
      rideId: 0,
      rideType: RideType.MerryGoRound,
      state: RideState.Closed,
      flags: RideFlag.EntrancePlaced | RideFlag.ExitPlaced,
      entranceX: 6,
      entranceY: 8,
      exitX: 8,
      exitY: 6,
      feedback: { seq: 3, domain: FeedbackDomain.Ride, subject: 0, code: RideResult.Ok },
    });
    h.sim.latest = withBoth;
    h.setup.advance(withBoth);
    expect(h.setup.hasPlacement()).toBe(false);
    expect(h.openedRides).toEqual([0]);
    expect(h.getTool()).toBe('path');
    expect(h.getStatus()).toContain('Build the queue');
  });
});
