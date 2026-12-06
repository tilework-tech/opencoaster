import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Camera, Renderer } from '../../../render/renderer';
import { PathResult } from '../../../sim/map/paths';
import type { PathPlacement } from '../../../sim/map/paths';
import { PathFlag, PathStyle } from '../../../sim/map/tile-map';
import type { Command } from '../../../sim/core/commands';
import type { MapMessage } from '../../../worker/protocol';
import type { SimClient } from '../../../worker/sim-client';
import type { PathPiecePreview } from '../../../sim/map/map-commands';
import { PathTool } from './controller';
import { createPathState } from './state';

class FakeEl {
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attrs = new Map<string, string>();
  readonly children: FakeEl[] = [];
  className = '';
  textContent: string | null = '';
  hidden = false;
  constructor(readonly tag: string) {}
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === 'class') this.className = value;
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  append(...nodes: FakeEl[]): void {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeEl[]): void {
    this.children.length = 0;
    this.children.push(...nodes);
  }
  remove(): void {}
  getBoundingClientRect(): DOMRect {
    return {
      left: 0,
      top: 0,
      right: 120,
      bottom: 24,
      width: 120,
      height: 24,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
  }
}

function makeMap(
  entries: Array<{ x: number; y: number; z: number; flags: number }>,
  ground = 2,
): MapMessage {
  const width = 16;
  const height = 16;
  const pathElements = new Uint16Array(entries.length * 6);
  entries.forEach((e, i) => {
    pathElements[i * 6] = e.x;
    pathElements[i * 6 + 1] = e.y;
    pathElements[i * 6 + 2] = e.z;
    pathElements[i * 6 + 3] = e.flags;
    pathElements[i * 6 + 4] = PathStyle.Tarmac;
    pathElements[i * 6 + 5] = 0;
  });
  return {
    type: 'map',
    width,
    height,
    heights: new Uint8Array(width * height).fill(ground),
    slope: new Uint8Array(width * height),
    surface: new Uint8Array(width * height),
    water: new Uint8Array(width * height),
    ownership: new Uint8Array(width * height).fill(1),
    pathElements,
    pathCount: entries.length,
    scenery: new Uint16Array(0),
    sceneryCount: 0,
    track: new Uint16Array(0),
    trackCount: 0,
    entrances: new Uint16Array(0),
    entranceCount: 0,
    flatRides: new Uint16Array(0),
    flatRideCount: 0,
    stalls: new Uint16Array(0),
    stallCount: 0,
    barriers: new Uint16Array(0),
    barrierCount: 0,
    habitatFeatures: new Uint16Array(0),
    habitatFeatureCount: 0,
  } as unknown as MapMessage;
}

function createHarness(map: MapMessage) {
  const commands: Command[] = [];
  const previewCalls: PathPlacement[][] = [];
  const statuses: string[] = [];
  const sim = {
    map,
    command: vi.fn((cmd: Command) => {
      commands.push(cmd);
    }),
    previewPaths: vi.fn(async (placements: PathPlacement[]): Promise<PathPiecePreview[]> => {
      previewCalls.push(placements);
      return placements.map((p) => ({
        result: PathResult.Ok,
        z: p.z ?? map.heights[p.y * map.width + p.x]!,
        dir: p.slope ?? -1,
        queue: p.queue ?? false,
        style: p.style ?? PathStyle.Tarmac,
        edges: 0,
        link: 0,
      }));
    }),
  } as unknown as SimClient;

  const renderer = {
    setGhosts: vi.fn(),
  } as unknown as Renderer;

  const canvas = {
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 1280,
      bottom: 800,
      width: 1280,
      height: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  } as unknown as HTMLCanvasElement;

  const overlay = new FakeEl('div');
  const state = createPathState();
  const camera: Camera = { x: 0, y: 0, zoom: 1, rotation: 0 };
  const tool = new PathTool({
    sim,
    state,
    camera,
    renderer,
    canvas,
    overlay: overlay as unknown as HTMLElement,
    setStatus: (text) => statuses.push(text),
  });

  return { tool, state, commands, previewCalls, statuses, overlay };
}

