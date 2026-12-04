import type { System } from '../core/system';
import type { World } from '../core/world';
import { TILE_UNITS, Z_STEP } from '../core/constants';
import { resolveGraph } from '../pathfinding/graph';
import { networkFor } from '../pathfinding/network';
import {
  isReachable,
  nextDirection,
  shortestPathDirection,
  DEFAULT_STAFF_OPTS,
} from '../pathfinding/navigate';
import type { PatrolMask } from '../pathfinding/navigate';
import type { NavOptions } from '../pathfinding/navigate';
import { isRideInspectionDue } from '../rides/ride-operations';
import {
  markMechanicHeading,
  rideServiceX,
  rideServiceY,
  serviceRide,
} from '../rides/ride-maintenance';
import {
  calledRideForMechanic,
  mechanicCanService,
  mechanicServiceTile,
} from './mechanic-dispatch';
import { MOW_TILE_DELAY, StaffKind, StaffOrder, StaffTask } from './staff-store';
import {
  DIR_DX,
  DIR_DY,
  ElementType,
  isPathElementBroken,
  PATH_KEPT_BITS,
  PathFlag,
} from '../map/tile-map';
import { RideState } from '../rides/ride-store';
import { growGrounds, mowGrass, needsMowing, needsWatering, waterFlowerBed } from './grounds';
import { ENTERTAINER_WAVE_ROLL, entertainNearbyGuests } from './entertainer';
import { GuestState } from '../guests/guest-store';
import { barrierRepairTarget, updateKeeper } from '../zoo/keepers';

const STAFF_UPDATE_STRIDE = 16;

function patrolAllows(patrol: PatrolMask, tile: number): boolean {
  return patrol instanceof Uint8Array ? patrol[tile] !== 0 : patrol.contains(tile);
}
/** Staff energy is set when they are hired and never changes. */
export const STAFF_ENERGY = 96;
/** Walking guests within three tiles that slow a security guard down. */
export const SECURITY_CROWD_COUNT = 20;
const SECURITY_CROWD_RADIUS_TILES = 3;
const SECURITY_CROWD_STRIDE = 128;

/**
 * World units a worker advances in one update. Energy is a fraction of 256 steps per tick, each a
 * 32nd of a tile, over the 16-tick update stride; slowed walkers cover half.
 */
export function staffStepUnits(energy: number, slowed: boolean): number {
  const full = (energy * STAFF_UPDATE_STRIDE * (TILE_UNITS / 32)) >> 8;
  return slowed ? full >> 1 : full;
}
const GARDEN_SEARCH_RADIUS = 10;
const WANDER_STRIDE = 80;
/** Idle workers wander to tiles within this many tiles of where they stand. */
const WANDER_RADIUS_TILES = 3;
const WANDER_NEAR_ATTEMPTS = 12;
export const HANDYMAN_SWEEP_RADIUS_TILES = 3;
const HANDYMAN_IGNORE_NORMAL_PATH_ROLL = 6553;
const HANDYMAN_IGNORE_QUEUE_ROLL = 58982;

