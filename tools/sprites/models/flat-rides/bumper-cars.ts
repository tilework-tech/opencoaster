import type { Vec3 } from '../../mesh';
import { TAU } from './parts';

/**
 * Positions of `count` cars on an arena `half` tiles from the centre to its fence. Idle cars wait in
 * a row along the -y side; operating cars weave on paths that never repeat within eight frames.
 */
export function bumperCarPositions(
  frame: number,
  count: number,
  half: number,
): Array<{ at: Vec3; heading: number }> {
  return Array.from({ length: count }, (_, k) => {
    if (frame < 0) {
      const x = -half + 0.35 + (k % 6) * ((2 * half - 0.7) / 5);
      const y = -half + 0.3 + Math.floor(k / 6) * 0.42;
      return { at: [x, y, 0] as Vec3, heading: Math.PI / 2 };
    }
    const t = ((frame + k * 0.37) / 8) * TAU;
    const ax = (half - 0.35) * (0.55 + (0.45 * ((k * 7) % 5)) / 4);
    const ay = (half - 0.35) * (0.5 + (0.5 * ((k * 3) % 4)) / 3);
    const p = 1 + (k % 3);
    const q = 1 + ((k + 1) % 2);
    const x = ax * Math.sin(p * t + k);
    const y = ay * Math.sin(q * t + k * 1.7);
    const dx = ax * p * Math.cos(p * t + k);
    const dy = ay * q * Math.cos(q * t + k * 1.7);
    return { at: [x, y, 0] as Vec3, heading: Math.atan2(dy, dx) };
  });
}
