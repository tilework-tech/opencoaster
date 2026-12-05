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
    label: 'Jungle',
    firstItem: 1000,
    footprint: [2, 1],
    small: ['Fiddlehead urn', 2, 'Young fronds uncurl from a dark glazed urn.'],
    large: ['Fernarium bridge', 3, 'A slat bridge crosses two beds of broad-leaf ferns.'],
    wall: ['Fernery trellis', 2, 'Climbing plants thread through a cedar lattice.'],
    roof: ['Fernery hip roof', 1, 'A low cedar cap with a raised, leaf-green ridge.'],
  },
  {
    id: 'sundial-court',
    label: 'Classical',
    firstItem: 1100,
    footprint: [2, 2],
    small: ['Hourglass plinth', 2, 'A brass hourglass stands on a rose-coloured column.'],
    large: ['Solar dial court', 3, 'Twelve gold markers surround a stone gnomon.'],
    wall: ['Dial court balustrade', 2, 'Sculpted posts hold a warm stone handrail.'],
    roof: ['Rose copper canopy', 1, 'Folded copper panels gather at a bright ridge.'],
  },
  {
    id: 'amber-quarry',
    label: 'Prehistoric',
    firstItem: 1200,
    footprint: [2, 1],
    small: ['Amber outcrop', 2, 'Honey-coloured crystals jut from a slab of shale.'],
    large: ['Quarry shear face', 4, 'Three layers of broken stone frame a seam of amber.'],
    wall: ['Dry-stacked quarry wall', 2, 'Offset blocks leave the layers of the rock visible.'],
    roof: ['Amber slate roof', 1, 'Ochre slate courses overlap down a broad slope.'],
  },
  {
    id: 'glasshouse-row',
    label: 'Botanical',
    firstItem: 1300,
    footprint: [2, 2],
    small: ['Propagation bell', 2, 'A blue glass cloche protects a cluster of seedlings.'],
    large: ['Palm glasshouse', 4, 'Low planting beds frame a hall of glazed roof panels.'],
    wall: ['Glazed mullion wall', 3, 'Glazed panels sit in a narrow dark metal frame.'],
    roof: ['Greenhouse barrel roof', 2, 'Glazed strips curve into a narrow barrel vault.'],
  },
  {
    id: 'saltwind-harbor',
    label: 'Pirate',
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
    label: 'Wild West',
    firstItem: 1500,
    footprint: [2, 2],
    small: ['Slag kettle', 2, 'Warm orange slag glows in the mouth of a cast-iron kettle.'],
    large: ['Cinderworks furnace', 4, 'An iron duct crosses a kiln and two clinker hoppers.'],
    wall: ['Riveted iron wall', 3, 'Red braces and bright rivets break up dark sheet iron.'],
    roof: ['Clinker sawtooth roof', 2, 'Tall vents alternate with dark folded roof panels.'],
  },
  {
    id: 'starling-aerodrome',
    label: 'Aviation',
    firstItem: 1600,
    footprint: [2, 1],
    small: ['Starling windsock', 3, 'A striped sock streams from a tall airfield mast.'],
    large: ['Glider rig', 3, 'A cream-winged sailplane rests on an airfield cradle.'],
    wall: ['Aerodrome guardrail', 2, 'White posts support broad blue safety rails.'],
    roof: ['Aerodrome hangar roof', 2, 'Blue metal panels form a stepped hangar roof.'],
  },
  {
    id: 'moss-lanterns',
    label: 'Pagoda',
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
    label: 'Spooky',
    firstItem: 1800,
    footprint: [2, 2],
    small: ['Ghost lantern', 2, 'A green spirit glows behind the ribs of an iron lantern.'],
    large: [
      'Haunted clock court',
      4,
      'A crooked clock and two hooded sentinels guard a cracked court.',
    ],
    wall: ['Gothic tracery wall', 2, 'Pointed violet windows break up dark dressed stone.'],
    roof: ['Gothic spired roof', 2, 'Purple slate climbs to an iron needle and four finials.'],
    roofSymmetric: true,
  },
  {
    id: 'winter-weir',
    label: 'Winter',
    firstItem: 1900,
    footprint: [2, 1],
    small: ['Ice gauge', 2, 'Blue graduations mark the depth on a snow-capped gauge.'],
    large: ['Winter spillgate', 3, 'An icy sill winds between two timber gate towers.'],
    wall: ['Snowmelt dam wall', 3, 'A crisp white cap rests on blue courses of stone.'],
    roof: ['Snowmelt ridge roof', 2, 'A high snow-covered ridge sits above dark rafters.'],
  },
  {
    id: 'juniper-ridge',
    label: 'Medieval',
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
    label: 'Egyptian',
    firstItem: 2100,
    footprint: [2, 1],
    small: ['Dune seal', 2, 'A blue inset marks a tapered block of sandstone.'],
    large: ['Sun Temple Gateway', 4, 'Battered pylons carry a winged sun over an open passage.'],
    wall: [
      'Hieroglyphic Wall',
      3,
      'Incised birds and reed motifs sit below a blue-and-gold frieze.',
    ],
    roof: ['Sandstone Cornice Roof', 2, 'Stepped sandstone trim protects a lapis crest.'],
  },
  {
    id: 'orchard-fair',
    label: 'Wonderland',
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
    label: 'Ocean',
    firstItem: 2300,
    footprint: [2, 2],
    small: ['Tideglass anemone', 2, 'Short pink branches rise from a bed of pale shells.'],
    large: ['Tideglass reef mound', 4, 'Tall coral spires shelter a shallow blue basin.'],
    wall: ['Reef tidepool wall', 2, 'Pale coral columns rise out of a dark tide line.'],
    roof: ['Tideglass scallop roof', 2, 'Radial ribs fan out across a blue shell.'],
  },
  {
    id: 'moonseed-station',
    label: 'Space',
    firstItem: 2400,
    footprint: [2, 2],
    small: ['Neon Beacon Pillar', 3, 'Three silver fins protect a bright turquoise energy core.'],
    large: ['Geodesic Biodome', 4, 'A triangulated glass canopy shelters a pocket of greenery.'],
    wall: ['Alloy Bulkhead', 3, 'Segmented armor plates frame a cyan service conduit.'],
    roof: [
      'Moonseed hex roof',
      2,
      'Faceted panels and cooling vanes surround a bright central port.',
    ],
  },
];