function moveStaff(
  world: World,
  slot: number,
  patrol: PatrolMask,
  walkableTiles: Int32Array,
  walkableCount: number,
  navOptions: NavOptions,
  navPatrol: PatrolMask | null = patrol,
  sweepNode = -1,
  manualCall = false,
): void {
  const staff = world.staff.cols;
  const map = world.map;
  const x = (staff.x[slot] / TILE_UNITS) | 0;
  const y = (staff.y[slot] / TILE_UNITS) | 0;
  const tile = map.index(x, y);
  const from = map.walkNode(tile, staff.z[slot]);
  const upperPath = from !== tile;
  const targetTile = map.index(staff.targetX[slot], staff.targetY[slot]);
  const target = upperPath && !manualCall ? map.walkNode(targetTile, staff.z[slot]) : targetTile;
  navOptions.patrol = navPatrol;
  const dir = manualCall
    ? shortestPathDirection(world, from, target, navPatrol)
    : nextDirection(world, from, sweepNode >= 0 ? sweepNode : target, world.rng, navOptions);
  if (dir < 0) {
    if (upperPath) return;
    // A worker off the paths is put on the network guests enter by when it can be, never on a
    // cut-off stretch of path; one already on a path stays on its own network.
    const graph = resolveGraph(map);
    const net = networkFor(graph);
    const gate =
      world.park.entranceX >= 0 ? map.index(world.park.entranceX, world.park.entranceY) : -1;
    const gateComponent =
      graph.edgeMask(from) === 0 && gate >= 0 && map.isWalkable(gate) ? net.component(gate) : -1;
    const keeperComponent =
      staff.kind[slot] === StaffKind.Zookeeper &&
      !patrolAllows(patrol, from) &&
      graph.edgeMask(from) !== 0
        ? net.component(from)
        : -1;
    let best = -1;
    let bestJoined = false;
    let distance = 0x7fffffff;
    for (let i = 0; i < walkableCount; i++) {
      const tile = walkableTiles[i];
      if (!patrolAllows(patrol, tile)) continue;
      if (manualCall && !isReachable(world, tile, target, navPatrol)) continue;
      if (
        keeperComponent >= 0 &&
        (net.component(tile) !== keeperComponent || net.isSourceOnly(tile))
      )
        continue;
      const joined = gateComponent >= 0 && net.component(tile) === gateComponent;
      if (bestJoined && !joined) continue;
      const d = Math.abs((tile % map.width) - x) + Math.abs(((tile / map.width) | 0) - y);
      if (d < distance || (joined && !bestJoined)) {
        best = tile;
        bestJoined = joined;
        distance = d;
      }
    }
    if (best < 0) return;
    const bx = best % map.width;
    const by = (best / map.width) | 0;
    staff.x[slot] = bx * TILE_UNITS + (TILE_UNITS >> 1);
    staff.y[slot] = by * TILE_UNITS + (TILE_UNITS >> 1);
    staff.z[slot] = map.heightAt(
      bx * TILE_UNITS + (TILE_UNITS >> 1),
      by * TILE_UNITS + (TILE_UNITS >> 1),
    );
    return;
  }
  const step = staffStepUnits(STAFF_ENERGY, staff.walkSlow[slot] !== 0);
  const dx = dir === 0 ? step : dir === 2 ? -step : 0;
  const dy = dir === 1 ? step : dir === 3 ? -step : 0;
  staff.x[slot] += dx;
  staff.y[slot] += dy;
  staff.z[slot] =
    sweepNode >= 0 || upperPath || manualCall
      ? map.heightNear(staff.x[slot], staff.y[slot], staff.z[slot])
      : map.heightAt(staff.x[slot], staff.y[slot]);
  if (((staff.x[slot] / TILE_UNITS) | 0) !== x || ((staff.y[slot] / TILE_UNITS) | 0) !== y)
    staff.mowTimeout[slot] = Math.min(0xff, staff.mowTimeout[slot] + 1);
}

