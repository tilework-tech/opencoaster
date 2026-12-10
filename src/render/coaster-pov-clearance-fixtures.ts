import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  povClearanceParkFromSave,
  povClearanceScenarioPark,
  povClearanceStressPark,
  type PovClearancePark,
} from './coaster-pov-clearance-parks';

export {
  POV_CLEARANCE_SCENARIOS,
  POV_CLEARANCE_TRAILER_PARKS,
  type PovClearancePark,
} from './coaster-pov-clearance-parks';

/** Node loaders for the clearance audit parks (test only). */

export function loadTrailerPark(name: string): PovClearancePark {
  const url = new URL(`./fixtures/pov-clearance/trailer-${name}.ocsave.gz`, import.meta.url);
  return povClearanceParkFromSave(gunzipSync(readFileSync(url)));
}

export function loadScenarioPark(id: string): PovClearancePark {
  return povClearanceScenarioPark(id);
}

const bramblewood = (): Uint8Array =>
  new Uint8Array(
    readFileSync(new URL('../save/fixtures/bramblewood-hollow-v25.ocsave', import.meta.url)),
  );

/** bramblewood-hollow (dense forest, two coasters) from the save fixtures. */
export function loadBramblewoodPark(): PovClearancePark {
  return povClearanceParkFromSave(bramblewood());
}

export function loadStressPark(): PovClearancePark {
  return povClearanceStressPark(bramblewood());
}
