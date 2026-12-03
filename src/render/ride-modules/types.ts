import type { RideType } from '../../sim/rides/ride-types/ids';
import type { Snapshot } from '../../worker/snapshot';
import type { Rotation } from '../projection';

export interface TrackRideArt {
  ride: RideType;
  family: string;
  track: string;
  car: string;
  support?: string;
  /** Rail offset from the vehicle path along the local up axis, in world units. */
  railRise?: number;
  carFrames: 'bank' | 'passengers' | 'heading';
  seatedRiders: boolean;
  variants?: number;
  submerged?: boolean;
  riderOnFoot?: boolean;
}

export interface RendererMapDimensions {
  width: number;
  height: number;
}

export type RideCellRenderer = (
  snapshot: Snapshot,
  offset: number,
  map: RendererMapDimensions,
  rotation: Rotation,
  append: (key: string, x: number, y: number, z: number, depth: number) => void,
) => void;
