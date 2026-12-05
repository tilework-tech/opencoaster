import { TRACK_Z_STEP } from '../core/constants';

/** Finds the bottom of each substantial channel or explicitly marked splash descent. */
export function waterSplashSegments(
  points: Int32Array,
  loop: boolean,
  channel: boolean,
  marked: ReadonlySet<number> = new Set<number>(),
): number[] {
  if (!channel && !marked.size) return [];
  const count = points.length / 3 - 1;
  const fallAt = (segment: number) => points[segment * 3 + 2]! - points[segment * 3 + 5]!;
  // Start a loop outside a descent so a trough can cross its seam.
  let start = 0;
  if (loop) {
    while (start < count && fallAt(start) > 0) start++;
  }
  const splashes: number[] = [];
  let fall = 0;
  let wet = channel;
  for (let i = 0; i < count; i++) {
    const segment = (i + start) % count;
    const delta = fallAt(segment);
    if (delta > 0) {
      fall += delta;
      wet ||= marked.has(segment);
    } else {
      if (wet && fall >= TRACK_Z_STEP) splashes.push(segment);
      fall = 0;
      wet = channel;
    }
  }
  if (loop && wet && fall >= TRACK_Z_STEP) splashes.push(start % count);
  return splashes;
}
