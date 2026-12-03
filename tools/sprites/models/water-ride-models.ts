import { WATER_RIDES } from '../../../src/render/ride-modules/water';
import { LOG_FLUME_MODEL } from './log-flume';
import { RIVER_RAPIDS_MODEL } from './river-rapids';
import { waterCarMesh, waterTrackMesh } from './water-track';
import type { RideModel } from './ride-model';
import type { Mesh } from '../mesh';

interface WaterRideModel {
  legacyModel?: RideModel;
  car(heading: number, pitch: number, passengers: number): Mesh;
  track: typeof waterTrackMesh;
}

const builders: Record<(typeof WATER_RIDES)[number]['family'], WaterRideModel> = {
  'log-flume': {
    legacyModel: LOG_FLUME_MODEL,
    car: (heading, pitch, passengers) => waterCarMesh('log-flume', heading, pitch, passengers),
    track: waterTrackMesh,
  },
  'river-rapids': {
    legacyModel: RIVER_RAPIDS_MODEL,
    car: (heading, pitch, passengers) => waterCarMesh('river-rapids', heading, pitch, passengers),
    track: waterTrackMesh,
  },
};

export const WATER_MODELS = WATER_RIDES.map(({ ride, family }) => ({
  ride,
  family,
  ...builders[family],
}));
