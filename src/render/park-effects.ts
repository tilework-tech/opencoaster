import { BALLOON_COLOR_COUNT } from '../sim/guests/balloon-releases';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import type { VisualEvent } from '../sim/core/visual-events';
import { DIR_DX, DIR_DY, MAX_HEIGHT } from '../sim/map/tile-map';
import { SCENERY_BY_ID } from '../sim/map/scenery';
import type { Snapshot } from '../worker/snapshot';
import { CASH_GLYPHS, EFFECT_FRAMES, EffectArt } from './park-effect-art';
import { BALLOON_BULB_OFFSET_Y } from './people-art';
import { project, screenToWorld, Z_PIXELS } from './projection';
import type { Camera, MapData } from './renderer';
import { terrainEdgeFacesViewer, terrainNeighborEdgeHeights } from './terrain-geometry';
import { WATER_BANK } from './world-art';

export const CASH_POPUP_CAPACITY = 20;
export const CASH_POPUP_MS = 1100;
const BURST_CAPACITY = 24;
const BURST_MS = 760;
const BALLOON_POP_CAPACITY = 24;
export const BALLOON_POP_MS = 640;
const CASH_MERGE_MS = 180;
const CASH_FORMAT = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  signDisplay: 'always',
});
const MAX_AMBIENT_SPRITES = 128;
const AMBIENT_CHUNK_TILES = 8;
const UNITS_PER_PIXEL = Z_STEP / Z_PIXELS;

type ActiveEvent = VisualEvent & { born: number; label?: string };
type DrawEffect = (
  art: number,
  x: number,
  y: number,
  z: number,
  screenX: number,
  screenY: number,
  width: number,
  height: number,
  alpha: number,
  flat: boolean,
  shift: number,
) => void;

class ActiveRing {
  readonly slots: (ActiveEvent | undefined)[];
  private next = 0;

  constructor(capacity: number) {
    this.slots = Array.from({ length: capacity });
  }

  add(event: ActiveEvent): void {
    this.slots[this.next] = event;
    this.next = (this.next + 1) % this.slots.length;
  }

  clear(): void {
    this.slots.fill(undefined);
    this.next = 0;
  }
}

export class ParkEffectEvents {
  private readonly cash = new ActiveRing(CASH_POPUP_CAPACITY);
  private readonly bursts = new ActiveRing(BURST_CAPACITY);
  private lastId = 0;
  private lastTick = -1;
  private lastRevision = -1;
  private epoch = 0;

  update(
    events: readonly VisualEvent[],
    tick: number,
    revision: number,
    now: number,
    epoch = 0,
  ): void {
    if (epoch !== this.epoch || tick < this.lastTick || revision < this.lastRevision) this.clear();
    this.epoch = epoch;
    if (revision === this.lastRevision && tick === this.lastTick) return;
    this.lastTick = tick;
    this.lastRevision = revision;
    for (const event of events) {
      if (event.id <= this.lastId) continue;
      this.lastId = event.id;
      if (event.kind !== 'cash') {
        this.bursts.add({ ...event, born: now });
        continue;
      }
      const sameSpot = this.cash.slots.find(
        (popup) =>
          popup &&
          now - popup.born < CASH_MERGE_MS &&
          event.x === popup.x &&
          event.y === popup.y &&
          event.z === popup.z &&
          Math.sign(event.value) === Math.sign(popup.value),
      );
      if (sameSpot) {
        sameSpot.value += event.value;
        sameSpot.label = cashLabel(sameSpot.value);
      } else {
        this.cash.add({ ...event, born: now, label: cashLabel(event.value) });
      }
    }
  }

  forEach(now: number, draw: (event: ActiveEvent, age: number) => void): void {
    for (const event of this.bursts.slots) {
      if (event && now - event.born < BURST_MS) draw(event, now - event.born);
    }
    for (const event of this.cash.slots) {
      if (event && now - event.born < CASH_POPUP_MS) draw(event, now - event.born);
    }
  }

  clear(): void {
    this.cash.clear();
    this.bursts.clear();
    this.lastId = 0;
    this.lastTick = -1;
    this.lastRevision = -1;
  }
}

function cashLabel(cents: number): string {
  return CASH_FORMAT.format(cents / 100);
}