export function createStaffSystem(): System {
  let unrestricted = new Uint8Array(0);
  let patrolSource: Uint32Array | null = null;
  let patrolRevision = -1;
  const patrolMasks = new Map<number, PatrolMask>();
  const navOptions: NavOptions = { ...DEFAULT_STAFF_OPTS, patrol: unrestricted };
  let binTiles = new Int32Array(0);
  let binElements = new Int32Array(0);
  let binCount = 0;
  let litterHeadByTile = new Int32Array(0);
  let litterStampByTile = new Uint32Array(0);
  let litterNextById = new Int32Array(0);
  let litterIndexVersion = 0;
  let walkableTiles = new Int32Array(0);
  let walkableCount = 0;
  let mapRevision = -1;
  let cachedMap: World['map'] | null = null;
  return {
    name: 'staff',
    update(world: World) {
      growGrounds(world);
      const map = world.map;
      const mapSize = world.map.width * world.map.height;
      if (unrestricted.length !== mapSize) {
        unrestricted = new Uint8Array(mapSize).fill(1);
      }
      if (patrolSource !== world.patrolAreas || patrolRevision !== world.patrolRevision) {
        patrolSource = world.patrolAreas;
        patrolRevision = world.patrolRevision;
        patrolMasks.clear();
      }

      const staff = world.staff.cols;
      if (litterHeadByTile.length !== mapSize) {
        litterHeadByTile = new Int32Array(mapSize);
        litterStampByTile = new Uint32Array(mapSize);
        litterIndexVersion = 0;
      }
      if (litterNextById.length !== world.litter.capacity)
        litterNextById = new Int32Array(world.litter.capacity);
      if (cachedMap !== map || mapRevision !== map.revision) {
        if (walkableTiles.length < mapSize) walkableTiles = new Int32Array(mapSize);
        if (binTiles.length < map.elementCapacity) {
          binTiles = new Int32Array(map.elementCapacity);
          binElements = new Int32Array(map.elementCapacity);
        }
        binCount = 0;
        walkableCount = 0;
        const graph = resolveGraph(map);
        for (let tile = 0; tile < mapSize; tile++) {
          if (map.isWalkable(tile) && graph.edgeMask(tile) !== 0)
            walkableTiles[walkableCount++] = tile;
          for (
            let element = map.firstElement(tile);
            element >= 0;
            element = map.nextElement(element)
          ) {
            if (
              map.elType[element] === ElementType.Path &&
              (map.elFlags[element] & PathFlag.Bin) !== 0
            ) {
              binTiles[binCount] = tile;
              binElements[binCount++] = element;
            }
          }
        }
        mapRevision = map.revision;
        cachedMap = map;
      }
      let hasHandyman = false;
      for (let slot = 0; slot < world.staff.count; slot++) {
        if (staff.kind[slot] === StaffKind.Handyman) {
          hasHandyman = true;
          break;
        }
      }
      if (world.litter.count > 0 && hasHandyman) {
        if (litterIndexVersion === 0xffffffff) {
          litterStampByTile.fill(0);
          litterIndexVersion = 1;
        } else {
          litterIndexVersion++;
        }
        for (let slot = 0; slot < world.litter.count; slot++) {
          const x = (world.litter.cols.x[slot] / TILE_UNITS) | 0;
          const y = (world.litter.cols.y[slot] / TILE_UNITS) | 0;
          const tile = map.index(x, y);
          const id = world.litter.slotToId[slot];
          if (litterStampByTile[tile] !== litterIndexVersion) {
            litterStampByTile[tile] = litterIndexVersion;
            litterHeadByTile[tile] = -1;
          }
          litterNextById[id] = litterHeadByTile[tile];
          litterHeadByTile[tile] = id;
        }
      }
      for (let slot = 0; slot < world.staff.count; slot++) {
        const staffId = world.staff.slotToId[slot];
        const phase = world.tick + staffId;
        if (phase % STAFF_UPDATE_STRIDE !== 0) continue;
        const orders = staff.orderFlags[slot];
        const area = staff.patrolArea[slot];
        let activePatrol: PatrolMask = unrestricted;
        if (area > 0) {
          let mask = patrolMasks.get(area);
          if (!mask) {
            const blocksWide = Math.ceil(map.width / 4);
            const row = (area - 1) * world.patrolWordsPerArea;
            mask = {
              contains: (tile) => {
                const x = tile % map.width;
                const y = (tile / map.width) | 0;
                const block = (y >>> 2) * blocksWide + (x >>> 2);
                return (world.patrolAreas[row + (block >>> 5)]! & (1 << (block & 31))) !== 0;
              },
            };
            patrolMasks.set(area, mask);
          }
          activePatrol = mask;
        }
        const x = (staff.x[slot] / TILE_UNITS) | 0;
        const y = (staff.y[slot] / TILE_UNITS) | 0;
        if (staff.kind[slot] === StaffKind.Zookeeper) {
          const from = map.index(x, y);
          const wasInside = world.keepers.visits.has(staffId);
          const target = updateKeeper(
            world,
            slot,
            from,
            area > 0 ? activePatrol : null,
            staffStepUnits(STAFF_ENERGY, false),
          );
          const needsPath = !map.isWalkable(from) || map.isQueue(from);
          if (
            target >= 0 ||
            (!wasInside &&
              !world.keepers.visits.has(staffId) &&
              (needsPath || !patrolAllows(activePatrol, from)))
          ) {
            const approach = target >= 0 ? target : needsPath ? from : -1;
            staff.targetX[slot] = approach % map.width;
            staff.targetY[slot] = Math.floor(approach / map.width);
            moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
          }
          continue;
        }
        world.staffTasks[staffId] = StaffTask.Patrolling;
        if (staff.kind[slot] === StaffKind.Handyman) {
          const staffTile = map.index(x, y);
          if (!map.isWalkable(staffTile)) {
            moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
            continue;
          }
          const patrolOrNull = area > 0 ? activePatrol : null;
          const nearest =
            (orders & (1 << StaffOrder.SweepPaths)) !== 0 && world.litter.count > 0
              ? nearestLitterSlot(
                  world,
                  x,
                  y,
                  staff.z[slot],
                  patrolOrNull,
                  litterHeadByTile,
                  litterStampByTile,
                  litterIndexVersion,
                  litterNextById,
                )
              : -1;
          if (nearest >= 0 && !shouldIgnoreLitter(world, map.isQueue(staffTile))) {
            world.staffTasks[staffId] = StaffTask.Sweeping;
            const litter = world.litter.cols;
            const tx = litter.x[nearest] >> 8;
            const ty = litter.y[nearest] >> 8;
            const target = map.walkNode(map.index(tx, ty), litter.z[nearest]);
            staff.targetX[slot] = tx;
            staff.targetY[slot] = ty;
            moveStaff(
              world,
              slot,
              activePatrol,
              walkableTiles,
              walkableCount,
              navOptions,
              activePatrol,
              target,
            );
            const nextTile = map.index(staff.x[slot] >> 8, staff.y[slot] >> 8);
            if (map.walkNode(nextTile, staff.z[slot]) === target) {
              world.litter.despawnSlot(nearest);
              staff.sweeps[slot] = Math.min(0xffff, staff.sweeps[slot] + 1);
              staff.mowTimeout[slot] = 0;
            }
            continue;
          }
          if (world.scenario.zoo?.enabled && (orders & (1 << StaffOrder.RepairBarriers)) !== 0) {
            const target = barrierRepairTarget(world, staffTile, patrolOrNull);
            if (target !== -1) world.staffTasks[staffId] = StaffTask.RepairingBarrier;
            if (target === -2) continue;
            if (target >= 0) {
              staff.targetX[slot] = target % map.width;
              staff.targetY[slot] = Math.floor(target / map.width);
              moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
              continue;
            }
          }
          findGardenSites(
            world,
            x,
            y,
            patrolOrNull,
            (orders & (1 << StaffOrder.MowGrass)) !== 0 && staff.mowTimeout[slot] >= MOW_TILE_DELAY,
            (orders & (1 << StaffOrder.WaterGardens)) !== 0,
          );
          const mowSite = gardenSites.mow;
          const waterSite = gardenSites.water;
          const mowStand =
            mowSite >= 0 ? standTileFor(world, mowSite, staffTile, patrolOrNull) : -1;
          if (mowStand >= 0) {
            world.staffTasks[staffId] = StaffTask.MowingGrass;
            staff.targetX[slot] = mowStand % map.width;
            staff.targetY[slot] = (mowStand / map.width) | 0;
            moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
            const nx = (staff.x[slot] / TILE_UNITS) | 0;
            const ny = (staff.y[slot] / TILE_UNITS) | 0;
            if (nx === staff.targetX[slot] && ny === staff.targetY[slot]) {
              mowGrass(world, mowSite);
              staff.lawnsMown[slot] = Math.min(0xffff, staff.lawnsMown[slot] + 1);
            }
            continue;
          }
          let bin = -1;
          let binDistance = 0x7fffffff;
          for (let i = 0; (orders & (1 << StaffOrder.EmptyBins)) !== 0 && i < binCount; i++) {
            const tile = binTiles[i];
            if (area > 0 && !patrolAllows(activePatrol, tile)) continue;
            const element = binElements[i];
            if (!binHasFullSide(map.elData[element]) || isPathElementBroken(map, element)) continue;
            if (tile !== staffTile && !isReachable(world, staffTile, tile, patrolOrNull)) continue;
            const d = Math.abs((tile % map.width) - x) + Math.abs(((tile / map.width) | 0) - y);
            if (d < binDistance) {
              bin = tile;
              binDistance = d;
            }
          }
          if (bin >= 0) {
            world.staffTasks[staffId] = StaffTask.EmptyingBin;
            staff.targetX[slot] = bin % map.width;
            staff.targetY[slot] = (bin / map.width) | 0;
            moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
            if (x === staff.targetX[slot] && y === staff.targetY[slot]) {
              const element = map.pathElement(bin, -1);
              if (element >= 0 && !isPathElementBroken(map, element)) {
                map.elData[element] = 0xff | (map.elData[element] & PATH_KEPT_BITS);
                staff.binsEmptied[slot] = Math.min(0xffff, staff.binsEmptied[slot] + 1);
                staff.mowTimeout[slot] = 0;
              }
            }
            continue;
          }
          const waterStand =
            waterSite >= 0 ? standTileFor(world, waterSite, staffTile, patrolOrNull) : -1;
          if (waterStand >= 0) {
            world.staffTasks[staffId] = StaffTask.WateringGarden;
            staff.targetX[slot] = waterStand % map.width;
            staff.targetY[slot] = (waterStand / map.width) | 0;
            moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
            const nx = (staff.x[slot] / TILE_UNITS) | 0;
            const ny = (staff.y[slot] / TILE_UNITS) | 0;
            if (nx === staff.targetX[slot] && ny === staff.targetY[slot]) {
              waterFlowerBed(world, waterSite);
              staff.gardensWatered[slot] = Math.min(0xffff, staff.gardensWatered[slot] + 1);
              staff.mowTimeout[slot] = 0;
            }
            continue;
          }
          wander(world, slot, activePatrol, mapSize);
          moveStaff(
            world,
            slot,
            activePatrol,
            walkableTiles,
            walkableCount,
            navOptions,
            patrolOrNull,
          );
          continue;
        } else if (staff.kind[slot] === StaffKind.Mechanic) {
          let targetRide = -1;
          let targetTile = -1;
          let targetKey = 0x7fffffff;
          const staffTile = map.index(x, y);
          const called = calledRideForMechanic(world, staffId);
          const patrol = area > 0 ? activePatrol : null;
          if (patrol && !patrolAllows(patrol, staffTile)) {
            if (called >= 0) world.rides.cols.calledMechanic[called] = 0;
            moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
            continue;
          }
          if (called >= 0) {
            const staffNode = map.walkNode(staffTile, staff.z[slot]);
            const ride = world.rides.cols;
            const serviceTile = mechanicCanService(world, slot, called)
              ? mechanicServiceTile(
                  world,
                  staffTile,
                  rideServiceX(world, called),
                  rideServiceY(world, called),
                  patrol,
                  staffNode,
                )
              : -1;
            if (serviceTile >= 0) {
              const repaired = ride.state[called] === RideState.Broken;
              world.staffTasks[staffId] = repaired
                ? StaffTask.RepairingRide
                : StaffTask.InspectingRide;
              markMechanicHeading(world, called);
              staff.targetX[slot] = serviceTile % map.width;
              staff.targetY[slot] = (serviceTile / map.width) | 0;
              if (staffNode !== serviceTile) {
                moveStaff(
                  world,
                  slot,
                  activePatrol,
                  walkableTiles,
                  walkableCount,
                  navOptions,
                  patrol,
                  -1,
                  true,
                );
              } else {
                if (
                  ride.state[called] !== RideState.Testing &&
                  serviceRide(world, world.rides.slotToId[called], staffId)
                ) {
                  recordMechanicWork(world, slot, repaired);
                }
              }
              continue;
            }
            ride.calledMechanic[called] = 0;
          }
          for (let i = 0; i < world.rides.count; i++) {
            if (world.rides.cols.calledMechanic[i] !== 0) continue;
            const rideId = world.rides.slotToId[i];
            const broken =
              (orders & (1 << StaffOrder.RepairRides)) !== 0 &&
              world.rides.cols.state[i] === RideState.Broken;
            const inspectionDue =
              (orders & (1 << StaffOrder.InspectRides)) !== 0 && isRideInspectionDue(world, rideId);
            if (!broken && !inspectionDue) continue;
            const rideX = rideServiceX(world, i);
            const rideY = rideServiceY(world, i);
            if (answeredByNearerMechanic(world, slot, rideX, rideY)) continue;
            const serviceTile = mechanicServiceTile(world, staffTile, rideX, rideY, patrol);
            if (serviceTile < 0) continue;
            const distance = Math.abs(rideX - x) + Math.abs(rideY - y);
            const key = (broken ? 0 : 0x10000) + distance;
            if (key < targetKey) {
              targetKey = key;
              targetRide = i;
              targetTile = serviceTile;
            }
          }
          if (targetRide >= 0) {
            world.staffTasks[staffId] =
              world.rides.cols.state[targetRide] === RideState.Broken
                ? StaffTask.RepairingRide
                : StaffTask.InspectingRide;
            const rideId = world.rides.slotToId[targetRide];
            markMechanicHeading(world, targetRide);
            staff.targetX[slot] = targetTile % map.width;
            staff.targetY[slot] = (targetTile / map.width) | 0;
            moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
            const nx = (staff.x[slot] / TILE_UNITS) | 0;
            const ny = (staff.y[slot] / TILE_UNITS) | 0;
            const currentState = world.rides.cols.state[targetRide];
            const shouldService =
              (currentState === RideState.Broken &&
                (orders & (1 << StaffOrder.RepairRides)) !== 0) ||
              (currentState !== RideState.Broken &&
                (orders & (1 << StaffOrder.InspectRides)) !== 0 &&
                isRideInspectionDue(world, rideId));
            if (
              nx === staff.targetX[slot] &&
              ny === staff.targetY[slot] &&
              shouldService &&
              serviceRide(world, rideId, staffId)
            ) {
              recordMechanicWork(world, slot, currentState === RideState.Broken);
            }
          } else {
            wander(world, slot, activePatrol, mapSize);
            moveStaff(
              world,
              slot,
              activePatrol,
              walkableTiles,
              walkableCount,
              navOptions,
              area > 0 ? activePatrol : null,
            );
          }
        }
        if (
          (staff.kind[slot] === StaffKind.Entertainer &&
            (orders & (1 << StaffOrder.EntertainGuests)) !== 0) ||
          (staff.kind[slot] === StaffKind.Security &&
            (orders & (1 << StaffOrder.WatchForVandalism)) !== 0)
        ) {
          const workTick = phase % WANDER_STRIDE === 0;
          const target = mapIndex(world, staff.targetX[slot], staff.targetY[slot]);
          if (
            workTick ||
            target < 0 ||
            !patrolAllows(activePatrol, target) ||
            !map.isWalkable(target)
          ) {
            for (let attempt = 0; attempt < 24; attempt++) {
              const candidate = world.rng.int(mapSize);
              if (patrolAllows(activePatrol, candidate) && map.isWalkable(candidate)) {
                staff.targetX[slot] = candidate % map.width;
                staff.targetY[slot] = (candidate / map.width) | 0;
                break;
              }
            }
          }
          if (staff.kind[slot] === StaffKind.Security) {
            world.staffTasks[staffId] = StaffTask.WatchingForVandalism;
            if (phase % SECURITY_CROWD_STRIDE === 0)
              staff.walkSlow[slot] = guardIsCrowded(world, slot) ? 1 : 0;
          }
          moveStaff(world, slot, activePatrol, walkableTiles, walkableCount, navOptions);
          if (
            staff.kind[slot] === StaffKind.Entertainer &&
            workTick &&
            world.rng.int(0x10000) <= ENTERTAINER_WAVE_ROLL
          ) {
            world.staffTasks[staffId] = StaffTask.Entertaining;
            entertainNearbyGuests(world, slot);
          }
        } else if (
          staff.kind[slot] === StaffKind.Entertainer ||
          staff.kind[slot] === StaffKind.Security
        ) {
          world.staffTasks[staffId] = StaffTask.Idle;
        }
      }
      world.economy.inputs.litter = Math.min(100, world.litter.count);
    },
  };
}

