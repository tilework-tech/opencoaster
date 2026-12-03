import { ANIMAL_PRESENTATIONS } from '../sim/zoo/animal-presentation';
import type { HabitatComposition } from '../sim/zoo/habitat';
import type { SpeciesDef } from '../sim/zoo/species';
import { ANIMAL_INFO_STRIDE, type AnimalInfo } from '../worker/animal-snapshot';
import { SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';

export type ZooSpecies = Pick<
  SpeciesDef,
  'id' | 'name' | 'price' | 'diet' | 'habitat' | 'groupSize' | 'barrier' | 'maturityAgeDays'
>;

export interface ZooExhibitView {
  readonly id: number;
  readonly name: string;
  readonly area: number;
  readonly composition?: HabitatComposition;
  /** Aggregate of the resident species' scores, in thousandths. */
  readonly suitability?: number;
  readonly waste?: number;
  readonly food?: number;
  readonly donations?: number;
  readonly keeperIds: readonly number[];
}

/** Optional snapshot projection. The worker owns exhibit geometry, maintenance and inventory. */
export interface ZooView {
  readonly species: readonly ZooSpecies[];
  readonly exhibits: readonly ZooExhibitView[];
  readonly keepers: readonly { readonly id: number; readonly name: string }[];
  /** Map row-major, with zero reserved for land outside an exhibit. */
  readonly exhibitOf: Uint16Array;
  /** Only live pregnancies are listed. Omitted when breeding data is unavailable. */
  readonly pregnancyTicks?: Readonly<Record<number, number>>;
}

export type ZooSnapshot = Snapshot & { readonly zoo?: ZooView };

export function zooView(snapshot: Snapshot | null): ZooView | undefined {
  return snapshot?.scenario.zooEnabled ? (snapshot as ZooSnapshot).zoo : undefined;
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
    ANIMAL_PRESENTATIONS[speciesId]?.name ??
    'Animal';
  return `${name} ${snapshot.animalIds[slot]! + 1}`;
}
