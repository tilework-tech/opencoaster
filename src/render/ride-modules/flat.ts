import { RideType } from '../../sim/rides/ride-types/ids';
import { renderObservationTower } from './observation-tower';
import type { RideCellRenderer } from './types';

export const FLAT_ART: readonly (readonly [RideType, RideCellRenderer])[] = [
  [RideType.ObservationTower, renderObservationTower],
];
