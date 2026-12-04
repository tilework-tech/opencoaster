import { rotateDirection } from './projection';
import type { Rotation } from './projection';
import { BALLOON_RELEASE_STRIDE, BALLOON_RELEASE_TICKS } from '../sim/guests/balloon-releases';
import { Z_STEP } from '../sim/core/constants';
import type { SnapshotLayer } from '../worker/snapshot';
import { staffRowCostume } from '../worker/snapshot';
import { EntertainerCostume, isEntertainerCostume, StaffKind } from '../sim/staff/staff-store';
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

/** Overlay sprites for a walking guest's balloon, hat and umbrella, in `guestRowDrawnItems` bit order. */
export const CARRIED_SPRITES = [
  'people/carried#0',
  'people/carried#1',
  'people/carried#2',
] as const;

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
