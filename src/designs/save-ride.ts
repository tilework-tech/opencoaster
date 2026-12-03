import { downloadBytes } from '../ui/dom';
import type { Snapshot } from '../worker/snapshot';
import { exportDesign } from './export';
import { DESIGN_EXTENSION, serializeDesign } from './format';
import type { TrackDesign } from './format';
import { saveDesign } from './library';

/** Saves a built coaster to the player's designs and downloads it as an `.ocdesign` file. */
export function saveRideDesign(snapshot: Snapshot, rideId: number, name: string): TrackDesign {
  const design = exportDesign(snapshot, rideId, name);
  saveDesign(design);
  const fileName = `${name.replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'design'}${DESIGN_EXTENSION}`;
  downloadBytes(new TextEncoder().encode(serializeDesign(design)), fileName);
  return design;
}
