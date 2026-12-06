import { describe, expect, it } from 'vitest';
import { OUTLINE, PALETTE, ramp } from './palette';
import { box, material, quad, rotateMesh } from './mesh';
import { project, renderMesh, renderWorldMesh, SPRITE_PIXEL_SCALE, TRANSPARENT } from './raster';

const asphalt = material(ramp('asphalt'));

function opaqueCount(pixels: Uint8Array): number {
  return pixels.reduce((n, p) => n + (p === TRANSPARENT ? 0 : 1), 0);
}

describe('dimetric projection', () => {
  it('maps tile steps onto the 64x32 diamond and height levels onto 16px', () => {
    const origin = project(0, 0, 0);
    expect(project(1, 0, 0)).toEqual([origin[0] + 32, origin[1] + 16]);
    expect(project(0, 1, 0)).toEqual([origin[0] - 32, origin[1] + 16]);
    expect(project(0, 0, 1)).toEqual([origin[0], origin[1] - 16]);
  });
});

describe('renderMesh', () => {
  const tile = [
    ...quad(
      [
        [-0.5, -0.5, 0],
        [0.5, -0.5, 0],
        [0.5, 0.5, 0],
        [-0.5, 0.5, 0],
      ],
      asphalt,
    ),
  ];

  it('rasterises a flat tile as the classic 64x32 diamond with 2px-stepped rows', () => {
    const sprite = renderMesh(tile, { outline: false });
    expect(sprite.width).toBe(64);
    expect(sprite.height).toBe(32);
    expect(opaqueCount(sprite.pixels)).toBe(1024);
    const rowWidth = (y: number): number =>
      sprite.pixels.slice(y * 64, y * 64 + 64).filter((p) => p !== TRANSPARENT).length;
    expect(rowWidth(0)).toBe(2);
    expect(rowWidth(15)).toBe(62);
    expect(rowWidth(16)).toBe(62);
    expect(rowWidth(31)).toBe(2);
    expect(sprite.anchor).toEqual({ x: 32, y: 16 });
  });

  it('is deterministic', () => {
    const a = renderMesh(box([-0.3, -0.3, 0], [0.3, 0.3, 0.5], asphalt));
    const b = renderMesh(box([-0.3, -0.3, 0], [0.3, 0.3, 0.5], asphalt));
    expect(Buffer.from(a.pixels).equals(Buffer.from(b.pixels))).toBe(true);
  });

  it('lights the top brightest, then the +y face, then the +x face', () => {
    const sprite = renderMesh(box([-0.4, -0.4, 0], [0.4, 0.4, 1], asphalt), { outline: false });
    const at = (sx: number, sy: number): number =>
      sprite.pixels[(sprite.anchor.y + sy) * sprite.width + sprite.anchor.x + sx];
    const top = at(0, -16);
    const left = at(-10, 4);
    const right = at(10, 4);
    expect(asphalt.ramp.indexOf(top)).toBeGreaterThan(asphalt.ramp.indexOf(left));
    expect(asphalt.ramp.indexOf(left)).toBeGreaterThan(asphalt.ramp.indexOf(right));
  });

  it('only uses palette colours and no half-transparent pixels', () => {
    const sprite = renderMesh(box([-0.3, -0.3, 0], [0.3, 0.3, 0.5], asphalt));
    for (const p of sprite.pixels) expect(p === TRANSPARENT || p < PALETTE.length).toBe(true);
  });

  it('adds a one pixel outline around the silhouette', () => {
    const plain = renderMesh(tile, { outline: false });
    const outlined = renderMesh(tile, { outline: true });
    expect(outlined.width).toBe(plain.width + 2);
    expect(outlined.height).toBe(plain.height + 2);
    expect(opaqueCount(outlined.pixels)).toBeGreaterThan(opaqueCount(plain.pixels));
  });

  it('rotates models a quarter turn per view', () => {
    const post = box([0.2, -0.1, 0], [0.4, 0.1, 1], asphalt);
    const base = renderMesh(post, { outline: false });
    const turned = renderMesh(rotateMesh(post, 1), { outline: false });
    expect(Buffer.from(turned.pixels).equals(Buffer.from(base.pixels))).toBe(false);
    const full = renderMesh(rotateMesh(post, 4), { outline: false });
    expect(Buffer.from(full.pixels).equals(Buffer.from(base.pixels))).toBe(true);
  });

  it('keeps anchors centred horizontally with even dimensions', () => {
    const sprite = renderMesh(box([0.2, -0.1, 0], [0.4, 0.1, 1], asphalt));
    expect(sprite.width % 2).toBe(0);
    expect(sprite.height % 2).toBe(0);
    expect(sprite.anchor.x).toBe(sprite.width / 2);
  });
});