// Sprite pivots in world-height levels above the scenery tile base.
const SCENERY_ACCENTS = new Map<string, readonly [EffectArt, number, number, number?]>([
  ['dune-archive-brazier', [EffectArt.Fire, 1.05, 36]],
  ['fern-observatory-torch', [EffectArt.Fire, 1.95, 30]],
  ['juniper-ridge-brazier', [EffectArt.Fire, 1.48, 37]],
  ['saltwind-harbor-lantern', [EffectArt.Fire, 1.55, 14, 0.68]],
  ['copper-garden-cauldron', [EffectArt.Fire, 0.38, 22, 0.58]],
  ['cinderworks-small', [EffectArt.Fire, 0.68, 25, 0.75]],
  ['amber-quarry-volcano', [EffectArt.Fire, 2.85, 36, 0.7]],
  ['tiered-fountain', [EffectArt.Fountain, 1.42, 32]],
  ['jet-fountain', [EffectArt.Fountain, 0.95, 39]],
  ['fern-observatory-fountain', [EffectArt.Fountain, 0.75, 38, 0.67]],
  ['dune-archive-scarab', [EffectArt.Fountain, 0.88, 41]],
  ['tideglass-reef-clam', [EffectArt.Fountain, 0.56, 36, 0.7]],
  ['juniper-ridge-fountain', [EffectArt.Fountain, 0.9, 39]],
]);

export const SCENERY_LANTERNS = new Map<string, number>([
  ['moss-lanterns-small', 15],
  ['copper-garden-small', 16],
  ['saltwind-harbor-lantern', 24],
  ['saltwind-harbor-lighthouse', 66],
  ['winter-weir-lantern', 26],
  ['tideglass-reef-lantern', 23],
  ['tideglass-reef-lighthouse', 65],
  ['moss-lanterns-koi', 18],
  ['cinderworks-saloon', 24],
  ['cinderworks-mine', 14],
  ['moonseed-station-small', 29],
]);

interface AmbientAccent {
  x: number;
  y: number;
  z: number;
  art: EffectArt;
  width: number;
  height: number;
  alpha: number;
  direction?: number;
}

type AmbientChunks = ReadonlyMap<number, readonly AmbientAccent[]>;
const ambientCache = new WeakMap<MapData, AmbientChunks>();

function ambientAccents(map: MapData): AmbientChunks {
  const cached = ambientCache.get(map);
  if (cached) return cached;
  const scenery: AmbientAccent[] = [];
  for (let i = 0; i < (map.sceneryCount ?? 0); i++) {
    const data = map.sceneryElements!;
    const o = i * 5;
    const definition = SCENERY_BY_ID[data[o + 4]!];
    const art = definition && SCENERY_ACCENTS.get(definition.sprite);
    if (!art) continue;
    const [frame, lift, size, alpha = 0.94] = art;
    scenery.push({
      x: (data[o]! + 0.5) * TILE_UNITS,
      y: (data[o + 1]! + 0.5) * TILE_UNITS,
      z: (data[o + 2]! + lift) * Z_STEP,
      art: frame,
      width: size,
      height: size,
      alpha,
    });
  }
  const cascades: AmbientAccent[] = [];
  const banks: AmbientAccent[] = [];
  const wet = map.waterLevel;
  if (wet)
    for (let tile = 0; tile < wet.length; tile++) {
      const level = wet[tile]!;
      if (level <= map.heights[tile]!) continue;
      const x = tile % map.width;
      const y = (tile - x) / map.width;
      const z = level * Z_STEP - WATER_BANK.surfaceInset;
      if ((x * 19 + y * 23) % 7 === 0) {
        banks.push({
          x: (x + 0.5) * TILE_UNITS,
          y: (y + 0.5) * TILE_UNITS,
          z: z + 1,
          art: EffectArt.Shimmer,
          width: 42,
          height: 11,
          alpha: 0.52,
        });
      }
      for (let direction = 0; direction < 4; direction++) {
        const dx = DIR_DX[direction],
          dy = DIR_DY[direction];
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || nx >= map.width || ny < 0 || ny >= map.height) continue;
        const neighbor = ny * map.width + nx;
        const lowerLevel = wet[neighbor]!;
        if (lowerLevel === level) continue;
        const [a, b] = terrainNeighborEdgeHeights(map, x, y, direction);
        const ground = Math.max(a, b);
        const lowerPool = lowerLevel > ground;
        const lower = lowerPool ? lowerLevel - WATER_BANK.surfaceInset / Z_STEP : ground;
        const drop = z / Z_STEP - lower;
        const cliff = map.heights[tile]! - ground >= 2;
        if (drop >= 1 && (lowerPool || cliff) && map.slope[tile] === 0) {
          const height = Math.min(160, drop * Z_PIXELS + 15);
          cascades.push({
            x: (x + 0.5 + dx * 0.526) * TILE_UNITS,
            y: (y + 0.5 + dy * 0.526) * TILE_UNITS,
            z: z - height * 0.37 * UNITS_PER_PIXEL,
            art: EffectArt.Cascade,
            width: 32,
            height,
            alpha: 0.91,
            direction,
          });
        } else if (!lowerPool && lowerLevel < level) {
          banks.push({
            x: (x + 0.5 + dx * 0.39) * TILE_UNITS,
            y: (y + 0.5 + dy * 0.39) * TILE_UNITS,
            z: z + 1,
            art: EffectArt.Shore,
            width: 32,
            height: 16,
            alpha: 0.55,
            direction,
          });
        }
      }
    }
  const result = new Map<number, AmbientAccent[]>();
  const stride = Math.ceil(map.width / AMBIENT_CHUNK_TILES);
  for (const accents of [cascades, scenery, banks]) {
    for (const accent of accents) {
      const x = Math.floor(accent.x / (TILE_UNITS * AMBIENT_CHUNK_TILES));
      const y = Math.floor(accent.y / (TILE_UNITS * AMBIENT_CHUNK_TILES));
      const key = y * stride + x;
      const chunk = result.get(key);
      if (chunk) chunk.push(accent);
      else result.set(key, [accent]);
    }
  }
  ambientCache.set(map, result);
  return result;
}

