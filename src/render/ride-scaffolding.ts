import type { Rotation } from './projection';
import type { MapData } from './renderer';
import type { FoundationFace } from './scenery-foundation';
import { terrainEdgeFacesViewer, terrainLocalHeight, terrainTileCorners } from './terrain-geometry';
import type { TerrainCorner } from './terrain-geometry';

export type ScaffoldingStyle = 'steel' | 'timber';

type ScaffoldingMap = Pick<MapData, 'width' | 'height' | 'heights' | 'slope'>;

interface ScaffoldingPalette {
  readonly deckCap: number;
  readonly fasciaTop: readonly [number, number];
  readonly fasciaWeb: readonly [number, number];
  readonly fasciaBot: readonly [number, number];
  readonly column: readonly [number, number];
  readonly columnBack: readonly [number, number];
  readonly brace: readonly [number, number];
  readonly ledger: readonly [number, number];
  readonly footing: readonly [number, number];
}

const STEEL_PALETTE: ScaffoldingPalette = {
  deckCap: 0x5c646d,
  fasciaTop: [0x8d97a1, 0x727c87],
  fasciaWeb: [0x515a64, 0x3c444d],
  fasciaBot: [0x717b86, 0x58616b],
  column: [0x7c8792, 0x4e5761],
  columnBack: [0x454e58, 0x333b43],
  brace: [0x65707b, 0x434b54],
  ledger: [0x717c87, 0x4c555f],
  footing: [0x6e6a5e, 0x524f46],
};

const TIMBER_PALETTE: ScaffoldingPalette = {
  deckCap: 0x6f573f,
  fasciaTop: [0x9b7b57, 0x7e6244],
  fasciaWeb: [0x6d5237, 0x533d28],
  fasciaBot: [0x866847, 0x694f35],
  column: [0x8c6c4a, 0x5d452d],
  columnBack: [0x533c26, 0x3e2c1b],
  brace: [0x77593b, 0x513b25],
  ledger: [0x816344, 0x5b442d],
  footing: [0x6e6a5e, 0x524f46],
};

const NO_SCAFFOLDING: readonly FoundationFace[] = [];

const DECK_INSET = 0.03;
const COLUMN_INSET = 0.08;
const COLUMN_HALF = 0.055;
const FOOTING_HALF = 0.085;
const FOOTING_HEIGHT = 0.15;
const DECK_OFFSET = 0.015;
const FASCIA_TOP_H = 0.04;
const FASCIA_WEB_H = 0.09;
const FASCIA_BOT_H = 0.04;
const FASCIA_TOTAL_H = FASCIA_TOP_H + FASCIA_WEB_H + FASCIA_BOT_H;
const BAY_HEIGHT = 1.0;
const BRACE_THICKNESS = 0.075;
const LEDGER_THICKNESS = 0.065;

