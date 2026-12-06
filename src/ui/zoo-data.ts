import { ANIMAL_PRESENTATION_BY_ID } from '../sim/zoo/animal-presentation';
import { ANIMAL_INFO_STRIDE, type AnimalInfo } from '../worker/animal-snapshot';
import { SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';

import type { ZooView } from '../worker/zoo-snapshot';
export type {
  ExhibitBarrierSummary,
  KeeperTalkView,
  MarineShowPerformerSummary,
  MarineShowView,
  ZooConservationView,
  ZooExhibitView,
  ZooSpecies,
  ZooView,
} from '../worker/zoo-snapshot';

export function zooView(snapshot: Snapshot | null): ZooView | undefined {
  return snapshot?.scenario.zooEnabled ? snapshot.zoo : undefined;
}

export function animalSlot(snapshot: Snapshot, id: number): number {
  return snapshot.animalIds.subarray(0, snapshot.animals.count).indexOf(id);
}

export function animalDetail(snapshot: Snapshot, slot: number, column: AnimalInfo): number {
  return snapshot.animalInfo[slot * ANIMAL_INFO_STRIDE + column] ?? 0;
}

export function animalSpecies(snapshot: Snapshot, slot: number): number {
  return (snapshot.animals.data[slot * SNAPSHOT_STRIDE + 3]! >>> 16) & 0xff;
}

export function animalName(snapshot: Snapshot, slot: number): string {
  const speciesId = animalSpecies(snapshot, slot);
  const name =
    zooView(snapshot)?.species.find(({ id }) => id === speciesId)?.name ??
    ANIMAL_PRESENTATION_BY_ID[speciesId]?.name ??
    'Animal';
  return `${name} ${snapshot.animalIds[slot]! + 1}`;
}
