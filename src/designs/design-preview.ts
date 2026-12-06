import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, Z_STEP } from '../sim/core/constants';
import { RideMode } from '../sim/rides/ride-modes';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { PIECES_BY_ID } from '../sim/track/catalog';
import { samplePoint } from '../sim/track/clearance';
import { MAX_TRACK_LEVEL } from '../sim/track/track-store';
import { PieceFlag } from '../sim/track/track-types';
import { calculateTrackedRideRatings } from '../sim/vehicles/vehicle-ratings';
import { CAR_LENGTH_Q8 } from '../sim/vehicles/vehicle-system';
import { rideCarKey, rideTrackCells, supportOffset, supportStack } from '../render/coaster-art';
import { designHutLevel } from '../render/design-ghost';
import { rotateDirection, viewDepth, worldToScreen } from '../render/projection';
import type { MapExtent, Rotation } from '../render/projection';
import { trackArtByRide } from '../render/ride-modules';
import { designThumbSpriteKey } from '../render/ride-thumb-keys';
import type { SpritePages } from '../render/sprite-pages';
import {
  designStationTiles,
  rideHutFacingForFootprint,
  rideHutSpriteKey,
} from '../render/world-art';
import {
  buildTrackPath,
  drawResolvedPreviewItems,
  fitPreview,
  previewItemsBounds,
  resolvePreviewItems,
  sampleTrackAt,
} from '../ui/ride-preview';
import type { PreviewItem, PreviewResult } from '../ui/ride-preview';
import type { TrackDesign } from './format';
import { planDesign } from './planner';

/** Margin around the projected coaster and park-grass lawn, in CSS pixels. */
const DESIGN_PREVIEW_MARGIN = 4;
/** Maximum magnification of compact designs, in CSS pixels per logical sprite pixel. */
const DESIGN_PREVIEW_MAX_SCALE = 2;
/** Upper bound on cached offscreen design renders (per design + rotation + size). */
const MAX_CACHE_ENTRIES = 128;

export interface DesignPreviewScene {
  rotation: Rotation;
  map: MapExtent;
  /** Padded tile range covered by the park-grass lawn plinth (exclusive max). */
  lawn: { minX: number; minY: number; maxX: number; maxY: number };
  /** Projected diamond corners of the lawn at ground level (z = 0), clockwise. */
  lawnCorners: [number, number][];
  /** Projected isometric track centerline points for fallback drawing while pages load. */
  fallbackPath: { x: number; y: number; z: number }[];
  /** Painter-sorted in-game sprites: supports, track pieces, station huts, and train cars. */
  items: PreviewItem[];
}

const renderedCache = new Map<string, HTMLCanvasElement>();

/** Clears the cached isometric design preview bitmaps (used by tests). */
export function clearDesignPreviewCache(): void {
  renderedCache.clear();
}

/** Number of cached rendered design preview canvases. */
export function designPreviewCacheSize(): number {
  return renderedCache.size;
}

/** True when the rendered isometric preview (or pre-baked eager sheet frame) for `design` is ready. */
export function hasCachedDesignPreview(
  design: TrackDesign,
  rotation: number,
  cssWidth: number,
  cssHeight: number,
  pixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  atlas?: SpritePages,
): boolean {
  if (cssWidth === 0 || cssHeight === 0) return false;
  const rot = (((rotation % 4) + 4) % 4) as Rotation;
  if (rot === 0 && atlas?.peek?.(designThumbSpriteKey(designCacheKey(design)))) {
    return true;
  }
  const width = Math.max(1, Math.round(cssWidth * pixelRatio));
  const height = Math.max(1, Math.round(cssHeight * pixelRatio));
  return renderedCache.has(`${designCacheKey(design)}|r${rot}|${width}x${height}`);
}

/** Stable cache identifier for a track design's geometry and ride type. */
export function designCacheKey(design: TrackDesign): string {
  let hash = 2166136261 ^ design.rideType;
  for (const { piece, mode } of design.pieces) {
    for (let i = 0; i < piece.length; i++) {
      hash = Math.imul(hash ^ piece.charCodeAt(i), 16777619);
    }
    hash = Math.imul(hash ^ (mode + 31), 16777619);
  }
  return `${design.rideType}:${design.pieces.length}:${(hash >>> 0).toString(36)}`;
}

