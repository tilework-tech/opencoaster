import { SceneryCategory } from '../definitions';
import type { SceneryDefinition, SceneryItem } from '../definitions';

type Piece = readonly [name: string, height: number, description: string];

interface ThemePack {
  readonly id: string;
  readonly label: string;
  readonly firstItem: number;
  readonly footprint: readonly [number, number];
  readonly small: Piece;
  readonly large: Piece;
  readonly wall: Piece;
  readonly roof: Piece;
  readonly smallSymmetric?: true;
  readonly roofSymmetric?: true;
}

const packs: readonly ThemePack[] = [
  {
    id: 'fern-observatory',
    label: 'Fern Observatory',
    firstItem: 1000,
    footprint: [2, 1],
    small: ['Fiddlehead urn', 2, 'Young fronds uncurl from a dark glazed urn.'],
    large: ['Fernarium bridge', 3, 'A slat bridge crosses two beds of broad-leaf ferns.'],
    wall: ['Fernery trellis', 2, 'Climbing plants thread through a cedar lattice.'],
    roof: ['Fernery hip roof', 1, 'A low cedar cap with a raised, leaf-green ridge.'],
  },
  {
    id: 'sundial-court',
    label: 'Sundial Court',
    firstItem: 1100,
    footprint: [2, 2],
    small: ['Hourglass plinth', 2, 'A brass hourglass stands on a rose-coloured column.'],
    large: ['Solar dial court', 3, 'Twelve gold markers surround a stone gnomon.'],
    wall: ['Dial court balustrade', 2, 'Sculpted posts hold a warm stone handrail.'],
    roof: ['Rose copper canopy', 1, 'Folded copper panels gather at a bright ridge.'],
  },
  {
    id: 'amber-quarry',
    label: 'Amber Quarry',
    firstItem: 1200,
    footprint: [2, 1],
    small: ['Amber outcrop', 2, 'Honey-coloured crystals jut from a slab of shale.'],
    large: ['Quarry shear face', 4, 'Three layers of broken stone frame a seam of amber.'],
    wall: ['Dry-stacked quarry wall', 2, 'Offset blocks leave the layers of the rock visible.'],
    roof: ['Amber slate roof', 1, 'Ochre slate courses overlap down a broad slope.'],
  },
  {
    id: 'glasshouse-row',
    label: 'Glasshouse Row',
    firstItem: 1300,
    footprint: [2, 2],
    small: ['Propagation bell', 2, 'A blue glass cloche protects a cluster of seedlings.'],
    large: ['Palm glasshouse', 4, 'Low planting beds frame a hall of glazed roof panels.'],
    wall: ['Glazed mullion wall', 3, 'Glazed panels sit in a narrow dark metal frame.'],
    roof: ['Greenhouse barrel roof', 2, 'Glazed strips curve into a narrow barrel vault.'],
  },
  {
    id: 'saltwind-harbor',
    label: 'Saltwind Harbor',
    firstItem: 1400,
    footprint: [2, 1],
    small: ['Saltwind signal buoy', 2, 'A red cap and white band mark a heavy mooring buoy.'],
    smallSymmetric: true,
    large: ['Harbor signal gantry', 4, 'Harbor pennants hang beneath a pair of timber towers.'],
    wall: ['Pier piling wall', 2, 'A double rail ties together salt-worn piers.'],
    roof: ['Harbor shingle roof', 1, 'Blue-grey shingles fold over an exposed ridge beam.'],
  },
  {
    id: 'cinderworks',
    label: 'Cinderworks',
    firstItem: 1500,
    footprint: [2, 2],
    small: ['Slag kettle', 2, 'Warm orange slag glows in the mouth of a cast-iron kettle.'],
    large: ['Cinderworks furnace', 4, 'An iron duct crosses a kiln and two clinker hoppers.'],
    wall: ['Riveted iron wall', 3, 'Red braces and bright rivets break up dark sheet iron.'],
    roof: ['Clinker sawtooth roof', 2, 'Tall vents alternate with dark folded roof panels.'],
  },
  {
    id: 'starling-aerodrome',
    label: 'Starling Aerodrome',
    firstItem: 1600,
    footprint: [2, 1],
    small: ['Starling windsock', 3, 'A striped sock streams from a tall airfield mast.'],
    large: ['Glider rig', 3, 'A cream-winged sailplane rests on an airfield cradle.'],
    wall: ['Aerodrome guardrail', 2, 'White posts support broad blue safety rails.'],
    roof: ['Aerodrome hangar roof', 2, 'Blue metal panels form a stepped hangar roof.'],
  },
  {
    id: 'moss-lanterns',
    label: 'Moss Lanterns',
    firstItem: 1700,
    footprint: [2, 2],
    small: ['Foxglow lantern', 2, 'A violet housing shades a glowing honey glass pane.'],
    smallSymmetric: true,
    large: ['Mosslight pavilion', 4, 'Small lanterns illuminate a pavilion of mossy timber.'],
    wall: ['Lantern garden screen', 2, 'Green lattice squares frame violet glass medallions.'],
    roof: ['Mosslight pagoda roof', 2, 'Dark tiles rise to a moss-covered lantern finial.'],
    roofSymmetric: true,
  },
  {
    id: 'copper-garden',
    label: 'Copper Garden',
    firstItem: 1800,
    footprint: [2, 2],
    small: ['Copper pinwheel', 2, 'Four copper petals turn around a bright brass stud.'],
    large: ['Weatherwheel platform', 4, 'A broad weather wheel stands over a patinated ring.'],
    wall: ['Patina panel wall', 2, 'Thin green copper sheets sit between orange ribs.'],
    roof: ['Patina dome roof', 2, 'A rounded crown catches the light across copper seams.'],
    roofSymmetric: true,
  },
  {
    id: 'winter-weir',
    label: 'Winter Weir',
    firstItem: 1900,
    footprint: [2, 1],
    small: ['Ice gauge', 2, 'Blue graduations mark the depth on a snow-capped gauge.'],
    large: ['Winter spillgate', 3, 'An icy sill winds between two timber gate towers.'],
    wall: ['Snowmelt dam wall', 3, 'A crisp white cap rests on blue courses of stone.'],
    roof: ['Snowmelt ridge roof', 2, 'A high snow-covered ridge sits above dark rafters.'],
  },
  {
    id: 'juniper-ridge',
    label: 'Juniper Ridge',
    firstItem: 2000,
    footprint: [2, 2],
    small: ['Juniper rook', 2, 'A bark pedestal carries a carved green hill bird.'],
    large: ['Juniper ridge lookout', 4, 'A timber tower rises from a low crop of juniper.'],
    wall: ['Juniper split-log fence', 2, 'Tapered posts hold two courses of split cedar.'],
    roof: ['Ridge lookout roof', 2, 'Deep timber eaves curl above a square peak.'],
    roofSymmetric: true,
  },
  {
    id: 'dune-archive',
    label: 'Dune Archive',
    firstItem: 2100,
    footprint: [2, 1],
    small: ['Dune seal', 2, 'A blue inset marks a tapered block of sandstone.'],
    large: ['Dune archive gate', 4, 'Two battered sandstone towers flank a blue lintel.'],
    wall: ['Archive relief wall', 3, 'Carved geometric panels alternate with sandy piers.'],
    roof: ['Archive stepped roof', 2, 'Low terraces stack under a narrow blue crest.'],
  },
  {
    id: 'orchard-fair',
    label: 'Orchard Fair',
    firstItem: 2200,
    footprint: [2, 1],
    small: ['Orchard fruit crate', 1, 'A slatted crate displays piles of ruby and gold fruit.'],
    large: ['Cider fair marquee', 3, 'A scalloped cloth canopy shades harvest tables.'],
    wall: ['Fairground pennant wall', 2, 'Cream battens support a chain of bright cloth pennants.'],
    roof: [
      'Orchard candy-stripe roof',
      2,
      'Alternating rose and cream bands fold over a tent ridge.',
    ],
  },
  {
    id: 'tideglass-reef',
    label: 'Tideglass Reef',
    firstItem: 2300,
    footprint: [2, 2],
    small: ['Tideglass anemone', 2, 'Short pink branches rise from a bed of pale shells.'],
    large: ['Tideglass reef mound', 4, 'Tall coral spires shelter a shallow blue basin.'],
    wall: ['Reef tidepool wall', 2, 'Pale coral columns rise out of a dark tide line.'],
    roof: ['Tideglass scallop roof', 2, 'Radial ribs fan out across a blue shell.'],
  },
  {
    id: 'moonseed-station',
    label: 'Moonseed Station',
    firstItem: 2400,
    footprint: [2, 2],
    small: ['Moonseed beacon', 3, 'A lavender lens glows at the tip of three silver fins.'],
    large: ['Moonseed outpost', 4, 'A hexagonal habitat sits below a tilted signal dish.'],
    wall: ['Moonseed bulkhead', 3, 'Broad silver plates meet at violet breathing slots.'],
    roof: ['Moonseed hex roof', 2, 'Faceted panels meet around a bright central port.'],
  },
];

