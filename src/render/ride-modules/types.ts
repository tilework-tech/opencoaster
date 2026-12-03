import type { MapData } from '../renderer';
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

/** The map a ride renderer reads: its size and, for rides drawn from placed elements, its scenery. */
export type RendererMapDimensions = Pick<
  MapData,
  'width' | 'height' | 'sceneryElements' | 'sceneryCount'
>;

export type RideCellRenderer = (
  snapshot: Snapshot,
  offset: number,
  map: RendererMapDimensions,
  rotation: Rotation,
  append: (key: string, x: number, y: number, z: number, depth: number) => void,
) => void;
