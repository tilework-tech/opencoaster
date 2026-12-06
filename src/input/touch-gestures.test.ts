import { describe, expect, it, vi } from 'vitest';
import {
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  rotateCameraAtScreenPoint,
  zoomCameraSmoothAt,
} from './camera-controls';
import { PointerInput } from './pointer-input';
import type { PointerInputActions, PointerSample } from './pointer-input';
import { attachTouchFallback } from '../app/input';
import type { Camera, MapData } from '../render/renderer';
import { project } from '../render/projection';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';

function touch(pointerId: number, x: number, y: number): PointerSample {
  return { pointerId, x, y, pointerType: 'touch', shiftKey: false };
}

function makeFlatMap(width = 16, height = 16, tileHeight = 2): MapData {
  const heights = new Uint8Array(width * height);
  heights.fill(tileHeight);
  return {
    width,
    height,
    heights,
    surface: new Uint8Array(width * height),
    slope: new Uint8Array(width * height),
  };
}

function worldUnderScreen(
  camera: Camera,
  screenX: number,
  screenY: number,
  viewport: { width: number; height: number },
): [number, number] {
  return [
    camera.x + (screenX - viewport.width / 2) / camera.zoom,
    camera.y + (screenY - viewport.height / 2) / camera.zoom,
  ];
}

function createCameraHarness(
  toolName = 'select',
  initialCamera: Camera = { x: 120, y: 260, zoom: 1, rotation: 0 },
  viewport = { width: 390, height: 844 },
  map: MapData = makeFlatMap(),
) {
  const camera: Camera = { ...initialCamera };
  const events: string[] = [];
  let pinchActive = false;

  const actions: PointerInputActions = {
    tool: () => toolName,
    pan: (dx, dy) => {
      events.push(`pan:${dx.toFixed(1)},${dy.toFixed(1)}`);
      camera.x -= dx / camera.zoom;
      camera.y -= dy / camera.zoom;
    },
    zoomStart: () => {
      pinchActive = true;
      events.push('zoomStart');
    },
    zoom: (scale, x, y, scaleDelta) => {
      if (!pinchActive) return;
      const target = scaleDelta !== undefined ? camera.zoom * scaleDelta : scale;
      zoomCameraSmoothAt(camera, target, x, y, viewport);
    },
    zoomEnd: () => {
      pinchActive = false;
      events.push('zoomEnd');
    },
    rotate: (direction, x, y) => {
      events.push(`rotate:${direction}`);
      if (x !== undefined && y !== undefined) {
        rotateCameraAtScreenPoint(camera, map, direction, x, y, viewport);
      } else {
        rotateCameraAtScreenPoint(
          camera,
          map,
          direction,
          viewport.width / 2,
          viewport.height / 2,
          viewport,
        );
      }
    },
    multiTouchStart: () => events.push('multiTouchStart'),
    tap: (x, y) => events.push(`tap:${x},${y}`),
    hold: (x, y) => events.push(`hold:${x},${y}`),
    paint: (x, y) => events.push(`paint:${x},${y}`),
    pathDragStart: () => {
      events.push('pathDragStart');
      return true;
    },
    pathDragMove: () => events.push('pathDragMove'),
    pathDragEnd: () => events.push('pathDragEnd'),
    pathDragCancel: () => events.push('pathDragCancel'),
    wallDragStart: () => {
      events.push('wallDragStart');
      return true;
    },
    wallDragMove: () => events.push('wallDragMove'),
    wallDragEnd: () => events.push('wallDragEnd'),
    wallDragCancel: () => events.push('wallDragCancel'),
    personDragStart: () => {
      events.push('personDragStart');
      return true;
    },
    personDragMove: () => events.push('personDragMove'),
    personDragEnd: () => events.push('personDragEnd'),
    personDragCancel: () => events.push('personDragCancel'),
    landDragStart: () => events.push('landDragStart'),
    landDragMove: () => events.push('landDragMove'),
    landDragEnd: () => events.push('landDragEnd'),
    landDragCancel: () => events.push('landDragCancel'),
  };

  return { camera, viewport, map, events, input: new PointerInput(actions) };
}

