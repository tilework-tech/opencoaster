import { TILE_UNITS } from '../sim/core/constants';
import { zooResearchName } from '../sim/research/zoo-research';
import { sceneryResearchName } from '../sim/research/scenery-research';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import { RideState } from '../sim/rides/ride-store';
import { ScenarioStatus } from '../sim/scenario/scenario';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import type { MessageCategory } from './messages';

export interface NewsTarget {
  rideId?: number;
  animalId?: number;
  x: number;
  y: number;
}

export interface NewsItem {
  id: number;
  category: MessageCategory;
  tick: number;
  text: string;
  /** Where the camera should go when the player clicks the message. */
  target?: NewsTarget;
}

const GUEST_MILESTONE = 100;
/** Lost guests at which the park warns that guests cannot find their way. */
const LOST_GUESTS_WARNING = 5;

/** Turns successive snapshots into the park's news messages (breakdowns, openings, milestones). */
export class NewsTracker {
  /** Newest first. */
  readonly history: NewsItem[] = [];
  private lastTick = -1;
  private rides = new Map<number, number>();
  private guestMilestone = 0;
  private status: ScenarioStatus = ScenarioStatus.Active;
  private weather = 0;
  private lostWarning = false;
  private nextId = 1;
  private primed = false;
  private awardKeys = new Set<string>();
  private lockedScenery = new Set<number>();
  private unlockedItems = new Set<number>();

  constructor(private readonly capacity = 50) {}

  /** Returns the messages this snapshot produced; the first snapshot only sets the baseline. */
  observe(snapshot: Snapshot): NewsItem[] {
    if (snapshot.tick < this.lastTick) this.reset();
    this.lastTick = snapshot.tick;
    const fresh: NewsItem[] = [];
    const say = (category: MessageCategory, text: string, target?: NewsTarget): void => {
      fresh.push({ id: this.nextId++, category, tick: snapshot.tick, text, target });
    };

    const crashedRideIds = new Set<number>();
    for (const award of snapshot.parkNews) {
      const key = `${award.tick}:${award.awardId}:${award.text}`;
      if (this.primed && !this.awardKeys.has(key) && award.awardId >= 20_000) {
        crashedRideIds.add(award.awardId - 20_000);
      }
    }

    const rideCoords = new Map<number, { x: number; y: number }>();
    const seen = new Map<number, number>();
    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const id = snapshot.rideInfo[o + RideInfo.Id];
      const state = snapshot.rideInfo[o + RideInfo.State];
      const x = snapshot.rideInfo[o + RideInfo.RideX];
      const y = snapshot.rideInfo[o + RideInfo.RideY];
      rideCoords.set(id, { x, y });
      seen.set(id, state);
      if (!this.primed) continue;
      const name = `${RIDE_CATALOG[snapshot.rideInfo[o + RideInfo.Type] as keyof typeof RIDE_CATALOG]?.name ?? 'Ride'} ${id + 1}`;
      const target = { rideId: id, x, y };
      const before = this.rides.get(id);
      if (before === undefined) say('ride', `${name} has been built`, target);
      else if (before !== RideState.Broken && state === RideState.Broken && !crashedRideIds.has(id))
        say('ride', `${name} has broken down`, target);
      else if (before === RideState.Broken && state !== RideState.Broken)
        say('ride', `${name} is back in service`, target);
    }
    this.rides = seen;

    const unlockedItems = new Set<number>();
    const newlyUnlockedRides: string[] = [];
    for (let id = 0; id < snapshot.research.unlockedRides.length; id++) {
      if (!snapshot.research.unlockedRides[id]) continue;
      unlockedItems.add(id);
      if (!this.primed || this.unlockedItems.has(id)) continue;
      const name = RIDE_CATALOG[id as keyof typeof RIDE_CATALOG]?.name;
      if (name) newlyUnlockedRides.push(name);
    }
    this.unlockedItems = unlockedItems;
    const lockedScenery = new Set([
      ...snapshot.research.lockedSceneryThemes,
      ...(snapshot.zoo?.lockedResearchIds ?? []),
    ]);
    const newlyUnlockedOther: Array<{ category: MessageCategory; text: string }> = [];
    if (this.primed) {
      for (const id of this.lockedScenery) {
        if (lockedScenery.has(id)) continue;
        const name = sceneryResearchName(id);
        const zooName = zooResearchName(id);
        if (name)
          newlyUnlockedOther.push({
            category: 'park',
            text: `New scenery theme now available: ${name}`,
          });
        else if (zooName && snapshot.scenario.zooEnabled)
          newlyUnlockedOther.push({ category: 'park', text: `Now available: ${zooName}` });
      }
    }
    this.lockedScenery = lockedScenery;
    if (newlyUnlockedRides.length + newlyUnlockedOther.length > 3) {
      say('park', 'All rides, scenery & zoo items are now unlocked');
    } else {
      for (const name of newlyUnlockedRides)
        say('ride', `New ride/attraction now available: ${name}`);
      for (const item of newlyUnlockedOther) say(item.category, item.text);
    }

