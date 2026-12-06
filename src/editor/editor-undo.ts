import type { UndoState } from '../worker/protocol';
import type { SimClient } from '../worker/sim-client';

export type EditorUndoEntry =
  | {
      kind: 'ownership';
      label: string;
      /** Exact [x, y, previousFlags] triples to restore on undo. */
      previousTiles: Array<readonly [number, number, number]>;
    }
  | {
      kind: 'snapshot';
      label: string;
      bytes: Uint8Array;
    };

const MAX_UNDO_ENTRIES = 30;

/**
 * Undo/Redo stack for the Isometric Scenario Editor.
 * - Coalesces continuous ownership brush drags into a single instant inverse command.
 * - Captures lossless world snapshots for entrance placement, presets, and terrain/build edits.
 * - Composes cleanly with the worker-level UndoManager via `SimClient`.
 */
export class EditorUndoStack {
  private readonly entries: EditorUndoEntry[] = [];
  private readonly redoEntries: EditorUndoEntry[] = [];
  private activeStroke: Map<number, readonly [number, number, number]> | null = null;
  private busy = false;
  private workerCanUndo = false;
  private workerCanRedo = false;
  private workerUndoLabel: string | null = null;
  private workerRedoLabel: string | null = null;
  private onChange: (() => void) | null = null;

  constructor(private readonly sim: SimClient) {}

  setOnChange(listener: (() => void) | null): void {
    this.onChange = listener;
  }

  setWorkerCanUndo(canUndo: boolean): void {
    if (this.workerCanUndo === canUndo) return;
    this.workerCanUndo = canUndo;
    if (!canUndo) this.workerUndoLabel = null;
    this.onChange?.();
  }

  setWorkerUndoState(state: UndoState): void {
    if (
      this.workerCanUndo === state.canUndo &&
      this.workerCanRedo === state.canRedo &&
      this.workerUndoLabel === state.nextUndoLabel &&
      this.workerRedoLabel === state.nextRedoLabel
    ) {
      return;
    }
    this.workerCanUndo = state.canUndo;
    this.workerCanRedo = state.canRedo;
    this.workerUndoLabel = state.nextUndoLabel;
    this.workerRedoLabel = state.nextRedoLabel;
    this.onChange?.();
  }

  get canUndo(): boolean {
    if (this.busy) return false;
    return this.entries.length > 0 || this.workerCanUndo;
  }

  get canRedo(): boolean {
    if (this.busy) return false;
    return this.redoEntries.length > 0 || this.workerCanRedo;
  }

  get topLabel(): string | null {
    return (
      this.entries.at(-1)?.label ??
      (this.workerCanUndo ? (this.workerUndoLabel ?? 'Last edit') : null)
    );
  }

  get topRedoLabel(): string | null {
    return (
      this.redoEntries.at(-1)?.label ??
      (this.workerCanRedo ? (this.workerRedoLabel ?? 'Last edit') : null)
    );
  }

  clear(): void {
    this.entries.length = 0;
    this.redoEntries.length = 0;
    this.activeStroke = null;
    this.workerCanUndo = false;
    this.workerCanRedo = false;
    this.workerUndoLabel = null;
    this.workerRedoLabel = null;
    this.onChange?.();
  }

  beginOwnershipStroke(): void {
    this.activeStroke = new Map();
  }

  recordOwnershipTile(x: number, y: number, width: number, previousFlags: number): void {
    if (!this.activeStroke) this.activeStroke = new Map();
    const key = y * width + x;
    if (!this.activeStroke.has(key)) {
      this.activeStroke.set(key, [x, y, previousFlags]);
    }
  }

  commitOwnershipStroke(label = 'Paint park borders'): void {
    if (!this.activeStroke || this.activeStroke.size === 0) {
      this.activeStroke = null;
      return;
    }
    const previousTiles = [...this.activeStroke.values()];
    this.activeStroke = null;
    this.push({ kind: 'ownership', label, previousTiles });
  }

  /** Captures a lossless pre-edit world snapshot (e.g. before placing/moving the Park Entrance or applying a preset). */
  async pushSnapshotCheckpoint(label: string): Promise<void> {
    if (this.busy) return;
    try {
      const bytes = await this.sim.save();
      this.push({ kind: 'snapshot', label, bytes });
    } catch {
      // If save is unavailable (e.g. world still booting), skip checkpoint gracefully.
    }
  }

  private push(entry: EditorUndoEntry): void {
    this.redoEntries.length = 0;
    this.entries.push(entry);
    if (this.entries.length > MAX_UNDO_ENTRIES) {
      this.entries.shift();
    }
    this.onChange?.();
  }

  private captureCurrentOwnership(
    tiles: ReadonlyArray<readonly [number, number, number]>,
  ): Array<readonly [number, number, number]> {
    const map = this.sim.map;
    if (!map?.ownership) return [];
    const out: Array<readonly [number, number, number]> = [];
    for (const [x, y] of tiles) {
      const flags = map.ownership[y * map.width + x];
      if (flags !== undefined) out.push([x, y, flags]);
    }
    return out;
  }

  /** Undoes the latest editor action. Returns the undone action label, or null if forwarded to worker undo. */
  async undo(): Promise<string | null> {
    if (this.busy) return null;
    const entry = this.entries.pop();
    if (!entry) {
      if (this.workerCanUndo) this.sim.undo();
      this.onChange?.();
      return null;
    }

    this.busy = true;
    this.onChange?.();
    try {
      if (entry.kind === 'ownership') {
        const currentTiles = this.captureCurrentOwnership(entry.previousTiles);
        if (currentTiles.length > 0) {
          this.redoEntries.push({
            kind: 'ownership',
            label: entry.label,
            previousTiles: currentTiles,
          });
        }
        this.sim.command({
          type: 'setLandOwnership',
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          flags: 0,
          tiles: entry.previousTiles,
        });
      } else {
        try {
          const currentBytes = await this.sim.save();
          this.redoEntries.push({ kind: 'snapshot', label: entry.label, bytes: currentBytes });
        } catch {
          // Skip redo checkpoint if save fails.
        }
        await this.sim.load(entry.bytes, true);
      }
      if (this.redoEntries.length > MAX_UNDO_ENTRIES) {
        this.redoEntries.shift();
      }
      return entry.label;
    } finally {
      this.busy = false;
      this.onChange?.();
    }
  }

  /** Redoes the latest undone editor action. Returns the redone action label, or null if forwarded to worker redo. */
  async redo(): Promise<string | null> {
    if (this.busy) return null;
    const entry = this.redoEntries.pop();
    if (!entry) {
      if (this.workerCanRedo) this.sim.redo();
      this.onChange?.();
      return null;
    }

    this.busy = true;
    this.onChange?.();
    try {
      if (entry.kind === 'ownership') {
        const currentTiles = this.captureCurrentOwnership(entry.previousTiles);
        if (currentTiles.length > 0) {
          this.entries.push({
            kind: 'ownership',
            label: entry.label,
            previousTiles: currentTiles,
          });
        }
        this.sim.command({
          type: 'setLandOwnership',
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          flags: 0,
          tiles: entry.previousTiles,
        });
      } else {
        try {
          const currentBytes = await this.sim.save();
          this.entries.push({ kind: 'snapshot', label: entry.label, bytes: currentBytes });
        } catch {
          // Skip undo checkpoint if save fails.
        }
        await this.sim.load(entry.bytes, true);
      }
      if (this.entries.length > MAX_UNDO_ENTRIES) {
        this.entries.shift();
      }
      return entry.label;
    } finally {
      this.busy = false;
      this.onChange?.();
    }
  }
}
