import type { HabitatComposition } from './habitat';
import type { SpeciesDef } from './species';

export interface ExhibitBoundary {
  readonly strength: number;
  readonly height: number;
  readonly climbProof: boolean;
  /** Current condition from 0 (broken) to 255 (intact). */
  readonly condition: number;
  readonly outsideTile: number;
  /** Damages or opens the edge and updates the derived index before returning. */
  breach(): void;
}

/** Derived from the map. IDs are positive; zero denotes an unenclosed tile. */
export interface ExhibitIndex {
  exhibitOf(tile: number): number;
  /** Current habitat composition; the preview cache can refresh on a separate cadence. */
  composition(id: number): HabitatComposition | undefined;
  viewingTiles(id: number): readonly number[];
  /** Stable region tiles in map order. Commands can fall back to exhibitOf. */
  tiles?(id: number): readonly number[];
  /** Whether this directed edge is traversable, including applicable gates and walls. */
  edgeOpen?(tile: number, direction: number): boolean;
  /** Weakest effective edge for these barrier requirements, or no breachable edge. */
  weakestBarrier?(id: number, requirements: SpeciesDef['barrier']): ExhibitBoundary | undefined;
  /** When provided, both operations use the keeper's current feeder stock. */
  foodAvailable?(tile: number): boolean;
  takeFood?(tile: number): boolean;
}

/** Persistent player settings keyed by stable exhibit id. Geometry belongs to ExhibitIndex. */
export interface ExhibitMetadata {
  name?: string;
  donationTotal?: number;
  quarantined?: boolean;
  /** A tile inside the last known region, used to recover its stable id on load. */
  anchorTile?: number;
}

export class ExhibitMetadataStore extends Map<number, ExhibitMetadata> {
  /** Monotonically increasing ID to allocate to a newly discovered region. */
  nextId = 1;
}

const NO_TILES: readonly number[] = Object.freeze([]);

export const EMPTY_EXHIBIT_INDEX: ExhibitIndex = {
  exhibitOf: () => 0,
  composition: () => undefined,
  viewingTiles: () => NO_TILES,
};