export const WORLD_THEMES = packs.map(({ id, label, firstItem }) => ({
  id,
  label,
  researchItem: firstItem as SceneryItem,
}));

type ThemedPlacement = Pick<
  SceneryDefinition,
  'animated' | 'directional' | 'edgeWall' | 'footprint' | 'roof' | 'sign' | 'tree'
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

// Each slot is permanent. Leave the released pieces and their placement data at their original slots.
type ExtraPiece = readonly [
  slot: number,
  sprite: string,
  piece: Piece,
  priceCents: number,
  width: number,
  placement?: ThemedPlacement,
];

const flagshipPieces: Readonly<Record<string, readonly ExtraPiece[]>> = {
  'dune-archive': [
    [
      4,
      'pyramid',
      [
        'Pyramid of the Dawn',
        8,
        'Limestone courses climb to a gilded cap above a blue burial portal.',
      ],
      9800,
      186,
      { footprint: [3, 3] },
    ],
    [
      5,
      'sphinx',
      [
        'Sunward Sphinx',
        5,
        'A sandstone guardian rests on colossal paws beneath a striped headdress.',
      ],
      7600,
      150,
      { footprint: [3, 2] },
    ],
    [
      6,
      'anubis',
      ['Anubis Guardian', 7, 'A jackal-headed basalt guardian holds a gold staff.'],
      4800,
      62,
    ],
    [
      7,
      'obelisk',
      ['Carved Sun Obelisk', 6, 'A gold tip crowns a tall square shaft of inscribed sandstone.'],
      3100,
      56,
    ],
    [
      8,
      'columns',
      ['Lotus Columns', 4, 'Painted lotus capitals crown a pair of fluted columns.'],
      2000,
      58,
    ],
    [
      9,
      'oasis',
      ['Palm Oasis', 5, 'Fanned date palms shade a clear pool ringed with reeds.'],
      3500,
      112,
      { footprint: [2, 2] },
    ],
    [
      10,
      'bust',
      ['Pharaoh Bust', 3, 'A gold cobra rises from the striped crown of a royal bust.'],
      1800,
      57,
    ],
    [
      11,
      'brazier',
      ['Desert Brazier', 2, 'Flames rise from a bronze bowl on a sandstone pedestal.'],
      1000,
      48,
    ],
    [
      12,
      'scarab',
      ['Scarab Fountain', 2, 'A turquoise scarab crowns a basin with four gilded water spouts.'],
      2700,
      62,
    ],
  ],
  'moonseed-station': [
    [
      5,
      'rocket',
      [
        'Vanguard Launchpad',
        10,
        'A red-finned white rocket stands beside its steel service gantry.',
      ],
      11900,
      126,
      { footprint: [2, 2] },
    ],
    [
      6,
      'saucer',
      ['Landed Saucer', 4, 'A violet canopy crowns a silver disc balanced on three landing legs.'],
      6800,
      112,
      { footprint: [2, 2] },
    ],
    [
      7,
      'radar',
      ['Deep Signal Dish', 5, 'A tilted ribbed reflector listens from a trussed mast.'],
      3700,
      65,
    ],
    [
      8,
      'rover',
      ['Pathfinder Rover', 2, 'Six rugged wheels carry a gold instrument deck and a camera mast.'],
      2500,
      62,
    ],
    [
      9,
      'crystal',
      ['Ion Crystal Cluster', 3, 'Jagged cyan spires grow from a ring of dark lunar stone.'],
      1800,
      62,
    ],
    [
      10,
      'monolith',
      ['Alien Monolith', 5, 'A magenta seam splits a black off-world slab.'],
      2300,
      52,
    ],
    [
      11,
      'airlock',
      ['Airlock Gate', 3, 'Hazard markings flank a sealed circular pressure hatch.'],
      2200,
      44,
      { edgeWall: true },
    ],
    [
      12,
      'crate',
      ['Cryo Cargo Pod', 2, 'A banded orange shell shields a frosted capsule.'],
      1100,
      53,
    ],
    [
      13,
      'arch',
      ['Transit Portal', 5, 'Two blue energy rails outline a wide octagonal arch.'],
      4900,
      108,
      { footprint: [2, 1] },
    ],
    [
      14,
      'crater',
      ['Lunar Impact Crater', 1, 'A fractured meteor lies inside a raised rim of ejected rock.'],
      900,
      62,
    ],
  ],
  'copper-garden': [
    [
      4,
      'crypt',
      ['Blackthorn Crypt', 7, 'Three slate spires and amber windows loom over a broken stair.'],
      8300,
      146,
      { footprint: [3, 2] },
    ],
    [
      5,
      'pumpkin',
      ['Grinning Harvest Pumpkin', 4, 'A lopsided orange giant bares a jagged candlelit grin.'],
      2900,
      63,
    ],
    [
      6,
      'dead-tree',
      ['Gnarled Dead Tree', 5, 'A split trunk stretches crooked branches over exposed roots.'],
      1800,
      62,
      { tree: true },
    ],
    [
      7,
      'gargoyle',
      ['Gargoyle Pillar', 4, 'A horned stone watcher crouches with its wings spread.'],
      2100,
      59,
    ],
    [
      8,
      'gate',
      ['Graveyard Gate', 3, 'A pair of arched iron leaves meets below a skull crest.'],
      1650,
      44,
      { edgeWall: true },
    ],
    [
      9,
      'fence',
      ['Graveyard Fence', 2, 'Spear tips and iron scrolls run between stone posts.'],
      750,
      43,
      { edgeWall: true },
    ],
    [
      10,
      'graves',
      [
        'Weathered Tombstones',
        2,
        'Leaning stones and a chipped cross crowd a patch of dead grass.',
      ],
      950,
      62,
    ],
    [
      11,
      'skulls',
      ['Skull Cairn', 3, 'A stack of bone-white skulls balances on a dark plinth.'],
      1450,
      54,
    ],
    [
      12,
      'cauldron',
      ['Witchfire Cauldron', 2, 'Acid-green bubbles rise from an iron pot over purple embers.'],
      1600,
      56,
    ],
    [
      13,
      'web-arch',
      ['Cobweb Arch', 4, 'A pale web stretches across the corner of an open stone arch.'],
      3300,
      110,
      { footprint: [2, 1] },
    ],
    [
      14,
      'cage',
      ['Hanging Raven Cage', 3, 'A small iron cage and sign sway beneath a crooked pole.'],
      1250,
      58,
      { sign: true },
    ],
  ],
};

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
  for (const [slot, sprite, piece, price, width, placement] of flagshipPieces[pack.id] ?? [])
    pieces.push(scenery(pack, slot, sprite, piece, price, width, placement));
  return pieces;
});
