import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TrackPreviewOverlay,
  groundTileCornerLevels,
  rideGhostSprites,
  starterStationMaxCount,
  starterStationPieceId,
} from './track-preview';
import type { PreviewMap, RidePlacementGhost } from './track-preview';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';
import { PIECES_BY_ID, PieceId } from '../sim/track/catalog';
import { TrackResult } from '../sim/track/track-types';
import type { MapData } from '../render/renderer';

const map = { width: 12, height: 12, heights: new Uint8Array(144).fill(3) } as unknown as MapData;

function ghost(overrides: Partial<RidePlacementGhost>): RidePlacementGhost {
  return {
    type: RideType.MerryGoRound,
    x: 4,
    y: 5,
    dir: 0,
    baseLevel: 3,
    facing: 0,
    valid: true,
    ...overrides,
  };
}

describe('ride placement sprites', () => {
  it('covers every footprint tile of a flat ride, at the ride floor level', () => {
    for (const dir of [0, 1, 2, 3]) {
      const sprites = rideGhostSprites(ghost({ dir, baseLevel: 5 }), map, 0);
      const tiles = rideFootprintTiles(RIDE_CATALOG[RideType.MerryGoRound], 4, 5, dir);
      expect(sprites.map((s) => [s.x, s.y])).toEqual(tiles);
      expect(sprites.every((s) => s.level === 5 && s.kind === 'ride')).toBe(true);
    }
  });

  it('marks invalid spots refused on every slice', () => {
    const sprites = rideGhostSprites(ghost({ valid: false }), map, 0);
    expect(sprites).toHaveLength(9);
    expect(sprites.every((s) => s.tone === 'refused')).toBe(true);
  });

  it('shows different slice sprites for each camera rotation', () => {
    const keys = [0, 1, 2, 3].map((rotation) =>
      rideGhostSprites(ghost({}), map, rotation as 0 | 1 | 2 | 3)
        .map((s) => s.sprite)
        .join(','),
    );
    expect(new Set(keys).size).toBe(4);
  });

  it('draws only the footprint tiles that lie inside the map', () => {
    const sprites = rideGhostSprites(ghost({ x: 11, y: 5 }), map, 0);
    expect(sprites.length).toBeLessThan(9);
    expect(sprites.every((s) => s.x < 12)).toBe(true);
  });

  it('puts a sloped stall preview on its service floor', () => {
    const sprites = rideGhostSprites(
      ghost({ type: RideType.FoodStall, x: 2, y: 3, baseLevel: 4 }),
      map,
      0,
    );
    expect(sprites).toHaveLength(1);
    expect(sprites[0]).toMatchObject({
      x: 2,
      y: 3,
      level: 4,
      kind: 'ride',
      foundation: { facing: 0 },
    });
  });

  it('previews the selected tower height with one sprite per reusable section', () => {
    const short = rideGhostSprites(
      ghost({ type: RideType.ObservationTower, towerHeight: 8 }),
      map,
      0,
    );
    const tall = rideGhostSprites(
      ghost({ type: RideType.ObservationTower, towerHeight: 20 }),
      map,
      0,
    );

    expect(short).toHaveLength(8 - 4 + 3);
    expect(tall).toHaveLength(20 - 4 + 3);
    expect(tall.filter(({ sprite }) => sprite.includes('/shaft/'))).toHaveLength(16);
    expect(new Set(tall.map(({ sprite }) => sprite)).size).toBe(4);
    expect(Math.max(...tall.map(({ level }) => level))).toBeGreaterThan(
      Math.max(...short.map(({ level }) => level)),
    );
  });

  it('previews custom tracked rides with their actual station piece sprite (never an entrance hut)', () => {
    const wood = rideGhostSprites(
      ghost({ type: RideType.WoodenCoaster, x: 4, y: 5, dir: 0, baseLevel: 3, starterCount: 3 }),
      map,
      0,
    );
    expect(wood).toHaveLength(3);
    expect(wood.map((s) => [s.x, s.y])).toEqual([
      [4, 5],
      [5, 5],
      [6, 5],
    ]);
    expect(wood.every((s) => s.sprite.includes('/track/station/'))).toBe(true);
    expect(wood.every((s) => !s.sprite.includes('/entrance/'))).toBe(true);

    // Rotating dir advances the 3-tile station along +y
    const woodSouth = rideGhostSprites(
      ghost({ type: RideType.WoodenCoaster, x: 4, y: 5, dir: 1, baseLevel: 3, starterCount: 3 }),
      map,
      0,
    );
    expect(woodSouth.map((s) => [s.x, s.y])).toEqual([
      [4, 5],
      [4, 6],
      [4, 7],
    ]);
    expect(woodSouth[0]!.sprite).not.toBe(wood[0]!.sprite);

    const flume = rideGhostSprites(
      ghost({ type: RideType.LogFlume, x: 4, y: 5, dir: 0, baseLevel: 3, starterCount: 3 }),
      map,
      0,
    );
    expect(flume).toHaveLength(3);
    expect(flume.every((s) => s.sprite.includes('log-flume/track/station/'))).toBe(true);

    const dock = rideGhostSprites(
      ghost({ type: RideType.HarborBoatHire, x: 4, y: 5, dir: 0, baseLevel: 3, starterCount: 1 }),
      map,
      0,
    );
    expect(dock).toHaveLength(1);
    expect(dock[0]!.sprite).toContain('harborDock');

    const lift = rideGhostSprites(
      ghost({
        type: RideType.TerraceLift,
        x: 4,
        y: 5,
        dir: 0,
        baseLevel: 3,
        towerHeight: 6,
        starterCount: 1,
      }),
      map,
      0,
    );
    expect(lift[0]!.sprite).toContain('liftPlatform');
    expect(lift.some((s) => s.sprite.includes('liftShaft'))).toBe(true);
    expect(lift.some((s) => s.sprite.includes('liftTop'))).toBe(true);

    expect(starterStationPieceId(RideType.TerraceLift)).toBe(PieceId.liftPlatform);
    expect(starterStationPieceId(RideType.HarborBoatHire)).toBe(PieceId.harborDock);
    expect(starterStationPieceId(RideType.WoodenCoaster)).toBe(PieceId.Station);
    expect(starterStationMaxCount(RideType.TerraceLift)).toBe(1);
    expect(starterStationMaxCount(RideType.HarborBoatHire)).toBe(1);
    expect(starterStationMaxCount(RideType.PocketPutt)).toBe(1);
    expect(starterStationMaxCount(RideType.WoodenCoaster)).toBe(3);
  });
});

