import { BALLOON_COLOR_COUNT } from '../sim/guests/balloon-releases';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import type { VisualEvent } from '../sim/core/visual-events';
import { DIR_DX, DIR_DY, MAX_HEIGHT } from '../sim/map/tile-map';
import {
  SCENERY_BY_ID,
  SceneryCategory,
  SceneryItem,
  sceneryFootprintCenter,
} from '../sim/map/scenery';
import { WeatherKind } from '../sim/weather/weather';
import type { Snapshot } from '../worker/snapshot';
import {
  aquariumMapGeometry,
  tileAquariumClarity,
  tileAquariumFilterStrength,
} from './aquarium-water';
import { CASH_GLYPHS, EFFECT_FRAMES, EffectArt } from './park-effect-art';
import { BALLOON_BULB_OFFSET_Y } from './people-art';
import { project, screenToWorld, Z_PIXELS } from './projection';
import type { Camera, MapData } from './renderer';
import { terrainEdgeFacesViewer, terrainNeighborEdgeHeights } from './terrain-geometry';
import { isLevelAboveCutAway, SEE_THROUGH_ALPHA } from './view-visibility';
import { WATER_BANK } from './world-art';

export const CASH_POPUP_CAPACITY = 20;
export const CASH_POPUP_MS = 1100;
const BURST_CAPACITY = 24;
const BURST_MS = 760;
export const EXPLOSION_MS = 2600;
const EXPLOSION_FIRE_MS = 1050;
const EXPLOSION_SMOKE_DELAY_MS = 380;
export const PREDATION_MS = 1350;
const BALLOON_POP_CAPACITY = 24;
export const BALLOON_POP_MS = 640;
const CASH_MERGE_MS = 180;
const CASH_FORMAT = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  signDisplay: 'always',
});
const MAX_AMBIENT_SPRITES = 160;
const MAX_BUTTERFLIES = 20;
const SOARING_BIRD_COUNT = 4;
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

function burstDuration(kind: VisualEvent['kind']): number {
  return kind === 'explosion' ? EXPLOSION_MS : kind === 'predation' ? PREDATION_MS : BURST_MS;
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
      if (event && now - event.born < burstDuration(event.kind)) draw(event, now - event.born);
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
  ['tiki-torch-stand', [EffectArt.Fire, 1.66, 22, 0.85]],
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
  ['grand-marble-fountain', [EffectArt.Fountain, 2.35, 48, 0.9]],
]);

export const SCENERY_LANTERNS = new Map<string, number>([
  ['moss-lanterns-small', 15],
  ['copper-garden-small', 16],
  ['saltwind-harbor-lantern', 24],
  ['saltwind-harbor-lighthouse', 66],
  ['winter-weir-lantern', 26],
  ['tideglass-reef-lantern', 23],
  ['tideglass-reef-lighthouse', 65],
  ['atlantis-lantern', 20],
  ['moss-lanterns-koi', 18],
  ['cinderworks-saloon', 24],
  ['cinderworks-mine', 14],
  ['moonseed-station-small', 29],
  ['tiki-torch-stand', 27],
  ['frozen-lantern-post', 24],
  ['grand-clock-tower', 61],
]);

