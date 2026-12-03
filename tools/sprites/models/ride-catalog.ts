import { RIDE_MODELS as BASE_RIDE_MODELS } from './rides';
import type { RideModel } from './rides';
import { detailedRideModels } from './flat-ride-models';

const detailedRideKeys = new Set(detailedRideModels.map((model) => model.key));

export const RIDE_MODELS: readonly RideModel[] = [
  ...BASE_RIDE_MODELS.filter((model) => !detailedRideKeys.has(model.key)),
  ...detailedRideModels,
];
