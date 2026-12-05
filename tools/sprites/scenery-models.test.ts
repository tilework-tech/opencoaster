import { describe, expect, it } from 'vitest';
import { SCENERY_CATALOG } from '../../src/sim/map/scenery';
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
    expect(WORLD_THEMES).toHaveLength(15);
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
      const hashes = [0, 1, 2, 3].map((turns) => view(item.sprite, turns).pixels.join(','));
      expect.soft(new Set(hashes).size, item.name).toBeGreaterThanOrEqual(2);
    }
  });

  it('looks meaningfully different from every other decoration', () => {
    const silhouettes = native.map((item) => {
      const sprite = view(item.sprite, 0);
      return { name: item.name, sprite };
    });
    for (let a = 0; a < silhouettes.length; a++)
      for (let b = a + 1; b < silhouettes.length; b++) {
        const first = silhouettes[a]!.sprite;
        const second = silhouettes[b]!.sprite;
        const left = -Math.max(first.anchor.x, second.anchor.x);
        const right = Math.max(first.width - first.anchor.x, second.width - second.anchor.x);
        const top = -Math.max(first.anchor.y, second.anchor.y);
        const bottom = Math.max(first.height - first.anchor.y, second.height - second.anchor.y);
        let differing = 0;
        let union = 0;
        for (let y = top; y < bottom; y++) {
          const firstY = y + first.anchor.y;
          const secondY = y + second.anchor.y;
          const firstRow = firstY >= 0 && firstY < first.height ? firstY * first.width : -1;
          const secondRow = secondY >= 0 && secondY < second.height ? secondY * second.width : -1;
          for (let x = left; x < right; x++) {
            const firstX = x + first.anchor.x;
            const secondX = x + second.anchor.x;
            const one =
              firstRow >= 0 && firstX >= 0 && firstX < first.width
                ? first.pixels[firstRow + firstX]
                : TRANSPARENT;
            const two =
              secondRow >= 0 && secondX >= 0 && secondX < second.width
                ? second.pixels[secondRow + secondX]
                : TRANSPARENT;
            if (one !== TRANSPARENT || two !== TRANSPARENT) union++;
            if (one !== two) differing++;
          }
        }
        expect(
          differing / union,
          `${silhouettes[a]!.name} vs ${silhouettes[b]!.name}`,
        ).toBeGreaterThan(0.2);
      }
  });
});
