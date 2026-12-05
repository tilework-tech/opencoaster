import { beam, box, cylinder, material } from '../../mesh';
import type { Mesh } from '../../mesh';
import { ramp } from '../../palette';
import { toLevels } from './frames';
import { SUPPORT_LOOKS } from './families';
import type { CoasterFamily } from '../../../../src/render/coaster-art';

const concrete = material(ramp('stone'), { finish: 'masonry' });
const grout = material(ramp('white'), { finish: 'masonry' });
const steel = material(ramp('steel'), { finish: 'metal' });
/** Tile-unit height of one simulation height level. */
const LEVEL = 0.25;

/**
 * One piece of support column `levels` tall (heights in simulation levels, footprint in tiles),
 * standing on z = 0. The track runs along +x, so braced bents span y.
 */
export function supportSegmentMesh(family: CoasterFamily, levels: number): Mesh {
  const support = SUPPORT_LOOKS[family];
  const height = levels * LEVEL;
  const out: Mesh = [];
  if (support.kind === 'bent') {
    const { half, size, mat, brace } = support;
    const joint = Math.min(0.018, height / 3);
    for (const y of [-half, half]) {
      out.push(
        ...box([-size / 2, y - size / 2, 0], [size / 2, y + size / 2, height], mat),
        ...box([-size * 0.62, y - size * 0.59, 0], [size * 0.62, y + size * 0.59, joint], brace),
      );
    }
    out.push(
      ...beam([0.014, -half, joint], [0.014, half, height - joint], 0.03, brace),
      ...beam([-0.014, half, joint], [-0.014, -half, height - joint], 0.026, brace),
      ...box(
        [-size * 0.64, -half - size * 0.62, height - joint],
        [size * 0.64, half + size * 0.62, height],
        mat,
      ),
    );
  } else {
    const barrel = support.size / 2;
    const rim = support.size * 0.68;
    const flange = Math.min(0.019, height / 5);
    const shoulder = Math.min(0.066, height / 2);
    out.push(
      ...cylinder(0, 0, 0, flange, rim, rim, 8, support.brace),
      ...cylinder(0, 0, flange, shoulder, barrel * 1.2, barrel, 8, support.mat),
      ...cylinder(0, 0, shoulder, height - flange, barrel, barrel * 0.91, 8, support.mat),
      ...cylinder(0, 0, height - flange, height, rim * 0.95, rim * 0.95, 8, support.brace),
    );
  }
  return toLevels(out);
}

/** Footing the column stands on, centred at ground level. */
export function supportBaseMesh(family: CoasterFamily): Mesh {
  const { half, size, kind } = SUPPORT_LOOKS[family];
  const centres = kind === 'bent' ? [-half, half] : [0];
  const radius = Math.max(0.058, size * 0.91);
  const out: Mesh = [];
  for (const y of centres) {
    out.push(
      ...box([-radius, y - radius, -0.008], [radius, y + radius, 0.029], concrete),
      ...box(
        [-radius * 0.8, y - radius * 0.8, 0.029],
        [radius * 0.8, y + radius * 0.8, 0.048],
        grout,
      ),
    );
    for (const x of [-radius * 0.58, radius * 0.58]) {
      for (const side of [-1, 1]) {
        out.push(...cylinder(x, y + side * radius * 0.58, 0.048, 0.065, 0.012, 0.012, 6, steel));
      }
    }
  }
  return toLevels(out);
}
