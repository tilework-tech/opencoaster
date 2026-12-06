import type { Camera, Renderer } from '../../render/renderer';
import { pickTile, project } from '../../render/projection';
import { stepZoom } from '../../ui/zoom';
import type { ToolMode, GameUI } from '../../ui/game-ui';
import {
  capDevicePixelRatio,
  rotateCameraAtCenter,
  rotateCameraAtScreenPoint,
  zoomCameraAt,
  zoomCameraSmoothAt,
} from '../../input/camera-controls';
import { PointerInput } from '../../input/pointer-input';
import type { PointerSample } from '../../input/pointer-input';
import type { SimClient } from '../../worker/sim-client';
import type { CoasterPanel } from '../../ui/coaster-panel';
import type { LandController } from '../tools/land-controller';
import type { AreaController } from '../tools/area-controller';
import type { AreaBlueprintController } from '../tools/area-blueprint-controller';
import type { TrackHeatmapController } from '../tools/track-heatmap-controller';
import { pickPathElement } from '../tools/path/pick';
import { TILE_UNITS } from '../../sim/core/constants';

export function centreOnTile(x: number, y: number, sim: SimClient, camera: Camera): void {
  centreOnPosition(
    x * TILE_UNITS + TILE_UNITS / 2,
    y * TILE_UNITS + TILE_UNITS / 2,
    0,
    sim,
    camera,
  );
}

export function centreOnPosition(
  x: number,
  y: number,
  z: number,
  sim: SimClient,
  camera: Camera,
): void {
  const map = sim.map;
  if (!map) return;
  const out = new Float64Array(2);
  project(x, y, z, map.width, map.height, camera.rotation, out);
  camera.x = out[0];
  camera.y = out[1];
}

/** Footpath run drags, in client pixels. `start` returns false when the drag should pan instead. */
export interface PathDragHandlers {
  start(clientX: number, clientY: number): boolean;
  move(clientX: number, clientY: number): void;
  end(): void;
  cancel(): void;
  /** Mouse hover without a button held: previews the piece under the pointer. */
  hover(clientX: number, clientY: number): void;
  hoverEnd(): void;
}

/** The tile under a hovering pointer, with the pointer's client position for cursor labels. */
export interface PlacementHover {
  tile: [number, number];
  clientX: number;
  clientY: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
}

export interface CameraInputDependencies {
  canvas: HTMLCanvasElement;
  renderer: Renderer;
  sim: SimClient;
  camera: Camera;
  gameUi: GameUI;
  coasterPanel: CoasterPanel;
  selectedTool: () => ToolMode;
  gameActive: () => boolean;
  overlayOpen: () => boolean;
  setHiddenPaused: (hidden: boolean) => void;
  syncPause: () => void;
  handleCanvasClick: (x: number, y: number, shiftKey?: boolean, forceSelect?: boolean) => void;
  hoverObject: (x: number, y: number) => void;
  clearObjectHover: () => void;
  personDrag: {
    start(x: number, y: number): boolean;
    move(x: number, y: number): void;
    end(x: number, y: number): void;
    cancel(): void;
  };
  removePathAt: (x: number, y: number) => void;
  pathDrag: PathDragHandlers;
  wallDrag: {
    start(x: number, y: number, shiftKey: boolean): boolean;
    move(x: number, y: number): void;
    end(): void;
    cancel(): void;
  };
  land: LandController;
  areaTools: Record<'clear' | 'water', AreaController>;
  areaBlueprint?: AreaBlueprintController;
  trackHeatmap?: TrackHeatmapController;
  keepPlacementHover: (target: EventTarget | null) => boolean;
  rotateStationHover?: () => boolean;
  setPlacementHover: (hover: PlacementHover | null) => void;
  setBuildHover: (
    tile: [number, number] | null,
    clientX: number,
    clientY: number,
    shiftKey: boolean,
  ) => void;
  removeSceneryAt: (x: number, y: number) => void;
  /** Receives the canvas size in CSS pixels whenever it changes. */
  viewport: { width: number; height: number };
  /** Backing-buffer scale applied on top of the capped device pixel ratio. */
  renderScale: () => number;
  /** Hands back the resize routine so the frame loop can re-run it when the render scale changes. */
  registerResize: (resize: () => void) => void;
  /**
   * Hands back a routine that recomputes every hover for a stationary cursor, for when the camera
   * or the world changes underneath it.
   */
  registerRefreshHover: (refresh: () => void) => void;
  /** Undoes the last construction edit (Ctrl+Z / Cmd+Z). */
  undo?: () => void;
  /** Redoes the last undone construction edit (Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y). */
  redo?: () => void;
  /** Captures and downloads a full-park tiled Giant Park Screenshot (Ctrl+Shift+S). */
  giantScreenshot?: () => void;
}

