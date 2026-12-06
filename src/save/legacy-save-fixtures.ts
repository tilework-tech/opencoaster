import { mazeAndVehicleMotionMigration } from './migrations/v49-maze-and-vehicle-motion';
import { parkHistoryMigration } from './migrations/v50-park-history';
import { marketingMigration } from './migrations/v52-marketing';
import { appendedColumnsAbsent } from './migrations';
import { HISTORY_MONTHS, LEGACY_LEDGER_CATEGORY_COUNT } from '../sim/economy/ledger';
import { ZOO_FOUNDATIONS_SAVE_VERSION } from './migrations/v44-zoo-foundations';
import { Simulation } from '../sim/core/simulation';
import type { World } from '../sim/core/world';
import { GUEST_ITEM_COLUMNS, GUEST_REST_COLUMNS } from '../sim/guests/guest-store';
import { STAFF_STAT_COLUMNS } from '../sim/staff/staff-store';
import { sceneryStylesMigration } from './migrations/v38-scenery-styles';
import { testMetricsMigration } from './migrations/v39-test-metrics';
import { guestWayfindingMigration } from './migrations/v41-guest-wayfinding';
import { rideColoursMigration } from './migrations/v42-ride-colours';
import { rideMusicMigration } from './migrations/v43-ride-music';
import { rideOperationsMigration } from './migrations/v53-ride-operations';
import { trackedGoKartsMigration } from './migrations/v57-tracked-go-karts';
import { rideElevationMigration } from './migrations/v59-ride-elevation';
import { RIDE_COLUMNS_ADDED_IN_V43 } from '../sim/rides/ride-store';
import { AnimalStore } from '../sim/zoo/animal-store';

/** Guest souvenir and container columns and the stall item columns absent before version 37. */
export function shopItemsVersionColumns(world: World): ArrayBufferView[] {
  return [
    ...GUEST_ITEM_COLUMNS.map((name) => world.guests.cols[name]),
    world.rides.cols.price2,
    world.rides.cols.itemSold0,
    world.rides.cols.itemSold1,
    world.rides.cols.itemRevenue0,
    world.rides.cols.itemRevenue1,
  ];
}

/** Trailing vehicle columns introduced after the fixture's save version. */
export function vehicleColumnsAbsent(world: World, version: number): ArrayBufferView[] {
  const views = world.vehicles.arrays();
  return views.slice(views.length - appendedColumnsAbsent(version, 'vehicles'));
}

/** Trailing guest columns introduced after the fixture's save version. */
export function guestColumnsAbsent(world: World, version: number): ArrayBufferView[] {
  const views = world.guests.arrays();
  return views.slice(views.length - appendedColumnsAbsent(version, 'guests'));
}

/** Trailing staff columns introduced after the fixture's save version. */
export function staffColumnsAbsent(world: World, version: number): ArrayBufferView[] {
  const views = world.staff.arrays();
  return views.slice(views.length - appendedColumnsAbsent(version, 'staff'));
}

/** Columns that saves before version 32 did not store: guest sight memory and staff activity, plus everything newer. */
export function statsVersionColumns(world: World): ArrayBufferView[] {
  return [
    world.guests.cols.sightMemory,
    ...restVersionColumns(world),
    ...STAFF_STAT_COLUMNS.map((name) => world.staff.cols[name]),
    ...staffColumnsAbsent(world, 31),
  ];
}

/** Guest bench-rest columns that saves before version 35 did not store. */
export function restVersionColumns(world: World): ArrayBufferView[] {
  return GUEST_REST_COLUMNS.map((name) => world.guests.cols[name]);
}

export function allWorldViews(world: World): ArrayBufferView[] {
  return [
    ...world.map.arrays(),
    ...world.guests.arrays(),
    ...world.staff.arrays(),
    ...world.vehicles.arrays(),
    ...world.litter.arrays(),
    ...world.rides.arrays(),
    ...world.track.pieces.arrays(),
    ...world.track.rideTables(),
  ];
}

