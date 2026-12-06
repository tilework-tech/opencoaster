import type { CircuitPiece } from '../track/circuit-search';
import type { CheatAction } from './cheats';
import type { EconomyAction } from '../economy/actions';
import type { MapCommand } from '../map/map-commands';
import type { ResearchAction } from '../research/research';
import type { RideCommand } from '../rides/ride-commands';
import type { RideType } from '../rides/ride-types';
import type { EntertainerCostume, StaffOrderId } from '../staff/staff-store';
import type { EditorCommand } from '../editor/editor-commands';
import type { ZooCommand } from '../zoo/commands';

/**
 * Player/debug inputs. Commands are applied at the start of a tick, in arrival order, so
 * replaying (seed, [(tick, command)...]) reproduces a game exactly.
 */
export type Command =
  | EditorCommand
  | ZooCommand
  | { type: 'cheat'; action: CheatAction }
  | { type: 'spawnGuests'; count: number }
  | { type: 'spawnStaff'; count: number; kind: number }
  | { type: 'setParkEntrance'; x: number; y: number }
  | { type: 'hireStaff'; kind: number }
  | { type: 'fireStaff'; staffId: number }
  | { type: 'setStaffPatrolTile'; staffId: number; x: number; y: number; enabled: boolean }
  | { type: 'setStaffKindPatrolTile'; kind: number; x: number; y: number; enabled: boolean }
  | { type: 'renameStaff'; staffId: number; name: string }
  | { type: 'setStaffCostume'; staffId: number; costume: EntertainerCostume }
  | { type: 'setPersonPosition'; person: 'guest' | 'staff'; personId: number; x: number; y: number }
  | { type: 'setStaffOrder'; staffId: number; order: StaffOrderId; enabled: boolean }
  | { type: 'setFlowerBed'; x: number; y: number; enabled: boolean }
  /** `dir` is the quarter turns the footprint is rotated by; omitted means 0. */
  | {
      type: 'createRide';
      rideType: RideType;
      x: number;
      y: number;
      dir?: number;
      towerHeight?: number;
      mazeSize?: number;
    }
  | MapCommand
  | RideCommand
  | { type: 'economy'; action: EconomyAction }
  | { type: 'research'; action: ResearchAction }
  | {
      type: 'placeTrack';
      rideId: number;
      pieceType: number;
      x: number;
      y: number;
      /** Entry height in track steps (TRACK_Z_STEP, half a land level). */
      z: number;
      dir: number;
      mode: number;
    }
  | { type: 'completeCircuit'; rideId: number; pieces: CircuitPiece[] }
  | { type: 'removeTrack'; rideId: number; pieceId: number };

export interface TimedCommand {
  tick: number;
  command: Command;
}
