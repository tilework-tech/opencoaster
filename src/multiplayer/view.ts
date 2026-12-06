import type { Command } from '../sim/core/commands';
import { createFeedback } from '../sim/core/feedback';
import { BALLOON_RELEASE_STRIDE } from '../sim/guests/balloon-releases';
import {
  GUEST_DETAIL_STRIDE,
  RIDE_INFO_STRIDE,
  SNAPSHOT_STRIDE,
  STAFF_STAT_STRIDE,
  TRACK_LINK_STRIDE,
} from '../worker/snapshot';
import type { Snapshot, SnapshotLayer } from '../worker/snapshot';
import type { ZooView } from '../worker/zoo-snapshot';
import type { MapMessage } from '../worker/protocol';
import { encode } from './serialization';
import { ANIMAL_INFO_STRIDE } from '../worker/animal-snapshot';
import { isOptimisticCommand, projectOptimistic } from './optimistic';
import type { OptimisticAudioCue, PendingOptimisticCommand } from './optimistic';

const CROWD_SAMPLE = 128;
const LITTER_SAMPLE = 256;
const VEHICLE_SAMPLE = 512;

export interface ParkStatus {
  name: string;
  paused: boolean;
  scenarioId?: string;
  parkEpoch?: number;
}

export interface View {
  map: MapMessage;
  snapshot: Snapshot;
  guestCount: number;
  status: ParkStatus;
}

type MapColumn =
  | 'heights'
  | 'surface'
  | 'terrain'
  | 'slope'
  | 'waterLevel'
  | 'ownership'
  | 'pathElements'
  | 'sceneryElements';
const columns: MapColumn[] = [
  'heights',
  'surface',
  'terrain',
  'slope',
  'waterLevel',
  'ownership',
  'pathElements',
  'sceneryElements',
];

type MapDelta = Pick<
  MapMessage,
  'entranceX' | 'entranceY' | 'pathCount' | 'sceneryCount' | 'scenerySignText'
> & {
  columns: Partial<Record<MapColumn, { length: number; tail: number; runs: [number, number[]][] }>>;
};

export interface ViewUpdate {
  revision: number;
  base: number;
  /** True when the host loaded a different park/scenario, requiring a clean guest reset. */
  parkReplaced?: boolean;
  map?: MapMessage;
  mapDelta?: MapDelta;
  snapshot: Partial<Snapshot>;
  guestCount: number;
  status: ParkStatus;
  /** Highest guest command request ID already reflected in this authoritative view for this peer. */
  ackedRequestId?: number;
}

function layer(value: SnapshotLayer, max = value.count, stride = SNAPSHOT_STRIDE): SnapshotLayer {
  const count = Math.min(value.count, max);
  return { count, data: value.data.slice(0, count * stride) };
}

function crowd(source: Snapshot) {
  const count = Math.min(source.guests.count, CROWD_SAMPLE);
  const guests: SnapshotLayer = { count, data: new Int32Array(count * SNAPSHOT_STRIDE) };
  const guestDetails = new Int32Array(count * GUEST_DETAIL_STRIDE);
  const guestIds = new Int32Array(count);
  for (let row = 0; row < count; row++) {
    const index = Math.floor((row * source.guests.count) / count);
    const position = index * SNAPSHOT_STRIDE;
    const detail = index * GUEST_DETAIL_STRIDE;
    guests.data.set(
      source.guests.data.subarray(position, position + SNAPSHOT_STRIDE),
      row * SNAPSHOT_STRIDE,
    );
    guestDetails.set(
      source.guestDetails.subarray(detail, detail + GUEST_DETAIL_STRIDE),
      row * GUEST_DETAIL_STRIDE,
    );
    guestIds[row] = source.guestIds[index]!;
  }
  return { guests, guestDetails, guestIds };
}