interface BalloonPopBurst {
  x: number;
  y: number;
  z: number;
  color: number;
  born: number;
}

export class ParkEffects {
  private readonly events = new ParkEffectEvents();
  private readonly balloonPops: (BalloonPopBurst | undefined)[] = Array.from({
    length: BALLOON_POP_CAPACITY,
  });
  private nextBalloonPop = 0;
  private lastEpoch = 0;
  private readonly projected = new Float64Array(2);

  addBalloonPop(x: number, y: number, z: number, color: number, now: number): void {
    this.balloonPops[this.nextBalloonPop] = {
      x,
      y,
      z,
      color: ((color % BALLOON_COLOR_COUNT) + BALLOON_COLOR_COUNT) % BALLOON_COLOR_COUNT,
      born: now,
    };
    this.nextBalloonPop = (this.nextBalloonPop + 1) % BALLOON_POP_CAPACITY;
  }

  clearBalloonPops(): void {
    this.balloonPops.fill(undefined);
    this.nextBalloonPop = 0;
  }

  draw(
    snapshot: Snapshot | null,
    map: MapData,
    camera: Camera,
    width: number,
    height: number,
    reducedMotion: boolean,
    now: number,
    draw: DrawEffect,
  ): void {
    if (!snapshot) {
      this.events.clear();
      this.clearBalloonPops();
      return;
    }
    const epoch = snapshot.visualEpoch ?? 0;
    if (epoch !== this.lastEpoch) {
      this.lastEpoch = epoch;
      this.clearBalloonPops();
    }
    if (reducedMotion) this.events.clear();
    else
      this.events.update(
        snapshot.visualEvents ?? [],
        snapshot.tick,
        snapshot.revision,
        now,
        snapshot.visualEpoch,
      );
    if (camera.zoom < 0.6) return;
    const right = width / (camera.zoom * 2);
    const bottom = height / (camera.zoom * 2);
    const inView = (x: number, y: number, z: number, pad: number) => {
      project(x, y, z, map.width, map.height, camera.rotation, this.projected);
      return (
        Math.abs(this.projected[0]! - camera.x) < right + pad &&
        Math.abs(this.projected[1]! - camera.y) < bottom + pad
      );
    };
    const chunks = ambientAccents(map);
    if (chunks.size) {
      const pad = 80;
      const left = camera.x - right - pad;
      const top = camera.y - bottom - pad;
      const farRight = camera.x + right + pad;
      const farBottom = camera.y + bottom + pad;
      // Project the bounds at the lowest and highest possible effect heights so elevated tiles
      // can enter the viewport before their ground pivots do, in any camera rotation.
      const footprint = [
        screenToWorld(left, top, -2, camera.rotation, map),
        screenToWorld(farRight, top, -2, camera.rotation, map),
        screenToWorld(left, farBottom, MAX_HEIGHT + 5, camera.rotation, map),
        screenToWorld(farRight, farBottom, MAX_HEIGHT + 5, camera.rotation, map),
      ];
      const stride = Math.ceil(map.width / AMBIENT_CHUNK_TILES);
      const columns = footprint.map(([x]) => Math.floor(x / AMBIENT_CHUNK_TILES));
      const rows = footprint.map(([, y]) => Math.floor(y / AMBIENT_CHUNK_TILES));
      const endX = Math.min(stride - 1, Math.max(...columns));
      const endY = Math.min(Math.ceil(map.height / AMBIENT_CHUNK_TILES) - 1, Math.max(...rows));
      let count = 0;
      ambient: for (let cy = Math.max(0, Math.min(...rows)); cy <= endY; cy++) {
        for (let cx = Math.max(0, Math.min(...columns)); cx <= endX; cx++) {
          const chunk = chunks.get(cy * stride + cx);
          if (!chunk) continue;
          for (const accent of chunk) {
            const { x, y, z, direction, width, height } = accent;
            if (
              accent.art === EffectArt.Cascade &&
              !terrainEdgeFacesViewer(direction!, camera.rotation)
            )
              continue;
            if (!inView(x, y, z, Math.max(width, height) / 2)) continue;
            const mirror = direction !== undefined && ((direction + camera.rotation) & 1) === 0;
            const frame = reducedMotion
              ? 0
              : (Math.floor(snapshot.tick / 3) + ((x + 3 * y) >> 6)) % EFFECT_FRAMES;
            draw(
              accent.art + Number(mirror) * EFFECT_FRAMES + frame,
              x,
              y,
              z,
              this.projected[0]!,
              this.projected[1]!,
              width,
              height,
              accent.alpha,
              accent.art === EffectArt.Shore || accent.art === EffectArt.Shimmer,
              0,
            );
            if (++count >= MAX_AMBIENT_SPRITES) break ambient;
          }
        }
      }
    }
    this.events.forEach(now, (event, age) => {
      const { kind, x, y } = event;
      let z = event.z;
      if (kind === 'splash') {
        const tile = Math.floor(y / TILE_UNITS) * map.width + Math.floor(x / TILE_UNITS);
        const water = (map.waterLevel?.[tile] ?? 0) * Z_STEP - WATER_BANK.surfaceInset;
        if (water > z && water - z <= Z_STEP) z = water;
      }
      if (!inView(x, y, z, 96)) return;
      const sx = this.projected[0]!;
      const sy = this.projected[1]!;
      const emit = (
        art: number,
        width: number,
        height: number,
        lift: number,
        opacity: number,
        flat = false,
        shift = 0,
      ) =>
        draw(
          art,
          x,
          y,
          z + lift * UNITS_PER_PIXEL,
          sx + shift,
          sy - lift,
          width,
          height,
          opacity,
          flat,
          shift,
        );
      if (kind === 'cash') {
        const progress = age / CASH_POPUP_MS;
        const alpha = 0.99 * Math.min(1, (1 - progress) / 0.45);
        const lift = 23 + 28 * (1 - (1 - progress) ** 1.6);
        const glyphs = event.label!;
        const start = (glyphs.length - 1) * -3.5 + ((event.id % 5) - 2) * 2;
        for (let i = 0; i < glyphs.length; i++) {
          const cell = CASH_GLYPHS.indexOf(glyphs[i]!);
          emit(
            (event.value < 0 ? EffectArt.Debit : EffectArt.Credit) + cell,
            13,
            16,
            lift,
            alpha,
            false,
            start + i * 7,
          );
        }
      } else {
        const frame = Math.min(EFFECT_FRAMES - 1, Math.floor((age / BURST_MS) * EFFECT_FRAMES));
        const alpha = 0.98 * Math.min(1, (1 - age / BURST_MS) * 3.2);
        if (kind === 'splash') {
          emit(EffectArt.Ripple + frame, 66, 29, 4.5, alpha, true);
          emit(EffectArt.Spray + frame, 60, 54, 15, alpha);
        } else {
          emit(EffectArt.Sparkle + frame, 36, 30, 12 + age / 120, alpha);
        }
      }
    });
    for (let i = 0; i < BALLOON_POP_CAPACITY; i++) {
      const pop = this.balloonPops[i];
      if (!pop) continue;
      const age = now - pop.born;
      if (age < 0 || age >= BALLOON_POP_MS) continue;
      const burstZ = pop.z + BALLOON_BULB_OFFSET_Y * UNITS_PER_PIXEL;
      if (!inView(pop.x, pop.y, burstZ, 64)) continue;
      const frame = reducedMotion
        ? Math.min(2, Math.floor((age / BALLOON_POP_MS) * 3))
        : Math.min(EFFECT_FRAMES - 1, Math.floor((age / BALLOON_POP_MS) * EFFECT_FRAMES));
      const alpha = Math.min(1, (1 - age / BALLOON_POP_MS) * 2.4);
      draw(
        EffectArt.BalloonPop + pop.color * EFFECT_FRAMES + frame,
        pop.x,
        pop.y,
        burstZ,
        this.projected[0]!,
        this.projected[1]!,
        48,
        48,
        alpha,
        false,
        0,
      );
    }
  }
}
