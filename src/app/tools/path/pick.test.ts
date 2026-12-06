import { describe, expect, it } from 'vitest';
import { project, type Rotation } from '../../../render/projection';
import { defaultViewVisibility } from '../../../render/view-visibility';
import { TILE_UNITS, Z_STEP } from '../../../sim/core/constants';
import { PathFlag, SLOPE_DIR_SHIFT } from '../../../sim/map/tile-map';
import { pickPathElement, pickTileAtLevel } from './pick';

function screenPoint(
  tx: number,
  ty: number,
  level: number,
  map: { width: number; height: number },
  camera: { x: number; y: number; zoom: number; rotation: Rotation },
  viewport: { width: number; height: number },
): [number, number] {
  const out = new Float64Array(2);
  project(
    tx * TILE_UNITS,
    ty * TILE_UNITS,
    level * Z_STEP,
    map.width,
    map.height,
    camera.rotation,
    out,
  );
  return [
    viewport.width / 2 + (out[0]! - camera.x) * camera.zoom,
    viewport.height / 2 + (out[1]! - camera.y) * camera.zoom,
  ];
}

describe('pickPathElement', () => {
  const viewport = { width: 800, height: 600 };

  it('hits an elevated bridge diamond directly instead of clicking through to terrain behind it', () => {
    const map = {
      width: 16,
      height: 16,
      heights: new Uint8Array(256).fill(2),
      pathCount: 1,
      pathElements: [8, 8, 6, 0b0101, 0, 0],
    };
    for (const rotation of [0, 1, 2, 3] as const) {
      const camera = { x: 0, y: 256, zoom: 1, rotation };
      const [sx, sy] = screenPoint(8.5, 8.5, 6, map, camera, viewport);
      expect(pickPathElement(sx, sy, map, camera, viewport)).toEqual({
        x: 8,
        y: 8,
        base: 6,
        rises: -1,
        edges: 0b0101,
        elevated: true,
      });
    }
  });

  it('selects the elevated bridge when a ground path exists underneath on the same tile', () => {
    const map = {
      width: 16,
      height: 16,
      heights: new Uint8Array(256).fill(2),
      pathCount: 2,
      // Ground path at (8, 8, z=2) and bridge directly above at (8, 8, z=5)
      pathElements: [8, 8, 2, 0b1010, 0, 0, 8, 8, 5, 0b0101, 0, 0],
    };
    const camera = { x: 0, y: 256, zoom: 1, rotation: 0 as Rotation };
    const [bridgeX, bridgeY] = screenPoint(8.5, 8.5, 5, map, camera, viewport);
    expect(pickPathElement(bridgeX, bridgeY, map, camera, viewport)).toMatchObject({
      x: 8,
      y: 8,
      base: 5,
      elevated: true,
    });
    const [groundX, groundY] = screenPoint(8.5, 8.5, 2, map, camera, viewport);
    expect(pickPathElement(groundX, groundY, map, camera, viewport)).toMatchObject({
      x: 8,
      y: 8,
      base: 2,
      elevated: false,
    });
  });

  it('hits a sloped elevated ramp using its sloped corner heights', () => {
    const flags = PathFlag.Sloped | (0 << SLOPE_DIR_SHIFT) | 0b0101;
    const map = {
      width: 16,
      height: 16,
      heights: new Uint8Array(256).fill(2),
      pathCount: 1,
      pathElements: [8, 8, 4, flags, 0, 0],
    };
    const camera = { x: 0, y: 256, zoom: 1, rotation: 0 as Rotation };
    const [sx, sy] = screenPoint(8.5, 8.5, 4.5, map, camera, viewport);
    expect(pickPathElement(sx, sy, map, camera, viewport)).toEqual({
      x: 8,
      y: 8,
      base: 4,
      rises: 0,
      edges: 0b0101,
      elevated: true,
    });
  });

  it('prefers the front-most elevated bridge over a ground path behind it that shares the screen pixel', () => {
    const map = {
      width: 16,
      height: 16,
      heights: new Uint8Array(256).fill(2),
      pathCount: 2,
      // Ground path at (6, 6, z=2) projects to the exact same screen Y as elevated bridge at (8, 8, z=6)
      pathElements: [6, 6, 2, 0b0101, 0, 0, 8, 8, 6, 0b0101, 0, 0],
    };
    const camera = { x: 0, y: 256, zoom: 1, rotation: 0 as Rotation };
    const [sx, sy] = screenPoint(8.5, 8.5, 6, map, camera, viewport);
    expect(pickPathElement(sx, sy, map, camera, viewport)).toMatchObject({
      x: 8,
      y: 8,
      base: 6,
      elevated: true,
    });
    // Under Cut-Away at H = 4, the elevated bridge at z=6 is sliced away and the lower path wins
    const cutCamera = {
      ...camera,
      viewVisibility: { ...defaultViewVisibility(), cutAwayEnabled: true, cutAwayHeight: 4 },
    };
    expect(pickPathElement(sx, sy, map, cutCamera, viewport)).toMatchObject({
      x: 6,
      y: 6,
      base: 2,
      elevated: false,
    });
  });
});

describe('pickTileAtLevel', () => {
  const viewport = { width: 800, height: 600 };
  const map = { width: 16, height: 16 };

  it('projects back to the exact tile on an elevated horizontal plane in all 4 rotations', () => {
    for (const rotation of [0, 1, 2, 3] as const) {
      const camera = { x: 0, y: 256, zoom: 1.25, rotation };
      const [sx, sy] = screenPoint(10.5, 6.5, 7, map, camera, viewport);
      expect(pickTileAtLevel(sx, sy, 7, map, camera, viewport)).toEqual({ x: 10, y: 6 });
    }
  });
});