interface RecordedDrawOp {
  op: string;
  args: unknown[];
  fillStyle?: string;
  strokeStyle?: string;
}

function makeCanvasHarness() {
  const ops: RecordedDrawOp[] = [];
  let fillStyle = '';
  let strokeStyle = '';
  let lineDash: number[] = [];
  const ctx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string) {
      fillStyle = v;
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(v: string) {
      strokeStyle = v;
    },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(() => ops.push({ op: 'beginPath', args: [] })),
    closePath: vi.fn(() => ops.push({ op: 'closePath', args: [] })),
    moveTo: vi.fn((x: number, y: number) => ops.push({ op: 'moveTo', args: [x, y] })),
    lineTo: vi.fn((x: number, y: number) => ops.push({ op: 'lineTo', args: [x, y] })),
    arc: vi.fn((x: number, y: number, r: number) => ops.push({ op: 'arc', args: [x, y, r] })),
    setLineDash: vi.fn((dash: number[]) => {
      lineDash = dash;
      ops.push({ op: 'setLineDash', args: [dash] });
    }),
    fill: vi.fn(() => ops.push({ op: 'fill', args: [], fillStyle })),
    stroke: vi.fn(() => ops.push({ op: 'stroke', args: [lineDash], strokeStyle })),
    drawImage: vi.fn(),
  };
  const canvas = {
    className: '',
    hidden: false,
    width: 0,
    height: 0,
    setAttribute: vi.fn(),
    remove: vi.fn(),
    getContext: vi.fn(() => ctx),
  };
  const parent = { append: vi.fn() } as unknown as HTMLElement;
  vi.stubGlobal('document', {
    createElement: vi.fn(() => canvas),
  });
  return { ops, parent, canvas };
}

