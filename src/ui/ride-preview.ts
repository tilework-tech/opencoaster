import { RideMode } from '../sim/rides/ride-modes';
import { RIDE_CATALOG, RideType } from '../sim/rides/ride-types';
import { PieceId, PIECES_BY_ID, SAMPLES, pieceByName } from '../sim/track/catalog';
import { rulesAllowPiece } from '../sim/track/piece-rules';
import { PieceFlag, PieceMode } from '../sim/track/track-types';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, TRACK_Z_STEP, Z_STEP } from '../sim/core/constants';
import { LIFT_RISE_LEVELS } from '../sim/track/pieces/water-transport';
import { CAR_LENGTH_Q8 } from '../sim/vehicles/vehicle-system';
import { pieceExit } from '../sim/track/construction';
import type { TrackPoint } from '../sim/track/construction';
import { rotateDirection, viewDepth, worldToScreen, Z_PIXELS } from '../render/projection';
import type { Rotation } from '../render/projection';
import {
  carSpriteKey,
  rideCarKey,
  rideTrackCells,
  supportOffset,
  supportStack,
  trackCellSprites,
  trackedRideFamily,
  transportCarSpriteKey,
  transportFamily,
  transportTrackCells,
} from '../render/coaster-art';
import { trackArtByRide } from '../render/ride-modules';
import { isSlicedRide } from '../render/ride-scene';
import { rideThumbSpriteKey } from '../render/ride-thumb-keys';
import type { SpritePages } from '../render/sprite-pages';
import {
  facilitySpriteKey,
  ridePreviewSpriteKey,
  rideSpriteFrame,
  rideSpriteKey,
  observationTowerPartSpriteKey,
  terraceLiftPartSpriteKey,
  towerBaseCellSpriteKey,
  towerPartSpriteKey,
} from '../render/world-art';
import {
  defaultRideHeight,
  isModularTowerRide,
  towerParts,
  towerRestLevel,
} from '../sim/rides/observation-tower';
import type { ObservationTowerPart } from '../sim/rides/observation-tower';
import { rideFootprintTiles } from '../sim/rides/ride-footprint';

/** Largest magnification of a preview, in CSS pixels per sprite pixel. */
export const PREVIEW_MAX_SCALE = 3;
/** Margin kept clear around the artwork, in CSS pixels. */
const PREVIEW_MARGIN = 4;
/** Facing whose shopfront the stall sprites show at camera rotation 0. */
const SHOPFRONT_FACING = 1;

/** Tiles of the virtual map the track loop is projected on; only offsets between tiles matter. */
const LOOP_MAP = { width: 16, height: 16 } as const;
const LOOP_ORIGIN = { x: 4, y: 4 } as const;
/** A station, then four right-hand turns joined by straights: a closed oval a car can circle. */
const FLAT_LEG = ['flat', 'flat', 'flat', 'flat', 'flat', 'flat'] as const;
/** The same leg with a hill: up, over a rounded crest, and back down to the entry height. */
const HILL_LEG = [
  'flatToUp25',
  'up25',
  'up25ToFlat',
  'flatToDown25',
  'down25',
  'down25ToFlat',
] as const;
const LOOP_RETURN_LEG = ['flat', 'flat', 'verticalLoopRight', 'flat', 'flat', 'flat'] as const;
const CORKSCREW_RETURN_LEG = ['corkscrewRight', 'flat'] as const;
const CLIMB_NAMES = new Set<string>(['flatToUp25', 'up25', 'up25ToFlat']);
/** Cars in the preview train. */
const TRAIN_CARS = 6;
const SHUTTLE_PREVIEW = [
  'station',
  'flat',
  'flat',
  'flat',
  'flatToUp25',
  'up25ToUp60',
  'up60ToUp90',
  'up90',
  'up90',
];
/** Arclength of the track the train's head has covered when drawn, in tiles from the station. */
const TRAIN_HEAD_TILES = 5.2;