function localPosition(canvas: HTMLCanvasElement, x: number, y: number): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return [x - rect.left, y - rect.top];
}

function pointerSample(event: PointerEvent): PointerSample {
  return {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    pointerType: event.pointerType,
    shiftKey: event.shiftKey,
  };
}

const TOUCH_POINTER_ID_OFFSET = 10_000;

function touchSample(touch: Touch, shiftKey: boolean): PointerSample {
  return {
    pointerId: TOUCH_POINTER_ID_OFFSET + touch.identifier,
    x: touch.clientX,
    y: touch.clientY,
    pointerType: 'touch',
    shiftKey,
  };
}

/**
 * Fallback TouchEvent adapter for environments without `PointerEvent` support.
 * Attached strictly to the game `<canvas>` so scrollable sheets and menus are never hijacked.
 */
export function attachTouchFallback(
  canvas: EventTarget,
  pointerInput: PointerInput,
  onFirstTouchStart?: () => void,
): () => void {
  const onTouchStart = (raw: Event): void => {
    const event = raw as TouchEvent;
    if (event.touches.length >= 2) event.preventDefault();
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches.item(i);
      if (!touch) continue;
      if (event.touches.length === 1 && !pointerInput.isMultiTouch()) onFirstTouchStart?.();
      pointerInput.pointerDown(touchSample(touch, event.shiftKey));
    }
  };
  const onTouchMove = (raw: Event): void => {
    const event = raw as TouchEvent;
    if (event.touches.length >= 2 || pointerInput.isMultiTouch()) event.preventDefault();
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches.item(i);
      if (!touch) continue;
      pointerInput.pointerMove(touchSample(touch, event.shiftKey));
    }
  };
  const onTouchEnd = (raw: Event): void => {
    const event = raw as TouchEvent;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches.item(i);
      if (!touch) continue;
      pointerInput.pointerUp(touchSample(touch, event.shiftKey));
    }
  };
  const onTouchCancel = (raw: Event): void => {
    const event = raw as TouchEvent;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const touch = event.changedTouches.item(i);
      if (!touch) continue;
      pointerInput.pointerCancel(TOUCH_POINTER_ID_OFFSET + touch.identifier);
    }
  };

  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd);
  canvas.addEventListener('touchcancel', onTouchCancel);
  return () => {
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
    canvas.removeEventListener('touchcancel', onTouchCancel);
  };
}

