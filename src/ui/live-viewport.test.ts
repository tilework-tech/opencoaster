import { describe, expect, it } from 'vitest';
import { viewportSize, ViewportAim } from './live-viewport';

describe('inspection viewport camera', () => {
  const first = { x: 128, y: 384, z: 0 };
  const moved = { x: 640, y: 512, z: 32 };

  it('tracks changing world positions, holds its aim when paused and resumes on the live target', () => {
    const aim = new ViewportAim();
    aim.update(first);
    aim.update(moved);
    expect(aim.center).toEqual(moved);
    aim.toggleFollow();
    aim.update(first);
    expect(aim.center).toEqual(moved);
    expect(aim.target).toEqual(first);
    aim.toggleFollow();
    expect(aim.center).toEqual(first);
  });

  it('reframes a new target while follow is off and clears the view when no target remains', () => {
    const aim = new ViewportAim();
    aim.update(first);
    aim.toggleFollow();
    aim.update(moved, true);
    expect(aim.center).toEqual(moved);
    aim.update(null);
    expect(aim.center).toBeNull();
    aim.update(first);
    expect(aim.center).toEqual(first);
  });

  it('keeps rotation local, wraps quarter turns and caps the backing buffer proportionally', () => {
    const aim = new ViewportAim();
    aim.setInitialRotation(1);
    aim.rotate(-1);
    aim.rotate(-1);
    aim.setInitialRotation(2);
    expect(aim.rotation).toBe(3);
    expect(viewportSize(600, 300)).toEqual({ width: 256, height: 128, scale: 256 / 600 });
    expect(viewportSize(200, 112)).toEqual({ width: 200, height: 112, scale: 1 });
  });
});