function recordMechanicWork(world: World, slot: number, repaired: boolean): void {
  const staff = world.staff.cols;
  const count = repaired ? staff.ridesFixed : staff.ridesInspected;
  count[slot] = Math.min(0xffff, count[slot] + 1);
}

/** Nearest mowable and waterable sites found by the last `findGardenSites` call, or -1. */
const gardenSites = { mow: -1, water: -1 };

/**
 * Finds the nearest site within reach that a handyman can mow and the nearest it can water, in
 * one pass over the search window; ties go to the lowest tile index.
 */
function findGardenSites(
  world: World,
  x: number,
  y: number,
  patrol: PatrolMask | null,
  wantMow: boolean,
  wantWater: boolean,
): void {
  const map = world.map;
  const from = map.index(x, y);
  let mowDistance = 0x7fffffff;
  let waterDistance = 0x7fffffff;
  gardenSites.mow = -1;
  gardenSites.water = -1;
  for (let dy = -GARDEN_SEARCH_RADIUS; dy <= GARDEN_SEARCH_RADIUS; dy++) {
    for (let dx = -GARDEN_SEARCH_RADIUS; dx <= GARDEN_SEARCH_RADIUS; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!map.inBounds(tx, ty)) continue;
      const distance = Math.abs(dx) + Math.abs(dy);
      const tile = map.index(tx, ty);
      const value = world.grounds[tile];
      if (value === 0) continue;
      if (
        wantMow &&
        (distance < mowDistance || (distance === mowDistance && tile < gardenSites.mow)) &&
        needsMowing(world, tile) &&
        standTileFor(world, tile, from, patrol) >= 0
      ) {
        gardenSites.mow = tile;
        mowDistance = distance;
      }
      if (
        wantWater &&
        (distance < waterDistance || (distance === waterDistance && tile < gardenSites.water)) &&
        needsWatering(world, tile) &&
        standTileFor(world, tile, from, patrol) >= 0
      ) {
        gardenSites.water = tile;
        waterDistance = distance;
      }
    }
  }
}