describe('TrackPreviewOverlay elevated ground highlight & station arrow', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const camera = { x: 0, y: 0, zoom: 2, rotation: 0 as const };
  const viewport = { width: 800, height: 600 };

  it('draws ground-tile highlight polygons and dashed plumb drop lines for elevated track ghosts', () => {
    const { ops, parent } = makeCanvasHarness();
    const overlay = new TrackPreviewOverlay(parent);
    const previewMap: PreviewMap = {
      width: 12,
      height: 12,
      heights: new Uint8Array(144).fill(2),
      slope: new Uint8Array(144),
      waterLevel: new Uint8Array(144),
    };
    // Make tile (5, 5) sloped and tile (6, 5) submerged under water level 4
    previewMap.slope![5 * 12 + 5] = 0b0110;
    previewMap.waterLevel![5 * 12 + 6] = 4;

    expect(groundTileCornerLevels(previewMap, 5, 5)).toEqual([2, 3, 3, 2]);
    expect(groundTileCornerLevels(previewMap, 6, 5)).toEqual([4, 4, 4, 4]);

    // Draw an elevated multi-tile curve at level 10 above ground/water
    overlay.draw(
      {
        rideType: RideType.WoodenCoaster,
        piece: PIECES_BY_ID[PieceId.SmallRight]!,
        placement: { x: 5, y: 5, dir: 0 },
        level: 10,
        status: TrackResult.Ok,
      },
      previewMap,
      camera,
      viewport,
      1,
    );

    const dashedOps = ops.filter(
      (entry) => entry.op === 'setLineDash' && (entry.args[0] as number[]).length > 0,
    );
    const landingDots = ops.filter((entry) => entry.op === 'arc');
    const footprintLen = PIECES_BY_ID[PieceId.SmallRight]!.footprint.length;
    expect(dashedOps.length).toBe(footprintLen);
    expect(landingDots.length).toBe(footprintLen);
    // Ground-tile highlight uses amber/gold fill for Ok status
    expect(ops.some((entry) => entry.op === 'fill' && entry.fillStyle?.includes('255, 208'))).toBe(
      true,
    );

    // When building directly on the ground (level === ground), no redundant ground highlight or plumb line is drawn
    ops.length = 0;
    overlay.draw(
      {
        rideType: RideType.WoodenCoaster,
        piece: PIECES_BY_ID[PieceId.Flat]!,
        placement: { x: 4, y: 4, dir: 0 },
        level: 2,
        status: TrackResult.Ok,
      },
      previewMap,
      camera,
      viewport,
      1,
    );
    expect(
      ops.filter((entry) => entry.op === 'setLineDash' && (entry.args[0] as number[]).length > 0),
    ).toHaveLength(0);
    expect(ops.filter((entry) => entry.op === 'arc')).toHaveLength(0);
    overlay.dispose();
  });

  it('draws a directional arrow on station ghosts that rotates with placement.dir', () => {
    const { ops, parent } = makeCanvasHarness();
    const overlay = new TrackPreviewOverlay(parent);
    const previewMap: PreviewMap = {
      width: 12,
      height: 12,
      heights: new Uint8Array(144).fill(3),
    };
    const arrowHeads: string[] = [];
    for (const dir of [0, 1, 2, 3]) {
      ops.length = 0;
      overlay.draw(
        {
          rideType: RideType.WoodenCoaster,
          piece: PIECES_BY_ID[PieceId.Station]!,
          placement: { x: 5, y: 5, dir },
          level: 3,
          status: TrackResult.Ok,
        },
        previewMap,
        camera,
        viewport,
        1,
      );
      // Directional arrow ends with an arrowhead fill in warm yellow
      const arrowFills = ops.filter(
        (entry) => entry.op === 'fill' && entry.fillStyle === 'rgb(255, 244, 145)',
      );
      expect(arrowFills).toHaveLength(1);
      const lastMoves = ops.filter((entry) => entry.op === 'moveTo').slice(-1)[0]!;
      arrowHeads.push((lastMoves.args as number[]).map((n) => Math.round(n)).join(','));
    }
    // All 4 directions produce distinct screen arrowhead positions
    expect(new Set(arrowHeads).size).toBe(4);
    overlay.dispose();
  });
});