function loopNames(hill: boolean, inversion: 'none' | 'loop' | 'corkscrew' = 'none'): string[] {
  if (hill && inversion === 'loop') {
    return [
      'station',
      'smallRight',
      ...HILL_LEG,
      'smallRight',
      'flat',
      'flat',
      'smallRight',
      ...LOOP_RETURN_LEG,
      'smallRight',
    ];
  }
  if (hill && inversion === 'corkscrew') {
    return [
      'station',
      'smallRight',
      ...HILL_LEG,
      'smallRight',
      'flat',
      'smallRight',
      ...CORKSCREW_RETURN_LEG,
      'smallRight',
    ];
  }
  return [
    'station',
    'smallRight',
    ...(hill ? HILL_LEG : FLAT_LEG),
    'smallRight',
    'flat',
    'smallRight',
    ...FLAT_LEG,
    'smallRight',
  ];
}

export interface RidePreviewRequest {
  type: RideType;
  /** Quarter turns the ride is built at. */
  dir: number;
  /** Camera rotation, 0-3. */
  rotation: number;
  /** Ride phase; selects the animation frame of animated art. */
  phase: number;
  phaseProgress?: number;
  towerHeight?: number;
  towerCabinLevel?: number;
  /** Optional extra distance along the preview track, in tiles, for animating posed trains. */
  trainOffset?: number;
  tick: number;
}

/** One sprite of a preview: its atlas key anchored `x`, `y` pixels from the preview origin. */
export interface PreviewItem {
  key: string;
  x: number;
  y: number;
  /** Painter order, later items draw over earlier ones. */
  order: number;
  /** Distance from the camera plane; nearer sprites draw later within an order. */
  depth?: number;
  /** Elevation in height levels, used to tie-break overlapping layers at the same tile depth. */
  z?: number;
}

interface LoopPiece {
  pieceType: number;
  x: number;
  y: number;
  /** Entry height in track steps. */
  z: number;
  dir: number;
  mode: number;
}

function canBuild(type: RideType, names: readonly string[]): boolean {
  const rules = RIDE_CATALOG[type]?.trackRules;
  return names.every((name) => {
    const piece = pieceByName(name);
    return piece !== undefined && rulesAllowPiece(rules, piece);
  });
}

function liftModeFor(type: RideType, pieceName: string): number {
  if (!CLIMB_NAMES.has(pieceName)) return PieceMode.Normal;
  const piece = pieceByName(pieceName);
  if (!piece || !(piece.flags & PieceFlag.LiftOk)) return PieceMode.Normal;
  const def = RIDE_CATALOG[type];
  if (def.category === 'water') {
    return def.trackRules?.waterCurrent ? PieceMode.WaterLift : PieceMode.Normal;
  }
  if (def.category === 'coaster') return PieceMode.ChainLift;
  return PieceMode.Normal;
}

/**
 * Pieces of the preview loop, each starting where the previous one ends. Rides whose track
 * vocabulary has the slopes get a hill (and a vertical loop or corkscrew when supported); the
 * rest keep it level.
 */
export function previewLoop(type: RideType): LoopPiece[] {
  const pieces: LoopPiece[] = [];
  let cursor: TrackPoint = { x: LOOP_ORIGIN.x, y: LOOP_ORIGIN.y, z: 0, dir: 0 };
  const ride = RIDE_CATALOG[type];
  const course = ride.trackRules?.course;
  if (course === 'hire' || course === 'lift') {
    return [
      {
        ...cursor,
        pieceType: course === 'hire' ? PieceId.harborDock : PieceId.liftPlatform,
        mode: PieceMode.Normal,
      },
    ];
  }
  const hasHill = canBuild(type, HILL_LEG);
  const inversion =
    hasHill && ride.category === 'coaster'
      ? canBuild(type, LOOP_RETURN_LEG)
        ? 'loop'
        : canBuild(type, CORKSCREW_RETURN_LEG)
          ? 'corkscrew'
          : 'none'
      : 'none';
  const names = ride.modes.every(({ mode }) => mode === RideMode.Shuttle)
    ? SHUTTLE_PREVIEW
    : course === 'golf'
      ? [
          'station',
          'puttingGreen',
          'golfHoleD',
          'golfHoleB',
          'smallRight',
          'golfHoleE',
          'golfHoleC',
          'smallRight',
          'smallRight',
        ]
      : loopNames(hasHill, inversion);
  for (const name of names) {
    const piece = pieceByName(name)!;
    pieces.push({
      pieceType: piece.id,
      x: cursor.x,
      y: cursor.y,
      z: cursor.z,
      dir: cursor.dir,
      mode: liftModeFor(type, name),
    });
    cursor = pieceExit(piece.id, cursor.x, cursor.y, cursor.z, cursor.dir);
  }
  return pieces;
}