/**
 * Rewrites a current save as `version` would have written it: the header carries that version and
 * the listed columns, which that version did not have, are removed from the body.
 */
export function withoutColumns(
  current: Uint8Array,
  version: number,
  views: ArrayBufferView[],
  absent: ArrayBufferView[],
): Uint8Array {
  const dv = new DataView(current.buffer, current.byteOffset, current.byteLength);
  const headerLength = dv.getUint32(4, true);
  const headerEnd = 8 + headerLength;
  const header = JSON.parse(new TextDecoder().decode(current.subarray(8, headerEnd)));
  header.version = version;
  let animalBytesAbsent = 0;
  if (header.zoo) {
    const absent = appendedColumnsAbsent(version, 'animals');
    const columns = new AnimalStore().arrays();
    animalBytesAbsent = columns
      .slice(columns.length - absent)
      .reduce((sum, view) => sum + view.byteLength, 0);
    header.zoo.animals.byteLength -= animalBytesAbsent;
  }
  if (version < marketingMigration.version) delete header.economy.activeCampaigns;
  if (version < parkHistoryMigration.version) delete header.economy.parkHistory;
  if (version < ZOO_FOUNDATIONS_SAVE_VERSION) {
    delete header.zoo;
    delete header.scenario.zoo;
    const economy = header.economy;
    const categories = economy.categories;
    economy.monthlyTotals = Array.from(
      { length: LEGACY_LEDGER_CATEGORY_COUNT },
      (_, category) => categories[category]?.current ?? 0,
    );
    economy.history = Array.from(
      { length: HISTORY_MONTHS * LEGACY_LEDGER_CATEGORY_COUNT },
      (_, i) =>
        categories[i % LEGACY_LEDGER_CATEGORY_COUNT]?.history[
          Math.floor(i / LEGACY_LEDGER_CATEGORY_COUNT)
        ] ?? 0,
    );
    delete economy.categories;
  }
  if (version < 15) delete header.weather.climate;
  if (version < sceneryStylesMigration.version) delete header.scenerySignText;
  const encoded = new TextEncoder().encode(JSON.stringify(header));
  const body = current.subarray(headerEnd);
  const newWorld = new Simulation({
    seed: header.seed,
    width: header.width,
    height: header.height,
    maxGuests: header.stores.guests.capacity,
  }).world;
  const currentViews = [
    ...newWorld.map.arrays(),
    ...newWorld.guests.arrays(),
    ...newWorld.staff.arrays(),
    ...newWorld.vehicles.arrays(),
    ...newWorld.litter.arrays(),
    ...newWorld.rides.arrays(),
    ...newWorld.track.pieces.arrays(),
    ...newWorld.track.rideTables(),
  ];
  const additions = [
    ...guestColumnsAbsent(newWorld, version),
    ...staffColumnsAbsent(newWorld, version),
    ...(version < 15
      ? [
          newWorld.guests.cols.litterMemory,
          newWorld.guests.cols.angriness,
          newWorld.staff.cols.sweeps,
          newWorld.litter.cols.birthOrder,
        ]
      : []),
    ...(version < 16 ? [newWorld.staff.cols.vandalsStopped] : []),
    ...(version < 17 ? [newWorld.map.pathStyle] : []),
    ...(version < 32 ? statsVersionColumns(newWorld) : []),
    ...(version < 35 ? restVersionColumns(newWorld) : []),
    ...(version < 37 ? shopItemsVersionColumns(newWorld) : []),
    ...(version < sceneryStylesMigration.version ? [newWorld.rides.cols.stationStyle] : []),
    ...(version < rideColoursMigration.version
      ? [newWorld.rides.cols.trackColour, newWorld.rides.cols.vehicleColour]
      : []),
    ...vehicleColumnsAbsent(newWorld, version),
    ...(version < marketingMigration.version ? [newWorld.rides.cols.operatingProfitCents] : []),
    ...(version < mazeAndVehicleMotionMigration.version ? [newWorld.rides.cols.mazeSize] : []),
    ...(version < rideOperationsMigration.version
      ? [
          newWorld.rides.cols.syncAdjacentStations,
          newWorld.rides.cols.calledMechanic,
          newWorld.rides.cols.lastBreakdownReason,
        ]
      : []),
    ...(version < trackedGoKartsMigration.version ? [newWorld.rides.cols.raceLaps] : []),
    ...(version < rideElevationMigration.version
      ? [
          newWorld.rides.cols.baseLevel,
          newWorld.rides.cols.entranceBaseLevel,
          newWorld.rides.cols.exitBaseLevel,
        ]
      : []),
    ...(version < rideMusicMigration.version
      ? RIDE_COLUMNS_ADDED_IN_V43.map((name) => newWorld.rides.cols[name])
      : []),
    ...(version < 18 ? [newWorld.guests.cols.voucherKind, newWorld.guests.cols.voucherTarget] : []),
    ...(version < 29 ? [newWorld.guests.cols.happinessTarget] : []),
    ...(version < guestWayfindingMigration.version
      ? [
          newWorld.guests.cols.lostCountdown,
          newWorld.guests.cols.pathHistory0,
          newWorld.guests.cols.pathHistory1,
          newWorld.guests.cols.pathHistory2,
          newWorld.guests.cols.pathHistory3,
        ]
      : []),
    ...(version < 30
      ? [
          newWorld.rides.cols.downtimeBucket0,
          newWorld.rides.cols.downtimeBucket1,
          newWorld.rides.cols.downtimeBucket2,
          newWorld.rides.cols.downtimeBucket3,
          newWorld.rides.cols.downtimeBucket4,
          newWorld.rides.cols.downtimeBucket5,
          newWorld.rides.cols.downtimeBucket6,
          newWorld.rides.cols.downtimeBucket7,
          newWorld.rides.cols.downtimePercent,
          newWorld.rides.cols.mechanicHeadingTick,
        ]
      : []),
    ...(version < 36 ? [newWorld.rides.cols.towerHeight] : []),
    ...(version < testMetricsMigration.version
      ? [
          newWorld.rides.cols.testAverageSpeed,
          newWorld.rides.cols.testRideLength,
          newWorld.rides.cols.testAirtimeTicks,
        ]
      : []),
    ...(version < 23
      ? [
          newWorld.guests.cols.queueSeq,
          newWorld.rides.cols.queueSerial,
          newWorld.rides.cols.queueLimit,
        ]
      : []),
  ];
  const absentSet = new Set([
    ...absent,
    ...additions.map((column) => views[currentViews.indexOf(column)]),
  ]);
  const kept: Uint8Array[] = [];
  const orderFlags = views[currentViews.indexOf(newWorld.staff.cols.orderFlags)];
  let offset = 0;
  for (const view of views) {
    if (!absentSet.has(view)) {
      const column = body.subarray(offset, offset + view.byteLength);
      if (version < ZOO_FOUNDATIONS_SAVE_VERSION && view === orderFlags) {
        const words = new DataView(column.buffer, column.byteOffset, column.byteLength);
        kept.push(
          Uint8Array.from({ length: column.byteLength / 2 }, (_, i) =>
            words.getUint16(i * 2, true),
          ),
        );
      } else {
        kept.push(column);
      }
    }
    offset += view.byteLength;
  }
  // Z0 appended an optional zoo section beyond the ordinary columns listed in views.
  if (header.zoo) kept.push(body.subarray(offset, body.byteLength - animalBytesAbsent));
  const bodyBytes = kept.reduce((n, part) => n + part.byteLength, 0);
  const out = new Uint8Array(8 + encoded.length + bodyBytes);
  out.set(current.subarray(0, 8));
  new DataView(out.buffer).setUint32(4, encoded.length, true);
  out.set(encoded, 8);
  let at = 8 + encoded.length;
  for (const part of kept) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}
