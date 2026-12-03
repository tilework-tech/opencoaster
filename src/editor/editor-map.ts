import { World } from '../sim/core/world';
import { prepareScenarioPark } from '../sim/scenario/scenario-layout';
import { buildApron } from '../sim/scenario/scenario-map';
import { renderScenarioPreview } from '../sim/scenario/scenario-preview';
import type { ScenarioDef } from '../sim/scenario/scenario';
import { element } from '../ui/dom';
import type { TileArea } from './scenario-draft';

type Point = readonly [x: number, y: number];

function boundingArea([x, y]: Point, [endX, endY]: Point): TileArea {
  return [Math.min(x, endX), Math.min(y, endY), Math.max(x, endX), Math.max(y, endY)];
}

export function editorMap(paint: (area: TileArea) => void) {
  const panel = element('div', 'editor-map-panel');
  const stage = element('div', 'editor-map-stage');
  const canvas = element('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Scenario map');
  canvas.setAttribute('aria-describedby', 'editor-map-instructions');
  const selection = element('div', 'editor-map-selection');
  selection.hidden = true;
  const coordinates = element('output', 'editor-coordinates');
  coordinates.setAttribute('aria-label', 'Map coordinates');
  const instructions = element(
    'p',
    'editor-help',
    'Drag to paint a rectangle. With the map focused, use the arrow keys and Space to paint one tile.',
  );
  instructions.id = 'editor-map-instructions';
  const legend = element('ul', 'editor-map-legend');
  for (const [kind, label] of [
    ['owned', 'Park land'],
    ['land', 'Land for sale'],
    ['rights', 'Rights for sale'],
    ['gate', 'Entrance'],
    ['apron', 'Build apron'],
  ] as const) {
    legend.append(element('li', `editor-legend-${kind}`, label));
  }

  stage.append(canvas, selection);
  panel.append(stage, coordinates, legend, instructions);
  let cursor: Point = [0, 0];
  let stroke: { pointerId: number; start: Point } | undefined;

  function pointAt(event: PointerEvent): Point {
    const box = canvas.getBoundingClientRect();
    return clampPoint(
      Math.floor(((event.clientX - box.left) * canvas.width) / box.width),
      Math.floor(((event.clientY - box.top) * canvas.height) / box.height),
    );
  }

  function clampPoint(x: number, y: number): Point {
    return [
      Math.max(0, Math.min(canvas.width - 1, x)),
      Math.max(0, Math.min(canvas.height - 1, y)),
    ];
  }

  function showCursor(): void {
    const [x, y, x1, y1] = boundingArea(stroke?.start ?? cursor, cursor);
    selection.style.left = `${(x * 100) / canvas.width}%`;
    selection.style.top = `${(y * 100) / canvas.height}%`;
    selection.style.width = `${((x1 - x + 1) * 100) / canvas.width}%`;
    selection.style.height = `${((y1 - y + 1) * 100) / canvas.height}%`;
    selection.hidden = false;
    coordinates.value = stroke ? `Tiles ${x}, ${y} to ${x1}, ${y1}` : `Tile ${x}, ${y}`;
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (stroke || !event.isPrimary || event.button !== 0) return;
    canvas.focus({ preventScroll: true });
    cursor = pointAt(event);
    stroke = { pointerId: event.pointerId, start: cursor };
    canvas.setPointerCapture(event.pointerId);
    showCursor();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!event.isPrimary || (stroke && event.pointerId !== stroke.pointerId)) return;
    cursor = pointAt(event);
    showCursor();
  });
  canvas.addEventListener('pointerup', (event) => {
    if (stroke?.pointerId !== event.pointerId) return;
    cursor = pointAt(event);
    const area = boundingArea(stroke.start, cursor);
    stroke = undefined;
    paint(area);
    showCursor();
  });
  const cancel = (event: PointerEvent): void => {
    if (stroke?.pointerId !== event.pointerId) return;
    stroke = undefined;
    showCursor();
  };
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', cancel);
  canvas.addEventListener('focus', showCursor);
  canvas.addEventListener('keydown', (event) => {
    const [x, y] = cursor;
    switch (event.key) {
      case 'ArrowLeft':
        cursor = clampPoint(x - 1, y);
        break;
      case 'ArrowRight':
        cursor = clampPoint(x + 1, y);
        break;
      case 'ArrowUp':
        cursor = clampPoint(x, y - 1);
        break;
      case 'ArrowDown':
        cursor = clampPoint(x, y + 1);
        break;
      case ' ':
      case 'Enter':
        if (!event.repeat) paint([x, y, x, y]);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    showCursor();
  });

  let signature = '';
  function render(def: ScenarioDef): void {
    const next = JSON.stringify([
      def.mapWidth,
      def.mapHeight,
      def.seed,
      def.land,
      def.entrance,
      def.terrain,
      def.trees,
      def.prebuilt,
    ]);
    if (next === signature) return;

    const world = new World({
      seed: def.seed,
      width: def.mapWidth,
      height: def.mapHeight,
      maxGuests: 1,
    });
    prepareScenarioPark(world, def);
    if (world.park.entranceX < 0) throw new Error('No valid park entrance fits this map.');

    const { width, height, pixels } = renderScenarioPreview(world);
    canvas.width = width;
    canvas.height = height;
    stage.style.aspectRatio = `${width} / ${height}`;
    stage.style.inlineSize = `min(100%, ${(380 * width) / height}px)`;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
      const { x0, y0, x1, y1 } = buildApron(
        width,
        height,
        def.entrance!.side,
        def.terrain!,
        def.land,
      );
      ctx.strokeStyle = '#fff9c9';
      ctx.lineWidth = 0.22;
      ctx.setLineDash([0.5, 0.5]);
      ctx.strokeRect(x0 + 0.12, y0 + 0.12, x1 - x0 + 0.76, y1 - y0 + 0.76);
    }
    cursor = clampPoint(...cursor);
    showCursor();
    signature = next;
  }

  return { panel, render };
}
