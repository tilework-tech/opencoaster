import { PieceId, TRANSPORT_PIECES } from '../../track/catalog';
import { COASTER_MODES, addedRide } from './shared';
import type { RideCategory, RideTypeDef, TrackRules } from './shared';
import type { RideType } from './ids';

export const LEVEL_GUIDEWAY = [
  PieceId.Station,
  PieceId.Flat,
  PieceId.SmallLeft,
  PieceId.SmallRight,
];

export const GRADED_GUIDEWAY = TRANSPORT_PIECES.map(({ id }) => id);

export function districtTrackRide(
  id: RideType,
  name: string,
  category: RideCategory,
  cost: number,
  capacity: number,
  ratings: readonly [number, number, number],
  trackRules: Partial<TrackRules>,
  guestGenerationBonus: number,
  options: {
    modes?: RideTypeDef['modes'];
    clearance?: number;
    breakdowns?: RideTypeDef['breakdowns'];
  } = {},
): RideTypeDef {
  return addedRide(
    id,
    name,
    category,
    cost,
    capacity,
    ratings,
    options.modes ?? COASTER_MODES,
    Math.floor(cost / 16),
    category === 'water' ? 4 : category === 'transport' ? 0 : 1,
    26 + id - 250,
    13,
    {
      usesTrack: true,
      trackClearanceWorld: options.clearance,
      breakdowns: options.breakdowns,
      trackRules: { crashable: false, ...trackRules },
      ratingRequirements: {},
      guestGenerationBonus,
    },
  );
}