const PAN_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function connectCameraInput(deps: CameraInputDependencies): Set<string> {
  const { canvas, renderer, sim, camera, gameUi, coasterPanel } = deps;
  const keys = new Set<string>();

  let cachedCanvasRect = canvas.getBoundingClientRect();

  function resize(): void {
    const rect = canvas.getBoundingClientRect();
    cachedCanvasRect = rect;
    deps.viewport.width = rect.width;
    deps.viewport.height = rect.height;
    renderer.resize(
      rect.width,
      rect.height,
      capDevicePixelRatio(window.devicePixelRatio || 1) * deps.renderScale(),
    );
  }
  deps.registerResize(resize);

  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  screen.orientation?.addEventListener('change', resize);
  new ResizeObserver(resize).observe(canvas);
  resize();

  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    if (hidden) keys.clear();
    deps.setHiddenPaused(hidden);
    deps.syncPause();
  });

  function downloadScreenshot(): void {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `opencoaster-screenshot-${Date.now()}.png`;
      link.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }

  window.addEventListener('keydown', (event) => {
    if (!deps.gameActive() || deps.overlayOpen() || event.defaultPrevented || event.isComposing)
      return;
    const typing = isEditable(event.target);
    const key = event.key.toLowerCase();
    if (!event.ctrlKey && !event.metaKey && !event.altKey && PAN_KEYS.has(key)) {
      if (!typing) {
        keys.add(key);
        event.preventDefault();
      }
      return;
    }
    if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Meta')
      refreshHoverModifier(event.shiftKey, event.ctrlKey || event.metaKey);
    if (!typing && !event.altKey) {
      const undoShortcut = (event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'z';
      const redoShortcut =
        ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'z') ||
        (event.ctrlKey && !event.metaKey && !event.shiftKey && key === 'y');
      if (undoShortcut || redoShortcut) {
        event.preventDefault();
        refreshHoverModifier(false, false);
        if (!event.repeat) {
          if (redoShortcut) deps.redo?.();
          else deps.undo?.();
        }
        return;
      }
    }
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.shiftKey &&
      key === 's' &&
      !typing
    ) {
      event.preventDefault();
      refreshHoverModifier(false, false);
      if (!event.repeat) deps.giantScreenshot?.();
      return;
    }
    if (
      event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.shiftKey &&
      key === 's' &&
      !typing
    ) {
      event.preventDefault();
      refreshHoverModifier(false, false);
      if (!event.repeat) downloadScreenshot();
      return;
    }
    if (
      !typing &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      (coasterPanel.handleShortcut(key, event.repeat) ||
        (key === 'z' && !event.repeat && Boolean(deps.rotateStationHover?.())))
    ) {
      event.preventDefault();
      return;
    }
    if (typing && !['Escape', 'F1', 'F2', 'F3', 'F4', 'F5'].includes(event.key)) return;
    if (event.target instanceof HTMLButtonElement && event.key === ' ') return;
    if (event.repeat && event.key !== 'PageUp' && event.key !== 'PageDown') return;
    if (gameUi.handleShortcut(event)) event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    keys.delete(event.key.toLowerCase());
    if (
      (event.key === 'Shift' || event.key === 'Control' || event.key === 'Meta') &&
      deps.gameActive() &&
      !deps.overlayOpen()
    )
      refreshHoverModifier(event.shiftKey, event.ctrlKey || event.metaKey);
  });
  window.addEventListener('blur', () => {
    keys.clear();
    refreshHoverModifier(false, false);
  });
  window.addEventListener('focusin', (event) => {
    if (isEditable(event.target)) keys.clear();
  });

  const wheelStep = 60;
  let wheelAccum = 0;
  window.addEventListener(
    'wheel',
    (event) => {
      if (event.target !== canvas) return;
      wheelAccum += event.deltaY;
      event.preventDefault();
      if (Math.abs(wheelAccum) < wheelStep) return;
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      zoomCameraAt(camera, stepZoom(camera.zoom, wheelAccum < 0 ? 1 : -1), localX, localY, {
        width: rect.width,
        height: rect.height,
      });
      wheelAccum = 0;
    },
    { passive: false },
  );

  let pinchStartZoom: number | null = null;
  let lastPaintTile: string | null = null;
  const pointerInput = new PointerInput({
    tool: deps.selectedTool,
    pan(dx, dy) {
      camera.x -= dx / camera.zoom;
      camera.y -= dy / camera.zoom;
    },
    zoomStart() {
      pinchStartZoom = camera.zoom;
    },
    zoom(scale, x, y, scaleDelta) {
      if (pinchStartZoom === null) return;
      const [localX, localY] = localPosition(canvas, x, y);
      const rect = canvas.getBoundingClientRect();
      const targetZoom =
        scaleDelta !== undefined ? camera.zoom * scaleDelta : pinchStartZoom * scale;
      zoomCameraSmoothAt(camera, targetZoom, localX, localY, {
        width: rect.width,
        height: rect.height,
      });
    },
    zoomEnd() {
      pinchStartZoom = null;
    },
    rotate(direction, x, y) {
      const rect = canvas.getBoundingClientRect();
      const view = { width: rect.width, height: rect.height };
      if (x !== undefined && y !== undefined) {
        const [localX, localY] = localPosition(canvas, x, y);
        rotateCameraAtScreenPoint(
          camera,
          sim.map,
          direction,
          localX,
          localY,
          view,
          sim.latest ?? undefined,
        );
      } else {
        rotateCameraAtCenter(camera, sim.map, direction, view, sim.latest ?? undefined);
      }
      gameUi.syncRotation(camera.rotation);
    },
    multiTouchStart() {
      lastPaintTile = null;
      deps.setPlacementHover(null);
      deps.setBuildHover(null, 0, 0, false);
      deps.pathDrag.hoverEnd();
      deps.land.leave();
      deps.areaTools.clear.leave();
      deps.areaTools.water.leave();
      deps.areaBlueprint?.leave();
    },
    tap(x, y, shiftKey) {
      deps.handleCanvasClick(x, y, shiftKey);
    },
    hold(x, y) {
      if (deps.selectedTool() === 'path') deps.removePathAt(x, y);
      else deps.handleCanvasClick(x, y, false, true);
    },
    personDragStart(x, y) {
      return deps.personDrag.start(x, y);
    },
    personDragMove(x, y) {
      deps.personDrag.move(x, y);
    },
    personDragEnd(x, y) {
      deps.personDrag.end(x, y);
    },
    personDragCancel() {
      deps.personDrag.cancel();
    },
    pathDragStart(x, y) {
      return deps.pathDrag.start(x, y);
    },
    pathDragMove(x, y) {
      deps.pathDrag.move(x, y);
    },
    pathDragEnd() {
      deps.pathDrag.end();
    },
    pathDragCancel() {
      deps.pathDrag.cancel();
    },
    wallDragStart(x, y, shiftKey) {
      return deps.wallDrag.start(x, y, shiftKey);
    },
    wallDragMove(x, y) {
      deps.wallDrag.move(x, y);
    },
    wallDragEnd() {
      deps.wallDrag.end();
    },
    wallDragCancel() {
      deps.wallDrag.cancel();
    },
    press(x, y) {
      const tool = deps.selectedTool();
      if (tool === 'land') deps.land.press(x, y);
      else if (tool === 'clear' || tool === 'water') deps.areaTools[tool].press(x, y);
    },
    landDragStart(x, y) {
      if (deps.selectedTool() === 'water') deps.areaTools.water.dragStart(x, y);
      else deps.land.dragStart(x, y);
    },
    landDragMove(x, y) {
      if (deps.selectedTool() === 'water') deps.areaTools.water.dragMove(x, y);
      else deps.land.dragMove(x, y);
    },
    landDragEnd() {
      deps.areaTools.water.dragEnd();
      deps.land.dragEnd();
    },
    landDragCancel() {
      deps.areaTools.water.dragEnd();
      deps.land.dragEnd();
      deps.areaTools.water.leave();
      deps.land.leave();
    },
    paint(x, y, shiftKey) {
      const map = sim.map;
      if (!map) return;
      const rect = cachedCanvasRect;
      const tile = pickTile(x - rect.left, y - rect.top, map, camera, {
        width: rect.width,
        height: rect.height,
      });
      if (!tile) return;
      const key = `${tile[0]}:${tile[1]}`;
      if (key === lastPaintTile) return;
      lastPaintTile = key;
      deps.handleCanvasClick(x, y, shiftKey);
    },
  });

  const onSingleTouchStart = (): void => {
    const tool = deps.selectedTool();
    if (tool !== 'select' && tool !== 'track') gameUi.collapseForPlacement();
    lastPaintTile = null;
  };

  // Prevent Safari's native page pinch-zoom / gesture rotation on the game canvas only;
  // scrollable mobile sheets, scenario lists and floating windows stay untouched.
  const preventCanvasGesture = (event: Event): void => {
    event.preventDefault();
  };
  canvas.addEventListener('gesturestart', preventCanvasGesture, { passive: false });
  canvas.addEventListener('gesturechange', preventCanvasGesture, { passive: false });
  canvas.addEventListener('gestureend', preventCanvasGesture, { passive: false });

  if (typeof window !== 'undefined' && 'PointerEvent' in window) {
    canvas.addEventListener(
      'touchstart',
      (event) => {
        if (event.touches.length >= 2) event.preventDefault();
      },
      { passive: false },
    );
    canvas.addEventListener(
      'touchmove',
      (event) => {
        if (event.touches.length >= 2 || pointerInput.isMultiTouch()) event.preventDefault();
      },
      { passive: false },
    );
  } else {
    attachTouchFallback(canvas, pointerInput, onSingleTouchStart);
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (!pointerInput.isMultiTouch()) onSingleTouchStart();
    pointerInput.pointerDown(pointerSample(event));
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic or already-released pointers may reject pointer capture.
    }
  });
  /** Last mouse position over the canvas while no button is held; null once it leaves. */
  let hoverPointer: {
    clientX: number;
    clientY: number;
    shiftKey: boolean;
    ctrlKey: boolean;
  } | null = null;

  function updateHover(
    clientX: number,
    clientY: number,
    shiftKey: boolean,
    ctrlKey: boolean,
    mouse: boolean,
  ): void {
    if (mouse) deps.hoverObject(clientX, clientY);
    if (deps.selectedTool() === 'path' && mouse) deps.pathDrag.hover(clientX, clientY);
    const map = sim.map;
    const tool = deps.selectedTool();
    let tile: [number, number] | null = null;
    if (map) {
      const rect = cachedCanvasRect;
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const view = { width: rect.width, height: rect.height };
      const pickedPath =
        tool === 'path' ? pickPathElement(localX, localY, map, camera, view) : null;
      tile = pickedPath
        ? [pickedPath.x, pickedPath.y]
        : pickTile(localX, localY, map, camera, view);
    }
    if (mouse) {
      if (tool === 'land') deps.land.hover(clientX, clientY);
      else if (tool === 'clear' || tool === 'water') deps.areaTools[tool].hover(clientX, clientY);
      else if (tool === 'blueprint') deps.areaBlueprint?.hover(clientX, clientY);
    }
    if (tool === 'track') coasterPanel.setHover(tile);
    deps.setPlacementHover(tile ? { tile, clientX, clientY, shiftKey, ctrlKey } : null);
    deps.setBuildHover(tile, clientX, clientY, shiftKey);
  }

  function refreshHoverModifier(shiftKey: boolean, ctrlKey: boolean): void {
    if (!hoverPointer || (hoverPointer.shiftKey === shiftKey && hoverPointer.ctrlKey === ctrlKey))
      return;
    hoverPointer.shiftKey = shiftKey;
    hoverPointer.ctrlKey = ctrlKey;
    updateHover(hoverPointer.clientX, hoverPointer.clientY, shiftKey, ctrlKey, true);
  }

  deps.registerRefreshHover(() => {
    if (!hoverPointer) return;
    updateHover(
      hoverPointer.clientX,
      hoverPointer.clientY,
      hoverPointer.shiftKey,
      hoverPointer.ctrlKey,
      true,
    );
  });

  canvas.addEventListener('pointermove', (event) => {
    const mouseHover = event.pointerType === 'mouse' && event.buttons === 0;
    const ctrlKey = event.ctrlKey || event.metaKey;
    hoverPointer = mouseHover
      ? { clientX: event.clientX, clientY: event.clientY, shiftKey: event.shiftKey, ctrlKey }
      : null;
    if (!pointerInput.isMultiTouch())
      updateHover(event.clientX, event.clientY, event.shiftKey, ctrlKey, mouseHover);
    pointerInput.pointerMove(pointerSample(event));
  });
  const handlePointerUp = (event: PointerEvent): void => {
    if (!pointerInput.hasPointer(event.pointerId)) return;
    pointerInput.pointerUp(pointerSample(event));
  };
  const handlePointerCancel = (event: PointerEvent): void => {
    if (!pointerInput.hasPointer(event.pointerId)) return;
    pointerInput.pointerCancel(event.pointerId);
    deps.setPlacementHover(null);
  };
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointercancel', handlePointerCancel);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerCancel);
  canvas.addEventListener('pointerleave', (event) => {
    hoverPointer = null;
    deps.clearObjectHover();
    deps.trackHeatmap?.clearHover();
    deps.pathDrag.hoverEnd();
    if (!deps.keepPlacementHover(event.relatedTarget)) deps.setPlacementHover(null);
    deps.setBuildHover(null, 0, 0, false);
    if (event.buttons !== 0) return;
    const tool = deps.selectedTool();
    if (tool === 'land') deps.land.leave();
    else if (tool === 'clear' || tool === 'water') deps.areaTools[tool].leave();
    else if (tool === 'blueprint') deps.areaBlueprint?.leave();
  });
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    // A touch long-press also raises contextmenu; the gesture recognizer's hold handles it.
    if ((event as PointerEvent).pointerType === 'touch') return;
    const tool = deps.selectedTool();
    if (tool === 'select') deps.handleCanvasClick(event.clientX, event.clientY, false, true);
    else if (tool === 'patrol') deps.handleCanvasClick(event.clientX, event.clientY, true);
    else if (tool === 'path') deps.removePathAt(event.clientX, event.clientY);
    else deps.removeSceneryAt(event.clientX, event.clientY);
  });

  return keys;
}
