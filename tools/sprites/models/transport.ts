import { DISTRICT_STYLES } from './district-attractions';
import { TRANSPORT_PIECES } from '../../../src/sim/track/catalog';
import { CHAIRLIFT_STYLE } from './chairlift';
import { GO_KARTS_STYLE } from './go-karts';
import { MINIATURE_RAILWAY_STYLE } from './miniature-railway';
import { MONORAIL_STYLE } from './monorail';
import type { TransportStyle } from './transport-track';

/** Track and vehicle styles of the transport rides, one per ride family. */
export const TRANSPORT_STYLES: readonly TransportStyle[] = [
  MINIATURE_RAILWAY_STYLE,
  MONORAIL_STYLE,
  CHAIRLIFT_STYLE,
  GO_KARTS_STYLE,
  ...DISTRICT_STYLES,
];

export { TRANSPORT_PIECES };
