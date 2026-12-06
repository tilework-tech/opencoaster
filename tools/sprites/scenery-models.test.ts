import { describe, expect, it } from 'vitest';
import { SCENERY_CATALOG } from '../../src/sim/map/scenery';
import { GRAND_SCENERY } from '../../src/sim/map/scenery/themes/grand';
import { WORLD_SCENERY, WORLD_THEMES } from '../../src/sim/map/scenery/themes/world';
import { sceneryBox } from '../../src/render/ground-anchor';
import { SCENERY_MODELS } from './models/scenery';
import { worldSceneryAnimation } from './models/scenery-themes/world';
import { physicalToLevels, rotateMesh, PHYSICAL_Z } from './mesh';
import { renderMesh, TRANSPARENT } from './raster';
import type { Sprite } from './raster';

const native = SCENERY_CATALOG.filter((item) => item.native);
const classic = native.filter((item) => item.id < 1000);

function view(sprite: string, quarterTurns: number): Sprite {
  return renderMesh(rotateMesh(physicalToLevels(SCENERY_MODELS[sprite]!()), quarterTurns));
}

function opaque(sprite: Sprite): number {
  return sprite.pixels.reduce((count, pixel) => count + (pixel === TRANSPARENT ? 0 : 1), 0);
}

describe('decoration models', () => {
  it('has a model for every native catalog item and no stray models', () => {
    expect(Object.keys(SCENERY_MODELS).sort()).toEqual(native.map((item) => item.sprite).sort());
  });

  it.each(classic.map((item) => [item.name, item] as const))(
    '%s stands on its tile, inside its box, at a height matching its clearance',
    (_name, item) => {
      for (let turns = 0; turns < 4; turns++) {
        const sprite = view(item.sprite, turns);
        const box = sceneryBox(item);
        // Native sprites are laid on a 64px tile; nothing may be wider than a tile.
        expect(sprite.width).toBeLessThanOrEqual(66);
        expect(sprite.width).toBeLessThanOrEqual(box.width + 2);
        // Above the anchor: within the clearance the sim reserves, plus up to a tile's half
        // diagonal for the part of the model lying behind the tile centre.
        expect(sprite.anchor.y).toBeLessThanOrEqual(box.height + 18);
        // Below the anchor only the tile's half-diagonal may show (no floating or sunk art).
        expect(sprite.height - sprite.anchor.y).toBeLessThanOrEqual(18);
        expect(opaque(sprite)).toBeGreaterThan(150);
      }
    },
  );

  it('renders a small piece, a multi-tile piece, a wall and a roof for each theme', () => {
    expect(WORLD_THEMES).toHaveLength(16);
    for (const theme of WORLD_THEMES) {
      const pieces = WORLD_SCENERY.filter((item) => item.theme === theme.id);
      const examples = [
        pieces.find((item) => !item.footprint && !item.edgeWall && !item.roof),
        pieces.find((item) => item.footprint),
        pieces.find((item) => item.edgeWall),
        pieces.find((item) => item.roof),
      ];
      for (const item of examples) {
        expect(item, theme.label).toBeDefined();
        for (let turns = 0; turns < 4; turns++) {
          expect(opaque(view(item!.sprite, turns)), item!.name).toBeGreaterThan(150);
        }
      }
    }
  });

  it('renders the expanded sets and Atlantis at all four orientations inside their placement envelopes', () => {
    const themes = new Set([
      'fern-observatory',
      'sundial-court',
      'glasshouse-row',
      'starling-aerodrome',
      'winter-weir',
      'orchard-fair',
      'tideglass-reef',
      'atlantis',
    ]);
    const items = WORLD_SCENERY.filter(({ theme }) => themes.has(theme!));
    expect(items).toHaveLength(95);
    for (const item of items) {
      const mesh = SCENERY_MODELS[item.sprite]!();
      const [width, depth] = item.footprint ?? [1, 1];
      for (const axis of [0, 1, 2] as const) {
        const coordinates = mesh.flatMap(({ v }) => v.map((point) => point[axis]));
        const range = [
          [-0.5, width - 0.5],
          [-0.5, depth - 0.5],
          [0, item.height / PHYSICAL_Z],
        ];
        expect
          .soft(Math.min(...coordinates), item.name)
          .toBeGreaterThanOrEqual(range[axis][0] - 1e-8);
        expect.soft(Math.max(...coordinates), item.name).toBeLessThanOrEqual(range[axis][1] + 1e-8);
      }
      for (let turns = 0; turns < 4; turns++) {
        const sprite = view(item.sprite, turns);
        expect.soft(opaque(sprite), item.name).toBeGreaterThan(150);
        expect.soft(new Set(sprite.pixels).size, item.name).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it('animates the fountain and the queue monitor in the world', () => {
    const animated = WORLD_SCENERY.filter((item) => item.animated);
    expect(animated.map((item) => item.name)).toEqual([
      'Fernspring fountain',
      'Moonseed queue monitor',
    ]);
    for (const item of animated) {
      const frames = worldSceneryAnimation(item)!.map((mesh) => renderMesh(physicalToLevels(mesh)));
      expect(
        new Set(frames.map((frame) => frame.pixels.join(','))).size,
        item.name,
      ).toBeGreaterThanOrEqual(4);
    }
  });

  it('renders all 11 Grand monumental models within their multi-tile footprints at all four views', () => {
    expect(GRAND_SCENERY).toHaveLength(11);
    for (const item of GRAND_SCENERY) {
      const mesh = SCENERY_MODELS[item.sprite]!();
      expect(item.footprint, item.name).toBeDefined();
      const [width, depth] = item.footprint!;
      const vertices = mesh.flatMap((tri) => tri.v);
      const xs = vertices.map(([x]) => x);
      const ys = vertices.map(([, y]) => y);
      const zs = vertices.map(([, , z]) => z);
      expect(Math.min(...xs), item.name).toBeGreaterThanOrEqual(-0.5);
      expect(Math.max(...xs), item.name).toBeLessThanOrEqual(width - 0.5);
      expect(Math.max(...xs), item.name).toBeGreaterThan(width - 1);
      expect(Math.min(...ys), item.name).toBeGreaterThanOrEqual(-0.5);
      expect(Math.max(...ys), item.name).toBeLessThanOrEqual(depth - 0.5);
      expect(Math.max(...ys), item.name).toBeGreaterThan(depth - 1);
      expect(Math.min(...zs), item.name).toBeGreaterThanOrEqual(0);
      // Keep below the 3D Coaster POV large-model triangle budget so nothing decimates away.
      expect(mesh.length, `${item.name} triangles`).toBeLessThanOrEqual(2600);
      for (let turns = 0; turns < 4; turns++) {
        const sprite = view(item.sprite, turns);
        expect(opaque(sprite), `${item.name} view-${turns}`).toBeGreaterThan(600);
        expect(new Set(sprite.pixels).size, `${item.name} colors`).toBeGreaterThanOrEqual(7);
      }
    }
  });

  it('keeps multi-tile models within the same rotated tile footprint used for placement', () => {
    expect(WORLD_SCENERY.some((item) => item.footprint)).toBe(true);
    for (const item of WORLD_SCENERY) {
      if (!item.footprint) continue;
      const [width, length] = item.footprint;
      const vertices = SCENERY_MODELS[item.sprite]!().flatMap((triangle) => triangle.v);
      const xs = vertices.map(([x]) => x);
      const ys = vertices.map(([, y]) => y);
      expect(Math.min(...xs), item.name).toBeGreaterThanOrEqual(-0.5);
      expect(Math.max(...xs), item.name).toBeLessThanOrEqual(width - 0.5);
      expect(Math.min(...ys), item.name).toBeGreaterThanOrEqual(-0.5);
      expect(Math.max(...ys), item.name).toBeLessThanOrEqual(length - 0.5);
      expect(Math.max(...xs), item.name).toBeGreaterThan(width - 1);
      expect(Math.max(...ys), item.name).toBeGreaterThan(length - 1);
      expect(view(item.sprite, 0).width, item.name).toBeGreaterThan(64);
    }
  });

  it.each(native.map((item) => [item.name, item] as const))(
    '%s reserves the vertical space the model occupies',
    (_name, item) => {
      const mesh = SCENERY_MODELS[item.sprite]!();
      const top = Math.max(...mesh.flatMap((t) => t.v.map((p) => p[2])));
      expect(item.height).toBe(Math.max(1, Math.ceil((top * PHYSICAL_Z) / 1 - 1e-6)));
    },
  );

  it('draws every directional model differently when quarter-turned', () => {
    for (const item of native.filter((entry) => entry.directional)) {
      const front = view(item.sprite, 0).pixels.join(',');
      const changesWithFacing = [1, 2, 3].some(
        (turns) => view(item.sprite, turns).pixels.join(',') !== front,
      );
      expect.soft(changesWithFacing, item.name).toBe(true);
    }
  });

  it('looks meaningfully different from every other decoration', () => {
    const sprites = native.map(({ name, sprite }) => ({ name, frame: view(sprite, 0) }));
    const originX = Math.max(...sprites.map(({ frame }) => frame.anchor.x));
    const originY = Math.max(...sprites.map(({ frame }) => frame.anchor.y));
    const width = originX + Math.max(...sprites.map(({ frame }) => frame.width - frame.anchor.x));
    const height = originY + Math.max(...sprites.map(({ frame }) => frame.height - frame.anchor.y));
    // Align once at the common ground pivot, then inspect only the smaller image's opaque pixels.
    const silhouettes = sprites.map(({ name, frame }) => {
      const pixels = new Uint8Array(width * height).fill(TRANSPARENT);
      const occupied: number[] = [];
      const left = originX - frame.anchor.x;
      const top = originY - frame.anchor.y;
      for (let y = 0; y < frame.height; y++) {
        for (let x = 0; x < frame.width; x++) {
          const color = frame.pixels[y * frame.width + x];
          if (color === TRANSPARENT) continue;
          const index = (top + y) * width + left + x;
          pixels[index] = color;
          occupied.push(index);
        }
      }
      return { name, pixels, occupied };
    });
    for (const [index, first] of silhouettes.entries()) {
      for (const second of silhouettes.slice(index + 1)) {
        const [smaller, larger] =
          first.occupied.length <= second.occupied.length ? [first, second] : [second, first];
        let overlap = 0;
        let sameColor = 0;
        for (const pixel of smaller.occupied) {
          if (larger.pixels[pixel] === TRANSPARENT) continue;
          overlap++;
          if (smaller.pixels[pixel] === larger.pixels[pixel]) sameColor++;
        }
        const union = first.occupied.length + second.occupied.length - overlap;
        expect(1 - sameColor / union, `${first.name} vs ${second.name}`).toBeGreaterThan(0.2);
      }
    }
  });
});
