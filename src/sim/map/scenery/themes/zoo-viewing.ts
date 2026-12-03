import { SceneryCategory, SceneryItem } from '../definitions';
import type { SceneryDefinition } from '../definitions';

export const ZOO_VIEWING_SCENERY: readonly SceneryDefinition[] = [
  {
    id: SceneryItem.ExhibitInfoSign,
    name: 'Exhibit information sign',
    sprite: 'exhibit-info-sign',
    category: SceneryCategory.Features,
    priceCents: 1800,
    removalPriceCents: 250,
    height: 2,
    width: 28,
    native: true,
    directional: true,
    blurb: 'Teaches guests about the animals they watch from a neighboring path.',
  },
  {
    id: SceneryItem.DonationBox,
    name: 'Exhibit donation box',
    sprite: 'exhibit-donation-box',
    category: SceneryCategory.Features,
    priceCents: 2400,
    removalPriceCents: 300,
    height: 2,
    width: 20,
    native: true,
    directional: true,
    blurb: 'Collects donations beside an exhibit and its viewing path.',
  },
];
