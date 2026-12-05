import { rotateDirection } from './projection';
import type { Rotation } from './projection';
import { BALLOON_RELEASE_STRIDE, BALLOON_RELEASE_TICKS } from '../sim/guests/balloon-releases';
import { Z_STEP } from '../sim/core/constants';
import type { SnapshotLayer } from '../worker/snapshot';
import {
  CarriedItem,
  carriedConsumable,
  guestRowDrawnItems,
  guestRowHeading,
  guestRowIdle,
  guestRowSeated,
  staffRowCostume,
} from '../worker/snapshot';
import { EntertainerCostume, isEntertainerCostume, StaffKind } from '../sim/staff/staff-store';
import { Container, SHOP_ITEMS } from '../sim/rides/shop-items';
import { PATH_SURFACE_Z } from './ground-anchor';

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
export const HELD_PROP_STYLES = ['food', 'fries', 'ice-cream', 'popcorn', 'bowl', 'drink'] as const;
export type HeldPropStyle = (typeof HELD_PROP_STYLES)[number];

function heldPropStyle(inventory: number): HeldPropStyle | undefined {
  const product = SHOP_ITEMS[carriedConsumable(inventory)];
  if (product?.kind === 'drink') return 'drink';
  if (product?.kind !== 'food') return undefined;
  switch (product.container) {
    case Container.FriesBox:
      return 'fries';
    case Container.IceCreamCone:
      return 'ice-cream';
    case Container.PopcornBox:
      return 'popcorn';
    case Container.Bowl:
      return 'bowl';
    default:
      return 'food';
  }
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
  draw: (x: number, y: number, z: number) => void,
): void {
  const { count, data } = layer;
  for (let i = 0, o = 0; i < count; i++, o += BALLOON_RELEASE_STRIDE) {
    const age = (tick - data[o + 3]!) >>> 0;
    if (age >= BALLOON_RELEASE_TICKS) continue;
    const drift = reducedMotion ? 0 : age * 0.8;
    const sway = reducedMotion ? 0 : Math.sin(age / 13) * Math.min(age, 18);
    const lift = reducedMotion ? Z_STEP * 2 : age * 2.7;
    draw(
      data[o]! + drift + sway,
      data[o + 1]! + drift / 3 - sway,
      data[o + 2]! + PATH_SURFACE_Z + lift,
    );
  }
}