/** A point of a piece's centre line in tile units (height in land levels), with its slope and roll. */
export interface TrackSample {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  bank: number;
}

/** Classifies a track sample's bank angle (degrees) and inverted flag into the 0..3 car bank index. */
export function sampleBankClass(bankDegrees: number, inverted = false): number {
  const rad = (bankDegrees * Math.PI) / 180;
  if (inverted || Math.cos(rad) < 0) return 3;
  const sin = Math.sin(rad);
  if (sin > 0.25) return 2;
  if (sin < -0.25) return 1;
  return 0;
}

/** Centre-line samples of one placed piece, rotated into the world like the vehicle track is. */
export function pieceTrackSamples(piece: Omit<LoopPiece, 'mode'>): TrackSample[] {
  const def = PIECES_BY_ID[piece.pieceType];
  const half = TILE_UNITS / 2;
  const out: TrackSample[] = [];
  for (let k = def.sampleStart; k < def.sampleStart + def.sampleCount; k++) {
    const lx = SAMPLES.x[k] - half;
    const ly = SAMPLES.y[k] - half;
    const tx = SAMPLES.tx[k];
    const ty = SAMPLES.ty[k];
    const turns = piece.dir & 3;
    const [px, py] = rotateQuarter(lx, ly, turns);
    const [qx, qy] = rotateQuarter(tx, ty, turns);
    const horizontal = Math.hypot(qx, qy);
    const angle = (Math.atan2(Math.abs(SAMPLES.tz[k]), horizontal) * 180) / Math.PI;
    const magnitude = angle < 13 ? 0 : angle < 45 ? 1 : angle < 77 ? 2 : 3;
    const inverted = (def.flags & PieceFlag.Inverted) !== 0 && SAMPLES.tx[k] < 0;
    out.push({
      x: (piece.x * TILE_UNITS + half + px) / TILE_UNITS,
      y: (piece.y * TILE_UNITS + half + py) / TILE_UNITS,
      z: (piece.z * TRACK_Z_STEP + SAMPLES.z[k]) / Z_STEP,
      heading: (((Math.round((Math.atan2(qy, qx) / (Math.PI * 2)) * 8) % 8) + 8) % 8) as number,
      pitch: SAMPLES.tz[k] < 0 ? -magnitude : magnitude,
      bank: sampleBankClass(SAMPLES.bank[k] ?? 0, inverted),
    });
  }
  return out;
}

function rotateQuarter(x: number, y: number, turns: number): [number, number] {
  switch (turns) {
    case 1:
      return [-y, x];
    case 2:
      return [-x, -y];
    case 3:
      return [y, -x];
    default:
      return [x, y];
  }
}

/** The loop as a polyline of samples with the arclength at each, in tiles. */
export function buildTrackPath(pieces: readonly Omit<LoopPiece, 'mode'>[]): {
  samples: TrackSample[];
  arc: number[];
} {
  const samples: TrackSample[] = [];
  for (const piece of pieces) {
    const next = pieceTrackSamples(piece);
    samples.push(...(samples.length ? next.slice(1) : next));
  }
  const arc = [0];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    arc.push(arc[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, (b.z - a.z) * (Z_STEP / TILE_UNITS)));
  }
  return { samples, arc };
}

/** The sample at arclength `s` tiles along the path, interpolated between its neighbours. */
export function sampleTrackAt(
  track: { samples: TrackSample[]; arc: number[] },
  s: number,
  closed = true,
): TrackSample {
  const { samples, arc } = track;
  const total = arc[arc.length - 1] || 1;
  const wrapped = closed ? ((s % total) + total) % total : Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < arc.length - 1 && arc[i] < wrapped) i++;
  const a = samples[i - 1];
  const b = samples[i];
  const t = arc[i] > arc[i - 1] ? (wrapped - arc[i - 1]) / (arc[i] - arc[i - 1]) : 0;
  const near = t < 0.5 ? a : b;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    heading: near.heading,
    pitch: near.pitch,
    bank: near.bank,
  };
}

