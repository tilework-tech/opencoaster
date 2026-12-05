import { Prng } from '../core/prng';
import type { World } from '../core/world';
import { relaxTerrain } from '../map/land';
import { SceneryItem, SCENERY_BY_ID } from '../map/scenery';
import { LandMaterial, terrainAppearance } from '../map/styles';
import { SEA_LEVEL } from '../map/terrain';
import { ElementType, MAP_BORDER, MAX_ELEMENT_BASE, MAX_HEIGHT } from '../map/tile-map';
import { RIDE_CATALOG } from '../rides/ride-types';
import { INWARD, layOutApproach, levelTiles } from './park-approach';
import { layOutEntrance } from './scenario-layout';
import type { EntranceSide, ScenarioEntrance } from './scenario';

/** Sandbox parks open on the south edge with a short entrance path, like a stock RCT2 park. */
export const SANDBOX_ENTRANCE: ScenarioEntrance = { side: 'south', length: 6 };

const SANDBOX_TREES: readonly SceneryItem[] = [
  SceneryItem.OakTree,
  SceneryItem.Conifer,
  SceneryItem.BirchTree,
  SceneryItem.BlossomTree,
  SceneryItem.AutumnTree,
  SceneryItem.TopiaryTree,
];

/** The sandbox owns the central half of the map, matching `generateTerrain`. */
function sandboxOwned(world: World) {
  const mx = world.map.width >> 2;
  const my = world.map.height >> 2;
  return { x0: mx, y0: my, x1: world.map.width - mx - 1, y1: world.map.height - my - 1 };
}

function gateColumn(side: EntranceSide, owned: ReturnType<typeof sandboxOwned>): [number, number] {
  const midX = (owned.x0 + owned.x1) >> 1;
  const midY = (owned.y0 + owned.y1) >> 1;
  switch (side) {
    case 'north':
      return [midX, owned.y0];
    case 'south':
      return [midX, owned.y1];
    case 'east':
      return [owned.x1, midY];
    case 'west':
      return [owned.x0, midY];
  }
}

/**
 * Shapes a scenic lake, gentle outer hills, and a welcoming open central meadow on full-size
 * sandbox maps while keeping ownership flags and slope legality intact.
 */
function shapeSandboxLandscape(
  world: World,
  owned: ReturnType<typeof sandboxOwned>,
  gx: number,
  gy: number,
): void {
  const map = world.map;
  const baseBuild = SEA_LEVEL + 2;
  const ow = owned.x1 - owned.x0 + 1;
  const oh = owned.y1 - owned.y0 + 1;

  // Generous central buildable meadow in front of the gate.
  const meadow = {
    x0: owned.x0 + Math.floor(ow * 0.24),
    x1: owned.x1 - Math.floor(ow * 0.24),
    y0: owned.y0 + Math.floor(oh * 0.4),
    y1: owned.y1,
  };
  // Scenic lake visible in the northeast quadrant of the park.
  const lakeCx = owned.x1 - Math.floor(ow * 0.22);
  const lakeCy = owned.y0 + Math.floor(oh * 0.32);
  const lakeRx = Math.max(8, Math.floor(ow * 0.2));
  const lakeRy = Math.max(7, Math.floor(oh * 0.16));

  // Gentle forested hills framing the northwest and far corners.
  const hills = [
    {
      cx: owned.x0 + Math.floor(ow * 0.14),
      cy: owned.y0 + Math.floor(oh * 0.18),
      r: Math.floor(ow * 0.22),
      h: 4,
    },
    {
      cx: owned.x0 - Math.floor(ow * 0.12),
      cy: owned.y1 - Math.floor(oh * 0.2),
      r: Math.floor(ow * 0.24),
      h: 5,
    },
    {
      cx: owned.x1 + Math.floor(ow * 0.14),
      cy: owned.y1 - Math.floor(oh * 0.25),
      r: Math.floor(ow * 0.22),
      h: 5,
    },
  ];

  for (let vy = 0; vy <= map.height; vy++) {
    for (let vx = 0; vx <= map.width; vx++) {
      let h = map.vertexHeights[map.vertexIndex(vx, vy)]!;
      // Keep general terrain comfortably dry outside the carved lake.
      h = Math.max(h, SEA_LEVEL + 1);
      for (const hill of hills) {
        const dx = vx - hill.cx;
        const dy = vy - hill.cy;
        const d2 = dx * dx + dy * dy;
        const r2 = hill.r * hill.r;
        if (d2 < r2) h += 1 + Math.floor((hill.h * (r2 - d2)) / r2);
      }
      const ldx = vx - lakeCx;
      const ldy = vy - lakeCy;
      const rx2 = lakeRx * lakeRx;
      const ry2 = lakeRy * lakeRy;
      const ld2 = ldx * ldx * ry2 + ldy * ldy * rx2;
      if (ld2 < rx2 * ry2) {
        const dip = 1 + Math.floor((3 * (rx2 * ry2 - ld2)) / (rx2 * ry2));
        h = Math.min(h, SEA_LEVEL - dip);
      }
      // Smoothly flatten the central building meadow around the entrance.
      const gap = Math.max(
        meadow.x0 - vx,
        vx - (meadow.x1 + 1),
        meadow.y0 - vy,
        vy - (meadow.y1 + 1),
        0,
      );
      if (gap === 0) h = baseBuild;
      else h = Math.min(Math.max(h, baseBuild - gap), baseBuild + gap);

      // Ensure the entrance column stays flat and dry too.
      if (Math.abs(vx - gx) <= 2 && Math.abs(vy - gy) <= 8) h = baseBuild;

      map.vertexHeights[map.vertexIndex(vx, vy)] = Math.max(0, Math.min(MAX_HEIGHT, h));
    }
  }
  relaxTerrain(map);

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const i = map.index(x, y);
      const h = map.heights[i]!;
      map.waterLevel[i] = h < SEA_LEVEL ? SEA_LEVEL : 0;
      map.terrain[i] = terrainAppearance(LandMaterial.Grass, 0);
      map.refreshTile(i);
    }
  }
}