    const milestone = Math.floor(snapshot.guests.count / GUEST_MILESTONE) * GUEST_MILESTONE;
    if (this.primed && milestone > this.guestMilestone && milestone > 0)
      say('guest', `Your park now has ${milestone} guests`);
    this.guestMilestone = milestone;

    if (this.primed && snapshot.scenario.status !== this.status) {
      if (snapshot.scenario.status === ScenarioStatus.Won) say('park', 'Objective achieved');
      else if (snapshot.scenario.status === ScenarioStatus.Lost) say('park', 'Objective failed');
    }
    this.status = snapshot.scenario.status;

    if (this.primed && snapshot.weather.kind !== this.weather) {
      const text = [
        'The sun has come out',
        'It has turned cloudy',
        'It has started to rain',
        'A storm is approaching',
      ][snapshot.weather.kind];
      if (text) say('park', text);
    }
    this.weather = snapshot.weather.kind;

    const lostWarning = snapshot.economy.lostGuests >= LOST_GUESTS_WARNING;
    if (this.primed && lostWarning && !this.lostWarning) {
      const target =
        snapshot.park.entranceX >= 0 && snapshot.park.entranceY >= 0
          ? { x: snapshot.park.entranceX, y: snapshot.park.entranceY }
          : undefined;
      say(
        'park',
        "Guests can't find their way around. Connect the entrance to the rides with footpath.",
        target,
      );
    }
    this.lostWarning = lostWarning;

    const animalCoords = new Map<number, { x: number; y: number }>();
    for (let i = 0; i < snapshot.animals.count; i++) {
      const id = snapshot.animalIds[i];
      if (id === undefined) continue;
      const o = i * SNAPSHOT_STRIDE;
      animalCoords.set(id, {
        x: Math.floor((snapshot.animals.data[o] ?? 0) / TILE_UNITS),
        y: Math.floor((snapshot.animals.data[o + 1] ?? 0) / TILE_UNITS),
      });
    }

    const awardKeys = new Set<string>();
    for (const award of snapshot.parkNews) {
      const key = `${award.tick}:${award.awardId}:${award.text}`;
      awardKeys.add(key);
      if (this.primed && !this.awardKeys.has(key)) {
        let target: NewsTarget | undefined;
        if (award.awardId >= 20_000) {
          const rideId = award.awardId - 20_000;
          const pos = rideCoords.get(rideId);
          if (pos) target = { rideId, x: pos.x, y: pos.y };
        } else if (award.awardId < 0) {
          const animalId = Math.floor((-award.awardId - 1) / 8);
          const pos = animalCoords.get(animalId);
          if (pos) target = { animalId, x: pos.x, y: pos.y };
        }
        const category: MessageCategory =
          award.awardId >= 20_000
            ? 'ride'
            : award.awardId >= 10_000
              ? 'guest'
              : award.awardId < 0
                ? 'park'
                : 'award';
        say(category, award.text, target);
      }
    }
    this.awardKeys = awardKeys;

    this.primed = true;
    for (const item of fresh) this.history.unshift(item);
    this.history.length = Math.min(this.history.length, this.capacity);
    return fresh;
  }

  /** Drops one message from the history, as the player does from the Recent Messages window. */
  remove(id: number): void {
    const index = this.history.findIndex((item) => item.id === id);
    if (index >= 0) this.history.splice(index, 1);
  }

  clear(): void {
    this.history.length = 0;
  }

  private reset(): void {
    this.primed = false;
    this.awardKeys = new Set();
    this.unlockedItems = new Set();
    this.lockedScenery = new Set();
    this.rides = new Map();
    this.guestMilestone = 0;
    this.status = ScenarioStatus.Active;
    this.weather = 0;
    this.lostWarning = false;
  }
}
