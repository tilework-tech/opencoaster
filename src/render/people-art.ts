import { project, rotateDirection } from './projection';
import type { Rotation } from './projection';
import {
  BALLOON_COLOR_COUNT,
  BALLOON_RELEASE_STRIDE,
  BALLOON_RELEASE_TICKS,
} from '../sim/guests/balloon-releases';
import { Z_STEP } from '../sim/core/constants';
import type { Snapshot, SnapshotLayer } from '../worker/snapshot';
import type { Camera, MapData } from './renderer';
import {
  CarriedItem,
  carriedConsumable,
  guestRowDrawnItems,
  guestRowHeading,
  guestRowIdle,
  guestRowSeated,
  guestRowState,
  staffRowCostume,
} from '../worker/snapshot';
import { GuestState } from '../sim/guests/guest-store';
import { EntertainerCostume, isEntertainerCostume, StaffKind } from '../sim/staff/staff-store';
import { Container, SHOP_ITEMS } from '../sim/rides/shop-items';
import { DROWNING_GUEST_FRAMES, DROWNING_GUEST_TINTS } from './chaos-effect-art';
import { PATH_SURFACE_Z } from './ground-anchor';

/** Logical world-pixel size of the animated drowning guest sprite. */
export const DROWNING_GUEST_SIZE = 32;
/** Vertical screen-pixel lift so the sprite's waterline aligns with the rendered water plane. */
export const DROWNING_GUEST_LIFT_PX = 6;
/** Max sub-tile world-unit lane spread for wandering/leaving guests (well inside footpath curbs). */
export const GUEST_WANDER_SPREAD = 42;
/** Max sub-tile world-unit crowd spread for stationary shopping/viewing/waiting guests. */
export const GUEST_ACTIVITY_SPREAD = 22;

const GOLDEN_ANGLE = 2.399963229728653;
const GOLDEN_RATIO_CONJ = 0.6180339887498949;

/**
 * Deterministic, render-only sub-tile world offset keyed by persistent guest ID.
 * Prevents multiple guests walking along the exact path centerline or unloading at a ride exit
 * from stacking on the exact same pixel and Z-fighting / swapping shirt colors across turns and
 * camera rotations. Zero for seated/queuing/riding/drowning guests and non-positive sentinel IDs.
 */
export function guestRenderOffset(guestId: number, metadata: number, out: Float64Array): void {
  if (guestId <= 0 || guestRowSeated(metadata)) {
    out[0] = 0;
    out[1] = 0;
    return;
  }
  const state = guestRowState(metadata);
  let maxRadius = 0;
  if (state === GuestState.Wandering || state === GuestState.Leaving) {
    maxRadius = GUEST_WANDER_SPREAD;
  } else if (
    state === GuestState.Shopping ||
    state === GuestState.Waiting ||
    state === GuestState.Viewing
  ) {
    maxRadius = GUEST_ACTIVITY_SPREAD;
  }
  if (maxRadius === 0) {
    out[0] = 0;
    out[1] = 0;
    return;
  }
  const angle = guestId * GOLDEN_ANGLE;
  const frac = (guestId * GOLDEN_RATIO_CONJ) % 1;
  const radius = maxRadius * Math.sqrt(0.2 + 0.8 * frac);
  out[0] = Math.round(Math.cos(angle) * radius);
  out[1] = Math.round(Math.sin(angle) * radius);
}

/** Frame offset (relative to `EffectArt.DrowningGuest`) for an animated drowning guest. */
export function drowningGuestOffset(metadata: number, tick: number, reducedMotion = false): number {
  const tint =
    (((metadata & 0xff) % DROWNING_GUEST_TINTS) + DROWNING_GUEST_TINTS) % DROWNING_GUEST_TINTS;
  const frame = reducedMotion ? 0 : (tick >>> 2) % DROWNING_GUEST_FRAMES;
  return tint * DROWNING_GUEST_FRAMES + frame;
}

export function peopleSpriteKey(
  kind: number,
  direction: number,
  rotation: Rotation,
  costume: number = EntertainerCostume.Classic,
): string {
  const view = rotateDirection(direction, rotation);
  if (
    kind === StaffKind.Entertainer &&
    costume !== EntertainerCostume.Classic &&
    isEntertainerCostume(costume)
  )
    return `people/staff/${kind}/costume-${costume}/direction-${view}`;
  return `people/staff/${kind}/direction-${view}`;
}

/** Staff rows pack role, facing and costume in the fourth render value. */
export function staffRowSpriteKey(metadata: number, rotation: Rotation): string {
  return peopleSpriteKey(
    metadata & 0xff,
    (metadata >>> 8) & 3,
    rotation,
    staffRowCostume(metadata),
  );
}

