import { realtimeLod } from './hifi/kit';
import type { Mesh } from '../mesh';
import { parkEntranceModel } from './hifi/park-entrance';

/**
 * Park entrance gate: twin brick ticket lodges with copper hip roofs flanking a stone arch with a
 * name board, balustraded parapet and clock cupola, wrought-iron gates standing open. Authored in
 * physical tile units on one tile; guests pass through along y.
 */
export function parkEntranceMesh(frame: number): Mesh {
  return realtimeLod(parkEntranceModel(frame), 5600);
}
