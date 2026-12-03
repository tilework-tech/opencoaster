import type { ExhibitIndex } from '../sim/zoo/exhibits';

export interface HabitatHeatmap {
  readonly width: number;
  readonly height: number;
  /** One integer per tile: −1 hides the overlay, 0–1000 is a suitability score. */
  readonly scores: Int16Array;
}

export const HABITAT_HEATMAP_LOW = [0.87, 0.22, 0.18] as const;
export const HABITAT_HEATMAP_HIGH = [0.19, 0.71, 0.32] as const;
export const HABITAT_HEATMAP_ALPHA = 0.45;

/** Builds the view for a selected species from per-exhibit scores. Exhibit zero is always hidden. */
export function buildHabitatHeatmap(
  width: number,
  height: number,
  exhibits: Pick<ExhibitIndex, 'exhibitOf'>,
  suitability: ReadonlyMap<number, number>,
): HabitatHeatmap {
  const scores = new Int16Array(width * height).fill(-1);
  for (let tile = 0; tile < scores.length; tile++) {
    const id = exhibits.exhibitOf(tile);
    if (id === 0) continue;
    const score = suitability.get(id);
    if (score !== undefined) scores[tile] = score;
  }
  return { width, height, scores };
}

export function habitatHeatmapColor(score: number): readonly [number, number, number] {
  const mix = (channel: 0 | 1 | 2) =>
    (HABITAT_HEATMAP_LOW[channel] * (1000 - score) + HABITAT_HEATMAP_HIGH[channel] * score) / 1000;
  return [mix(0), mix(1), mix(2)];
}
