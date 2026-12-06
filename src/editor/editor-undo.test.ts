import { describe, expect, it, vi } from 'vitest';
import type { SimClient } from '../worker/sim-client';
import { EditorUndoStack } from './editor-undo';

function makeFakeSim() {
  const ownership = new Uint8Array(16);
  const commands: unknown[] = [];
  let savedVersion = 1;
  const sim = {
    map: { width: 4, height: 4, ownership },
    command: vi.fn((cmd: unknown) => {
      commands.push(cmd);
      const c = cmd as {
        type: string;
        tiles?: Array<readonly [number, number, number]>;
      };
      if (c.type === 'setLandOwnership' && c.tiles) {
        for (const [x, y, flags] of c.tiles) {
          ownership[y * 4 + x] = flags;
        }
      }
    }),
    undo: vi.fn(),
    redo: vi.fn(),
    save: vi.fn(async () => new Uint8Array([savedVersion++])),
    load: vi.fn(async () => undefined),
  };
  return { sim: sim as unknown as SimClient, mock: sim, ownership, commands };
}

describe('EditorUndoStack', () => {
  it('undoes and redoes coalesced ownership strokes cleanly', async () => {
    const { sim, ownership } = makeFakeSim();
    const stack = new EditorUndoStack(sim);
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);

    // Paint tiles (1,1) and (2,1) from 0 -> 1
    stack.beginOwnershipStroke();
    stack.recordOwnershipTile(1, 1, 4, 0);
    stack.recordOwnershipTile(2, 1, 4, 0);
    ownership[1 * 4 + 1] = 1;
    ownership[1 * 4 + 2] = 1;
    stack.commitOwnershipStroke('Paint park land');

    expect(stack.canUndo).toBe(true);
    expect(stack.topLabel).toBe('Paint park land');
    expect(stack.canRedo).toBe(false);

    const undone = await stack.undo();
    expect(undone).toBe('Paint park land');
    expect(ownership[1 * 4 + 1]).toBe(0);
    expect(ownership[1 * 4 + 2]).toBe(0);
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(true);
    expect(stack.topRedoLabel).toBe('Paint park land');

    const redone = await stack.redo();
    expect(redone).toBe('Paint park land');
    expect(ownership[1 * 4 + 1]).toBe(1);
    expect(ownership[1 * 4 + 2]).toBe(1);
    expect(stack.canUndo).toBe(true);
    expect(stack.canRedo).toBe(false);
  });

  it('syncs worker undo/redo availability & labels and delegates when local stack is empty', async () => {
    const { sim, mock } = makeFakeSim();
    const stack = new EditorUndoStack(sim);

    stack.setWorkerUndoState({
      canUndo: true,
      canRedo: false,
      nextUndoLabel: 'Raise land',
      nextRedoLabel: null,
    });
    expect(stack.canUndo).toBe(true);
    expect(stack.canRedo).toBe(false);
    expect(stack.topLabel).toBe('Raise land');

    expect(await stack.undo()).toBeNull();
    expect(mock.undo).toHaveBeenCalledTimes(1);

    stack.setWorkerUndoState({
      canUndo: false,
      canRedo: true,
      nextUndoLabel: null,
      nextRedoLabel: 'Raise land',
    });
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(true);
    expect(stack.topRedoLabel).toBe('Raise land');

    expect(await stack.redo()).toBeNull();
    expect(mock.redo).toHaveBeenCalledTimes(1);
  });
});