function projectPoint(
  tileX: number,
  tileY: number,
  level: number,
  rotation: number,
): [number, number] {
  return worldToScreen(tileX, tileY, level, rotation as Rotation, LOOP_MAP);
}

function depthOf(tileX: number, tileY: number, rotation: number): number {
  return viewDepth(tileX, tileY, rotation as Rotation, LOOP_MAP);
}

/** A track ride drawn as a short closed loop of its own track with supports, a hill/loop and a train. */
function trackLoopItems(req: RidePreviewRequest): PreviewItem[] {
  const family = trackedRideFamily(req.type);
  const transport = transportFamily(req.type);
  const art = trackArtByRide.get(req.type);
  const items: PreviewItem[] = [];
  const loop = previewLoop(req.type);
  const rotation = (((req.rotation % 4) + 4) % 4) as Rotation;
  for (const piece of loop) {
    const level = piece.z / TRACK_STEPS_PER_LEVEL;
    const view = rotateDirection(piece.dir, rotation);
    const cells = art
      ? rideTrackCells(art, piece.pieceType, piece.dir, rotation, piece.mode, req.tick)
      : family
        ? trackCellSprites(piece.pieceType, piece.dir, rotation, family, piece.mode, req.tick)
        : transportTrackCells(piece.pieceType, piece.dir, rotation, transport!);
    for (const [index, cell] of cells.entries()) {
      const tileX = piece.x + cell.dx;
      const tileY = piece.y + cell.dy;
      if (art?.support) {
        const stack = supportStack(piece.pieceType, index, 0, level, art.railRise);
        if (stack.full || stack.quarters) {
          const [ox, oy] = supportOffset(piece.pieceType, index, piece.dir, art.railRise);
          const sx = tileX + 0.5 + ox / TILE_UNITS;
          const sy = tileY + 0.5 + oy / TILE_UNITS;
          const supportDepth = depthOf(sx, sy, rotation);
          const [bx, by] = projectPoint(sx, sy, 0, rotation);
          items.push({
            key: `${art.support}-base/view-${view}`,
            x: bx,
            y: by,
            order: 0,
            depth: supportDepth,
            z: 0,
          });
          for (let col = 0; col < stack.full; col++) {
            const [cx, cy] = projectPoint(sx, sy, col, rotation);
            items.push({
              key: `${art.support}-column/view-${view}`,
              x: cx,
              y: cy,
              order: 0,
              depth: supportDepth,
              z: col,
            });
          }
          if (stack.quarters) {
            const [cx, cy] = projectPoint(sx, sy, stack.full, rotation);
            items.push({
              key: `${art.support}-cap${stack.quarters}/view-${view}`,
              x: cx,
              y: cy,
              order: 0,
              depth: supportDepth,
              z: stack.full,
            });
          }
        }
      }
      const [x, y] = projectPoint(tileX + 0.5, tileY + 0.5, level, rotation);
      items.push({
        key: cell.key,
        x,
        y,
        order: 1,
        depth: depthOf(tileX + 0.5, tileY + 0.5, rotation),
        z: level,
      });
    }
  }
  const course = RIDE_CATALOG[req.type].trackRules?.course;
  if (course === 'lift' || course === 'hire') {
    if (course === 'lift') {
      const rise = req.towerHeight ?? LIFT_RISE_LEVELS;
      const shaftKey = terraceLiftPartSpriteKey('shaft', 0, rotation);
      const topKey = terraceLiftPartSpriteKey('top', 0, rotation);
      const liftDepth = depthOf(LOOP_ORIGIN.x + 0.5, LOOP_ORIGIN.y + 0.5, rotation);
      for (let level = 0; level < rise; level++) {
        const [sx, sy] = projectPoint(LOOP_ORIGIN.x + 0.5, LOOP_ORIGIN.y + 0.5, level, rotation);
        items.push({
          key: shaftKey,
          x: sx,
          y: sy,
          order: 1,
          depth: liftDepth,
          z: level,
        });
      }
      const [tx, ty] = projectPoint(LOOP_ORIGIN.x + 0.5, LOOP_ORIGIN.y + 0.5, rise, rotation);
      items.push({
        key: topKey,
        x: tx,
        y: ty,
        order: 1,
        depth: liftDepth,
        z: rise,
      });
      const [cx, cy] = projectPoint(LOOP_ORIGIN.x + 0.5, LOOP_ORIGIN.y + 0.5, rise / 2, rotation);
      items.push({
        key: transportCarSpriteKey(transport!, 0, 0, rotation),
        x: cx,
        y: cy,
        order: 2,
        depth: liftDepth,
        z: rise / 2,
      });
      return items;
    }
    const [x, y] = projectPoint(LOOP_ORIGIN.x + 0.5, LOOP_ORIGIN.y + 0.5, 0, rotation);
    items.push({ key: transportCarSpriteKey(transport!, 0, 0, rotation), x, y, order: 2 });
    return items;
  }
  const track = buildTrackPath(loop);
  const head = TRAIN_HEAD_TILES + (req.trainOffset ?? 0);
  const passengers = art?.carFrames === 'passengers' ? 3 : 0;
  const goKarts = req.type === RideType.GoKarts;
  for (let car = 0; car < TRAIN_CARS; car++) {
    const at = sampleTrackAt(track, head - (car * CAR_LENGTH_Q8) / 256 / TILE_UNITS);
    const variant = goKarts ? car % 6 : 0;
    const key = art
      ? rideCarKey(art, at.heading, at.pitch, at.bank, rotation, passengers, variant, car > 0)
      : family
        ? carSpriteKey(family, at.heading, at.pitch, at.bank, rotation, passengers, car > 0)
        : transportCarSpriteKey(transport!, at.heading, at.pitch, rotation, variant);
    const [x, y] = projectPoint(at.x, at.y, at.z, rotation);
    items.push({
      key,
      x,
      y,
      order: 2,
      depth: depthOf(at.x, at.y, rotation),
      z: at.z,
    });
  }
  return items;
}

