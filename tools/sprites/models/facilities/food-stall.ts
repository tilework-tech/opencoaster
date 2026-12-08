import { realtimeLod } from '../hifi/kit';
import type { FacilityModel } from './common';
import { foodStallModel } from '../hifi/food-stall';

/**
 * Fairground food kiosk: painted board-and-batten booth with a serving hatch, plank counter,
 * striped canvas awning, standing-seam roof with a lit FOOD sign, and a steaming vent stack.
 */
export const foodStall: FacilityModel = {
  key: 'facilities/food-stall',
  frames: 4,
  build: (frame) => realtimeLod(foodStallModel(frame), 2600),
};