export function walkingFrame(tick: number): number {
  return (Math.floor(tick / 6) & 3) >>> 0;
}

/** Animation frame for a guest: the walk cycle, or a slow weight shift while standing still. */
export function guestFrame(tick: number, idle: boolean): number {
  return idle ? 1 + 2 * ((tick >>> 5) & 1) : tick >>> 2;
}

/** Sprite index of a guest: `heading` is the world walking direction, shown as seen at `rotation`. */
export function guestSpriteIndex(
  tint: number,
  heading: number,
  frame: number,
  rotation: Rotation = 0,
): number {
  const palette = ((tint % 8) + 8) % 8;
  const direction =
    Number.isInteger(heading) && heading >= 0 && heading < 4
      ? rotateDirection(heading, rotation)
      : 0;
  const animationFrame = ((frame % 4) + 4) % 4;
  return 40 + palette * 16 + direction * 4 + animationFrame;
}

/**
 * Atlas sprite of a guest row: the walking sheet, or the bench-sitting figure once the guest is on
 * its seat. A sitter faces `heading` (toward the path), shown as seen at `rotation`.
 */
export function guestSpriteName(
  metadata: number,
  tick: number,
  rotation: Rotation = 0,
  inventory = 0,
): string {
  const tint = metadata & 0xff;
  const heading = guestRowHeading(metadata);
  if (guestRowSeated(metadata)) {
    const direction = heading < 4 ? rotateDirection(heading, rotation) : 0;
    return `people/guest-sit#${(tint % 8) * 4 + direction}`;
  }
  const sheet = inventory & CarriedItem.TShirt ? 'guest-shirt' : 'guest-walk';
  return `people/${sheet}#${guestSpriteIndex(tint, heading, guestFrame(tick, guestRowIdle(metadata)), rotation) - 40}`;
}

/** The first carried frame is also used for balloons released at the gate. */
export const RELEASED_BALLOON_SPRITE = 'people/carried#0';

export const BALLOON_RAMPS = [
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
  'orange',
  'foam',
] as const;

/** Vivid primary + highlight hex pairs for each balloon ramp (used by colored pop bursts). */
export const BALLOON_POP_COLORS: readonly (readonly [
  primary: string,
  highlight: string,
  shade: string,
])[] = [
  ['#e8453c', '#ff9b92', '#9e1f1b'], // 0: red
  ['#f4ca2e', '#fff099', '#b58912'], // 1: yellow
  ['#43b95d', '#9ef0ad', '#237538'], // 2: green
  ['#3b8be8', '#98cbff', '#1d549c'], // 3: blue
  ['#9a5be6', '#d6b4ff', '#5d2d9c'], // 4: purple
  ['#eb5da2', '#ffaed6', '#9e2b65'], // 5: pink
  ['#f28530', '#ffc48a', '#ab4e11'], // 6: orange
  ['#58d4c6', '#b5fff6', '#26877d'], // 7: foam / teal
];

/** Sprite key for a released floating balloon in the given ramp color (0–7). */
export function releasedBalloonSprite(color: number): string {
  const index = ((color % BALLOON_COLOR_COUNT) + BALLOON_COLOR_COUNT) % BALLOON_COLOR_COUNT;
  return `people/carried/balloon-${index}#0`;
}

/** World-pixel vertical offset from a released balloon's anchor up to its bulb center. */
export const BALLOON_BULB_OFFSET_Y = 18;
export const HELD_PROP_STYLES = [
  'food',
  'fries',
  'ice-cream',
  'popcorn',
  'bowl',
  'drink',
  'cotton-candy',
  'map',
] as const;
export type HeldPropStyle = (typeof HELD_PROP_STYLES)[number];

function heldPropStyle(inventory: number): HeldPropStyle | undefined {
  const product = SHOP_ITEMS[carriedConsumable(inventory)];
  if (product?.kind === 'drink') return 'drink';
  if (product?.kind === 'food') {
    switch (product.container) {
      case Container.FriesBox:
        return 'fries';
      case Container.IceCreamCone:
        return 'ice-cream';
      case Container.PopcornBox:
        return 'popcorn';
      case Container.Bowl:
        return 'bowl';
      case Container.Stick:
        return 'cotton-candy';
      default:
        return 'food';
    }
  }
  if (inventory & CarriedItem.Map) return 'map';
  return undefined;
}

