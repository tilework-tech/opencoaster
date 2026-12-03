import { buildHabitatHeatmap } from '../../render/habitat-heatmap';
import type { MapData, Renderer } from '../../render/renderer';
import type { Snapshot } from '../../worker/snapshot';
import { zooView } from '../../ui/zoo-data';

/** Feed projected exhibit scores to the same renderer overlay on both backends. */
export function updateZooHeatmap(renderer: Renderer) {
  let previousTiles: Uint16Array | undefined;
  let previousRevision: number | undefined;
  let previousScores = '';
  let previousWidth = 0;
  let previousHeight = 0;

  return (snapshot: Snapshot | null, map: MapData | null): void => {
    const data = zooView(snapshot);
    if (!data || !map || data.exhibitOf.length !== map.width * map.height) {
      if (previousTiles) renderer.setHabitatHeatmap(null);
      previousTiles = undefined;
      previousRevision = undefined;
      return;
    }
    const byExhibit = new Map<number, number>();
    for (const { id, suitability } of data.exhibits)
      if (suitability !== undefined) byExhibit.set(id, suitability);
    const scoreKey = [...byExhibit].map(([id, score]) => `${id}:${score}`).join(',');
    if (
      (previousTiles === data.exhibitOf ||
        (data.geometryRevision !== undefined && data.geometryRevision === previousRevision)) &&
      previousScores === scoreKey &&
      previousWidth === map.width &&
      previousHeight === map.height
    )
      return;
    previousTiles = data.exhibitOf;
    previousRevision = data.geometryRevision;
    previousScores = scoreKey;
    previousWidth = map.width;
    previousHeight = map.height;
    renderer.setHabitatHeatmap(
      buildHabitatHeatmap(
        map.width,
        map.height,
        { exhibitOf: (tile) => data.exhibitOf[tile]! },
        byExhibit,
      ),
    );
  };
}