/**
 * The sprites that make up a ride's preview, in painter order. Flat rides use their whole-ride
 * view, stalls and facilities their shopfront, and track rides a loop of their own track.
 */
export function ridePreviewItems(req: RidePreviewRequest): PreviewItem[] {
  const def = RIDE_CATALOG[req.type];
  if (!def) return [];
  if (trackedRideFamily(req.type) || transportFamily(req.type)) {
    return trackLoopItems(req).sort(
      (a, b) =>
        a.order - b.order ||
        (a.depth ?? 0) - (b.depth ?? 0) ||
        (a.z ?? 0) - (b.z ?? 0) ||
        a.y - b.y ||
        a.x - b.x,
    );
  }
  if (isModularTowerRide(req.type)) {
    const height = req.towerHeight ?? defaultRideHeight(req.type);
    const cabinLevel = req.towerCabinLevel ?? towerRestLevel(req.type);
    if (req.type === RideType.ObservationTower) {
      const parts: Array<[ObservationTowerPart, number]> = [
        ...towerParts(req.type, height).map(({ part, level }): [ObservationTowerPart, number] => [
          part,
          level,
        ]),
        ['cabin', cabinLevel],
      ];
      return parts.map(([part, level], order) => ({
        key: observationTowerPartSpriteKey(part, req.rotation),
        x: 0,
        y: -level * Z_PIXELS,
        order,
      }));
    }
    const [originX, originY] = projectPoint(
      LOOP_ORIGIN.x + 0.5,
      LOOP_ORIGIN.y + 0.5,
      0,
      req.rotation,
    );
    const tiles = rideFootprintTiles(def, LOOP_ORIGIN.x, LOOP_ORIGIN.y, req.dir);
    const baseItems: PreviewItem[] = tiles
      .map(([tx, ty], cell) => {
        const [px, py] = projectPoint(tx + 0.5, ty + 0.5, 0, req.rotation);
        return {
          key: towerBaseCellSpriteKey(req.type, cell, req.dir, req.rotation),
          x: px - originX,
          y: py - originY,
          order: 0,
          depth: depthOf(tx + 0.5, ty + 0.5, req.rotation),
        };
      })
      .sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0) || a.y - b.y || a.x - b.x);
    const towerItems: PreviewItem[] = [
      ...towerParts(req.type, height)
        .filter(({ part }) => part !== 'base')
        .map(({ part, level }, index) => ({
          key: towerPartSpriteKey(req.type, part, req.rotation, req.dir),
          x: 0,
          y: -level * Z_PIXELS,
          order: index + 1,
        })),
      {
        key: towerPartSpriteKey(req.type, 'cabin', req.rotation, req.dir),
        x: 0,
        y: -cabinLevel * Z_PIXELS,
        order: height + 2,
      },
    ];
    return [...baseItems, ...towerItems];
  }
  if (isSlicedRide(req.type))
    return [{ key: ridePreviewSpriteKey(req.type, req.dir, req.rotation), x: 0, y: 0, order: 0 }];
  if (def.category === 'stall' || def.category === 'shop' || def.category === 'facility') {
    // The sprite turns with the camera, so counter-rotating the facing keeps the shopfront in view.
    const facing = (SHOPFRONT_FACING - req.rotation + 4) & 3;
    return [{ key: facilitySpriteKey(req.type, facing, req.rotation), x: 0, y: 0, order: 0 }];
  }
  return [{ key: rideSpriteKey(req.type, req.rotation), x: 0, y: 0, order: 0 }];
}

