import { restoreConservation } from '../sim/zoo/conservation';
import { restoreKeepers } from '../sim/zoo/keeper-persistence';
import { restoreKeeperTalks } from '../sim/zoo/keeper-talks';
import { restoreMarineShows } from '../sim/zoo/marine-shows';
import type { World } from '../sim/core/world';
import type { SaveHeader } from './header';
import { appendedColumnsAbsent } from './migrations';

export function restoreZooSection(
  world: World,
  section: NonNullable<SaveHeader['zoo']>,
  bytes: Uint8Array,
  offset: number,
  version: number,
): void {
  const { animals } = world;
  const header = section.animals;
  const views = animals.arrays();
  const savedViews = views.slice(0, views.length - appendedColumnsAbsent(version, 'animals'));
  const length = savedViews.reduce((sum, view) => sum + view.byteLength, 0);
  if (
    !header ||
    header.capacity !== animals.capacity ||
    !Number.isInteger(header.count) ||
    header.count < 0 ||
    header.count > animals.capacity ||
    header.freeTop !== animals.capacity - header.count ||
    header.byteLength !== length ||
    offset + length > bytes.byteLength
  ) {
    throw new Error('Save has an invalid animals section');
  }
  for (const view of savedViews) {
    new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(
      bytes.subarray(offset, offset + view.byteLength),
    );
    offset += view.byteLength;
  }
  animals.restore(header.count, header.freeTop);
  if (
    !Number.isInteger(section.nextExhibitId) ||
    section.nextExhibitId < 1 ||
    section.nextExhibitId > 0x1_0000
  ) {
    throw new Error('Save has an invalid next exhibit id');
  }
  world.exhibitMetadata.nextId = section.nextExhibitId;
  const tileCount = world.map.width * world.map.height;
  for (const [id, metadata] of section.exhibitMetadata) {
    if (
      !Number.isInteger(id) ||
      id < 1 ||
      id > 0xffff ||
      !metadata ||
      (metadata.name !== undefined && typeof metadata.name !== 'string') ||
      (metadata.quarantined !== undefined && typeof metadata.quarantined !== 'boolean') ||
      (metadata.donationTotal !== undefined &&
        (!Number.isSafeInteger(metadata.donationTotal) || metadata.donationTotal < 0)) ||
      (metadata.anchorTile !== undefined &&
        (!Number.isInteger(metadata.anchorTile) ||
          metadata.anchorTile < 0 ||
          metadata.anchorTile >= tileCount)) ||
      (metadata.waterClarity !== undefined &&
        (!Number.isInteger(metadata.waterClarity) ||
          metadata.waterClarity < 0 ||
          metadata.waterClarity > 100)) ||
      (metadata.filterMaintenance !== undefined &&
        (!Number.isInteger(metadata.filterMaintenance) ||
          metadata.filterMaintenance < 0 ||
          metadata.filterMaintenance > 100))
    ) {
      throw new Error('Save has invalid exhibit metadata');
    }
    world.exhibitMetadata.set(id, metadata);
  }
  if (section.keepers !== undefined) restoreKeepers(world, section.keepers);
  if (section.talks !== undefined) restoreKeeperTalks(world, section.talks);
  if (section.marineShows !== undefined) restoreMarineShows(world, section.marineShows);
  if (section.conservation !== undefined) restoreConservation(world, section.conservation);
}