describe('renderMesh height map', () => {
  const stone = material(ramp('asphalt'));

  function heightAt(sprite: ReturnType<typeof renderMesh>, sx: number, sy: number): number {
    return sprite.heights![(sy + sprite.anchor.y) * sprite.width + sx + sprite.anchor.x];
  }

  it('records the height in levels of the visible surface at every opaque pixel', () => {
    const sprite = renderMesh(box([-0.25, -0.25, 0], [0.25, 0.25, 2], stone), { outline: false });
    // Screen point of the top face centre: (0, 0, 2) projects 32px above the origin.
    expect(heightAt(sprite, 0, -32)).toBeCloseTo(2, 1);
    // A point on the front-right wall at height 1: (0.25, 0, 1).
    const [wx, wy] = project(0.25, 0, 1);
    expect(heightAt(sprite, Math.floor(wx) - 1, Math.floor(wy))).toBeCloseTo(1, 0);
  });

  it('keeps the nearer surface where two parts of the mesh overlap on screen', () => {
    const back = box([-0.5, -0.5, 0], [-0.3, -0.3, 3], stone);
    const front = box([0.3, 0.3, 0], [0.5, 0.5, 0.5], stone);
    const sprite = renderMesh([...back, ...front], { outline: false });
    // The front block's top centre (0.4, 0.4, 0.5) lies on the same screen ray as a point of the
    // tall back column at height 2.1; the front block is nearer, so its height wins.
    const [sx, sy] = project(0.4, 0.4, 0.5);
    expect(heightAt(sprite, Math.floor(sx), Math.floor(sy))).toBeCloseTo(0.5, 1);
  });

  it('marks transparent pixels as having no height and gives outline pixels a neighbour height', () => {
    const sprite = renderMesh(box([-0.25, -0.25, 0], [0.25, 0.25, 1], stone));
    for (let i = 0; i < sprite.pixels.length; i++) {
      if (sprite.pixels[i] === TRANSPARENT) expect(Number.isNaN(sprite.heights![i])).toBe(true);
      else expect(Number.isFinite(sprite.heights![i])).toBe(true);
    }
  });
});