/** A walkable, reachable tile beside `site` where a handyman can work on it, or -1. */
function standTileFor(world: World, site: number, from: number, patrol: PatrolMask | null): number {
  const map = world.map;
  const siteX = site % map.width;
  const siteY = (site / map.width) | 0;
  for (let dir = 0; dir < 4; dir++) {
    const tileX = siteX + DIR_DX[dir];
    const tileY = siteY + DIR_DY[dir];
    if (!map.inBounds(tileX, tileY)) continue;
    const tile = map.index(tileX, tileY);
    if (!map.isWalkable(tile) || (patrol !== null && !patrolAllows(patrol, tile))) continue;
    if (tile !== from && !isReachable(world, from, tile, patrol)) continue;
    return tile;
  }
  return -1;
}

/** Whether any of a bin's four sides is completely full, the only state a handyman empties. */
function binHasFullSide(data: number): boolean {
  for (let side = 0; side < 4; side++) if (((data >> (side * 2)) & 3) === 0) return true;
  return false;
}

/**
 * True when another mechanic already heads for the tile beside this ride's service point and is
 * nearer to it (or as near, with the earlier slot), so one breakdown calls one mechanic.
 */
function answeredByNearerMechanic(
  world: World,
  slot: number,
  rideX: number,
  rideY: number,
): boolean {
  const staff = world.staff.cols;
  const own =
    Math.abs(((staff.x[slot] / TILE_UNITS) | 0) - rideX) +
    Math.abs(((staff.y[slot] / TILE_UNITS) | 0) - rideY);
  for (let other = 0; other < world.staff.count; other++) {
    if (other === slot || staff.kind[other] !== StaffKind.Mechanic) continue;
    if (Math.abs(staff.targetX[other] - rideX) + Math.abs(staff.targetY[other] - rideY) !== 1)
      continue;
    const theirs =
      Math.abs(((staff.x[other] / TILE_UNITS) | 0) - rideX) +
      Math.abs(((staff.y[other] / TILE_UNITS) | 0) - rideY);
    if (theirs < own || (theirs === own && other < slot)) return true;
  }
  return false;
}