/** Track geometry, site bounds, and ratings come from the same plan used to build the design. */
export function designPreview(design: TrackDesign) {
  const { commands, tiles } = planDesign(design, 0, { x: 0, y: 0, level: 0, dir: 0 });
  const site = [...tiles];
  let rideLength = 0;
  let inversionCount = 0;
  let dropCount = 0;
  let highestDrop = 0;
  let descent = 0;
  let previous = 0;
  for (const command of commands) {
    if (command.type === 'placeRideEntrance' || command.type === 'placeRideExit') {
      site.push([command.x, command.y]);
    } else if (command.type === 'placeTrack') {
      const piece = PIECES_BY_ID[command.pieceType]!;
      rideLength += piece.length;
      if (piece.flags & PieceFlag.Inverted) inversionCount++;
      const last = piece.sampleCount - 1;
      for (let i = 0; i <= last; i++) {
        const [, , height] = samplePoint(
          piece.sampleStart + i,
          command.x,
          command.y,
          command.z,
          command.dir,
        );
        if (height < previous) descent += previous - height;
        if (height > previous && descent > 0) {
          dropCount++;
          descent = 0;
        }
        highestDrop = Math.max(highestDrop, descent);
        previous = height;
      }
    }
  }
  if (descent > 0) dropCount++;
  const [left, top, right, bottom] = tileBounds(site);
  const footprint = `${right - left + 1} × ${bottom - top + 1} tiles`;

  // Approximate peak speed from the largest descent with the ride physics' gravity and a chain
  // lift starting speed. Forces, train configuration and scenery require an actual test run.
  const liftSpeedQ8 = 1280;
  const gravityQ8 = 32;
  const maxSpeed = Math.round(Math.sqrt(liftSpeedQ8 ** 2 + 2 * gravityQ8 * 256 * highestDrop));
  const ratings = calculateTrackedRideRatings(
    {
      maxSpeed,
      averageSpeed: Math.round((liftSpeedQ8 + maxSpeed) / 2),
      dropCount,
      highestDrop,
      inversionCount,
      maxVerticalGQ8: 256,
      minVerticalGQ8: 0,
      maxLateralGQ8: 0,
      rideLength,
      airtimeTicks: 0,
    },
    RIDE_CATALOG[design.rideType].ratingProfile,
  );
  const thumbnail = document.createElement('canvas');
  thumbnail.className = 'design-thumbnail';
  thumbnail.setAttribute('aria-hidden', 'true');
  return { footprint, ratings, thumbnail };
}