describe('world sprite lighting', () => {
  it('bakes world meshes at 2x Retina tile density (128x64 diamond) with levels-based heights', () => {
    const tile = [
      ...quad(
        [
          [-0.5, -0.5, 0],
          [0.5, -0.5, 0],
          [0.5, 0.5, 0],
          [-0.5, 0.5, 0],
        ],
        asphalt,
      ),
    ];
    const sprite = renderWorldMesh(tile, { outline: false });
    expect(sprite.pixelScale).toBe(SPRITE_PIXEL_SCALE);
    expect(sprite.width).toBe(64 * SPRITE_PIXEL_SCALE);
    expect(sprite.height).toBe(32 * SPRITE_PIXEL_SCALE);
    expect(sprite.anchor).toEqual({
      x: 32 * SPRITE_PIXEL_SCALE,
      y: 16 * SPRITE_PIXEL_SCALE,
    });
    expect(opaqueCount(sprite.pixels)).toBe(1024 * SPRITE_PIXEL_SCALE * SPRITE_PIXEL_SCALE);

    const tall = renderWorldMesh(box([-0.25, -0.25, 0], [0.25, 0.25, 2], asphalt), {
      outline: false,
    });
    const topHeight =
      tall.heights![(tall.anchor.y - 32 * SPRITE_PIXEL_SCALE) * tall.width + tall.anchor.x];
    expect(topHeight).toBeCloseTo(2, 1);
  });

  it('dithers broad faces without changing their depth or coverage', () => {
    const mesh = box([-0.4, -0.4, 0], [0.4, 0.4, 1], asphalt);
    const icon = renderMesh(mesh, { outline: false, pixelScale: SPRITE_PIXEL_SCALE });
    const world = renderWorldMesh(mesh, { outline: false });
    const top = (sprite: typeof world) =>
      sprite.pixels.filter((_, i) => Math.abs(sprite.heights![i] - 1) < 0.001);
    expect(new Set(top(world)).size).toBeGreaterThan(new Set(top(icon)).size);
    expect(world.heights).toEqual(icon.heights);
    expect(renderWorldMesh(mesh, { outline: false }).pixels).toEqual(world.pixels);
  });

  it('darkens a ledge next to a raised part without extending the silhouette', () => {
    const base = box([-0.5, -0.5, 0], [0.5, 0.5, 0.1], asphalt);
    const post = box([-0.08, -0.15, 0.1], [0.08, 0.15, 0.7], asphalt);
    const open = renderWorldMesh(base, { outline: false });
    const withPost = renderWorldMesh([...base, ...post], { outline: false });
    const at = (sprite: typeof open, x: number, y: number) =>
      sprite.pixels[(sprite.anchor.y + y) * sprite.width + sprite.anchor.x + x];
    const sum = (index: number) => PALETTE[index].reduce((a, b) => a + b, 0);
    const s = SPRITE_PIXEL_SCALE;
    const darker = [-s, 0, s].some((x) =>
      [2, 3, 4, 5, 6].some((y) => sum(at(withPost, x, y * s)) < sum(at(open, x, y * s))),
    );
    expect(darker).toBe(true);
    expect(opaqueCount(withPost.pixels)).toBe(
      opaqueCount(renderMesh([...base, ...post], { outline: false, pixelScale: s }).pixels),
    );
  });

  it('emits warm-sunlight / cool-shadow hue-shifted 24-bit rgba with miniature edge shading and zero cartoon black outline', () => {
    const cube = box([-0.4, -0.4, 0], [0.4, 0.4, 1], material(ramp('stone')));
    const sprite = renderWorldMesh(cube);
    expect(sprite.rgba).toBeDefined();
    expect(sprite.rgba!.length).toBe(sprite.width * sprite.height * 4);
    const s = SPRITE_PIXEL_SCALE;
    const rgbaAt = (sx: number, sy: number) => {
      const idx = ((sprite.anchor.y + sy) * sprite.width + (sprite.anchor.x + sx)) * 4;
      return [
        sprite.rgba![idx]!,
        sprite.rgba![idx + 1]!,
        sprite.rgba![idx + 2]!,
        sprite.rgba![idx + 3]!,
      ] as const;
    };
    const top = rgbaAt(0, -16 * s);
    const right = rgbaAt(10 * s, 4 * s);
    expect(top[3]).toBe(255);
    expect(right[3]).toBe(255);
    // Warm sunlit top face is warmer (higher R-B) and brighter than cool-shaded right face.
    expect(top[0] - top[2]).toBeGreaterThan(right[0] - right[2]);
    expect(top[0] + top[1] + top[2]).toBeGreaterThan(right[0] + right[1] + right[2]);

    // Every opaque pixel has alpha 255, every transparent pixel has alpha 0, and ZERO cartoon OUTLINE halo exists.
    let outlinePixels = 0;
    for (let i = 0; i < sprite.pixels.length; i++) {
      expect(sprite.rgba![i * 4 + 3]).toBe(sprite.pixels[i] === TRANSPARENT ? 0 : 255);
      if (sprite.pixels[i] === OUTLINE) outlinePixels++;
    }
    expect(outlinePixels).toBe(0);
  });
});
