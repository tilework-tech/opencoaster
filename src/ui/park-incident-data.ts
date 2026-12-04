import type { MapData } from '../render/renderer';
import { TILE_UNITS, Z_STEP } from '../sim/core/constants';
import { DIR_DX, DIR_DY } from '../sim/map/tile-map';
import { RidePhase, RideState } from '../sim/rides/ride-store';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType } from '../sim/rides/ride-types';
import { barrierCondition, barrierDefinition } from '../sim/zoo/barriers';
import type { BarrierLocation } from '../sim/zoo/exhibits';
import { AnimalInfo } from '../worker/animal-snapshot';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { animalDetail, animalName, zooView } from './zoo-data';

export const INCIDENT_KINDS = ['ride', 'animal', 'breached-barrier', 'weak-barrier'] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];

export interface ParkIncident {
  readonly id: string;
  readonly name: string;
  /** Position in tile units and land height levels. */
  readonly x: number;
  readonly y: number;
  readonly level: number;
}

const breachedByMap = new WeakMap<MapData, ParkIncident[]>();

function edgeIncident(
  { tile, direction, level }: BarrierLocation,
  width: number,
  name: string,
): ParkIncident {
  return {
    id: `${tile}:${direction}:${level}`,
    name,
    x: (tile % width) + (1 + DIR_DX[direction]) / 2,
    y: Math.floor(tile / width) + (1 + DIR_DY[direction]) / 2,
    level,
  };
}

function breachedBarriers(map: MapData): ParkIncident[] {
  const cached = breachedByMap.get(map);
  if (cached) return cached;
  const breaches: ParkIncident[] = [];
  const rows = map.sceneryElements;
  for (let offset = 0; rows && offset < (map.sceneryCount ?? 0) * 5; offset += 5) {
    const item = rows[offset + 4];
    if (item >= 0) continue;
    const wall = -item - 1;
    const barrier = barrierDefinition(wall);
    if (!barrier || barrierCondition(wall) !== 0) continue;
    const x = rows[offset];
    const y = rows[offset + 1];
    breaches.push(
      edgeIncident(
        { tile: y * map.width + x, direction: rows[offset + 3] & 3, level: rows[offset + 2] },
        map.width,
        barrier.name,
      ),
    );
  }
  breachedByMap.set(map, breaches);
  return breaches;
}

/** Projects active problems from the live view, independently of message history. */
export function collectParkIncidents(
  snapshot: Snapshot | null,
  map: MapData | null,
): Record<IncidentKind, readonly ParkIncident[]> {
  const rides: ParkIncident[] = [];
  const animals: ParkIncident[] = [];
  const weak = new Map<string, ParkIncident>();
  if (snapshot && map) {
    for (let slot = 0; slot < snapshot.rides.count; slot++) {
      const offset = slot * RIDE_INFO_STRIDE;
      const info = snapshot.rideInfo;
      if (
        info[offset + RideInfo.State] !== RideState.Broken &&
        info[offset + RideInfo.Phase] !== RidePhase.Broken
      )
        continue;
      const id = info[offset + RideInfo.Id];
      const def = RIDE_CATALOG[info[offset + RideInfo.Type] as RideType];
      rides.push({
        id: String(id),
        name: `${def?.name ?? 'Ride'} ${id + 1}`,
        x: info[offset + RideInfo.RideX] + 0.5,
        y: info[offset + RideInfo.RideY] + 0.5,
        level: info[offset + RideInfo.BaseLevel],
      });
    }
    if (snapshot.scenario.zooEnabled) {
      for (let slot = 0; slot < snapshot.animals.count; slot++) {
        if (animalDetail(snapshot, slot, AnimalInfo.Exhibit) !== 0) continue;
        const offset = slot * SNAPSHOT_STRIDE;
        const rows = snapshot.animals.data;
        animals.push({
          id: String(snapshot.animalIds[slot]),
          name: animalName(snapshot, slot),
          x: rows[offset] / TILE_UNITS,
          y: rows[offset + 1] / TILE_UNITS,
          level: rows[offset + 2] / Z_STEP,
        });
      }
      for (const exhibit of zooView(snapshot)?.exhibits ?? []) {
        for (const { edge } of exhibit.barrierRisks ?? []) {
          if (!edge) continue;
          const incident = edgeIncident(edge, map.width, exhibit.name);
          weak.set(incident.id, incident);
        }
      }
    }
  }
  return {
    ride: rides,
    animal: animals,
    'weak-barrier': [...weak.values()],
    'breached-barrier': snapshot?.scenario.zooEnabled && map ? breachedBarriers(map) : [],
  };
}