export const WORLD_THEMES = packs.map(({ id, label, firstItem }) => ({
  id,
  label,
  researchItem: firstItem as SceneryItem,
}));

type ThemedPlacement = Pick<
  SceneryDefinition,
  'animated' | 'directional' | 'edgeWall' | 'footprint' | 'roof' | 'sign'
>;

function scenery(
  pack: ThemePack,
  slot: number,
  suffix: string,
  [name, height, blurb]: Piece,
  priceCents: number,
  width: number,
  placement: ThemedPlacement = {},
): SceneryDefinition {
  return {
    id: (pack.firstItem + slot) as SceneryItem,
    name,
    height,
    width,
    blurb,
    sprite: `${pack.id}-${suffix}`,
    category: SceneryCategory.Themed,
    theme: pack.id,
    priceCents,
    removalPriceCents: Math.round(priceCents / 5),
    native: true,
    directional: true,
    ...placement,
  };
}

export const WORLD_SCENERY: readonly SceneryDefinition[] = packs.flatMap((pack, index) => {
  const priceStep = index * 45;
  const pieces = [
    scenery(pack, 0, 'small', pack.small, 600 + priceStep, 62, {
      directional: pack.smallSymmetric ? undefined : true,
    }),
    scenery(pack, 1, 'large', pack.large, 4200 + priceStep, 128, { footprint: pack.footprint }),
    scenery(pack, 2, 'wall', pack.wall, 800 + priceStep, 42, { edgeWall: true }),
    scenery(pack, 3, 'roof', pack.roof, 1150 + priceStep, 64, {
      roof: true,
      directional: pack.roofSymmetric ? undefined : true,
    }),
  ];
  if (pack.id === 'fern-observatory') {
    pieces.push(
      scenery(
        pack,
        4,
        'fountain',
        ['Fernspring fountain', 2, 'Arcs of spring water leap across a mossy basin.'],
        2400,
        62,
        { animated: true },
      ),
    );
  }
  if (pack.id === 'sundial-court') {
    pieces.push(
      scenery(
        pack,
        4,
        'wayfinder',
        ['Sunstone wayfinder', 2, 'A brass-framed signboard for a short message.'],
        1150,
        48,
        { sign: true },
      ),
    );
  }
  if (pack.id === 'moonseed-station') {
    pieces.push(
      scenery(
        pack,
        4,
        'monitor',
        ['Moonseed queue monitor', 2, 'An animated screen on a slim stand beside a queue.'],
        1350,
        38,
        { animated: true },
      ),
    );
  }
  return pieces;
});