/** Emits a vertical or sloped quad segment along edge `a -> b`, clipped cleanly above terrain. */
function pushClippedQuad(
  faces: FoundationFace[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  topA: number,
  topB: number,
  botA: number,
  botB: number,
  groundA: number,
  groundB: number,
  colour: number,
): void {
  // Determine parameter range t in [0, 1] where top(t) > ground(t).
  const d0 = topA - groundA;
  const d1 = topB - groundB;
  if (d0 <= 0.002 && d1 <= 0.002) return;
  let t0 = 0;
  let t1 = 1;
  if (d0 <= 0) t0 = -d0 / (d1 - d0);
  else if (d1 <= 0) t1 = d0 / (d0 - d1);
  if (t1 - t0 < 0.02) return;

  const lerp = (u: number, v: number, t: number) => u + (v - u) * t;
  const x0 = lerp(ax, bx, t0);
  const y0 = lerp(ay, by, t0);
  const x1 = lerp(ax, bx, t1);
  const y1 = lerp(ay, by, t1);
  const hTop0 = lerp(topA, topB, t0);
  const hTop1 = lerp(topA, topB, t1);
  const hBot0 = Math.max(lerp(botA, botB, t0), lerp(groundA, groundB, t0));
  const hBot1 = Math.max(lerp(botA, botB, t1), lerp(groundA, groundB, t1));
  if (hTop0 - hBot0 <= 0.002 && hTop1 - hBot1 <= 0.002) return;

  const p0: TerrainCorner = { x: x0, y: y0, height: Math.max(hTop0, hBot0) };
  const p1: TerrainCorner = { x: x1, y: y1, height: Math.max(hTop1, hBot1) };
  const p2: TerrainCorner = { x: x1, y: y1, height: hBot1 };
  const p3: TerrainCorner = { x: x0, y: y0, height: hBot0 };
  faces.push({ kind: 'side', points: [p0, p1, p2, p3], colour });
}

/** Emits the two viewer-facing vertical faces of an axis-aligned square column or footing pad. */
function pushBoxPost(
  faces: FoundationFace[],
  cx: number,
  cy: number,
  half: number,
  topH: number,
  botH: number,
  view: Rotation,
  colours: readonly [number, number],
): void {
  if (topH - botH <= 0.005) return;
  const bounds: readonly [number, number][] = [
    [cx - half, cy - half],
    [cx + half, cy - half],
    [cx + half, cy + half],
    [cx - half, cy + half],
  ];
  for (let edge = 0; edge < 4; edge++) {
    if (!terrainEdgeFacesViewer(edge, view)) continue;
    const [ax, ay] = bounds[(edge + 1) & 3]!;
    const [bx, by] = bounds[(edge + 2) & 3]!;
    const side = (edge + view) & 1;
    faces.push({
      kind: 'side',
      points: [
        { x: ax, y: ay, height: topH },
        { x: bx, y: by, height: topH },
        { x: bx, y: by, height: botH },
        { x: ax, y: ay, height: botH },
      ],
      colour: colours[side]!,
    });
  }
}

/** Local terrain height at continuous world tile coordinates `(wx, wy)`. */
function groundAtPoint(map: ScaffoldingMap, wx: number, wy: number, view: Rotation): number {
  const tx = Math.max(0, Math.min(map.width - 1, Math.floor(wx)));
  const ty = Math.max(0, Math.min(map.height - 1, Math.floor(wy)));
  const tile = ty * map.width + tx;
  const corners = terrainTileCorners(tx, ty, map.heights[tile]!, map.slope[tile]!);
  const u = Math.max(0, Math.min(1, wx - tx));
  const v = Math.max(0, Math.min(1, wy - ty));
  return terrainLocalHeight(corners, u, v, view);
}

/**
 * Generates crisp cross-braced steel or timber trestle scaffolding (`FoundationFace[]`) beneath
 * any tiles of `tiles` whose terrain dips below `base`. Shared by WebGL2 and Canvas2D renderers.
 */
export function rideScaffolding(
  map: ScaffoldingMap,
  tiles: ReadonlyArray<readonly [number, number]>,
  base: number,
  view: Rotation,
  style: ScaffoldingStyle = 'steel',
): readonly FoundationFace[] {
  if (tiles.length === 0 || base <= 0) return NO_SCAFFOLDING;

  let anyElevated = false;
  const tileSet = new Set<number>();
  for (let i = 0; i < tiles.length; i++) {
    const [tx, ty] = tiles[i]!;
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
    const idx = ty * map.width + tx;
    tileSet.add(idx);
    if (base > map.heights[idx]!) anyElevated = true;
  }
  if (!anyElevated) return NO_SCAFFOLDING;

  const palette = style === 'timber' ? TIMBER_PALETTE : STEEL_PALETTE;
  const deckTop = base - DECK_OFFSET;
  const fasciaBot = deckTop - FASCIA_TOTAL_H;
  const faces: FoundationFace[] = [];

  // Track unique corner grid vertices (gx, gy) touching at least one elevated tile.
  // Value bitmask: bit 0 = has tile on -x/+y etc., bit 4 = lies on a viewer-facing exterior edge.
  const w1 = map.width + 1;
  const columnMeta = new Map<
    number,
    {
      gx: number;
      gy: number;
      hasPosX: boolean;
      hasNegX: boolean;
      hasPosY: boolean;
      hasNegY: boolean;
      front: boolean;
    }
  >();
  const touchVertex = (
    gx: number,
    gy: number,
    posX: boolean,
    posY: boolean,
    isFront: boolean,
  ): void => {
    const key = gy * w1 + gx;
    let entry = columnMeta.get(key);
    if (!entry) {
      entry = {
        gx,
        gy,
        hasPosX: false,
        hasNegX: false,
        hasPosY: false,
        hasNegY: false,
        front: false,
      };
      columnMeta.set(key, entry);
    }
    if (posX) entry.hasPosX = true;
    else entry.hasNegX = true;
    if (posY) entry.hasPosY = true;
    else entry.hasNegY = true;
    if (isFront) entry.front = true;
  };

  for (let i = 0; i < tiles.length; i++) {
    const [tx, ty] = tiles[i]!;
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
    const idx = ty * map.width + tx;
    const ground = map.heights[idx]!;
    if (base <= ground) continue;

    const ext0 = tx + 1 >= map.width || !tileSet.has(ty * map.width + (tx + 1)); // +x
    const ext1 = ty + 1 >= map.height || !tileSet.has((ty + 1) * map.width + tx); // +y
    const ext2 = tx - 1 < 0 || !tileSet.has(ty * map.width + (tx - 1)); // -x
    const ext3 = ty - 1 < 0 || !tileSet.has((ty - 1) * map.width + tx); // -y
    const exterior = [ext0, ext1, ext2, ext3] as const;

    const left = ext2 ? DECK_INSET : 0;
    const right = ext0 ? 1 - DECK_INSET : 1;
    const top = ext3 ? DECK_INSET : 0;
    const bottom = ext1 ? 1 - DECK_INSET : 1;

    // 1. Solid underside deck cap
    faces.push({
      kind: 'cap',
      points: [
        { x: tx + left, y: ty + top, height: deckTop },
        { x: tx + right, y: ty + top, height: deckTop },
        { x: tx + right, y: ty + bottom, height: deckTop },
        { x: tx + left, y: ty + bottom, height: deckTop },
      ],
      colour: palette.deckCap,
    });

    // Register corner columns for this elevated tile
    const f0 = ext0 && terrainEdgeFacesViewer(0, view);
    const f1 = ext1 && terrainEdgeFacesViewer(1, view);
    const f2 = ext2 && terrainEdgeFacesViewer(2, view);
    const f3 = ext3 && terrainEdgeFacesViewer(3, view);
    touchVertex(tx, ty, true, true, f2 || f3);
    touchVertex(tx + 1, ty, false, true, f0 || f3);
    touchVertex(tx + 1, ty + 1, false, false, f0 || f1);
    touchVertex(tx, ty + 1, true, false, f2 || f1);

    const corners = terrainTileCorners(tx, ty, ground, map.slope[idx]!);
    const bounds: readonly [number, number][] = [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ];

    // 2. Perimeter fascia girders + X-braced steel/timber bays on viewer-facing exterior sides
    for (let edge = 0; edge < 4; edge++) {
      if (!exterior[edge] || !terrainEdgeFacesViewer(edge, view)) continue;
      const side = (edge + view) & 1;
      const [u0, v0] = bounds[(edge + 1) & 3]!;
      const [u1, v1] = bounds[(edge + 2) & 3]!;
      const g0 = terrainLocalHeight(corners, u0, v0, view);
      const g1 = terrainLocalHeight(corners, u1, v1, view);

      // Fascia I-beam (top flange, web, bottom flange)
      const ax = tx + u0;
      const ay = ty + v0;
      const bx = tx + u1;
      const by = ty + v1;
      const webTop = deckTop - FASCIA_TOP_H;
      const botFlangeTop = webTop - FASCIA_WEB_H;
      pushClippedQuad(
        faces,
        ax,
        ay,
        bx,
        by,
        deckTop,
        deckTop,
        webTop,
        webTop,
        g0,
        g1,
        palette.fasciaTop[side]!,
      );
      pushClippedQuad(
        faces,
        ax,
        ay,
        bx,
        by,
        webTop,
        webTop,
        botFlangeTop,
        botFlangeTop,
        g0,
        g1,
        palette.fasciaWeb[side]!,
      );
      pushClippedQuad(
        faces,
        ax,
        ay,
        bx,
        by,
        botFlangeTop,
        botFlangeTop,
        fasciaBot,
        fasciaBot,
        g0,
        g1,
        palette.fasciaBot[side]!,
      );

      // Cross-braced trestle bays between corner columns along this edge
      const pad = 0.06;
      const bu0 = u0 + (u1 - u0) * pad;
      const bv0 = v0 + (v1 - v0) * pad;
      const bu1 = u1 - (u1 - u0) * pad;
      const bv1 = v1 - (v1 - v0) * pad;
      const bg0 = terrainLocalHeight(corners, bu0, bv0, view);
      const bg1 = terrainLocalHeight(corners, bu1, bv1, view);
      const low = Math.min(bg0, bg1);
      const bax = tx + bu0;
      const bay = ty + bv0;
      const bbx = tx + bu1;
      const bby = ty + bv1;

      for (let bayTop = fasciaBot; bayTop > low + 0.12; bayTop -= BAY_HEIGHT) {
        const bayBot = Math.max(low, bayTop - BAY_HEIGHT);
        const drop = bayTop - bayBot;
        if (drop < 0.16) break;

        // Diagonal strut '\' from (a, bayTop) down to (b, bayBot)
        pushClippedQuad(
          faces,
          bax,
          bay,
          bbx,
          bby,
          bayTop,
          bayBot + BRACE_THICKNESS,
          bayTop - BRACE_THICKNESS,
          bayBot,
          bg0,
          bg1,
          palette.brace[side]!,
        );
        // Diagonal strut '/' from (a, bayBot) up to (b, bayTop)
        pushClippedQuad(
          faces,
          bax,
          bay,
          bbx,
          bby,
          bayBot + BRACE_THICKNESS,
          bayTop,
          bayBot,
          bayTop - BRACE_THICKNESS,
          bg0,
          bg1,
          palette.brace[side]!,
        );
        // Horizontal ledger cross-beam at bay bottom
        if (bayBot > low + 0.14) {
          pushClippedQuad(
            faces,
            bax,
            bay,
            bbx,
            bby,
            bayBot + LEDGER_THICKNESS,
            bayBot + LEDGER_THICKNESS,
            bayBot,
            bayBot,
            bg0,
            bg1,
            palette.ledger[side]!,
          );
        }
      }
    }
  }

  // 3. Deduplicated 3D square support columns + concrete footings (recessed back columns first)
  for (const passFront of [false, true]) {
    for (const col of columnMeta.values()) {
      if (col.front !== passFront) continue;
      // Only emit back columns on perimeter vertices (interior columns under a solid 3x3 deck are unseen unless at edges)
      const isPerimeter = !col.hasPosX || !col.hasNegX || !col.hasPosY || !col.hasNegY;
      if (!passFront && !isPerimeter) continue;

      const ox =
        col.hasPosX && !col.hasNegX
          ? COLUMN_INSET
          : !col.hasPosX && col.hasNegX
            ? -COLUMN_INSET
            : 0;
      const oy =
        col.hasPosY && !col.hasNegY
          ? COLUMN_INSET
          : !col.hasPosY && col.hasNegY
            ? -COLUMN_INSET
            : 0;
      const cx = col.gx + ox;
      const cy = col.gy + oy;
      const colGround = groundAtPoint(map, cx, cy, view);
      if (colGround >= deckTop - 0.02) continue;

      const colours = passFront ? palette.column : palette.columnBack;
      pushBoxPost(faces, cx, cy, COLUMN_HALF, deckTop, colGround, view, colours);
      pushBoxPost(
        faces,
        cx,
        cy,
        FOOTING_HALF,
        Math.min(deckTop, colGround + FOOTING_HEIGHT),
        colGround,
        view,
        palette.footing,
      );
    }
  }

  return faces;
}

const cachedScaffolding = new WeakMap<MapData, Map<string, readonly FoundationFace[]>>();

/** Cached version of `rideScaffolding` keyed by MapData snapshot reference. */
export function placedRideScaffolding(
  map: MapData,
  cacheId: string,
  tiles: ReadonlyArray<readonly [number, number]>,
  base: number,
  view: Rotation,
  style: ScaffoldingStyle = 'steel',
): readonly FoundationFace[] {
  let cache = cachedScaffolding.get(map);
  if (!cache) {
    cache = new Map();
    cachedScaffolding.set(map, cache);
  }
  const key = `${cacheId}:${base}:${view}:${style}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const faces = rideScaffolding(map, tiles, base, view, style);
  cache.set(key, faces);
  return faces;
}

/**
 * True when tile `(x, y)` already holds a path/queue element at or below `level` (so `pathSupports`
 * already renders bridge supports under a boarding hut sitting on that tile).
 */
export function hasPathSupportAt(map: MapData, x: number, y: number, level: number): boolean {
  const paths = map.pathElements;
  const count = map.pathCount ?? 0;
  if (!paths || count <= 0) return false;
  const ground = map.heights[y * map.width + x] ?? 0;
  if (level <= ground) return false;
  for (let i = 0; i < count; i++) {
    const o = i * 6;
    if (paths[o] === x && paths[o + 1] === y && paths[o + 2] === level) return true;
  }
  return false;
}