/** Copy live rows before SimClient recycles their worker buffers. */
export function captureView(map: MapMessage, source: Snapshot, status: ParkStatus): View {
  const staff = layer(source.staff);
  const animals = layer(source.animals);
  const snapshot: Snapshot = {
    ...source,
    ...crowd(source),
    releasedBalloons: layer(
      source.releasedBalloons,
      source.releasedBalloons.count,
      BALLOON_RELEASE_STRIDE,
    ),
    staff,
    animals,
    animalIds: source.animalIds.slice(0, animals.count),
    animalInfo: source.animalInfo.slice(0, animals.count * ANIMAL_INFO_STRIDE),
    staffIds: source.staffIds.slice(0, staff.count),
    staffOrders: source.staffOrders.slice(0, staff.count),
    staffStats: source.staffStats.slice(0, staff.count * STAFF_STAT_STRIDE),
    patrolAreaIds: source.patrolAreaIds.slice(0, staff.count),
    patrolAreas: source.patrolAreas.slice(0, patrolEnd(source, staff.count)),
    vehicles: layer(source.vehicles, VEHICLE_SAMPLE),
    vehicleAudio: source.vehicleAudio.slice(0, Math.min(source.vehicles.count, VEHICLE_SAMPLE)),
    vehicleAudioStyle: source.vehicleAudioStyle?.slice(
      0,
      Math.min(source.vehicles.count, VEHICLE_SAMPLE),
    ),
    cars: layer(source.cars, VEHICLE_SAMPLE),
    litter: layer(source.litter, LITTER_SAMPLE),
    rides: layer(source.rides),
    tracks: layer(source.tracks),
    trackLinks: source.trackLinks.slice(0, source.tracks.count * TRACK_LINK_STRIDE),
    rideInfo: source.rideInfo.slice(0, source.rides.count * RIDE_INFO_STRIDE),
    buildable: source.buildable.slice(0, map.width * map.height),
    grounds: source.grounds.slice(0, map.width * map.height),
    weather: { ...source.weather },
    park: { ...source.park },
    scenario: {
      ...source.scenario,
      objective: source.scenario.objective ? { ...source.scenario.objective } : null,
      restrictions: {
        ...source.scenario.restrictions,
        ...(source.scenario.restrictions.forbiddenRideTypeIds
          ? { forbiddenRideTypeIds: source.scenario.restrictions.forbiddenRideTypeIds.slice() }
          : {}),
      },
    },
    economy: {
      ...source.economy,
      activeCampaigns: source.economy.activeCampaigns.map((c) => ({ ...c })),
      thisMonth: source.economy.thisMonth.slice(),
      lastMonth: source.economy.lastMonth.slice(),
      pastMonths: source.economy.pastMonths.map((month) => month.slice()),
      pastParkMetrics: source.economy.pastParkMetrics.map((metric) =>
        metric ? { ...metric } : null,
      ),
      ratingFactors: source.economy.ratingFactors.slice(),
    },
    research: {
      ...source.research,
      unlockedRides: source.research.unlockedRides.slice(),
      lockedSceneryThemes: source.research.lockedSceneryThemes.slice(),
    },
    ...(source.zoo
      ? {
          zoo: {
            ...source.zoo,
            exhibitOf: source.zoo.exhibitOf.slice(),
          },
        }
      : {}),
    audioEvents: source.audioEvents.filter((event) => event.type !== 'register'),
    feedback: createFeedback(),
  };
  return { map, snapshot, guestCount: source.guests.count, status: { ...status } };
}

function patrolEnd(snapshot: Snapshot, staff: number): number {
  let used = 0;
  for (let i = 0; i < staff; i++) used = Math.max(used, snapshot.patrolAreaIds[i]!);
  return used * snapshot.patrolWordsPerArea;
}