/** Queue lines are walkable but sit outside the walk graph, so only reachable tiles qualify. */
function wanderable(world: World, patrol: PatrolMask, from: number, tile: number): boolean {
  return patrolAllows(patrol, tile) && world.map.isWalkable(tile) && isReachable(world, from, tile);
}

/**
 * Sends an idle worker to a nearby reachable tile when it has arrived or its target is unusable.
 * Staying within a few tiles keeps the route search short; a worker with nowhere close falls
 * back to any reachable tile in its patrol.
 */
function wander(world: World, slot: number, patrol: PatrolMask, mapSize: number): void {
  const staff = world.staff.cols;
  const map = world.map;
  const x = (staff.x[slot] / TILE_UNITS) | 0;
  const y = (staff.y[slot] / TILE_UNITS) | 0;
  const here = map.index(x, y);
  const target = mapIndex(world, staff.targetX[slot], staff.targetY[slot]);
  const arrived = staff.targetX[slot] === x && staff.targetY[slot] === y;
  if (!arrived && target >= 0 && wanderable(world, patrol, here, target)) return;
  for (let attempt = 0; attempt < WANDER_NEAR_ATTEMPTS; attempt++) {
    const tx = x + world.rng.int(2 * WANDER_RADIUS_TILES + 1) - WANDER_RADIUS_TILES;
    const ty = y + world.rng.int(2 * WANDER_RADIUS_TILES + 1) - WANDER_RADIUS_TILES;
    if (!map.inBounds(tx, ty)) continue;
    const candidate = map.index(tx, ty);
    if (candidate !== here && wanderable(world, patrol, here, candidate)) {
      staff.targetX[slot] = tx;
      staff.targetY[slot] = ty;
      return;
    }
  }
  for (let attempt = 0; attempt < 24; attempt++) {
    const candidate = world.rng.int(mapSize);
    if (wanderable(world, patrol, here, candidate)) {
      staff.targetX[slot] = candidate % map.width;
      staff.targetY[slot] = (candidate / map.width) | 0;
      return;
    }
  }
}

