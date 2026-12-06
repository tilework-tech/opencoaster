import type { World } from '../core/world';
import { isSceneryAnchor, SCENERY_BY_ID } from '../map/scenery';
import { ElementType } from '../map/tile-map';
import { refreshRideQueueConnections } from '../rides/ride-commands';
import {
  barrierCondition,
  barrierDefinition,
  barrierIsGate,
  FULL_BARRIER_CONDITION,
  gateIsOpen,
  isWalkThroughGateData,
  withBarrierCondition,
  withGateState,
} from './barriers';
import { refreshExhibits } from './exhibits';
import type { KeeperAccess, KeeperGate, RepairableBarrier } from './keeper-access';

const NO_BARRIERS: readonly RepairableBarrier[] = [];
const NO_FEEDERS: readonly number[] = [];

class MapKeeperAccess implements KeeperAccess {
  private mapRevision = -1;
  private exhibitRevision: number | undefined;
  private index: World['exhibits'] | undefined;
  private readonly entrances: KeeperGate[] = [];
  private gateElements = new WeakMap<KeeperGate, number>();
  private readonly feeders = new Map<number, number[]>();
  private readonly repairs = new Map<number, RepairableBarrier[]>();
  private readonly walls = new Map<number, number>();

  constructor(private readonly world: World) {}

  gates(): readonly KeeperGate[] {
    this.refresh();
    return this.entrances;
  }

  feederTiles(exhibitId: number): readonly number[] {
    this.refresh();
    return this.feeders.get(exhibitId) ?? NO_FEEDERS;
  }

  barriersAt(pathTile: number): readonly RepairableBarrier[] {
    this.refresh();
    return this.repairs.get(pathTile) ?? NO_BARRIERS;
  }

  setGatePassage(gate: KeeperGate, open: boolean): void {
    const wall = this.gateElements.get(gate);
    if (wall === undefined) return;
    const { elData } = this.world.map;
    if (isWalkThroughGateData(elData[wall]!)) return;
    // The caller restores this flag before returning to the simulation. Keep the path and exhibit
    // caches at their closed-gate revisions throughout the crossing.
    elData[wall] = withGateState(elData[wall], true, open);
  }

  repairBarrier(id: number): void {
    const tile = this.walls.get(id);
    if (tile === undefined) return;
    const { map } = this.world;
    const pathVersion = map.pathVersion;
    map.setBarrierData(tile, id, withBarrierCondition(map.elData[id], FULL_BARRIER_CONDITION));
    if (map.pathVersion !== pathVersion) {
      refreshRideQueueConnections(this.world);
      refreshExhibits(this.world);
    }
  }

  private addApproach(wall: number, pathTile: number, insideTile: number, direction: number): void {
    const { map, exhibits } = this.world;
    const path = map.pathElement(pathTile, -1);
    if (path < 0 || map.isQueue(pathTile)) return;
    const level = map.pathEdgeHeight(path, direction);
    if (level < map.elBase[wall] || level >= map.elClear[wall]) return;
    const data = map.elData[wall];
    const condition = barrierCondition(data);
    if (condition < FULL_BARRIER_CONDITION) {
      const barrier = { id: wall, condition };
      const row = this.repairs.get(pathTile);
      if (row) row.push(barrier);
      else this.repairs.set(pathTile, [barrier]);
    }
    const isWalkThrough = isWalkThroughGateData(data);
    if (
      insideTile < 0 ||
      (!barrierIsGate(data) && !isWalkThrough) ||
      gateIsOpen(data) ||
      condition === 0
    )
      return;
    const exhibitId = exhibits.exhibitOf(insideTile);
    if (exhibitId === 0 || Math.abs(map.heights[insideTile] - level) > 1) return;
    const gate = { exhibitId, pathTile, insideTile };
    this.entrances.push(gate);
    this.gateElements.set(gate, wall);
  }

  private refresh(): void {
    const { map, exhibits } = this.world;
    if (
      this.mapRevision === map.revision &&
      this.index === exhibits &&
      this.exhibitRevision === exhibits.revision
    )
      return;
    this.mapRevision = map.revision;
    this.index = exhibits;
    this.exhibitRevision = exhibits.revision;
    this.entrances.length = 0;
    this.gateElements = new WeakMap();
    this.feeders.clear();
    this.repairs.clear();
    this.walls.clear();
    const missingStock = new Set(this.world.keepers.food.keys());
    for (let tile = 0; tile < map.heights.length; tile++) {
      for (let e = map.firstElement(tile); e >= 0; e = map.nextElement(e)) {
        const type = map.elType[e];
        const data = map.elData[e];
        if (type === ElementType.Wall && barrierDefinition(data)) {
          const direction = map.elFlags[e] & 3;
          const neighbor = map.neighbor(tile, direction);
          this.walls.set(e, tile);
          this.addApproach(e, tile, neighbor, direction);
          if (neighbor >= 0) this.addApproach(e, neighbor, tile, direction ^ 2);
        } else if (
          isSceneryAnchor(type, map.elFlags[e]) &&
          SCENERY_BY_ID[data]?.habitat === 'feeder'
        ) {
          missingStock.delete(tile);
          const id = exhibits.exhibitOf(tile);
          if (id <= 0) continue;
          const row = this.feeders.get(id);
          if (!row) this.feeders.set(id, [tile]);
          else if (row[row.length - 1] !== tile) row.push(tile);
        }
      }
    }
    for (const tile of missingStock) this.world.keepers.food.delete(tile);
  }
}

const adapters = new WeakMap<World, MapKeeperAccess>();

export function keeperAccessFor(world: World): KeeperAccess | undefined {
  if (world.exhibits.keeperAccess) return world.exhibits.keeperAccess;
  // A map-derived exhibit index publishes its region tiles. Fixture indexes can supply their own
  // keeper access, or opt out by publishing neither interface.
  if (!world.exhibits.tiles) return undefined;
  let access = adapters.get(world);
  if (!access) {
    access = new MapKeeperAccess(world);
    adapters.set(world, access);
  }
  return access;
}