function diffMap(before: MapMessage, map: MapMessage): MapDelta {
  const delta: MapDelta = {
    entranceX: map.entranceX,
    entranceY: map.entranceY,
    pathCount: map.pathCount,
    sceneryCount: map.sceneryCount,
    scenerySignText: map.scenerySignText,
    columns: {},
  };
  for (const key of columns) {
    const old = before[key];
    const next = map[key];
    let tail = 0;
    if (next.length !== old.length) {
      // Element rows are tile-ordered. Insertion and removal shift the unchanged rows after them.
      const shared = Math.min(next.length, old.length);
      while (tail < shared && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
    }
    const end = next.length - tail;
    const runs: [number, number[]][] = [];
    for (let i = 0; i < end;) {
      if (old[i] === next[i]) {
        i++;
        continue;
      }
      const start = i;
      while (i < end && old[i] !== next[i]) i++;
      runs.push([start, Array.from(next.subarray(start, i))]);
    }
    if (runs.length || old.length !== next.length) {
      // Highly scattered changes can be smaller as one replacement run.
      const values = runs.reduce((count, [, run]) => count + run.length + 3, 0);
      delta.columns[key] = {
        length: next.length,
        tail,
        runs: values > end ? [[0, Array.from(next.subarray(0, end))]] : runs,
      };
    }
  }
  return delta;
}

function applyMap(map: MapMessage, delta: MapDelta): MapMessage {
  const { columns: patches, scenerySignText, ...metadata } = delta;
  const result = { ...map, ...metadata, scenerySignText };
  for (const key of columns) {
    const patch = patches[key];
    if (!patch) continue;
    const prior = map[key];
    const tiles = map.width * map.height;
    const expected =
      key === 'pathElements'
        ? delta.pathCount * 6
        : key === 'sceneryElements'
          ? delta.sceneryCount * 5
          : tiles;
    if (
      !Number.isSafeInteger(patch.length) ||
      patch.length < 0 ||
      patch.length !== expected ||
      patch.length > tiles * 12 ||
      !Number.isSafeInteger(patch.tail) ||
      patch.tail < 0 ||
      patch.tail > Math.min(prior.length, patch.length) ||
      patch.runs.length > patch.length + 1
    ) {
      throw new Error('Invalid park map delta.');
    }
    const next =
      key === 'pathElements' || key === 'sceneryElements'
        ? new Int32Array(patch.length)
        : new Uint8Array(patch.length);
    const end = patch.length - patch.tail;
    next.set(prior.subarray(0, end));
    if (patch.tail) next.set(prior.subarray(prior.length - patch.tail), end);
    for (const [start, values] of patch.runs) {
      if (!Number.isSafeInteger(start) || start < 0 || start + values.length > end) {
        throw new Error('Invalid park map span.');
      }
      next.set(values, start);
    }
    Object.assign(result, { [key]: next });
  }
  return result;
}

function isNumberColumn(
  value: unknown,
): value is Uint8Array | Uint16Array | Uint32Array | Int32Array {
  return (
    value instanceof Uint8Array ||
    value instanceof Uint16Array ||
    value instanceof Uint32Array ||
    value instanceof Int32Array
  );
}

function isSnapshotLayer(value: unknown): value is SnapshotLayer {
  return (
    typeof value === 'object' &&
    value !== null &&
    'count' in value &&
    'data' in value &&
    typeof (value as SnapshotLayer).count === 'number' &&
    (value as SnapshotLayer).data instanceof Int32Array
  );
}

function unchanged(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (isNumberColumn(before) && isNumberColumn(after)) {
    if (before.length !== after.length) return false;
    for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) return false;
    return true;
  }
  if (isSnapshotLayer(before) && isSnapshotLayer(after)) {
    if (before.count !== after.count) return false;
    const len = before.count * SNAPSHOT_STRIDE;
    const a = before.data;
    const b = after.data;
    if (a.length < len || b.length < len) return a.length === b.length;
    for (let i = 0; i < len; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  return encode(before) === encode(after);
}

function unchangedZoo(before: ZooView | undefined, after: ZooView | undefined): boolean {
  if (!before || !after) return before === after;
  const { exhibitOf: priorTiles, ...prior } = before;
  const { exhibitOf: nextTiles, ...next } = after;
  const sameGeometry =
    (prior.geometryRevision !== undefined && prior.geometryRevision === next.geometryRevision) ||
    unchanged(priorTiles, nextTiles);
  return sameGeometry && unchanged(prior, next);
}

function checkMap(map: MapMessage): void {
  const { width, height, pathCount, sceneryCount } = map;
  const tiles = width * height;
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    width > 512 ||
    !Number.isSafeInteger(height) ||
    height < 1 ||
    height > 512 ||
    !Number.isSafeInteger(pathCount) ||
    pathCount < 0 ||
    !Number.isSafeInteger(sceneryCount) ||
    sceneryCount < 0 ||
    pathCount + sceneryCount > Math.max(64, tiles * 2) ||
    !(map.pathElements instanceof Int32Array) ||
    map.pathElements.length !== pathCount * 6 ||
    !(map.sceneryElements instanceof Int32Array) ||
    map.sceneryElements.length !== sceneryCount * 5 ||
    [map.heights, map.surface, map.terrain, map.slope, map.waterLevel, map.ownership].some(
      (column) => !(column instanceof Uint8Array) || column.length !== tiles,
    )
  ) {
    throw new Error('Invalid park map.');
  }
}

export function isParkReplaced(previous: View, current: View): boolean {
  return (
    previous.map.width !== current.map.width ||
    previous.map.height !== current.map.height ||
    (previous.snapshot.visualEpoch ?? 0) !== (current.snapshot.visualEpoch ?? 0) ||
    previous.status.name !== current.status.name ||
    (previous.status.scenarioId ?? '') !== (current.status.scenarioId ?? '') ||
    (previous.status.parkEpoch ?? 0) !== (current.status.parkEpoch ?? 0)
  );
}

export function diffView(
  revision: number,
  previous: View | null,
  current: View,
  ackedRequestId?: number,
  forceParkReplaced = false,
): ViewUpdate {
  const { map, guestCount, status } = current;
  const replaced = forceParkReplaced || (previous !== null && isParkReplaced(previous, current));
  const effectivePrevious = replaced ? null : previous;
  const snapshot: Partial<Snapshot> = {};
  for (const key of Object.keys(current.snapshot) as Array<keyof Snapshot>) {
    const value = current.snapshot[key];
    const same =
      effectivePrevious &&
      (key === 'zoo'
        ? unchangedZoo(effectivePrevious.snapshot.zoo, current.snapshot.zoo)
        : unchanged(effectivePrevious.snapshot[key], value));
    if (!same) {
      Object.assign(snapshot, { [key]: value });
    }
  }
  const update: ViewUpdate = {
    revision,
    base: effectivePrevious ? revision - 1 : 0,
    ...(replaced ? { parkReplaced: true } : {}),
    snapshot,
    guestCount,
    status,
    ...(!replaced && ackedRequestId !== undefined && ackedRequestId > 0 ? { ackedRequestId } : {}),
  };
  if (!effectivePrevious) update.map = map;
  else if (map !== effectivePrevious.map) update.mapDelta = diffMap(effectivePrevious.map, map);
  return update;
}

export interface OptimisticReplicaView {
  map: MapMessage | null;
  snapshot: Snapshot;
  audioCue: OptimisticAudioCue | null;
}

export class Replica {
  private revision = 0;
  private snapshot: Snapshot | null = null;
  private map: MapMessage | null = null;
  private optimistic: PendingOptimisticCommand[] = [];
  private hadOptimisticMap = false;

  get pendingOptimisticCount(): number {
    return this.optimistic.length;
  }

  get authoritativeMap(): MapMessage | null {
    return this.map;
  }

  get authoritativeSnapshot(): Snapshot | null {
    return this.snapshot;
  }

  apply(update: ViewUpdate) {
    if (!Number.isSafeInteger(update.revision) || update.revision <= this.revision) return null;
    if (update.base !== 0 && (update.base !== this.revision || !this.snapshot || !this.map))
      return null;
    const map =
      update.map ?? (this.map && update.mapDelta ? applyMap(this.map, update.mapDelta) : null);
    if (update.base === 0 && !update.map) return null;
    if (map) checkMap(map);
    const replaced =
      Boolean(update.parkReplaced) ||
      (update.base === 0 &&
        this.map !== null &&
        update.map !== undefined &&
        (this.map.width !== update.map.width || this.map.height !== update.map.height));
    if (replaced) {
      this.optimistic = [];
      this.hadOptimisticMap = false;
    }
    this.map = map ?? this.map;
    this.snapshot = { ...(update.base ? this.snapshot : null), ...update.snapshot } as Snapshot;
    this.revision = update.revision;

    const acked = update.ackedRequestId ?? 0;
    if (acked > 0 && this.optimistic.length > 0) {
      this.optimistic = this.optimistic.filter((entry) => entry.id > acked);
    }

    if (this.optimistic.length > 0 && this.map && this.snapshot) {
      const projected = projectOptimistic(this.map, this.snapshot, this.optimistic);
      const mapOut = map || projected.mapChanged || this.hadOptimisticMap ? projected.map : null;
      this.hadOptimisticMap = projected.mapChanged;
      return {
        map: mapOut,
        snapshot: projected.snapshot,
        guestCount: update.guestCount,
        status: update.status,
        parkReplaced: replaced,
      };
    }

    const restoreMap = this.hadOptimisticMap ? this.map : null;
    this.hadOptimisticMap = false;
    return {
      map: map ?? restoreMap,
      snapshot: this.snapshot,
      guestCount: update.guestCount,
      status: update.status,
      parkReplaced: replaced,
    };
  }

  addOptimistic(id: number, command: Command, expires?: number): OptimisticReplicaView | null {
    if (!this.map || !this.snapshot || !isOptimisticCommand(command)) return null;
    this.optimistic.push({ id, command, expires });
    const projected = projectOptimistic(this.map, this.snapshot, this.optimistic);
    const mapOut = projected.mapChanged || this.hadOptimisticMap ? projected.map : null;
    this.hadOptimisticMap = projected.mapChanged;
    return {
      map: mapOut,
      snapshot: projected.snapshot,
      audioCue: projected.lastCue,
    };
  }

  removeOptimistic(id: number): OptimisticReplicaView | null {
    const idx = this.optimistic.findIndex((entry) => entry.id === id);
    if (idx < 0 || !this.map || !this.snapshot) return null;
    this.optimistic.splice(idx, 1);
    return this.reprojectCurrent();
  }

  pruneExpiredOptimistic(now: number): OptimisticReplicaView | null {
    if (this.optimistic.length === 0 || !this.map || !this.snapshot) return null;
    const before = this.optimistic.length;
    this.optimistic = this.optimistic.filter(
      (entry) => entry.expires === undefined || now < entry.expires,
    );
    if (this.optimistic.length === before) return null;
    return this.reprojectCurrent();
  }

  clearOptimistic(): OptimisticReplicaView | null {
    if (this.optimistic.length === 0) return null;
    this.optimistic = [];
    if (!this.map || !this.snapshot) {
      this.hadOptimisticMap = false;
      return null;
    }
    const restoreMap = this.hadOptimisticMap ? this.map : null;
    this.hadOptimisticMap = false;
    return { map: restoreMap, snapshot: this.snapshot, audioCue: null };
  }

  private reprojectCurrent(): OptimisticReplicaView {
    const baseMap = this.map!;
    const baseSnapshot = this.snapshot!;
    if (this.optimistic.length === 0) {
      const restoreMap = this.hadOptimisticMap ? baseMap : null;
      this.hadOptimisticMap = false;
      return { map: restoreMap, snapshot: baseSnapshot, audioCue: null };
    }
    const projected = projectOptimistic(baseMap, baseSnapshot, this.optimistic);
    const mapOut = projected.mapChanged || this.hadOptimisticMap ? projected.map : null;
    this.hadOptimisticMap = projected.mapChanged;
    return { map: mapOut, snapshot: projected.snapshot, audioCue: null };
  }
}