/** Deterministic non-linear integer tile hash in `[0, 1)` to prevent periodic lattice glints. */
function waterTileHash(x: number, y: number, salt: number): number {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface AmbientAccent {
  x: number;
  y: number;
  z: number;
  art: EffectArt;
  width: number;
  height: number;
  alpha: number;
  direction?: number;
  phase?: number;
}

interface ButterflyAnchor {
  x: number;
  y: number;
  z: number;
  seed: number;
  variant: 0 | 1;
}

interface AmbientSceneCache {
  chunks: ReadonlyMap<number, readonly AmbientAccent[]>;
  butterflyChunks: ReadonlyMap<number, readonly ButterflyAnchor[]>;
  canopyZ: number;
}

const ambientCache = new WeakMap<MapData, AmbientSceneCache>();

function isButterflyGarden(id: number, category: SceneryCategory): boolean {
  return (
    category === SceneryCategory.Gardens ||
    id === SceneryItem.BirdOfParadise ||
    id === SceneryItem.MonsteraOrchids
  );
}

function ambientAccents(map: MapData): AmbientSceneCache {
  const cached = ambientCache.get(map);
  if (cached) return cached;
  const scenery: AmbientAccent[] = [];
  const butterflies: ButterflyAnchor[] = [];
  for (let i = 0; i < (map.sceneryCount ?? 0); i++) {
    const data = map.sceneryElements!;
    const o = i * 5;
    const tx = data[o]!;
    const ty = data[o + 1]!;
    const tz = data[o + 2]!;
    const id = data[o + 4]!;
    const definition = SCENERY_BY_ID[id];
    if (!definition) continue;
    const [cx, cy] = sceneryFootprintCenter(definition, data[o + 3]! & 3);
    const art = SCENERY_ACCENTS.get(definition.sprite);
    if (art) {
      const [frame, lift, size, alpha = 0.94] = art;
      scenery.push({
        x: (tx + 0.5 + cx) * TILE_UNITS,
        y: (ty + 0.5 + cy) * TILE_UNITS,
        z: (tz + lift) * Z_STEP,
        art: frame,
        width: size,
        height: size,
        alpha,
      });
    }
    if (isButterflyGarden(id, definition.category)) {
      const hash = ((tx * 73 + ty * 137 + id * 19) >>> 0) % 97;
      if (hash % 3 !== 0) {
        butterflies.push({
          x: (tx + 0.5 + cx) * TILE_UNITS,
          y: (ty + 0.5 + cy) * TILE_UNITS,
          z: (tz + 0.55) * Z_STEP,
          seed: hash,
          variant: (hash & 1) as 0 | 1,
        });
      }
    }
  }
  const cascades: AmbientAccent[] = [];
  const banks: AmbientAccent[] = [];
  const wet = map.waterLevel;
  const aquariumGeo = aquariumMapGeometry(map);
  if (wet)
    for (let tile = 0; tile < wet.length; tile++) {
      const level = wet[tile]!;
      if (level <= map.heights[tile]!) continue;
      const x = tile % map.width;
      const y = (tile - x) / map.width;
      const z = level * Z_STEP - WATER_BANK.surfaceInset;
      const isTank = aquariumGeo.hasTanks && aquariumGeo.tankTiles[tile] === 1;
      if (!isTank) {
        // Non-repeating world-hashed lake wave shimmers & sunlit glints with organic sub-tile jitter
        const shimmerRoll = waterTileHash(x, y, 17);
        if (shimmerRoll > 0.87) {
          const jx = 0.22 + waterTileHash(x, y, 31) * 0.56;
          const jy = 0.22 + waterTileHash(x, y, 47) * 0.56;
          const scale = 0.82 + waterTileHash(x, y, 61) * 0.36;
          banks.push({
            x: (x + jx) * TILE_UNITS,
            y: (y + jy) * TILE_UNITS,
            z: z + 1,
            art: EffectArt.Shimmer,
            width: Math.round(40 * scale),
            height: Math.round(9 * scale),
            alpha: 0.22 + waterTileHash(x, y, 73) * 0.08,
            phase: Math.floor(waterTileHash(x, y, 89) * EFFECT_FRAMES),
          });
        }
        const glintRoll = waterTileHash(x, y, 101);
        if (glintRoll > 0.82) {
          const jx = 0.2 + waterTileHash(x, y, 113) * 0.6;
          const jy = 0.2 + waterTileHash(x, y, 127) * 0.6;
          const scale = 0.78 + waterTileHash(x, y, 139) * 0.42;
          banks.push({
            x: (x + jx) * TILE_UNITS,
            y: (y + jy) * TILE_UNITS,
            z: z + 2,
            art: EffectArt.WaterGlint,
            width: Math.round(30 * scale),
            height: Math.round(9 * scale),
            alpha: 0.3 + waterTileHash(x, y, 149) * 0.14,
            phase: Math.floor(waterTileHash(x, y, 163) * EFFECT_FRAMES),
          });
        }
      }
      for (let direction = 0; direction < 4; direction++) {
        // Aquarium Glass walls hold back deep tank water cleanly without leaking waterfall cascades.
        if (aquariumGeo.glassEdges.has(tile * 4 + direction)) continue;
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
            alpha: 0.44,
            direction,
          });
        }
      }
    }
  const chunks = new Map<number, AmbientAccent[]>();
  const butterflyChunks = new Map<number, ButterflyAnchor[]>();
  const stride = Math.ceil(map.width / AMBIENT_CHUNK_TILES);
  for (const accents of [cascades, scenery, banks]) {
    for (const accent of accents) {
      const x = Math.floor(accent.x / (TILE_UNITS * AMBIENT_CHUNK_TILES));
      const y = Math.floor(accent.y / (TILE_UNITS * AMBIENT_CHUNK_TILES));
      const key = y * stride + x;
      const chunk = chunks.get(key);
      if (chunk) chunk.push(accent);
      else chunks.set(key, [accent]);
    }
  }
  for (const b of butterflies) {
    const x = Math.floor(b.x / (TILE_UNITS * AMBIENT_CHUNK_TILES));
    const y = Math.floor(b.y / (TILE_UNITS * AMBIENT_CHUNK_TILES));
    const key = y * stride + x;
    const chunk = butterflyChunks.get(key);
    if (chunk) chunk.push(b);
    else butterflyChunks.set(key, [b]);
  }
  let maxGround = 2;
  const step = Math.max(1, Math.floor(map.heights.length / 64));
  for (let i = 0; i < map.heights.length; i += step) {
    const h = map.heights[i]!;
    if (h > maxGround) maxGround = h;
  }
  const result: AmbientSceneCache = {
    chunks,
    butterflyChunks,
    canopyZ: Math.min(MAX_HEIGHT + 4, maxGround + 6) * Z_STEP,
  };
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
    night = 0,
    cutHeight: number | null = null,
    seeThroughScenery = false,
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
    const weather = snapshot.weather.kind;
    const right = width / (camera.zoom * 2);
    const bottom = height / (camera.zoom * 2);
    const inView = (x: number, y: number, z: number, pad: number) => {
      project(x, y, z, map.width, map.height, camera.rotation, this.projected);
      return (
        Math.abs(this.projected[0]! - camera.x) < right + pad &&
        Math.abs(this.projected[1]! - camera.y) < bottom + pad
      );
    };
    const scene = ambientAccents(map);

    // Occasional graceful soaring park birds gliding above the canopy during clear/golden-hour skies.
    const birdDayFactor =
      weather <= WeatherKind.Cloudy && night < 0.45
        ? Math.min(1, (0.45 - night) / 0.18) * (weather === WeatherKind.Sunny ? 0.92 : 0.62)
        : 0;
    if (birdDayFactor > 0.04 && camera.zoom >= 0.45 && map.width >= 12 && map.height >= 12) {
      const centerX = map.width * 0.5 * TILE_UNITS;
      const centerY = map.height * 0.5 * TILE_UNITS;
      const spanX = Math.max(4, map.width * 0.34) * TILE_UNITS;
      const spanY = Math.max(4, map.height * 0.34) * TILE_UNITS;
      const tTick = reducedMotion ? 120 : snapshot.tick;
      for (let i = 0; i < SOARING_BIRD_COUNT; i++) {
        const period = 1350 + i * 310;
        const angle = (tTick / period) * Math.PI * 2 + i * 1.67;
        const dirSign = i % 2 === 0 ? 1 : -1;
        const a = angle * dirSign;
        const rx = spanX * (0.45 + (i % 3) * 0.24);
        const ry = spanY * (0.4 + ((i + 1) % 3) * 0.26);
        const bx = centerX + Math.cos(a) * rx + Math.sin(a * 2 + i) * TILE_UNITS * 1.4;
        const by = centerY + Math.sin(a) * ry;
        const bz = scene.canopyZ + (i % 2) * Z_STEP * 1.6 + Math.sin(a * 2) * Z_STEP * 0.45;
        if (!inView(bx, by, bz, 36)) continue;
        const sx = this.projected[0]!;
        const sy = this.projected[1]!;
        // Compute screen-space flight direction so the bird always faces along its glide vector.
        const aNext = a + dirSign * 0.02;
        const bxNext = centerX + Math.cos(aNext) * rx + Math.sin(aNext * 2 + i) * TILE_UNITS * 1.4;
        const byNext = centerY + Math.sin(aNext) * ry;
        project(bxNext, byNext, bz, map.width, map.height, camera.rotation, this.projected);
        const mirror = this.projected[0]! < sx;
        const frame = reducedMotion ? 0 : Math.floor(tTick / 4 + i * 3) % EFFECT_FRAMES;
        draw(
          (mirror ? EffectArt.SoaringBirdMirror : EffectArt.SoaringBird) + frame,
          bx,
          by,
          bz,
          sx,
          sy,
          24,
          16,
          birdDayFactor,
          false,
          0,
        );
      }
    }

    if (camera.zoom < 0.6) return;
    const { chunks, butterflyChunks } = scene;
    const waterGlintSun =
      night < 0.38 && weather <= WeatherKind.Cloudy
        ? Math.min(1, (0.38 - night) / 0.16) * (weather === WeatherKind.Sunny ? 1 : 0.32)
        : 0;
    const butterflySun =
      weather === WeatherKind.Sunny && night < 0.25 ? Math.min(1, (0.25 - night) / 0.12) : 0;

    if (chunks.size || (butterflyChunks.size && butterflySun > 0.04)) {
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
      const startX = Math.max(0, Math.min(...columns));
      const startY = Math.max(0, Math.min(...rows));
      const endX = Math.min(stride - 1, Math.max(...columns));
      const endY = Math.min(Math.ceil(map.height / AMBIENT_CHUNK_TILES) - 1, Math.max(...rows));
      let count = 0;
      if (chunks.size) {
        ambient: for (let cy = startY; cy <= endY; cy++) {
          for (let cx = startX; cx <= endX; cx++) {
            const chunk = chunks.get(cy * stride + cx);
            if (!chunk) continue;
            for (const accent of chunk) {
              if (accent.art === EffectArt.WaterGlint && waterGlintSun <= 0.04) continue;
              const { x, y, z, direction, width: w, height: h } = accent;
              if (isLevelAboveCutAway(z / Z_STEP, cutHeight)) continue;
              if (
                accent.art === EffectArt.Cascade &&
                !terrainEdgeFacesViewer(direction!, camera.rotation)
              )
                continue;
              if (!inView(x, y, z, Math.max(w, h) / 2)) continue;
              const mirror = direction !== undefined && ((direction + camera.rotation) & 1) === 0;
              const cadence = accent.art === EffectArt.WaterGlint ? 4 : 3;
              const phaseOffset = accent.phase ?? (x + 3 * y) >> 6;
              const frame = reducedMotion
                ? phaseOffset & (EFFECT_FRAMES - 1)
                : (Math.floor(snapshot.tick / cadence) + phaseOffset) % EFFECT_FRAMES;
              const alpha =
                accent.art === EffectArt.WaterGlint ? accent.alpha * waterGlintSun : accent.alpha;
              draw(
                accent.art + Number(mirror) * EFFECT_FRAMES + frame,
                x,
                y,
                z,
                this.projected[0]!,
                this.projected[1]!,
                w,
                h,
                alpha,
                accent.art === EffectArt.Shore ||
                  accent.art === EffectArt.Shimmer ||
                  accent.art === EffectArt.WaterGlint,
                0,
              );
              if (++count >= MAX_AMBIENT_SPRITES) break ambient;
            }
          }
        }
      }
      // Translucent rising bubble streams inside Aquarium tanks served by active WaterFilter pumps.
      const aquariumGeo = aquariumMapGeometry(map);
      if (aquariumGeo.hasTanks && aquariumGeo.bubbleEmitters.length > 0) {
        const tTick = reducedMotion ? 0 : snapshot.tick;
        const seeThroughScale = seeThroughScenery ? Math.max(SEE_THROUGH_ALPHA, 0.35) : 1;
        for (const emitter of aquariumGeo.bubbleEmitters) {
          const strength = tileAquariumFilterStrength(snapshot, emitter.tankTile);
          if (strength <= 0.02) continue;
          const clarity = tileAquariumClarity(snapshot, emitter.tankTile) / 100;
          const depthLevels = emitter.surfaceLevel - emitter.floorLevel;
          if (depthLevels <= 0.25) continue;
          const segments = Math.max(1, Math.min(3, Math.ceil(depthLevels / 1.55)));
          const segSpan = depthLevels / segments;
          const wx = emitter.x * TILE_UNITS;
          const wy = emitter.y * TILE_UNITS;
          for (let seg = 0; seg < segments; seg++) {
            const level = emitter.floorLevel + (seg + 0.5) * segSpan;
            if (isLevelAboveCutAway(level, cutHeight)) continue;
            const bz = level * Z_STEP;
            const spriteH = Math.max(22, Math.round(segSpan * Z_PIXELS + 12));
            const spriteW = Math.round(21 + seg * 3.5);
            if (!inView(wx, wy, bz, Math.max(spriteW, spriteH))) continue;
            const phase = (emitter.seed + seg * 3) % EFFECT_FRAMES;
            const frame = reducedMotion ? phase : (Math.floor(tTick / 3) + phase) % EFFECT_FRAMES;
            const alpha = Math.min(0.92, (0.58 + clarity * 0.3) * strength) * seeThroughScale;
            draw(
              EffectArt.AquariumBubbles + frame,
              wx,
              wy,
              bz,
              this.projected[0]!,
              this.projected[1]!,
              spriteW,
              spriteH,
              alpha,
              false,
              0,
            );
          }
          // Delicate aerated surface ring right where the rising diffuser plume meets the waterline
          if (!isLevelAboveCutAway(emitter.surfaceLevel, cutHeight)) {
            const sz = emitter.surfaceLevel * Z_STEP + 1;
            if (inView(wx, wy, sz, 24)) {
              const rFrame = reducedMotion
                ? emitter.seed % EFFECT_FRAMES
                : (Math.floor(tTick / 4) + emitter.seed) % EFFECT_FRAMES;
              draw(
                EffectArt.Ripple + rFrame,
                wx,
                wy,
                sz,
                this.projected[0]!,
                this.projected[1]!,
                22,
                10,
                (0.24 + clarity * 0.14) * strength * seeThroughScale,
                true,
                0,
              );
            }
          }
        }
      }
      // Gentle fluttering butterflies hovering in figure-8 paths over sunlit flower beds & gardens.
      if (butterflyChunks.size && butterflySun > 0.04 && camera.zoom >= 0.75) {
        let bCount = 0;
        const tTick = reducedMotion ? 18 : snapshot.tick;
        garden: for (let cy = startY; cy <= endY; cy++) {
          for (let cx = startX; cx <= endX; cx++) {
            const chunk = butterflyChunks.get(cy * stride + cx);
            if (!chunk) continue;
            for (const anchor of chunk) {
              const phase = tTick * (0.048 + (anchor.seed % 7) * 0.005) + anchor.seed * 0.73;
              const bx = anchor.x + Math.sin(phase) * 0.34 * TILE_UNITS;
              const by = anchor.y + Math.sin(phase * 2 + 0.6) * 0.22 * TILE_UNITS;
              const bz = anchor.z + (0.28 + Math.sin(phase * 3) * 0.14) * Z_STEP;
              if (!inView(bx, by, bz, 24)) continue;
              const frame = reducedMotion
                ? 1
                : (Math.floor(tTick / 2) + anchor.seed) % EFFECT_FRAMES;
              draw(
                (anchor.variant === 0 ? EffectArt.ButterflyGold : EffectArt.ButterflyBlue) + frame,
                bx,
                by,
                bz,
                this.projected[0]!,
                this.projected[1]!,
                15,
                15,
                0.94 * butterflySun,
                false,
                0,
              );
              if (++bCount >= MAX_BUTTERFLIES) break garden;
            }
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
      } else if (kind === 'explosion') {
        // Stage 1: blinding flash + expanding orange-red fireball + shockwave ring
        if (age < 600) {
          const shockFrame = Math.min(EFFECT_FRAMES - 1, Math.floor((age / 600) * EFFECT_FRAMES));
          const shockAlpha = 0.82 * (1 - age / 600);
          emit(EffectArt.Ripple + shockFrame, 108, 48, 4, shockAlpha, true);
        }
        if (age < EXPLOSION_FIRE_MS) {
          const fireT = age / EXPLOSION_FIRE_MS;
          const fireFrame = Math.min(EFFECT_FRAMES - 1, Math.floor(fireT * EFFECT_FRAMES));
          const fireSize = 72 + Math.sin(Math.min(1, fireT * 1.45) * Math.PI * 0.5) * 56;
          const fireAlpha = Math.min(1, (1 - fireT) * 2.4);
          // Lift >= half height so the fireball sits cleanly above the ground depth plane.
          emit(
            EffectArt.ExplosionFire + fireFrame,
            fireSize,
            fireSize,
            fireSize * 0.48 + fireT * 10,
            fireAlpha,
          );
        }
        // Stage 2: billowing dark charcoal/black smoke plume rising high above the blast
        if (age >= EXPLOSION_SMOKE_DELAY_MS) {
          const smokeAge = age - EXPLOSION_SMOKE_DELAY_MS;
          const smokeSpan = EXPLOSION_MS - EXPLOSION_SMOKE_DELAY_MS;
          const smokeT = Math.min(1, smokeAge / smokeSpan);
          const smokeFrame = Math.min(EFFECT_FRAMES - 1, Math.floor(smokeT * EFFECT_FRAMES));
          const smokeSize = 76 + smokeT * 62;
          const smokeAlpha =
            Math.min(1, smokeAge / 240) * Math.max(0, Math.min(1, (1 - smokeT) * 2.1));
          // Distinct vertical elevation prevents Canvas2D/WebGL2 depth fighting with Stage 1 fire.
          emit(
            EffectArt.ExplosionSmoke + smokeFrame,
            smokeSize,
            smokeSize,
            66 + smokeT * 78,
            smokeAlpha,
            false,
            Math.sin(smokeT * Math.PI) * 6,
          );
          if (smokeAge >= 260) {
            const trailT = Math.min(1, (smokeAge - 260) / (smokeSpan - 260));
            const trailFrame = Math.min(EFFECT_FRAMES - 1, Math.floor(trailT * EFFECT_FRAMES));
            const trailSize = 62 + trailT * 54;
            const trailAlpha =
              Math.min(1, (smokeAge - 260) / 220) *
              Math.max(0, Math.min(1, (1 - trailT) * 1.9)) *
              0.86;
            emit(
              EffectArt.ExplosionSmoke + trailFrame,
              trailSize,
              trailSize,
              46 + trailT * 54,
              trailAlpha,
              false,
              -10 - trailT * 8,
            );
          }
        }
      } else if (kind === 'predation') {
        const progress = Math.min(1, age / PREDATION_MS);
        const frame = Math.min(EFFECT_FRAMES - 1, Math.floor(progress * EFFECT_FRAMES));
        const popScale =
          progress < 0.16
            ? 0.74 + (progress / 0.16) * 0.42
            : 1.16 - Math.max(0, progress - 0.16) * 0.14;
        const alpha = 0.99 * Math.min(1, (1 - progress) / 0.25);
        emit(
          EffectArt.Predation + frame,
          Math.round(76 * popScale),
          Math.round(74 * popScale),
          16 + progress * 4,
          alpha,
        );
      } else {
        const frame = Math.min(EFFECT_FRAMES - 1, Math.floor((age / BURST_MS) * EFFECT_FRAMES));
        const alpha = 0.98 * Math.min(1, (1 - age / BURST_MS) * 3.2);
        if (kind === 'splash') {
          if (event.value >= 3) {
            // Extra-tall choreographed Marine Splash Show wave plume + concentric rings!
            const showScale = 1.95;
            emit(EffectArt.Ripple + frame, 74 * showScale, 33 * showScale, 4.5, alpha, true);
            emit(
              EffectArt.Ripple + Math.max(0, frame - 1),
              54 * showScale,
              24 * showScale,
              5.5,
              alpha * 0.85,
              true,
            );
            emit(
              EffectArt.Spray + frame,
              66 * showScale,
              68 * showScale,
              26 * showScale * 0.62,
              alpha,
            );
            emit(
              EffectArt.Spray + frame,
              48 * showScale,
              46 * showScale,
              19 * showScale * 0.58,
              alpha * 0.85,
              false,
              -20,
            );
            emit(
              EffectArt.Spray + frame,
              48 * showScale,
              46 * showScale,
              19 * showScale * 0.58,
              alpha * 0.85,
              false,
              20,
            );
            emit(EffectArt.Sparkle + frame, 44, 38, 38 + age / 90, alpha * 0.9);
          } else {
            const big = event.value > 0 ? 1.45 : 1;
            emit(EffectArt.Ripple + frame, 66 * big, 29 * big, 4.5, alpha, true);
            emit(EffectArt.Spray + frame, 60 * big, 54 * big, 15 * big, alpha);
          }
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