export interface PreviewFit {
  /** Sprite pixels to canvas pixels; a whole number whenever the art fits at 1x or larger. */
  scale: number;
  /** Canvas position of the preview origin. */
  originX: number;
  originY: number;
}

/**
 * Scale and placement that centre `bounds` (in preview pixels) on a canvas. The scale is a whole
 * number when the art fits at 1x or more, so nearest-neighbour drawing stays crisp, and never
 * exceeds `maxScale`; art larger than the canvas is reduced just enough to fit.
 */
export function fitPreview(
  bounds: { left: number; top: number; right: number; bottom: number },
  canvas: { width: number; height: number },
  margin: number,
  maxScale: number,
): PreviewFit {
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  const fit = Math.min((canvas.width - 2 * margin) / width, (canvas.height - 2 * margin) / height);
  const scale = fit >= 1 ? Math.min(Math.floor(fit), maxScale) : fit;
  const centreX = (bounds.left + bounds.right) / 2;
  const centreY = (bounds.top + bounds.bottom) / 2;
  return {
    scale,
    originX: Math.round(canvas.width / 2 - centreX * scale),
    originY: Math.round(canvas.height / 2 - centreY * scale),
  };
}

export type PreviewResult = 'drawn' | 'pending' | 'hidden';

export interface ResolvedPreviewItem {
  item: PreviewItem;
  frame: { page: number; x: number; y: number; width: number; height: number };
  anchor: { x: number; y: number };
  pixelScale: number;
  image: ImageBitmap;
}

export function resolvePreviewItems(
  atlas: SpritePages,
  items: readonly PreviewItem[],
  frame = 0,
): ResolvedPreviewItem[] | null {
  const resolved: ResolvedPreviewItem[] = [];
  let missing = false;
  for (const item of items) {
    const hash = item.key.lastIndexOf('#');
    const name = hash < 0 ? item.key : item.key.slice(0, hash);
    const entry = atlas.resolve(name);
    const index = hash < 0 ? (items.length === 1 ? frame : 0) : Number(item.key.slice(hash + 1));
    const sprite = entry?.frames[index] ?? entry?.frames[0];
    const image = sprite && atlas.pageImage(sprite.page);
    if (!entry || !sprite || !image) {
      // A lookup in an unloaded category starts loading it; the caller redraws when pages arrive.
      missing = true;
      continue;
    }
    resolved.push({
      item,
      frame: sprite,
      anchor: entry.anchor,
      pixelScale: entry.pixelScale ?? 1,
      image,
    });
  }
  return missing ? null : resolved;
}

export function previewItemsBounds(resolved: readonly ResolvedPreviewItem[]): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} {
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const { item, frame: sprite, anchor, pixelScale } of resolved) {
    bounds.left = Math.min(bounds.left, item.x - anchor.x / pixelScale);
    bounds.top = Math.min(bounds.top, item.y - anchor.y / pixelScale);
    bounds.right = Math.max(
      bounds.right,
      item.x - anchor.x / pixelScale + sprite.width / pixelScale,
    );
    bounds.bottom = Math.max(
      bounds.bottom,
      item.y - anchor.y / pixelScale + sprite.height / pixelScale,
    );
  }
  return bounds;
}

