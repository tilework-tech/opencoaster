import { describe, expect, it } from 'vitest';
import { PATH_ADDITION_BROKEN, PathFlag } from '../sim/map/tile-map';
import { ParkLightBuffer, collectLitLamps } from './night-lighting';
import type { Camera, MapData } from './renderer';
import { defaultViewVisibility } from './view-visibility';

function lampMap(lamps: Array<{ x: number; y: number; data: number }>): MapData {
  const size = 16;
  const pathElements = new Int32Array(lamps.length * 6);
  lamps.forEach((lamp, i) => {
    pathElements.set([lamp.x, lamp.y, 4, PathFlag.Lamp | 0x05, lamp.data, 0], i * 6);
  });
  return {
    width: size,
    height: size,
    heights: new Uint8Array(size * size).fill(4),
    surface: new Uint8Array(size * size),
    slope: new Uint8Array(size * size),
    pathElements,
    pathCount: lamps.length,
  };
}

const camera: Camera = { x: 0, y: 256, zoom: 1, rotation: 0 };

describe('lit lamps', () => {
  it('lists every intact lamp in view with a position', () => {
    const lights = new ParkLightBuffer();
    const map = lampMap([
      { x: 7, y: 7, data: 0 },
      { x: 8, y: 7, data: 0 },
    ]);
    expect(collectLitLamps(map, camera, 800, 600, lights)).toBeGreaterThanOrEqual(2);
  });

  it('varies an intact lamp’s intensity without shifting its projected position', () => {
    const lights = new ParkLightBuffer();
    const map = lampMap([{ x: 7, y: 7, data: 0 }]);
    collectLitLamps(map, camera, 800, 600, lights, 0);
    const first = lights.data.slice(0, 4);
    collectLitLamps(map, camera, 800, 600, lights, 20);
    expect(lights.data.slice(0, 3)).toEqual(first.slice(0, 3));
    expect(lights.data[3]).not.toBe(first[3]);
    expect(lights.data[3]).toBeGreaterThan(0.8);
  });

  it('leaves broken lamps dark', () => {
    const lights = new ParkLightBuffer();
    const intact = collectLitLamps(lampMap([{ x: 7, y: 7, data: 0 }]), camera, 800, 600, lights);
    const broken = collectLitLamps(
      lampMap([{ x: 7, y: 7, data: PATH_ADDITION_BROKEN }]),
      camera,
      800,
      600,
      lights,
    );
    expect(intact).toBeGreaterThan(0);
    expect(broken).toBe(0);
  });

  it('skips lamps far outside the view', () => {
    const lights = new ParkLightBuffer();
    const far: Camera = { ...camera, x: 100000 };
    expect(collectLitLamps(lampMap([{ x: 7, y: 7, data: 0 }]), far, 800, 600, lights)).toBe(0);
  });

  it('keeps lamp intensity steady under reduced motion and respects Cut-Away & See-Through', () => {
    const lights = new ParkLightBuffer();
    const map = lampMap([{ x: 7, y: 7, data: 0 }]);
    collectLitLamps(map, camera, 800, 600, lights, 0, true);
    const steady0 = lights.data[3];
    collectLitLamps(map, camera, 800, 600, lights, 20, true);
    expect(lights.data[3]).toBe(steady0);
    expect(steady0).toBe(1);

    const cutCam: Camera = {
      ...camera,
      viewVisibility: { ...defaultViewVisibility(), cutAwayEnabled: true, cutAwayHeight: 3 },
    };
    expect(collectLitLamps(map, cutCam, 800, 600, lights, 0, true)).toBe(0);

    const seeCam: Camera = {
      ...camera,
      viewVisibility: { ...defaultViewVisibility(), seeThroughPathsAndSupports: true },
    };
    expect(collectLitLamps(map, seeCam, 800, 600, lights, 0, true)).toBeGreaterThan(0);
    expect(lights.data[3]).toBeLessThan(0.5);
  });
});
