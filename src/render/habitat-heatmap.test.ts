import { expect, it } from 'vitest';
import { buildHabitatHeatmap, habitatHeatmapColor } from './habitat-heatmap';

it('keeps score zero distinct from unscored tiles and uses stable endpoint colors', () => {
  const map = buildHabitatHeatmap(
    3,
    2,
    {
      exhibitOf: (tile) => [0, 1, 1, 2, 3, 0][tile]!,
    },
    new Map([
      [1, 0],
      [2, 1000],
    ]),
  );
  expect([...map.scores]).toEqual([-1, 0, 0, 1000, -1, -1]);
  expect(habitatHeatmapColor(0)).toEqual([0.87, 0.22, 0.18]);
  const midpoint = habitatHeatmapColor(500);
  expect(midpoint[0]).toBeCloseTo(0.53);
  expect(midpoint[1]).toBeCloseTo(0.465);
  expect(midpoint[2]).toBeCloseTo(0.25);
  expect(habitatHeatmapColor(1000)).toEqual([0.19, 0.71, 0.32]);
});