export function drawResolvedPreviewItems(
  context: CanvasRenderingContext2D,
  resolved: readonly ResolvedPreviewItem[],
  fit: PreviewFit,
): void {
  for (const { item, frame: sprite, anchor, pixelScale, image } of resolved) {
    const ratio = fit.scale / pixelScale;
    const smooth = ratio < 1 || !Number.isInteger(ratio);
    context.imageSmoothingEnabled = smooth;
    if (smooth) context.imageSmoothingQuality = 'high';
    context.drawImage(
      image,
      sprite.x,
      sprite.y,
      sprite.width,
      sprite.height,
      Math.round(fit.originX + (item.x - anchor.x / pixelScale) * fit.scale),
      Math.round(fit.originY + (item.y - anchor.y / pixelScale) * fit.scale),
      Math.max(1, Math.round((sprite.width / pixelScale) * fit.scale)),
      Math.max(1, Math.round((sprite.height / pixelScale) * fit.scale)),
    );
  }
}

/** Number of animation frames a single-sprite preview has, for choosing the running frame. */
function frameCount(atlas: SpritePages, items: PreviewItem[]): number {
  if (items.length !== 1) return 1;
  return atlas.resolve(items[0].key)?.frames.length ?? 1;
}

/** Upper bound on cached offscreen ride thumbnail bitmaps per atlas store. */
const MAX_RIDE_PREVIEW_CACHE = 384;
const ridePreviewCaches = new WeakMap<SpritePages, Map<string, HTMLCanvasElement>>();

function previewCacheFor(atlas: SpritePages): Map<string, HTMLCanvasElement> {
  let cache = ridePreviewCaches.get(atlas);
  if (!cache) {
    cache = new Map();
    ridePreviewCaches.set(atlas, cache);
  }
  return cache;
}

/** Clears cached ride preview bitmaps for `atlas` (used by tests). */
export function clearRidePreviewCache(atlas: SpritePages): void {
  ridePreviewCaches.get(atlas)?.clear();
}

/** Number of cached ride preview bitmaps for `atlas`. */
export function ridePreviewCacheSize(atlas: SpritePages): number {
  return ridePreviewCaches.get(atlas)?.size ?? 0;
}

function previewCacheKey(req: RidePreviewRequest, width: number, height: number): string | null {
  if (req.towerHeight !== undefined || req.towerCabinLevel !== undefined) return null;
  const rot = ((req.rotation % 4) + 4) & 3;
  const trainStep = Math.round((req.trainOffset ?? 0) * 4);
  if (req.phase === 0 && trainStep === 0) {
    return `${req.type}:${req.dir & 3}:${rot}:${width}x${height}`;
  }
  const progressBucket = Math.floor((req.phaseProgress ?? 0) / 125);
  return `${req.type}:${req.dir & 3}:${rot}:p${req.phase}:${progressBucket}:t${trainStep}:${width}x${height}`;
}

/** True when `req` matches the canonical idle/rotation-0 pre-baked menu thumbnail. */
function canUsePrebakedRideThumb(req: RidePreviewRequest): boolean {
  return (
    (req.dir & 3) === 0 &&
    (((req.rotation % 4) + 4) & 3) === 0 &&
    req.phase === 0 &&
    (req.trainOffset ?? 0) === 0 &&
    req.towerHeight === undefined &&
    req.towerCabinLevel === undefined
  );
}

/**
 * Non-triggering check: returns true when every live sprite page needed to render `req` is already
 * resident in `atlas`, without initiating any network fetches.
 */
export function isRidePreviewLoaded(atlas: SpritePages, req: RidePreviewRequest): boolean {
  if (typeof atlas.peek !== 'function') return false;
  const items = ridePreviewItems(req);
  if (items.length === 0) return false;
  for (const item of items) {
    const hash = item.key.lastIndexOf('#');
    const name = hash < 0 ? item.key : item.key.slice(0, hash);
    if (!atlas.peek(name)) return false;
  }
  return true;
}

/** True when a rendered thumbnail bitmap (or pre-baked eager sheet frame) for `req` is ready. */
export function hasCachedRidePreview(
  atlas: SpritePages,
  req: RidePreviewRequest,
  cssWidth: number,
  cssHeight: number,
  pixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
): boolean {
  if (cssWidth === 0 || cssHeight === 0) return false;
  if (canUsePrebakedRideThumb(req) && atlas.peek?.(rideThumbSpriteKey(req.type))) {
    return true;
  }
  const key = previewCacheKey(
    req,
    Math.round(cssWidth * pixelRatio),
    Math.round(cssHeight * pixelRatio),
  );
  return key !== null && (ridePreviewCaches.get(atlas)?.has(key) ?? false);
}

