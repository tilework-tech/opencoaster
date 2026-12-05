import { COASTER_FAMILIES } from '../../../../src/render/coaster-art';
import { carMesh } from './cars';
import { supportBaseMesh, supportSegmentMesh } from './supports';

/** Model builders used to generate each coaster family's support and car sprites. */
export const COASTER_MODELS = COASTER_FAMILIES.map((family) => ({
  family,
  car: (heading: number, pitch: number, bank: number, trailing?: boolean) =>
    carMesh(family, heading, pitch, bank, trailing),
  supportSegment: (levels: number) => supportSegmentMesh(family, levels),
  supportBase: () => supportBaseMesh(family),
}));
