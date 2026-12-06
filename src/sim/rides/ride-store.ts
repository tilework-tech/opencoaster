export enum RideState {
  Closed = 0,
  Open = 1,
  Testing = 2,
  Broken = 3,
}

export enum RidePhase {
  Closed = 0,
  Waiting = 1,
  Running = 2,
  Unloading = 3,
  Broken = 4,
  Loading = 5,
}

export const RIDER_HISTORY_WINDOWS = 60;
export const RIDER_HISTORY_WINDOW_TICKS = 200;
const riderWindowKeys = Array.from(
  { length: RIDER_HISTORY_WINDOWS },
  (_, index) => `ridersWindow${String(index).padStart(2, '0')}`,
);
const riderHistorySchema = Object.fromEntries(
  riderWindowKeys.map((key) => [key, Uint16Array]),
) as Record<string, Uint16ArrayConstructor>;

/** Per-ride-instance state. Static tuning data lives in ride-types.ts. */
export const RIDE_SCHEMA = {
  typeId: Uint16Array,
  state: Uint8Array,
  phase: Uint8Array,
  rideX: Int16Array,
  rideY: Int16Array,
  entranceX: Int16Array,
  entranceY: Int16Array,
  exitX: Int16Array,
  exitY: Int16Array,
  entrancePlaced: Uint8Array,
  exitPlaced: Uint8Array,
  queueConnected: Uint8Array,
  queueLineTiles: Uint16Array,
  /** Ratings in 1/100 units. */
  excitement: Uint16Array,
  intensity: Uint16Array,
  nausea: Uint16Array,
  /** Ticket price in cents. */
  price: Uint16Array,
  /** Number of guests currently waiting in the queue. */
  queueLength: Uint16Array,
  capacity: Uint16Array,
  loadTicks: Uint16Array,
  runTicks: Uint16Array,
  unloadTicks: Uint16Array,
  minWaitTicks: Uint16Array,
  maxWaitTicks: Uint16Array,
  loadThreshold: Uint8Array,
  waitTicks: Uint16Array,
  phaseTicks: Uint16Array,
  boarded: Uint16Array,
  guestsServed: Uint32Array,
  cyclesCompleted: Uint32Array,
  createdTick: Uint32Array,
  ageMonths: Uint16Array,
  /** Whole-percent reliability shown to the player. */
  reliability: Uint8Array,
  breakdownCounter: Uint16Array,
  downtimeTicks: Uint32Array,
  /** Tick of the last mechanic inspection. */
  lastInspectionTick: Uint32Array,
  inspectionIntervalTicks: Uint32Array,
  tested: Uint8Array,
  testDurationTicks: Uint32Array,
  testMaxSpeed: Int32Array,
  testMaxPositiveG: Int32Array,
  testMaxNegativeG: Int32Array,
  testMaxLateralG: Int32Array,
  testDropCount: Uint16Array,
  testHighestDrop: Int32Array,
  testInversionCount: Uint16Array,
  /** Gross lifetime receipts in integer cents, capped at the stored integer range. */
  incomeCents: Uint32Array,
  /** Trains the operator asked for; 0 runs as many as the block sections allow. */
  trainCount: Uint8Array,
  /** Cars the operator asked for per train; 0 uses the ride type's default capacity. */
  carsPerTrain: Uint8Array,
  /**
   * Reliability on a 0-25,855 scale: 256 units per percent, so the fractional byte below the
   * whole percent in `reliability` is kept. `reliability` mirrors `floor(reliabilityRaw / 256)`.
   */
  reliabilityRaw: Uint16Array,
  /** `RideMode` the ride is set to. */
  mode: Uint8Array,
  /** `BreakdownReason` of the current failure, `None` while the ride is not broken down. */
  breakdownReason: Uint8Array,
  /** Consecutive ticks a mechanic has worked on the ride. */
  serviceTicks: Uint16Array,
  /** Tick of the latest mechanic work, to tell continuous work from separate visits. */
  serviceLastTick: Uint32Array,
  ...riderHistorySchema,
  /** Quarter turns the ride's footprint is rotated by. */
  dir: Uint8Array,
  /** Guests who have joined the ride's line; the next joiner takes this as its queue position. */
  queueSerial: Uint32Array,
  /** Longest line (in guests) the operator allows; 0 means as long as the queue can hold. */
  queueLimit: Uint16Array,
  /**
   * Broken-down checks counted in each of the last eight downtime windows, newest first. A window
   * is `DOWNTIME_WINDOW_TICKS` long and holds at most one count per reliability check.
   */
  downtimeBucket0: Uint8Array,
  downtimeBucket1: Uint8Array,
  downtimeBucket2: Uint8Array,
  downtimeBucket3: Uint8Array,
  downtimeBucket4: Uint8Array,
  downtimeBucket5: Uint8Array,
  downtimeBucket6: Uint8Array,
  downtimeBucket7: Uint8Array,
  /** Rolling downtime, a whole percent (0-100), refreshed at each window boundary. */
  downtimePercent: Uint8Array,
  /** One more than the tick a mechanic last set out for this ride; 0 when none has. */
  mechanicHeadingTick: Uint32Array,
  /** Observation Tower height in whole land levels (introduced in save version 36). */
  towerHeight: Uint8Array,
  /** Price of a stall's second item in cents; zero when it sells only one. */
  price2: Uint16Array,
  /** Items sold and takings in cents, for each of the stall's two items. */
  itemSold0: Uint32Array,
  itemSold1: Uint32Array,
  itemRevenue0: Uint32Array,
  itemRevenue1: Uint32Array,
  stationStyle: Uint8Array,
  /** Test-run average speed, track length and air-time ticks (introduced in save version 39). */
  testAverageSpeed: Int32Array,
  testRideLength: Uint32Array,
  testAirtimeTicks: Uint32Array,
  /** Track and vehicle indexes into the ride colour presets. */
  trackColour: Uint8Array,
  vehicleColour: Uint8Array,
  /** `RIDE_MUSIC_STYLES` ID of the ride's music; 0 picks the category default (save version 43). */
  musicStyle: Uint8Array,
  /** Tiles along each maze side. Zero uses the default footprint. */
  mazeSize: Uint8Array,
  /** Recorded ticket and sales income less stock and operating charges, in cents. */
  operatingProfitCents: Int32Array,
  syncAdjacentStations: Uint8Array,
  /** Stable staff ID plus one while a mechanic is responding to a manual call. */
  calledMechanic: Uint16Array,
  lastBreakdownReason: Uint8Array,
  /** Laps per race for Go-Karts in Race Mode (1-10, default 2; introduced in save version 57). */
  raceLaps: Uint8Array,
  /** Floor height level of the ride (flat rides, stalls, facilities, mazes) or station (introduced in save version 59). */
  baseLevel: Uint8Array,
  /** Floor height level of the placed ride entrance hut (introduced in save version 59). */
  entranceBaseLevel: Uint8Array,
  /** Floor height level of the placed ride exit hut (introduced in save version 59). */
  exitBaseLevel: Uint8Array,
} as const;

