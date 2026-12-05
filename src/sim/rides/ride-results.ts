/** Outcome of a ride command or ride event, published as `FeedbackDomain.Ride`. */
export const enum RideResult {
  Ok = 0,
  NoSuchRide = 1,
  NotTrackRide = 2,
  /** The track is not a closed circuit with a station. */
  TrackIncomplete = 3,
  /** A cycle, test run or open ride prevents the change. */
  Busy = 4,
  Broken = 5,
  NotTested = 6,
  NoEntrance = 7,
  NoExit = 8,
  NoQueue = 9,
  NotAdjacentToStation = 10,
  NotOwned = 11,
  Blocked = 12,
  InsufficientFunds = 13,
  OutOfBounds = 14,
  /** The test train crashed or did not finish in time. */
  TestFailed = 15,
  TestPassed = 16,
  /** The test train stopped part way round the circuit and could not continue. */
  TestStalled = 17,
  ResearchRequired = 18,
  /** The ground under the footprint is too uneven for the ride's supports. */
  TooSteep = 19,
  /** Part of the footprint is under water. */
  Underwater = 20,
  /** An entrance on a walkway tile would cut the footpath in two. */
  CutsPath = 21,
  /** No footpath on the tile in front of a stall's service window. */
  StallNoPath = 22,
  /** The tile in front of a stall's service window is a queue line, which guests cannot leave to buy. */
  StallQueue = 23,
  /** The footpath in front of a stall's service window is not level with the stall's floor. */
  StallHeight = 24,
  /** The footpath in front of a stall's service window is a ramp running across the front. */
  StallSlope = 25,
  /** The tile in front of a stall's service window is a ride exit. */
  StallGate = 26,
  /** The ride would rise above the scenario's construction height cap. */
  HeightLimit = 27,
  /** The scenario forbids this ride type. */
  RideTypeForbidden = 28,
  LiftLanding = 29,
  /** Hedges cut the maze entrance off from its exit. */
  MazeNoRoute = 30,
  /** Only edges between two tiles of a maze can be changed; the outer hedge follows its gates. */
  MazeOuterEdge = 31,
  /** Hedges change only while the maze is closed and empty. */
  MazeOpen = 32,
  NoMechanicAvailable = 33,
  /** Harbor Boat Hire dock needs navigable open water (or a closed water circuit). */
  DockNeedsWater = 34,
}