/** Plants lush mixed groves, shrubs and flowers around sandbox borders and lake while leaving the central meadow open. */
function plantSandboxGreenery(
  world: World,
  owned: ReturnType<typeof sandboxOwned>,
  gx: number,
  gy: number,
): void {
  const map = world.map;
  const rng = new Prng(world.seed ^ 0x5a4db0);
  const ow = owned.x1 - owned.x0 + 1;
  const oh = owned.y1 - owned.y0 + 1;
  const openCenter = {
    x0: owned.x0 + Math.floor(ow * 0.22),
    x1: owned.x1 - Math.floor(ow * 0.22),
    y0: owned.y0 + Math.floor(oh * 0.36),
    y1: owned.y1 - 2,
  };

  const keepClear = (x: number, y: number): boolean => {
    if (x >= openCenter.x0 && x <= openCenter.x1 && y >= openCenter.y0 && y <= openCenter.y1)
      return true;
    // Keep the gate, its approach corridor and adjacent test tiles clear.
    if (Math.abs(x - gx) <= 5 && y >= gy - 14) return true;
    return false;
  };

  const canPlant = (x: number, y: number): boolean => {
    if (
      x < MAP_BORDER ||
      y < MAP_BORDER ||
      x >= map.width - MAP_BORDER ||
      y >= map.height - MAP_BORDER
    )
      return false;
    if (keepClear(x, y)) return false;
    const i = map.index(x, y);
    return map.ownership[i] !== 0 && map.waterLevel[i] === 0 && map.firstElement(i) < 0;
  };

  const placeItem = (x: number, y: number, item: SceneryItem): boolean => {
    if (!canPlant(x, y)) return false;
    const i = map.index(x, y);
    const base = map.heights[i]! + (map.slope[i] !== 0 ? 1 : 0);
    const top = Math.min(MAX_ELEMENT_BASE, base + Math.max(1, SCENERY_BY_ID[item]!.height));
    return map.addElement(i, ElementType.SmallScenery, base, top, 0, item) >= 0;
  };

  const groveCount = 34;
  const centres: Array<[number, number, SceneryItem]> = [];
  for (let g = 0; g < groveCount; g++) {
    centres.push([
      MAP_BORDER + rng.int(map.width - 2 * MAP_BORDER),
      MAP_BORDER + rng.int(map.height - 2 * MAP_BORDER),
      SANDBOX_TREES[rng.int(SANDBOX_TREES.length)]!,
    ]);
  }

  const targetTrees = Math.min(1650, Math.floor((map.width * map.height) / 9));
  let placed = 0;
  for (let attempt = 0; attempt < targetTrees * 18 && placed < targetTrees; attempt++) {
    const solitary = attempt >= targetTrees * 10 || attempt % 5 === 0;
    const g = centres[attempt % centres.length]!;
    const x = solitary ? MAP_BORDER + rng.int(map.width - 2 * MAP_BORDER) : g[0] + rng.int(11) - 5;
    const y = solitary ? MAP_BORDER + rng.int(map.height - 2 * MAP_BORDER) : g[1] + rng.int(11) - 5;
    const item = solitary ? SANDBOX_TREES[rng.int(SANDBOX_TREES.length)]! : g[2];
    if (placeItem(x, y, item)) placed++;
  }

  const targetShrubs = Math.min(340, Math.floor(targetTrees / 4));
  for (let attempt = 0, s = 0; attempt < targetShrubs * 16 && s < targetShrubs; attempt++) {
    const x = MAP_BORDER + rng.int(map.width - 2 * MAP_BORDER);
    const y = MAP_BORDER + rng.int(map.height - 2 * MAP_BORDER);
    if (placeItem(x, y, SceneryItem.Shrub)) s++;
  }

  const targetFlowers = Math.min(260, Math.floor(targetTrees / 5));
  for (let attempt = 0, f = 0; attempt < targetFlowers * 16 && f < targetFlowers; attempt++) {
    const x = MAP_BORDER + rng.int(map.width - 2 * MAP_BORDER);
    const y = MAP_BORDER + rng.int(map.height - 2 * MAP_BORDER);
    if (placeItem(x, y, SceneryItem.FlowerBed)) f++;
  }

  // Welcoming flower-lined entrance avenue flanking the unowned south approach (2 tiles clear of path & gx-1).
  for (let dy = 1; dy <= 16; dy++) {
    const y = gy + dy;
    if (y >= map.height - MAP_BORDER) break;
    const item = dy % 2 === 1 ? SceneryItem.FlowerBed : SceneryItem.LavenderRows;
    for (const x of [gx - 2, gx + 2]) {
      const i = map.index(x, y);
      if (map.waterLevel[i] === 0 && map.firstElement(i) < 0) {
        const base = map.heights[i]! + (map.slope[i] !== 0 ? 1 : 0);
        map.addElement(i, ElementType.SmallScenery, base, base + 1, 1, item);
      }
    }
    if (dy % 3 === 0) {
      for (const x of [gx - 3, gx + 3]) {
        const i = map.index(x, y);
        if (map.waterLevel[i] === 0 && map.firstElement(i) < 0) {
          const base = map.heights[i]! + (map.slope[i] !== 0 ? 1 : 0);
          map.addElement(i, ElementType.SmallScenery, base, base + 3, 0, SceneryItem.BlossomTree);
        }
      }
    }
  }
}

