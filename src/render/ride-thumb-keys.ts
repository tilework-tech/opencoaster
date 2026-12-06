import type { RideType } from '../sim/rides/ride-types';

/** Eager sprite atlas category holding pre-baked 2x menu thumbnails for rides and designs. */
export const RIDE_THUMB_CATEGORY = 'ride-thumbs';

/** Atlas sprite key for a pre-baked RideType menu thumbnail (canonical rotation 0, idle frame). */
export function rideThumbSpriteKey(type: RideType): string {
  return `${RIDE_THUMB_CATEGORY}/ride/${type}`;
}

/** Atlas sprite key for a pre-baked built-in track design menu thumbnail (rotation 0). */
export function designThumbSpriteKey(cacheKey: string): string {
  return `${RIDE_THUMB_CATEGORY}/design/${cacheKey}`;
}