describe('PathTool elevated footpath extension', () => {
  const origDocument = globalThis.document;
  const origWindow = globalThis.window;

  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeEl(tag),
      createElementNS: (_ns: string, tag: string) => new FakeEl(tag),
    });
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 });
  });

  afterEach(() => {
    vi.stubGlobal('document', origDocument);
    vi.stubGlobal('window', origWindow);
  });

  it('locks Lay line drag to elevated bridge height and builds across open air & over ground paths', async () => {
    const map = makeMap([
      // Elevated bridge at (5,5) z=5, plus a ground path directly underneath at (6,5) z=2
      { x: 5, y: 5, z: 5, flags: 0 },
      { x: 6, y: 5, z: 2, flags: 0 },
    ]);
    const { tool, commands, overlay } = createHarness(map);

    expect(
      tool.dragStart({ x: 5, y: 5 }, { x: 5, y: 5, base: 5, rises: -1, edges: 0, elevated: true }),
    ).toBe(true);
    expect(tool.activeDragLevel()).toBe(5);

    tool.dragMove({ x: 7, y: 5 });
    await Promise.resolve();

    // Verify ground-footprint highlight + plumb line rendered for elevated preview
    const svg = overlay.children[0]!;
    expect(svg.children.some((el) => el.className.includes('path-ghost-ground'))).toBe(true);
    expect(svg.children.some((el) => el.className.includes('path-ghost-plumb'))).toBe(true);
    expect(svg.children.some((el) => el.className.includes('path-ghost-anchor'))).toBe(true);

    await tool.dragEnd();
    expect(tool.activeDragLevel()).toBeNull();
    expect(commands).toHaveLength(1);
    const cmd = commands[0] as Extract<Command, { type: 'placePathRun' }>;
    // (5,5) is paved at z=5 so skipped; (6,5) is only paved at ground z=2 so built at z=5; (7,5) built at z=5
    expect(cmd.placements.map((p) => ({ x: p.x, y: p.y, z: p.z }))).toEqual([
      { x: 6, y: 5, z: 5 },
      { x: 7, y: 5, z: 5 },
    ]);
  });

  it('keeps Lay line drags started on ground hugging the terrain (no height lock)', async () => {
    const map = makeMap([{ x: 5, y: 5, z: 2, flags: 0 }]);
    const { tool, commands } = createHarness(map);

    tool.dragStart({ x: 5, y: 5 });
    expect(tool.activeDragLevel()).toBeNull();
    tool.dragMove({ x: 6, y: 5 });
    await tool.dragEnd();

    const cmd = commands[0] as Extract<Command, { type: 'placePathRun' }>;
    expect(cmd.placements).toHaveLength(1);
    expect(cmd.placements[0]!.z).toBeUndefined();
  });

  it('snaps Piece by piece onto a 1-edge elevated end even with a ground path underneath', () => {
    // Bridge end at (5,5) z=5 connected to -X (edge bit 2 => 1<<2 = 4), with ground path at (5,5) z=2
    const map = makeMap([
      { x: 5, y: 5, z: 2, flags: 0 },
      { x: 5, y: 5, z: 5, flags: 1 << 2 },
    ]);
    const { tool, state, statuses } = createHarness(map);
    tool.setMode('piece');

    tool.tap({ x: 5, y: 5 }, { x: 5, y: 5, base: 5, rises: -1, edges: 1 << 2, elevated: true });

    expect(state.dir).toBe(0); // opposite of -X is +X
    expect(state.cursor).toEqual({ x: 6, y: 5 });
    expect(state.cursorLevel).toBe(5);
    expect(statuses[statuses.length - 1]).toContain('Locked onto path end');
  });

  it('branches Piece by piece from a 0-edge isolated elevated tile and swings preview on rotateDirection', () => {
    const map = makeMap([{ x: 5, y: 5, z: 5, flags: 0 }]);
    const { tool, state } = createHarness(map);
    tool.setMode('piece');
    state.dir = 0;

    tool.tap({ x: 5, y: 5 }, { x: 5, y: 5, base: 5, rises: -1, edges: 0, elevated: true });
    expect(state.cursor).toEqual({ x: 6, y: 5 });
    expect(state.cursorLevel).toBe(5);

    // Pressing R/Z rotates around the anchored (5,5) bridge tile onto (5,6), (4,5), (5,4)
    expect(tool.rotateDirection()).toBe(true);
    expect(state.dir).toBe(1);
    expect(state.cursor).toEqual({ x: 5, y: 6 });
    expect(state.cursorLevel).toBe(5);

    expect(tool.rotateDirection()).toBe(true);
    expect(state.dir).toBe(2);
    expect(state.cursor).toEqual({ x: 4, y: 5 });
    expect(state.cursorLevel).toBe(5);
  });

  it('branches Piece by piece from a 2-edge elevated bridge middle onto an open side and swings with setDirection', () => {
    // Bridge running +X/-X (edges bit 0 and bit 2) at (5,5) z=5, with neighbors paved at (4,5) and (6,5)
    const map = makeMap([
      { x: 4, y: 5, z: 5, flags: 1 << 0 },
      { x: 5, y: 5, z: 5, flags: (1 << 0) | (1 << 2) },
      { x: 6, y: 5, z: 5, flags: 1 << 2 },
    ]);
    const { tool, state } = createHarness(map);
    tool.setMode('piece');
    state.dir = 0;

    tool.tap(
      { x: 5, y: 5 },
      { x: 5, y: 5, base: 5, rises: -1, edges: (1 << 0) | (1 << 2), elevated: true },
    );
    // Skips connected +X (0) and picks open +Y (1) at (5,6)
    expect(state.dir).toBe(1);
    expect(state.cursor).toEqual({ x: 5, y: 6 });
    expect(state.cursorLevel).toBe(5);

    // Pressing R/Z skips the connected -X bridge tile and swings straight to the opposite open side -Y (5,4)
    expect(tool.rotateDirection()).toBe(true);
    expect(state.dir).toBe(3);
    expect(state.cursor).toEqual({ x: 5, y: 4 });
    expect(state.cursorLevel).toBe(5);

    // Clicking an arrow explicitly still works too
    tool.setDirection(1);
    expect(state.cursor).toEqual({ x: 5, y: 6 });
    expect(state.cursorLevel).toBe(5);
  });

  it('keeps ground-level 0-edge taps on the tile itself (preserving ground Remove workflow)', () => {
    const map = makeMap([{ x: 5, y: 5, z: 2, flags: 0 }]);
    const { tool, state } = createHarness(map);
    tool.setMode('piece');

    tool.tap({ x: 5, y: 5 });
    expect(state.cursor).toEqual({ x: 5, y: 5 });
    expect(state.cursorLevel).toBeNull();
  });

  it('omits elevated drop-guide SVG elements for ground-level pieces', async () => {
    const map = makeMap([], 2);
    const { tool, overlay } = createHarness(map);
    tool.hover({ x: 5, y: 5 });
    await Promise.resolve();

    const svg = overlay.children[0]!;
    expect(svg.children.some((el) => el.className.includes('path-ghost-ground'))).toBe(false);
    expect(svg.children.some((el) => el.className.includes('path-ghost-plumb'))).toBe(false);
  });

  it('removes the pivoted elevated tile when Remove is pressed while previewing an adjacent empty air tile', () => {
    const map = makeMap([{ x: 5, y: 5, z: 5, flags: PathFlag.Edges & 0 }]);
    const { tool, commands } = createHarness(map);
    tool.setMode('piece');
    tool.tap({ x: 5, y: 5 }, { x: 5, y: 5, base: 5, rises: -1, edges: 0, elevated: true });

    tool.remove();
    expect(commands).toEqual([{ type: 'removePath', x: 5, y: 5, z: 5 }]);
  });
});
