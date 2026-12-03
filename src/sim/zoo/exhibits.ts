import type { HabitatComposition } from './habitat';

/** Derived from the map. IDs are positive; zero denotes an unenclosed tile. */
export interface ExhibitIndex {
  exhibitOf(tile: number): number;
  composition(id: number): HabitatComposition | undefined;
  viewingTiles(id: number): readonly number[];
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