/** Columns `RIDE_SCHEMA` gained in save version 37: the second price and per-item sales. */
export const RIDE_COLUMNS_ADDED_IN_V37 = 5;

/** Columns `RIDE_SCHEMA` gained in save version 30: eight downtime buckets, the percent, a tick. */
export const RIDE_COLUMNS_ADDED_IN_V30 = 10;

/** Columns `RIDE_SCHEMA` gained in save version 39: test-run average speed, length and air time. */
export const RIDE_COLUMNS_ADDED_IN_V39 = 3;

/** Columns `RIDE_SCHEMA` gained in save version 43: the ride's music style. */
export const RIDE_COLUMNS_ADDED_IN_V43 = ['musicStyle'] as const;

/** Columns appended to the schema after each released save version, newest last. */
export const RIDE_COLUMNS_ADDED_IN_V10 = 5;

export function updateRideRiderWindow(world: {
  rides: { cols: unknown; count: number };
  tick: number;
}): void {
  if (world.tick % RIDER_HISTORY_WINDOW_TICKS !== 0) return;
  const window = Math.floor(world.tick / RIDER_HISTORY_WINDOW_TICKS) % RIDER_HISTORY_WINDOWS;
  const key = riderWindowKeys[window];
  const column = (world.rides.cols as Record<string, Uint16Array>)[key];
  column.fill(0, 0, world.rides.count);
}

export function recordRideRiders(
  world: { rides: { cols: unknown }; tick: number },
  slot: number,
  count: number,
): void {
  const window = Math.floor(world.tick / RIDER_HISTORY_WINDOW_TICKS) % RIDER_HISTORY_WINDOWS;
  const key = riderWindowKeys[window];
  const column = (world.rides.cols as Record<string, Uint16Array>)[key];
  column[slot] = Math.min(0xffff, column[slot] + count);
}

export function ridersInRecentWindow(
  world: { rides: { cols: unknown }; tick: number },
  slot: number,
): number {
  const cols = world.rides.cols as Record<string, Uint16Array>;
  let total = 0;
  for (let index = 0; index < riderWindowKeys.length; index++)
    total += cols[riderWindowKeys[index]][slot];
  return total;
}