/**
 * Draws a ride preview centred in `canvas` at an integer scale with crisp sampling, sizing the
 * canvas backing store to its on-screen size. Canonical menu thumbnails draw directly from the
 * eager pre-baked `ride-thumbs` atlas sheet in a single `drawImage()` call with zero lazy atlas
 * fetches; animated/rotated previews and mock manifests fall back seamlessly to live composition
 * cached in an in-memory LRU bitmap cache.
 * Returns `pending` while atlas pages are still loading and `hidden` while the canvas has no layout.
 */
export function drawRidePreview(
  canvas: HTMLCanvasElement,
  atlas: SpritePages,
  req: RidePreviewRequest,
  pixelRatio = window.devicePixelRatio || 1,
): PreviewResult {
  const cssWidth = canvas.clientWidth;
  const cssHeight = canvas.clientHeight;
  if (cssWidth === 0 || cssHeight === 0) return 'hidden';
  const width = Math.round(cssWidth * pixelRatio);
  const height = Math.round(cssHeight * pixelRatio);
  if (canUsePrebakedRideThumb(req)) {
    const thumbKey = rideThumbSpriteKey(req.type);
    if (atlas.hasSprite?.(thumbKey)) {
      const entry = atlas.resolve(thumbKey, 'high');
      const sprite = entry?.frames[0];
      const image = sprite && atlas.pageImage(sprite.page);
      if (!entry || !sprite || !image) return 'pending';
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return 'hidden';
      const margin = PREVIEW_MARGIN * pixelRatio;
      const availW = Math.max(1, width - 2 * margin);
      const availH = Math.max(1, height - 2 * margin);
      const scale = Math.min(availW / sprite.width, availH / sprite.height);
      const drawW = Math.max(1, Math.round(sprite.width * scale));
      const drawH = Math.max(1, Math.round(sprite.height * scale));
      const drawX = Math.round((width - drawW) / 2);
      const drawY = Math.round((height - drawH) / 2);
      context.clearRect(0, 0, width, height);
      const smooth = scale !== 1 && (!Number.isInteger(scale) || scale < 1);
      context.imageSmoothingEnabled = smooth;
      if (smooth) context.imageSmoothingQuality = 'high';
      context.drawImage(
        image,
        sprite.x,
        sprite.y,
        sprite.width,
        sprite.height,
        drawX,
        drawY,
        drawW,
        drawH,
      );
      return 'drawn';
    }
  }
  const cacheKey = previewCacheKey(req, width, height);
  const cache = cacheKey ? previewCacheFor(atlas) : null;
  if (cacheKey && cache) {
    const cached = cache.get(cacheKey);
    if (cached) {
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return 'hidden';
      context.clearRect(0, 0, width, height);
      context.drawImage(cached, 0, 0);
      return 'drawn';
    }
  }
  const items = ridePreviewItems(req);
  const frame = rideSpriteFrame(req.phase, req.tick, frameCount(atlas, items), req.phaseProgress);
  const resolved = resolvePreviewItems(atlas, items, frame);
  if (!resolved || resolved.length === 0) return 'pending';
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return 'hidden';
  const bounds = previewItemsBounds(resolved);
  const fit = fitPreview(
    bounds,
    { width, height },
    PREVIEW_MARGIN * pixelRatio,
    Math.max(1, Math.floor(PREVIEW_MAX_SCALE * pixelRatio)),
  );
  if (cacheKey && cache && typeof document !== 'undefined') {
    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const offCtx = offscreen.getContext('2d');
    if (offCtx) {
      drawResolvedPreviewItems(offCtx, resolved, fit);
      if (cache.size >= MAX_RIDE_PREVIEW_CACHE) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(cacheKey, offscreen);
      context.clearRect(0, 0, width, height);
      context.drawImage(offscreen, 0, 0);
      return 'drawn';
    }
  }
  context.clearRect(0, 0, width, height);
  drawResolvedPreviewItems(context, resolved, fit);
  return 'drawn';
}