function nearestLitterSlot(
  world: World,
  x: number,
  y: number,
  z: number,
  patrol: PatrolMask | null,
  headByTile: Int32Array,
  stampByTile: Uint32Array,
  indexVersion: number,
  nextById: Int32Array,
): number {
  const map = world.map;
  const from = map.walkNode(map.index(x, y), z);
  let best = -1;
  let bestDistance = HANDYMAN_SWEEP_RADIUS_TILES + 1;
  for (let dy = -HANDYMAN_SWEEP_RADIUS_TILES; dy <= HANDYMAN_SWEEP_RADIUS_TILES; dy++) {
    for (let dx = -HANDYMAN_SWEEP_RADIUS_TILES; dx <= HANDYMAN_SWEEP_RADIUS_TILES; dx++) {
      const tileX = x + dx;
      const tileY = y + dy;
      if (!map.inBounds(tileX, tileY)) continue;
      const tile = map.index(tileX, tileY);
      if (!map.isWalkable(tile) || (patrol !== null && !patrolAllows(patrol, tile))) continue;
      for (
        let id = stampByTile[tile] === indexVersion ? headByTile[tile] : -1;
        id >= 0;
        id = nextById[id]
      ) {
        const slot = world.litter.idToSlot[id];
        if (slot < 0) continue;
        const horizontal = Math.max(Math.abs(dx), Math.abs(dy));
        const vertical = (Math.abs(world.litter.cols.z[slot] - z) / Z_STEP) * 4;
        const distance = horizontal + vertical;
        if (distance > HANDYMAN_SWEEP_RADIUS_TILES || distance >= bestDistance) continue;
        const target = map.walkNode(tile, world.litter.cols.z[slot]);
        if (target !== from && !isReachable(world, from, target, patrol)) continue;
        best = slot;
        bestDistance = distance;
      }
    }
  }
  return best;
}