/**
 * Readies a freshly created sandbox world: every ride unlocked, a scenic lake & wooded hills on
 * full-size maps, a level entrance path on the owned edge, and a path running from the gate across
 * the unowned land to a spawn point on the map edge. Call once, before stepping.
 */
export function prepareSandbox(world: World): void {
  for (const def of Object.values(RIDE_CATALOG)) world.research.unlocked.add(def.id);
  const owned = sandboxOwned(world);
  const { side, length } = SANDBOX_ENTRANCE;
  const [gx, gy] = gateColumn(side, owned);
  const fullSize = world.map.width >= 48 && world.map.height >= 48;
  if (fullSize) shapeSandboxLandscape(world, owned, gx, gy);
  const [dx, dy] = INWARD[side];
  const strip: Array<[number, number]> = [];
  for (let k = 0; k < length; k++) strip.push([gx + dx * k, gy + dy * k]);
  const level = Math.max(world.map.heights[world.map.index(gx, gy)]!, SEA_LEVEL + 1);
  levelTiles(world.map, strip, level);
  if (layOutEntrance(world, SANDBOX_ENTRANCE, owned) === 0) return;
  layOutApproach(world, side, world.park.entranceX, world.park.entranceY);
  if (fullSize) plantSandboxGreenery(world, owned, world.park.entranceX, world.park.entranceY);
}