function tileBounds(points: readonly [number, number][]): [number, number, number, number] {
  let [left, top] = points[0]!;
  let right = left;
  let bottom = top;
  for (const [x, y] of points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return [left, top, right, bottom];
}

/**
 * Builds the full isometric sprite scene (supports, baked track pieces, station huts, and a posed
 * train) for a track design at camera rotation `rotation`.
 */
export function designPreviewScene(design: TrackDesign, rotation: number = 0): DesignPreviewScene {
  const rot = (((rotation % 4) + 4) % 4) as Rotation;
  const plan = planDesign(design, 0, { x: 0, y: 0, level: 0, dir: 0 });
  const site: [number, number][] = [...plan.tiles];
  for (const command of plan.commands) {
    if (command.type === 'placeRideEntrance' || command.type === 'placeRideExit') {
      site.push([command.x, command.y]);
    }
  }
  const [minX, minY, maxX, maxY] = tileBounds(site);
  const pad = 1;
  const shiftX = pad - minX;
  const shiftY = pad - minY;
  const map: MapExtent = {
    width: maxX - minX + 1 + pad * 2,
    height: maxY - minY + 1 + pad * 2,
  };
  const lawn = {
    minX: 0.5,
    minY: 0.5,
    maxX: map.width - 0.5,
    maxY: map.height - 0.5,
  };
  const lawnCorners: [number, number][] = [
    worldToScreen(lawn.minX, lawn.minY, 0, rot, map),
    worldToScreen(lawn.maxX, lawn.minY, 0, rot, map),
    worldToScreen(lawn.maxX, lawn.maxY, 0, rot, map),
    worldToScreen(lawn.minX, lawn.maxY, 0, rot, map),
  ];

  const art = trackArtByRide.get(design.rideType);
  const items: PreviewItem[] = [];
  const trackPieces: Array<{ pieceType: number; x: number; y: number; z: number; dir: number }> =
    [];
  const fallbackPath: { x: number; y: number; z: number }[] = [];

  for (const command of plan.commands) {
    if (command.type === 'placeTrack') {
      const tx = command.x + shiftX;
      const ty = command.y + shiftY;
      const level = command.z / TRACK_STEPS_PER_LEVEL;
      trackPieces.push({
        pieceType: command.pieceType,
        x: tx,
        y: ty,
        z: command.z,
        dir: command.dir,
      });

      const def = PIECES_BY_ID[command.pieceType]!;
      const last = def.sampleCount - 1;
      const stride = Math.max(1, Math.ceil(last / 6));
      for (let i = 0; i <= last; i++) {
        if (i % stride !== 0 && i !== last) continue;
        const [sx, sy, sz] = samplePoint(def.sampleStart + i, tx, ty, command.z, command.dir);
        const [px, py] = worldToScreen(sx / TILE_UNITS, sy / TILE_UNITS, sz / Z_STEP, rot, map);
        fallbackPath.push({ x: px, y: py, z: sz / Z_STEP });
      }

      if (!art) continue;
      const view = rotateDirection(command.dir, rot);
      const cells = rideTrackCells(art, command.pieceType, command.dir, rot, command.mode, 0);
      for (const [index, cell] of cells.entries()) {
        const cx = tx + cell.dx;
        const cy = ty + cell.dy;
        if (art.support) {
          const stack = supportStack(
            command.pieceType,
            index,
            0,
            Math.min(level, MAX_TRACK_LEVEL),
            art.railRise,
          );
          if (stack.full || stack.quarters) {
            const [ox, oy] = supportOffset(command.pieceType, index, command.dir, art.railRise);
            const sx = cx + 0.5 + ox / TILE_UNITS;
            const sy = cy + 0.5 + oy / TILE_UNITS;
            const depth = viewDepth(sx, sy, rot, map);
            const [bx, by] = worldToScreen(sx, sy, 0, rot, map);
            items.push({
              key: `${art.support}-base/view-${view}`,
              x: bx,
              y: by,
              order: 0,
              depth,
              z: 0,
            });
            for (let col = 0; col < stack.full; col++) {
              const [colX, colY] = worldToScreen(sx, sy, col, rot, map);
              items.push({
                key: `${art.support}-column/view-${view}`,
                x: colX,
                y: colY,
                order: 0,
                depth,
                z: col,
              });
            }
            if (stack.quarters) {
              const [capX, capY] = worldToScreen(sx, sy, stack.full, rot, map);
              items.push({
                key: `${art.support}-cap${stack.quarters}/view-${view}`,
                x: capX,
                y: capY,
                order: 0,
                depth,
                z: stack.full,
              });
            }
          }
        }
        const [px, py] = worldToScreen(cx + 0.5, cy + 0.5, level, rot, map);
        items.push({
          key: cell.key,
          x: px,
          y: py,
          order: 1,
          depth: viewDepth(cx + 0.5, cy + 0.5, rot, map),
          z: level,
        });
      }
    } else if (command.type === 'placeRideEntrance' || command.type === 'placeRideExit') {
      const hx = command.x + shiftX;
      const hy = command.y + shiftY;
      const exit = command.type === 'placeRideExit';
      const stationTiles = designStationTiles(plan.commands, shiftX, shiftY);
      const facing = rideHutFacingForFootprint(
        design.rideType,
        plan.anchor.x + shiftX,
        plan.anchor.y + shiftY,
        plan.anchor.dir,
        hx,
        hy,
        0,
        undefined,
        stationTiles,
      );
      const hutLevel = designHutLevel(design.rideType, 0, 0, exit);
      const [px, py] = worldToScreen(hx + 0.5, hy + 0.5, hutLevel, rot, map);
      items.push({
        key: rideHutSpriteKey(design.rideType, exit ? 'exit' : 'entrance', facing, rot),
        x: px,
        y: py,
        order: 1.5,
        depth: viewDepth(hx + 0.5, hy + 0.5, rot, map),
        z: hutLevel,
      });
    }
  }

  // Place a train on a prominent high crest or drop so cars are clearly visible on the layout.
  if (art && trackPieces.length > 0) {
    const path = buildTrackPath(trackPieces);
    const totalArc = path.arc[path.arc.length - 1] ?? 0;
    if (totalArc > 1) {
      const closed = design.rideMode !== RideMode.Shuttle;
      const carSpacing = CAR_LENGTH_Q8 / 256 / TILE_UNITS;
      const carCount = Math.min(6, Math.max(3, Math.floor(totalArc / (carSpacing * 3))));
      const minHeadArc = closed ? 0 : Math.min(totalArc, (carCount - 1) * carSpacing);
      let bestIndex = Math.floor(path.samples.length * 0.5);
      let bestScore = -Infinity;
      for (let i = 0; i < path.samples.length; i++) {
        if (!closed && (path.arc[i] ?? 0) < minHeadArc) continue;
        const s = path.samples[i]!;
        // Prefer high elevation on the first drop or crest so the train stands out above the station.
        const score = s.z * 2 + (s.pitch < 0 ? 1.5 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestIndex = i;
        }
      }
      const headArc = Math.max(minHeadArc, path.arc[bestIndex] ?? totalArc * 0.5);
      const passengers = art.carFrames === 'passengers' ? 3 : 0;
      for (let car = 0; car < carCount; car++) {
        const at = sampleTrackAt(path, headArc - car * carSpacing, closed);
        const [cx, cy] = worldToScreen(at.x, at.y, at.z, rot, map);
        items.push({
          key: rideCarKey(art, at.heading, at.pitch, at.bank, rot, passengers, 0, car > 0),
          x: cx,
          y: cy,
          order: 2,
          depth: viewDepth(at.x, at.y, rot, map),
          z: at.z + 0.15,
        });
      }
    }
  }

  // Painter sort: back-to-front by half-tile depth bands, then lower-to-higher elevation so
  // overpasses, loops, and helices draw cleanly over lower track and supports.
  items.sort((a, b) => {
    const depthBandA = Math.round((a.depth ?? 0) * 2);
    const depthBandB = Math.round((b.depth ?? 0) * 2);
    if (depthBandA !== depthBandB) return depthBandA - depthBandB;
    const zBandA = Math.round((a.z ?? 0) * 4);
    const zBandB = Math.round((b.z ?? 0) * 4);
    if (zBandA !== zBandB) return zBandA - zBandB;
    if (a.order !== b.order) return a.order - b.order;
    if ((a.depth ?? 0) !== (b.depth ?? 0)) return (a.depth ?? 0) - (b.depth ?? 0);
    return a.y - b.y || a.x - b.x;
  });

  return { rotation: rot, map, lawn, lawnCorners, fallbackPath, items };
}

function drawParkGrassBackdrop(
  context: CanvasRenderingContext2D,
  scene: DesignPreviewScene,
  fit: { scale: number; originX: number; originY: number },
  width: number,
  height: number,
): void {
  // Subtle sky-to-horizon tycoon viewport backdrop
  const bg = context.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#3a5547');
  bg.addColorStop(0.55, '#2f493c');
  bg.addColorStop(1, '#243a30');
  context.fillStyle = bg;
  context.fillRect(0, 0, width, height);

  const toCanvas = ([x, y]: [number, number]): [number, number] => [
    fit.originX + x * fit.scale,
    fit.originY + y * fit.scale,
  ];
  const corners = scene.lawnCorners.map(toCanvas);
  const skirtDepth = Math.max(3, Math.round(10 * fit.scale));

  // Isometric grass diamond fill
  context.save();
  context.beginPath();
  context.moveTo(corners[0]![0], corners[0]![1]);
  for (let i = 1; i < 4; i++) context.lineTo(corners[i]![0], corners[i]![1]);
  context.closePath();
  const grassGrad = context.createLinearGradient(
    corners[0]![0],
    corners[0]![1],
    corners[2]![0],
    corners[2]![1],
  );
  grassGrad.addColorStop(0, '#72ab48');
  grassGrad.addColorStop(0.5, '#629a3c');
  grassGrad.addColorStop(1, '#548933');
  context.fillStyle = grassGrad;
  context.fill();

  // Subtle mowed park-tile grid clipped to the grass diamond
  context.clip();
  const stepX = Math.max(1, Math.ceil(scene.map.width / 18));
  const stepY = Math.max(1, Math.ceil(scene.map.height / 18));
  context.strokeStyle = 'rgba(34, 62, 22, 0.22)';
  context.lineWidth = Math.max(0.75, Math.min(1.25, fit.scale * 0.9));
  context.beginPath();
  for (let gx = scene.lawn.minX + stepX; gx < scene.lawn.maxX; gx += stepX) {
    const [x0, y0] = toCanvas(worldToScreen(gx, scene.lawn.minY, 0, scene.rotation, scene.map));
    const [x1, y1] = toCanvas(worldToScreen(gx, scene.lawn.maxY, 0, scene.rotation, scene.map));
    context.moveTo(x0, y0);
    context.lineTo(x1, y1);
  }
  for (let gy = scene.lawn.minY + stepY; gy < scene.lawn.maxY; gy += stepY) {
    const [x0, y0] = toCanvas(worldToScreen(scene.lawn.minX, gy, 0, scene.rotation, scene.map));
    const [x1, y1] = toCanvas(worldToScreen(scene.lawn.maxX, gy, 0, scene.rotation, scene.map));
    context.moveTo(x0, y0);
    context.lineTo(x1, y1);
  }
  context.stroke();
  context.restore();

  // 3D earth/turf skirt bevel on the two front-facing edges of the grass plinth
  const lowest = corners.reduce((best, pt, idx) => (pt[1] > corners[best]![1] ? idx : best), 0);
  const leftEdge = corners[(lowest + 1) & 3]!;
  const frontCorner = corners[lowest]!;
  const rightEdge = corners[(lowest + 3) & 3]!;

  context.beginPath();
  context.moveTo(leftEdge[0], leftEdge[1]);
  context.lineTo(frontCorner[0], frontCorner[1]);
  context.lineTo(frontCorner[0], frontCorner[1] + skirtDepth);
  context.lineTo(leftEdge[0], leftEdge[1] + skirtDepth);
  context.closePath();
  context.fillStyle = '#5c452f';
  context.fill();

  context.beginPath();
  context.moveTo(frontCorner[0], frontCorner[1]);
  context.lineTo(rightEdge[0], rightEdge[1]);
  context.lineTo(rightEdge[0], rightEdge[1] + skirtDepth);
  context.lineTo(frontCorner[0], frontCorner[1] + skirtDepth);
  context.closePath();
  context.fillStyle = '#75593e';
  context.fill();

  // Crisp grass top rim highlight
  context.beginPath();
  context.moveTo(corners[0]![0], corners[0]![1]);
  for (let i = 1; i < 4; i++) context.lineTo(corners[i]![0], corners[i]![1]);
  context.closePath();
  context.strokeStyle = 'rgba(218, 240, 175, 0.38)';
  context.lineWidth = 1;
  context.stroke();
}

function drawLoadingRibbon(
  context: CanvasRenderingContext2D,
  scene: DesignPreviewScene,
  fit: { scale: number; originX: number; originY: number },
): void {
  if (scene.fallbackPath.length < 2) return;
  context.save();
  // Ground shadow
  context.strokeStyle = 'rgba(20, 38, 16, 0.35)';
  context.lineWidth = Math.max(2, 2.5 * fit.scale);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.beginPath();
  for (let i = 0; i < scene.fallbackPath.length; i++) {
    const pt = scene.fallbackPath[i]!;
    const x = fit.originX + pt.x * fit.scale;
    const y = fit.originY + (pt.y + pt.z * 16) * fit.scale;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();

  // Elevated track ribbon
  context.strokeStyle = '#f3daa0';
  context.lineWidth = Math.max(1.8, 2.2 * fit.scale);
  context.beginPath();
  for (let i = 0; i < scene.fallbackPath.length; i++) {
    const pt = scene.fallbackPath[i]!;
    const x = fit.originX + pt.x * fit.scale;
    const y = fit.originY + pt.y * fit.scale;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
  context.restore();
}

function mergeBounds(
  a: { left: number; top: number; right: number; bottom: number },
  points: readonly [number, number][],
  extraBottom = 0,
): { left: number; top: number; right: number; bottom: number } {
  const out = { ...a };
  for (const [x, y] of points) {
    out.left = Math.min(out.left, x);
    out.top = Math.min(out.top, y);
    out.right = Math.max(out.right, x);
    out.bottom = Math.max(out.bottom, y + extraBottom);
  }
  return out;
}

/**
 * Draws a real in-game isometric sprite render of `design` (park grass plinth, supports, baked
 * track pieces, station huts, and train cars) into `canvas`. Caches completed renders per
 * design + rotation + pixel dimensions so scrolling the Designs picker is instant.
 * While lazy coaster atlas pages are still streaming in, draws a crisp grass-lawn placeholder
 * and returns `'pending'` so the caller redraws once pages arrive.
 */
export function drawDesignPreview(
  canvas: HTMLCanvasElement,
  atlas: SpritePages,
  design: TrackDesign,
  rotation: number = 0,
  pixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
): PreviewResult {
  const cssWidth = canvas.clientWidth;
  const cssHeight = canvas.clientHeight;
  if (cssWidth === 0 || cssHeight === 0) return 'hidden';
  const width = Math.max(1, Math.round(cssWidth * pixelRatio));
  const height = Math.max(1, Math.round(cssHeight * pixelRatio));
  const rot = (((rotation % 4) + 4) % 4) as Rotation;
  const key = `${designCacheKey(design)}|r${rot}|${width}x${height}`;

  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return 'hidden';

  const cached = renderedCache.get(key);
  if (cached) {
    // Refresh LRU order
    renderedCache.delete(key);
    renderedCache.set(key, cached);
    context.clearRect(0, 0, width, height);
    context.drawImage(cached, 0, 0);
    return 'drawn';
  }

  if (rot === 0) {
    const thumbKey = designThumbSpriteKey(designCacheKey(design));
    if (atlas.hasSprite?.(thumbKey)) {
      const entry = atlas.resolve(thumbKey, 'high');
      const sprite = entry?.frames[0];
      const image = sprite && atlas.pageImage(sprite.page);
      if (!entry || !sprite || !image) {
        const scene = designPreviewScene(design, rot);
        const fallbackBounds = mergeBounds(
          { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
          [...scene.lawnCorners, ...scene.fallbackPath.map((pt): [number, number] => [pt.x, pt.y])],
          10,
        );
        const fit = fitPreview(
          fallbackBounds,
          { width, height },
          DESIGN_PREVIEW_MARGIN * pixelRatio,
          Math.max(1, DESIGN_PREVIEW_MAX_SCALE * pixelRatio),
        );
        drawParkGrassBackdrop(context, scene, fit, width, height);
        drawLoadingRibbon(context, scene, fit);
        return 'pending';
      }
      context.clearRect(0, 0, width, height);
      const smooth = sprite.width !== width || sprite.height !== height;
      context.imageSmoothingEnabled = smooth;
      if (smooth) context.imageSmoothingQuality = 'high';
      context.drawImage(
        image,
        sprite.x,
        sprite.y,
        sprite.width,
        sprite.height,
        0,
        0,
        width,
        height,
      );
      return 'drawn';
    }
  }

  const scene = designPreviewScene(design, rot);
  const resolved = resolvePreviewItems(atlas, scene.items, 0);
  if (!resolved || resolved.length === 0) {
    // Draw graceful isometric lawn + track ribbon fallback while lazy atlas pages stream in.
    const fallbackBounds = mergeBounds(
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
      [...scene.lawnCorners, ...scene.fallbackPath.map((pt): [number, number] => [pt.x, pt.y])],
      10,
    );
    const fit = fitPreview(
      fallbackBounds,
      { width, height },
      DESIGN_PREVIEW_MARGIN * pixelRatio,
      Math.max(1, DESIGN_PREVIEW_MAX_SCALE * pixelRatio),
    );
    drawParkGrassBackdrop(context, scene, fit, width, height);
    drawLoadingRibbon(context, scene, fit);
    return 'pending';
  }

  const spriteBounds = previewItemsBounds(resolved);
  const fullBounds = mergeBounds(spriteBounds, scene.lawnCorners, 10);
  const fit = fitPreview(
    fullBounds,
    { width, height },
    DESIGN_PREVIEW_MARGIN * pixelRatio,
    Math.max(1, DESIGN_PREVIEW_MAX_SCALE * pixelRatio),
  );

  // Render onto an offscreen canvas so future blits are O(1)
  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const offCtx = offscreen.getContext('2d');
  const target = offCtx ?? context;
  drawParkGrassBackdrop(target, scene, fit, width, height);
  drawResolvedPreviewItems(target, resolved, fit);

  if (offCtx) {
    if (renderedCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = renderedCache.keys().next().value;
      if (oldest !== undefined) renderedCache.delete(oldest);
    }
    renderedCache.set(key, offscreen);
    context.clearRect(0, 0, width, height);
    context.drawImage(offscreen, 0, 0);
  }
  return 'drawn';
}