/** Props share the walking anchor, facing and pose in both renderers. */
export function guestOverlaySprites(
  metadata: number,
  inventory: number,
  tick: number,
  rotation: Rotation,
  out: string[],
): string[] {
  out.length = 0;
  if (guestRowSeated(metadata)) return out;
  const drawn = guestRowDrawnItems(metadata);
  const held = heldPropStyle(inventory);
  if (!drawn && !held) return out;
  const sprite =
    guestSpriteIndex(
      metadata & 0xff,
      guestRowHeading(metadata),
      guestFrame(tick, guestRowIdle(metadata)),
      rotation,
    ) - 40;
  const tint = sprite >>> 4;
  const pose = sprite & 15;
  if (drawn & 1) out.push(`people/carried/balloon-${tint}#${pose}`);
  if (drawn & 2) out.push(`people/carried/hat#${tint * 4 + (pose >>> 2)}`);
  if (held) out.push(`people/carried/${held}#${pose + (drawn & 4 ? 16 : 0)}`);
  if (drawn & 4) out.push(`people/carried/umbrella#${pose}`);
  return out;
}

/** Use the same world-space flight in both renderers, including a stationary reduced-motion pose. */
export function forEachReleasedBalloon(
  layer: SnapshotLayer,
  tick: number,
  reducedMotion: boolean,
  draw: (x: number, y: number, z: number, id: number, color: number, age: number) => void,
  poppedIds?: ReadonlySet<number>,
): void {
  const { count, data } = layer;
  for (let i = 0, o = 0; i < count; i++, o += BALLOON_RELEASE_STRIDE) {
    const id = data[o + 4] ?? i + 1;
    if (id === 0 || poppedIds?.has(id)) continue;
    const age = (tick - data[o + 3]!) >>> 0;
    if (age >= BALLOON_RELEASE_TICKS) continue;
    const color =
      (((data[o + 5] ?? 0) % BALLOON_COLOR_COUNT) + BALLOON_COLOR_COUNT) % BALLOON_COLOR_COUNT;
    const phase = (id * 1.73) % (Math.PI * 2);
    const drift = reducedMotion ? 0 : age * 0.42;
    const sway = reducedMotion
      ? 0
      : Math.sin(age / 16 + phase) * Math.min(age * 0.85, 28) +
        Math.sin(age / 37 + phase * 0.5) * Math.min(age * 0.35, 14);
    const lift = reducedMotion ? Z_STEP * 2 : age * 1.85;
    draw(
      data[o]! + drift + sway,
      data[o + 1]! + drift * 0.35 - sway * 0.85,
      data[o + 2]! + PATH_SURFACE_Z + lift,
      id,
      color,
      age,
    );
  }
}

export interface ReleasedBalloonHit {
  id: number;
  color: number;
  x: number;
  y: number;
  z: number;
  screenX: number;
  screenY: number;
}

const balloonPickScratch = new Float64Array(2);

/**
 * Hit-tests floating released balloons in viewport-local CSS coordinates.
 * Uses a generous, zoom-scaled click radius around each balloon's projected bulb center.
 */
export function pickReleasedBalloon(
  snapshot: Snapshot | null,
  map: MapData | null,
  camera: Camera,
  viewport: { width: number; height: number },
  localX: number,
  localY: number,
  reducedMotion: boolean,
  isPopped?: (id: number) => boolean,
): ReleasedBalloonHit | null {
  if (!snapshot || !map || !snapshot.releasedBalloons?.count) return null;
  const hitRadius = Math.max(18, Math.min(30, 20 * Math.max(0.9, Math.sqrt(camera.zoom))));
  const hitRadiusSq = hitRadius * hitRadius;
  const bulbOffsetScreenY = BALLOON_BULB_OFFSET_Y * camera.zoom;
  const halfW = viewport.width / 2;
  const halfH = viewport.height / 2;
  let best: ReleasedBalloonHit | null = null;
  let bestDistSq = hitRadiusSq;

  forEachReleasedBalloon(
    snapshot.releasedBalloons,
    snapshot.tick,
    reducedMotion,
    (x, y, z, id, color) => {
      if (isPopped?.(id)) return;
      project(x, y, z, map.width, map.height, camera.rotation, balloonPickScratch);
      const sx = halfW + (balloonPickScratch[0]! - camera.x) * camera.zoom;
      const sy = halfH + (balloonPickScratch[1]! - camera.y) * camera.zoom - bulbOffsetScreenY;
      const dx = localX - sx;
      const dy = localY - sy;
      const distSq = dx * dx + dy * dy;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        best = { id, color, x, y, z, screenX: sx, screenY: sy };
      }
    },
  );
  return best;
}
