/** Numeric catalog indices are append-only. Keys identify entries in scenario JSON. */
export interface BarrierDef {
  readonly id: number;
  readonly key: string;
  readonly name: string;
  readonly strength: number;
  readonly height: number;
  readonly climbProof: boolean;
  readonly seeThrough: boolean;
  readonly guestOnly: boolean;
  readonly cost: number;
  readonly appeal: number;
  readonly decayPerMonth: number;
}
