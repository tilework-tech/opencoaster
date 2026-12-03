/** A gate usable by a keeper, identified by its adjacent tiles and stable exhibit ID. */
export interface KeeperGate {
  readonly exhibitId: number;
  readonly pathTile: number;
  readonly insideTile: number;
}

export interface RepairableBarrier {
  readonly id: number;
  readonly condition: number;
}

/** Derived geometry for gate passage, feeder access and path-side barrier repair. */
export interface KeeperAccess {
  gates(): readonly KeeperGate[];
  /** Transient passage only. It must neither change containment nor open a gate to animals. */
  setGatePassage(gate: KeeperGate, open: boolean): void;
  feederTiles(exhibitId: number): readonly number[];
  barriersAt(pathTile: number): readonly RepairableBarrier[];
  repairBarrier(id: number): void;
}