describe('mobile touch camera gestures', () => {
  it('smoothly pinch-zooms in and out continuously while pinning the world midpoint', () => {
    const { camera, viewport, input } = createCameraHarness();
    const anchorX = 140;
    const anchorY = 310;
    const worldBefore = worldUnderScreen(camera, anchorX, anchorY, viewport);

    // Start 100px apart centered on (140, 310)
    input.pointerDown(touch(1, anchorX - 50, anchorY));
    input.pointerDown(touch(2, anchorX + 50, anchorY));

    // Spread to 135px (1.35x — previously ignored by discrete snapping!)
    input.pointerMove(touch(1, anchorX - 67.5, anchorY));
    input.pointerMove(touch(2, anchorX + 67.5, anchorY));
    expect(camera.zoom).toBeCloseTo(1.35, 5);
    const worldMid = worldUnderScreen(camera, anchorX, anchorY, viewport);
    expect(worldMid[0]).toBeCloseTo(worldBefore[0], 5);
    expect(worldMid[1]).toBeCloseTo(worldBefore[1], 5);

    // Pinch back in to 75px (0.75x of original)
    input.pointerMove(touch(1, anchorX - 37.5, anchorY));
    input.pointerMove(touch(2, anchorX + 37.5, anchorY));
    expect(camera.zoom).toBeCloseTo(0.75, 5);
    const worldAfter = worldUnderScreen(camera, anchorX, anchorY, viewport);
    expect(worldAfter[0]).toBeCloseTo(worldBefore[0], 5);
    expect(worldAfter[1]).toBeCloseTo(worldBefore[1], 5);

    input.pointerUp(touch(2, anchorX + 37.5, anchorY));
    input.pointerUp(touch(1, anchorX - 37.5, anchorY));
  });

  it('clamps continuous zoom to [MIN_ZOOM, MAX_ZOOM] and responds immediately on reversal', () => {
    expect(clampZoom(0.1)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(MIN_ZOOM);

    const { camera, input } = createCameraHarness('select', { x: 0, y: 0, zoom: 2.5, rotation: 0 });
    input.pointerDown(touch(1, 150, 400));
    input.pointerDown(touch(2, 250, 400));

    // Spread 3x -> hits MAX_ZOOM (4.0)
    input.pointerMove(touch(1, 50, 400));
    input.pointerMove(touch(2, 350, 400));
    expect(camera.zoom).toBe(MAX_ZOOM);

    // Immediately pinch inward by 10% -> responds right away without any dead zone
    input.pointerMove(touch(1, 65, 400));
    input.pointerMove(touch(2, 335, 400));
    expect(camera.zoom).toBeCloseTo(MAX_ZOOM * (270 / 300), 5);
    expect(camera.zoom).toBeLessThan(MAX_ZOOM);

    // Pinch very tight -> clamps to MIN_ZOOM (0.5)
    input.pointerMove(touch(1, 190, 400));
    input.pointerMove(touch(2, 210, 400));
    expect(camera.zoom).toBe(MIN_ZOOM);
  });

  it.each(['select', 'path', 'scenery', 'land', 'zoo-barrier'])(
    'simultaneously pans and pinch-zooms around a moving midpoint in %s tool',
    (tool) => {
      const { camera, viewport, input } = createCameraHarness(tool);
      const startMidX = 160;
      const startMidY = 360;
      const worldPinned = worldUnderScreen(camera, startMidX, startMidY, viewport);

      input.pointerDown(touch(1, startMidX - 40, startMidY));
      input.pointerDown(touch(2, startMidX + 40, startMidY));

      // Move midpoint by (+45, -30) while spreading from 80px to 120px (1.5x)
      const endMidX = startMidX + 45;
      const endMidY = startMidY - 30;
      input.pointerMove(touch(1, endMidX - 60, endMidY));
      input.pointerMove(touch(2, endMidX + 60, endMidY));

      expect(camera.zoom).toBeCloseTo(1.5, 5);
      const worldNow = worldUnderScreen(camera, endMidX, endMidY, viewport);
      expect(worldNow[0]).toBeCloseTo(worldPinned[0], 5);
      expect(worldNow[1]).toBeCloseTo(worldPinned[1], 5);
    },
  );

  it('rotates CW and CCW around the off-center pinch midpoint with crisp threshold and hysteresis', () => {
    const map = makeFlatMap(16, 16, 2);
    const viewport = { width: 390, height: 844 };
    const anchorX = 130;
    const anchorY = 340;
    const initialCamera: Camera = { x: 0, y: 240, zoom: 1.5, rotation: 0 };
    const { camera, input } = createCameraHarness('select', initialCamera, viewport, map);

    // Measure exact world tile coordinate projected to the pinch midpoint (anchorX, anchorY)
    const focusZ = 2 * Z_STEP;
    const targetTileX = 7.5 * TILE_UNITS;
    const targetTileY = 6.5 * TILE_UNITS;
    const projBefore = new Float64Array(2);
    project(targetTileX, targetTileY, focusZ, map.width, map.height, 0, projBefore);
    // Place camera so (targetTileX, targetTileY, focusZ) projects onto (anchorX, anchorY)
    camera.x = projBefore[0]! - (anchorX - viewport.width / 2) / camera.zoom;
    camera.y = projBefore[1]! - (anchorY - viewport.height / 2) / camera.zoom;

    const r = 70;
    const setTwist = (deg: number) => {
      const rad = (deg * Math.PI) / 180;
      input.pointerMove(touch(1, anchorX - Math.cos(rad) * r, anchorY - Math.sin(rad) * r));
      input.pointerMove(touch(2, anchorX + Math.cos(rad) * r, anchorY + Math.sin(rad) * r));
    };

    input.pointerDown(touch(1, anchorX - r, anchorY));
    input.pointerDown(touch(2, anchorX + r, anchorY));

    // Small 25° twist stays below threshold -> no rotation
    setTwist(25);
    expect(camera.rotation).toBe(0);

    // Crossing ~37.2° threshold at 42° rotates CW once (+1) around (anchorX, anchorY)
    setTwist(42);
    expect(camera.rotation).toBe(1);

    // Verify exact world point stays pinned under (anchorX, anchorY) after rotation!
    const projAfterCW = new Float64Array(2);
    project(targetTileX, targetTileY, focusZ, map.width, map.height, 1, projAfterCW);
    const screenXAfter = viewport.width / 2 + (projAfterCW[0]! - camera.x) * camera.zoom;
    const screenYAfter = viewport.height / 2 + (projAfterCW[1]! - camera.y) * camera.zoom;
    expect(screenXAfter).toBeCloseTo(anchorX, 4);
    expect(screenYAfter).toBeCloseTo(anchorY, 4);

    // Hysteresis: wobbling back 30° (42° -> 12°) does NOT jitter back to rotation 0
    setTwist(12);
    expect(camera.rotation).toBe(1);

    // Deliberate CCW twist past reverse threshold (12° -> -15°, total -57° from 42°) rotates back to 0
    setTwist(-15);
    expect(camera.rotation).toBe(0);

    // Continuous large CCW twist (-15° -> -85°, delta -70° >= 60° repeat threshold) steps again to 3
    setTwist(-85);
    expect(camera.rotation).toBe(3);

    input.pointerUp(touch(2, anchorX, anchorY - r));
    input.pointerUp(touch(1, anchorX, anchorY + r));
  });

  it.each(['path', 'scenery', 'land', 'clear', 'track', 'zoo-barrier', 'patrol'])(
    'cancels in-progress %s drag and suppresses all single-finger actions until ALL pointers lift',
    (tool) => {
      const { events, input } = createCameraHarness(tool);

      // Finger 1 lands and moves slightly (enough to start a drag stroke in build tools)
      input.pointerDown(touch(1, 150, 350));
      input.pointerMove(touch(1, 162, 354));

      // Finger 2 lands -> must immediately cancel any active drag and suppress single-touch
      input.pointerDown(touch(2, 250, 350));
      expect(input.isMultiTouch()).toBe(true);
      expect(events).toContain('multiTouchStart');
      if (tool === 'path') expect(events).toContain('pathDragCancel');
      if (tool === 'scenery' || tool === 'zoo-barrier') expect(events).toContain('wallDragCancel');
      if (tool === 'land') expect(events).toContain('landDragCancel');

      // Pinch & twist
      input.pointerMove(touch(1, 130, 350));
      input.pointerMove(touch(2, 270, 350));

      const beforeLiftIndex = events.length;
      // Lift finger 2 FIRST, then move finger 1 significantly before lifting finger 1
      input.pointerUp(touch(2, 270, 350));
      expect(input.isMultiTouch()).toBe(true);
      input.pointerMove(touch(1, 190, 410));
      input.pointerMove(touch(1, 210, 430));
      input.pointerUp(touch(1, 210, 430));

      // Multi-touch flag resets ONLY after all pointers have lifted
      expect(input.isMultiTouch()).toBe(false);

      // Zero stray taps, drags, paints, or pan jolts occurred during staggered lift!
      const afterLiftEvents = events.slice(beforeLiftIndex);
      expect(afterLiftEvents).toEqual(['zoomEnd']);

      // And NEVER committed pathDragEnd / wallDragEnd / tap at any point during the gesture!
      expect(events.some((e) => e.startsWith('tap:'))).toBe(false);
      expect(events).not.toContain('pathDragEnd');
      expect(events).not.toContain('wallDragEnd');

      // Next clean single-finger tap works normally again
      input.pointerDown(touch(3, 180, 360));
      input.pointerUp(touch(3, 180, 360));
      expect(events).toContain('tap:180,360');
    },
  );

  it('supports TouchEvent fallback cleanly with preventDefault on multi-touch', () => {
    const { camera, input } = createCameraHarness('path');
    const target = new EventTarget();
    const onFirstTouch = vi.fn();
    const detach = attachTouchFallback(target, input, onFirstTouch);

    const makeTouchList = (
      points: Array<{ identifier: number; clientX: number; clientY: number }>,
    ) => ({
      length: points.length,
      item: (i: number) => points[i] ?? null,
    });
    const dispatchTouch = (
      type: string,
      touches: Array<{ identifier: number; clientX: number; clientY: number }>,
      changed: Array<{ identifier: number; clientX: number; clientY: number }>,
    ) => {
      const event = new Event(type, { cancelable: true }) as unknown as {
        touches: ReturnType<typeof makeTouchList>;
        changedTouches: ReturnType<typeof makeTouchList>;
        shiftKey: boolean;
        defaultPrevented: boolean;
      };
      event.touches = makeTouchList(touches);
      event.changedTouches = makeTouchList(changed);
      event.shiftKey = false;
      target.dispatchEvent(event as unknown as Event);
      return event;
    };

    const p1 = { identifier: 0, clientX: 140, clientY: 400 };
    const p2 = { identifier: 1, clientX: 240, clientY: 400 };
    const start1 = dispatchTouch('touchstart', [p1], [p1]);
    expect(start1.defaultPrevented).toBe(false);
    expect(onFirstTouch).toHaveBeenCalledTimes(1);

    const start2 = dispatchTouch('touchstart', [p1, p2], [p2]);
    expect(start2.defaultPrevented).toBe(true);
    expect(input.isMultiTouch()).toBe(true);

    const p1Out = { identifier: 0, clientX: 110, clientY: 400 };
    const p2Out = { identifier: 1, clientX: 270, clientY: 400 };
    const move = dispatchTouch('touchmove', [p1Out, p2Out], [p1Out, p2Out]);
    expect(move.defaultPrevented).toBe(true);
    expect(camera.zoom).toBeCloseTo(1.6, 5);

    dispatchTouch('touchend', [p1Out], [p2Out]);
    expect(input.isMultiTouch()).toBe(true);
    dispatchTouch('touchend', [], [p1Out]);
    expect(input.isMultiTouch()).toBe(false);

    detach();
  });
});
