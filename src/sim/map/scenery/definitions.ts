import type { HabitatRole } from '../../zoo/habitat';

export const enum SceneryCategory {
  Trees = 'trees',
  Shrubs = 'shrubs',
  Gardens = 'gardens',
  Fences = 'fences',
  Rocks = 'rocks',
  Features = 'features',
  Themed = 'themed',
  Habitat = 'habitat',
  Enrichment = 'enrichment',
}

export const enum SceneryItem {
  OakTree = 0,
  Conifer = 1,
  BlossomTree = 2,
  Shrub = 3,
  FlowerBed = 4,
  Hedge = 5,
  WoodenFence = 6,
  StoneFence = 7,
  BirchTree = 8,
  AutumnTree = 9,
  TopiaryTree = 10,
  PalmTree = 11,
  CactusTree = 12,
  SunflowerPatch = 13,
  LavenderRows = 14,
  RoseArch = 15,
  FlowerUrn = 16,
  PlanterBox = 17,
  Boulder = 18,
  RockCluster = 19,
  FallenLog = 20,
  TreeStump = 21,
  ReedClump = 22,
  TieredFountain = 23,
  JetFountain = 24,
  GardenStatue = 25,
  Obelisk = 26,
  Sundial = 27,
  SignBoard = 28,
  Flagpole = 29,
  Scarecrow = 30,
  WishingWell = 31,

  // W7 scenery themes (1000–8999).

  // W4 maze scenery (9000–9099).
  MazeHedge = 9000,
  MazeBrick = 9001,
  MazeIce = 9002,
  MazeWood = 9003,

  // Z6 viewing & aviary scenery.
  ExhibitInfoSign = 9200,
  DonationBox = 9201,
  ViewingGalleryShelter = 9202,
  KeeperTalkPodium = 9203,
  AviaryMeshCanopy = 9204,
  AviaryPerchTree = 9205,

  SavannaAcacia = 10000,
  BroadleafFern = 10001,
  TundraWillow = 10002,
  DesertAgave = 10003,
  WetlandRushes = 10004,
  SandstoneOutcrop = 10005,
  ShadeCanopy = 10006,
  TimberDen = 10007,
  ExhibitFeeder = 10008,
  PlayBall = 10009,
  ClimbingFrame = 10010,
  ScratchingPost = 10011,
  WallowingTrough = 10012,

  // Rainforest biome decorations (10020–10030).
  KapokCanopyTree = 10020,
  BananaPalmGrove = 10021,
  BambooClump = 10022,
  MonsteraOrchids = 10023,
  BirdOfParadise = 10024,
  MossyWaterfallRock = 10025,
  OvergrownTempleRuin = 10026,
  CarvedJungleTotem = 10027,
  TikiTorchStand = 10028,
  RopeSuspensionArch = 10029,
  ThatchedRainforestHut = 10030,

  // Arctic & Tundra biome scenery (10040–10050).
  SnowyPineTree = 10040,
  FrostyBirchTree = 10041,
  GlacierIceSpire = 10042,
  IcebergCluster = 10043,
  SnowCappedBoulders = 10044,
  ArcticIgloo = 10045,
  IceCaveDen = 10046,
  JollySnowman = 10047,
  InukshukCairn = 10048,
  ArcticWoodenSled = 10049,
  FrozenLanternPost = 10050,

  // Desert & Oasis biome pack (10060–10070).
  GiantSaguaroCactus = 10060,
  PricklyPearCluster = 10061,
  OasisDatePalm = 10062,
  JoshuaTree = 10063,
  RedRockArch = 10064,
  CanyonMesaSpire = 10065,
  DesertBones = 10066,
  DesertOasisPool = 10067,
  AdobeShelter = 10068,
  SandstonePyramid = 10069,
  CaravanTent = 10070,

  // Aquarium filtration, marine tank enrichment & show facilities (10080–10089).
  WaterFilter = 10080,
  CoralReefCluster = 10081,
  KelpForest = 10082,
  SunkenShipwreck = 10083,
  DolphinJumpRing = 10084,
  AquariumBleachers = 10085,
  MarineShowPodium = 10086,
}

export interface SceneryDefinition {
  id: SceneryItem;
  name: string;
  sprite: string;
  category: SceneryCategory;
  priceCents: number;
  removalPriceCents: number;
  height: number;
  width: number;
  /** Tile dimensions measured from the anchor before rotation. */
  footprint?: readonly [number, number];
  /** Occupies one edge, with the rotation selecting the edge. */
  edgeWall?: true;
  /** Open gate or arch that footpaths, queues, and tracks can pass underneath. */
  passThrough?: true;
  /** Can be set above the ground and other construction. */
  roof?: true;
  /** Accepts a player-written label. */
  sign?: true;
  /** Theme ID used for browsing sets and scenario research. */
  theme?: string;
  /** Native sprite has animation frames. */
  animated?: true;
  /** One-line description shown as the menu tooltip. */
  blurb: string;
  /**
   * Drawn from its own four-view model sprite `scenery/<sprite>/view-<n>` at native pixel size,
   * rather than stretched into the catalog box.
   */
  native?: true;
  /** The placement rotation turns the model; otherwise the piece looks the same at every rotation. */
  directional?: true;
  /** Part of a ride, placed and removed only by that ride's own tools. */
  rideOnly?: true;
  /** Protected by scenario tree rules, regardless of browse category. */
  tree?: true;
  /** Biome membership bitmask for habitat scoring. */
  biome?: number;
  habitat?: HabitatRole;
  shelterCapacity?: number;
  /** Marine tank prop placed inside water ('floor' sits on tank seabed; 'surface' floats at waterline). */
  aquatic?: 'floor' | 'surface';
}