function shouldIgnoreLitter(world: World, queue: boolean): boolean {
  const maximum = queue ? HANDYMAN_IGNORE_QUEUE_ROLL : HANDYMAN_IGNORE_NORMAL_PATH_ROLL;
  return world.rng.int(0x10000) <= maximum;
}

function mapIndex(world: World, x: number, y: number): number {
  return world.map.inBounds(x, y) ? world.map.index(x, y) : -1;
}

/** Whether enough guests are walking close to a security guard to slow it down. */
function guardIsCrowded(world: World, slot: number): boolean {
  const staff = world.staff.cols;
  const guests = world.guests.cols;
  const tileX = (staff.x[slot] / TILE_UNITS) | 0;
  const tileY = (staff.y[slot] / TILE_UNITS) | 0;
  let walking = 0;
  for (let guest = 0; guest < world.guests.count; guest++) {
    if (guests.state[guest] !== GuestState.Wandering) continue;
    if (Math.abs(((guests.x[guest] / TILE_UNITS) | 0) - tileX) > SECURITY_CROWD_RADIUS_TILES)
      continue;
    if (Math.abs(((guests.y[guest] / TILE_UNITS) | 0) - tileY) > SECURITY_CROWD_RADIUS_TILES)
      continue;
    if (Math.abs(guests.z[guest] - staff.z[slot]) > Z_STEP) continue;
    if (++walking >= SECURITY_CROWD_COUNT) return true;
  }
  return false;
}

export const staffSystem = createStaffSystem();
