import type { World } from '../../sim/core/world';

export type StoreName = 'guests' | 'staff' | 'vehicles' | 'litter' | 'rides' | 'animals';
export type MigrationStage = 'stores' | 'park' | 'seatOwners';

export interface SaveMigration {
  /** First save version that already includes the change. */
  version: number;
  appendedColumns?: Partial<Record<StoreName, number>>;
  after: MigrationStage;
  apply(world: World): void;
}
