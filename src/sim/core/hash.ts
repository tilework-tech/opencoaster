import type { World } from './world';
import { hasActiveCheats } from './cheats';
import { HISTORY_MONTHS, LedgerCategory, LEGACY_LEDGER_CATEGORY_COUNT } from '../economy/ledger';
import { GUEST_CONSUMPTION_SCHEMA, GUEST_ZOO_SCHEMA } from '../guests/guest-store';
import { saveKeepers } from '../zoo/keeper-persistence';
import { saveKeeperTalks } from '../zoo/keeper-talks';
import { saveMarineShows } from '../zoo/marine-shows';
import { hasZooState } from '../zoo/state';

const rideMotionColumns = [
  'carMotion2',
  'carMotion3',
  'carMotion4',
  'carMotion5',
  'peakCarMotionQ8',
];
const optionalRideColumns = [
  'mazeSize',
  'operatingProfitCents',
  'syncAdjacentStations',
  'calledMechanic',
  'lastBreakdownReason',
];

const zooGuestColumns = Object.keys(GUEST_ZOO_SCHEMA) as (keyof typeof GUEST_ZOO_SCHEMA)[];

/** FNV-1a over the live portion of all sim state; used by determinism tests and desync checks. */
export function hashWorld(world: World): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 16) & 0xff), 0x01000193);
    h = Math.imul(h ^ (v >>> 24), 0x01000193);
  };
  mix(world.tick);
  for (const w of world.rng.state) mix(w);
  for (const store of [
    world.guests,
    world.staff,
    world.vehicles,
    world.litter,
    world.rides,
    world.track.pieces,
    world.rides,
  ]) {
    mix(store.count);
    for (const key of Object.keys(store.cols)) {
      if (
        store === world.guests &&
        (Object.hasOwn(GUEST_ZOO_SCHEMA, key) || Object.hasOwn(GUEST_CONSUMPTION_SCHEMA, key))
      )
        continue;
      if (store === world.staff && key === 'costume') continue;
      const col = (store.cols as unknown as Record<string, Int32Array>)[key];
      const optional =
        store === world.vehicles
          ? rideMotionColumns.indexOf(key)
          : store === world.rides
            ? optionalRideColumns.indexOf(key)
            : -1;
      if (optional < 0) {
        for (let i = 0; i < store.count; i++) mix(col[i]);
      } else {
        // Zero-filled additions preserve the historical hash for parks without this state.
        for (let i = 0; i < store.count; i++) {
          if (col[i] === 0) continue;
          mix(store === world.vehicles ? 0x434152 : 0x4d415a45);
          mix(optional);
          mix(i);
          mix(col[i]);
        }
      }
    }
  }
  for (const arr of world.map.arrays()) {
    const a = arr as unknown as ArrayLike<number>;
    for (let i = 0; i < a.length; i++) mix(a[i]);
  }
  for (const [element, label] of Array.from(world.map.scenerySignText).sort(([a], [b]) => a - b)) {
    mix(element);
    mix(label.length);
    for (let i = 0; i < label.length; i++) mix(label.charCodeAt(i));
  }
  for (const value of world.patrolAreas) mix(value);
  for (const value of world.umbrellas) mix(value);
  for (const value of world.grounds) mix(value);
  for (const value of [
    world.weather.climate,
    world.weather.kind,
    world.weather.temperature,
    world.weather.ticksUntilChange,
  ])
    mix(value);
  const e = world.economy;
  const { zooAppeal, ...baseInputs } = e.inputs;
  for (const v of [
    e.cash,
    e.loan,
    e.maxLoan,
    e.annualInterestBps,
    e.priceMode,
    e.admissionPrice,
    e.historyHead,
    e.monthsCompleted,
    // Legacy empty-campaign sentinel, retained for historical save hashes.
    -1,
    0,
    -1,
    e.difficultRating ? 1 : 0,
    e.parkValue,
    e.parkRating,
    ...Object.values(baseInputs),
    e.guestGeneration.probability,
    e.guestGeneration.suggestedGuestMax,
    e.guestGeneration.rideValueForMoney,
  ]) {
    mix(v);
  }
  if (e.activeCampaigns.length > 0) {
    mix(e.activeCampaigns.length);
    for (const active of e.activeCampaigns) {
      mix(active.id);
      mix(active.weeksLeft);
      mix(active.targetId);
      mix(active.nextChargeTick);
    }
  }
  for (let category = 0; category < LEGACY_LEDGER_CATEGORY_COUNT; category++) {
    mix(e.monthlyTotals[category]);
  }
  for (let month = 0; month < HISTORY_MONTHS; month++) {
    for (let category = 0; category < LEGACY_LEDGER_CATEGORY_COUNT; category++) {
      mix(e.history[month * LedgerCategory.COUNT + category]);
    }
    const sample = e.parkHistory[month];
    if (sample) {
      mix(month);
      mix(sample.cash);
      mix(sample.parkValue);
      mix(sample.companyValue);
      mix(sample.rating);
      mix(sample.guests);
    }
  }
  for (const award of e.activeAwards) {
    mix(award.awardId);
    mix(award.expiresTick);
  }
  for (const item of e.parkNews) {
    mix(item.tick);
    mix(item.awardId);
    mix(item.positive ? 1 : 0);
    for (let i = 0; i < item.text.length; i++) mix(item.text.charCodeAt(i));
  }
  if (e.lastAnimalEscapeTick !== undefined) mix(e.lastAnimalEscapeTick);
  const r = world.research;
  for (const v of [r.funding, r.enabledCategoryMask, r.currentIndex, r.progress, r.unlocked.size]) {
    mix(v);
  }
  for (const inv of r.inventions) {
    mix(inv.itemId);
    mix(inv.category);
    mix(inv.workUnits);
  }
  for (const id of r.priority) mix(id);
  for (const id of r.unlocked) mix(id);
  const s = world.scenario;
  mix(s.status);
  mix(s.averageGuestCashCents);
  if (s.objective) for (const v of Object.values(s.objective)) mix(v);
  const rules = s.restrictions;
  // Unrestricted parks mix nothing, so their hashes match worlds from before restrictions.
  if (rules.forbidTreeRemoval) mix(1);
  if (rules.forbidLandscaping) mix(2);
  if (rules.forbidMarketing) mix(3);
  if (rules.maxConstructionHeight !== undefined) mix(0x100 | rules.maxConstructionHeight);
  for (const id of rules.forbiddenRideTypeIds ?? []) mix(0x10000 | id);
  for (const table of world.track.rideTables()) {
    const t = table as Int32Array;
    for (let i = 0; i < t.length; i++) mix(t[i]);
  }
  mix(world.park.entranceX);
  mix(world.park.entranceY);
  mix(world.park.spawns.length);
  for (const spawn of world.park.spawns) {
    mix(spawn.x);
    mix(spawn.y);
  }
  mix(world.track.lastResult);
  for (let category = LEGACY_LEDGER_CATEGORY_COUNT; category < LedgerCategory.COUNT; category++) {
    const current = e.monthlyTotals[category];
    for (let month = 0; month <= HISTORY_MONTHS; month++) {
      const value =
        month === HISTORY_MONTHS ? current : e.history[month * LedgerCategory.COUNT + category];
      if (value) {
        mix(0x4c454447); // LEDG
        mix(category);
        mix(month);
        mix(value);
      }
    }
  }
  if (hasZooState(world)) {
    mix(0x5a4f4f); // ZOO
    mix(world.scenario.zoo?.enabled ? 1 : 0);
    const animals = world.animals;
    mix(animals.count);
    for (let slot = 0; slot < animals.count; slot++) mix(animals.slotToId[slot]);
    const freeIds = animals.arrays()[2] as Uint32Array;
    for (let i = 0; i < animals.freeCount; i++) mix(freeIds[i]);
    for (const column of Object.values(animals.cols)) {
      for (let slot = 0; slot < animals.count; slot++) mix(column[slot]);
    }
    mix(world.exhibitMetadata.nextId);
    mix(world.exhibitMetadata.size);
    for (const [id, metadata] of Array.from(world.exhibitMetadata).sort(([a], [b]) => a - b)) {
      mix(id);
      mix(metadata.quarantined ? 1 : 0);
      mix(metadata.anchorTile ?? -1);
      const name = metadata.name ?? '';
      mix(name.length);
      for (let i = 0; i < name.length; i++) mix(name.charCodeAt(i));
      if (metadata.donationTotal) {
        mix(0x444f4e); // DON
        mix(metadata.donationTotal);
        mix(Math.floor(metadata.donationTotal / 0x1_0000_0000));
      }
    }
    if (world.scenario.zoo?.enabled) {
      mix(0x5636); // V6
      mix(zooAppeal ?? 0);
      for (const key of zooGuestColumns) {
        const column = world.guests.cols[key];
        for (let slot = 0; slot < world.guests.count; slot++) mix(column[slot]);
      }
    }
    const keepers = saveKeepers(world.keepers);
    if (keepers) {
      mix(0x4b454550); // KEEP
      const data = JSON.stringify(keepers);
      mix(data.length);
      for (let i = 0; i < data.length; i++) mix(data.charCodeAt(i));
    }
    const talks = saveKeeperTalks(world.keeperTalks);
    if (talks) {
      mix(0x54414c4b); // TALK
      const data = JSON.stringify(talks);
      mix(data.length);
      for (let i = 0; i < data.length; i++) mix(data.charCodeAt(i));
    }
    const marineShows = saveMarineShows(world.marineShows);
    if (marineShows) {
      mix(0x53484f57); // SHOW
      const data = JSON.stringify(marineShows);
      mix(data.length);
      for (let i = 0; i < data.length; i++) mix(data.charCodeAt(i));
    }
    if (world.conservation.releasedCount > 0 || world.conservation.grantsEarnedCents > 0) {
      mix(0x434f4e53); // CONS
      mix(world.conservation.releasedCount);
      mix(world.conservation.grantsEarnedCents);
    }
  }
  // Older worlds have no active consumables and keep their original hash.
  const { consumableItem, consumableTicks } = world.guests.cols;
  for (let slot = 0; slot < world.guests.count; slot++) {
    if (consumableItem[slot] === 0) continue;
    mix(0x454154); // EAT
    mix(slot);
    mix(consumableItem[slot]);
    mix(consumableTicks[slot]);
  }
  for (let slot = 0; slot < world.staff.count; slot++) {
    const costume = world.staff.cols.costume[slot];
    if (costume === 0) continue;
    mix(0x434f5354); // COST
    mix(slot);
    mix(costume);
  }
  if (world.mazes.size > 0) {
    mix(0x4d415a32); // MAZ2
    mix(world.mazes.size);
    for (const [rideId, layout] of Array.from(world.mazes.entries()).sort(([a], [b]) => a - b)) {
      mix(rideId);
      mix(layout.style);
      mix(layout.tiles.size);
      for (const [tile, mask] of Array.from(layout.tiles.entries()).sort(([a], [b]) => a - b)) {
        mix(tile);
        mix(mask);
      }
    }
  }
  if (hasActiveCheats(world.cheats)) {
    mix(0x43484541); // CHEA
    mix(world.cheats.zeroClearance ? 1 : 0);
    mix(world.cheats.noMoney ? 1 : 0);
    mix(world.cheats.freezeWeather ? 1 : 0);
    mix(world.cheats.timeOfDayFreeze);
  }
  return h >>> 0;
}
