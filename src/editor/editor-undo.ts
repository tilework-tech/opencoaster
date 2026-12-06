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
 * Undo stack for the Isometric Scenario Editor.
 * - Coalesces continuous ownership brush drags into a single instant inverse command.
 * - Captures lossless world snapshots for entrance placement, presets, and terrain/build edits.
 * - Composes cleanly with a worker-level undo API if present on `SimClient`.
 */
export class EditorUndoStack {
  private readonly entries: EditorUndoEntry[] = [];
  private activeStroke: Map<number, readonly [number, number, number]> | null = null;
  private busy = false;
  private workerCanUndo = false;
  private onChange: (() => void) | null = null;

  constructor(private readonly sim: SimClient) {}

  setOnChange(listener: (() => void) | null): void {
    this.onChange = listener;
  }

  setWorkerCanUndo(canUndo: boolean): void {
    if (this.workerCanUndo === canUndo) return;
    this.workerCanUndo = canUndo;
    this.onChange?.();
  }

  get canUndo(): boolean {
    if (this.busy) return false;
    return this.entries.length > 0 || this.workerCanUndo;
  }

  get topLabel(): string | null {
    return this.entries.at(-1)?.label ?? (this.workerCanUndo ? 'Last edit' : null);
  }

  clear(): void {
    this.entries.length = 0;
    this.activeStroke = null;
    this.workerCanUndo = false;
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
    this.entries.push(entry);
    if (this.entries.length > MAX_UNDO_ENTRIES) {
      this.entries.shift();
    }
    this.onChange?.();
  }

  /** Undoes the latest editor action. Returns the undone action label, or null if forwarded to worker undo. */
  async undo(): Promise<string | null> {
    if (this.busy) return null;
    const entry = this.entries.pop();
    if (!entry) {
      this.sim.undo();
      this.onChange?.();
      return null;
    }

    this.busy = true;
    this.onChange?.();
    try {
      if (entry.kind === 'ownership') {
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
        await this.sim.load(entry.bytes, true);
      }
      return entry.label;
    } finally {
      this.busy = false;
      this.onChange?.();
    }
  }
}
