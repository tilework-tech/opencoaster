import type { CoasterFamily, TrackArt } from '../../../../src/render/coaster-art';
import { material } from '../../mesh';
import type { Material } from '../../mesh';
import { ramp } from '../../palette';

const mat = (name: string): Material => material(ramp(name));
const metal = (name: string): Material => material(ramp(name), { finish: 'metal' });
const timber = (name: string): Material => material(ramp(name), { finish: 'wood' });

export interface TrackLook {
  /** Half the distance between the rail centres, or zero for a single rail. */
  gauge: number;
  railSize: number;
  rail: Material;
  tubularRails?: true;
  /** Railbed height above the car path, in tiles. */
  railRise?: number;
  /** Single central box under the rails (steel-style track). */
  spine?: { width: number; depth: number; drop: number; mat: Material };
  /** Floor and sloped walls of a sled channel, measured from the shared centre line. */
  trough?: { floorHalfWidth: number; lipHeight: number; mat: Material };
  /** Twin side beams under the rails (timber-style track). */
  stringers?: { width: number; depth: number; drop: number; mat: Material };
  tie: { mat: Material; spacing: number; halfWidth: number; thickness: number };
  station: { roof: Material; pillar: Material; trim: Material };
  brake: Material;
  blockBrake: Material;
  chain: Material;
}

export const TRACK_LOOKS: Record<TrackArt, TrackLook> = {
  wood: {
    gauge: 0.1,
    railSize: 0.032,
    rail: metal('steel'),
    stringers: { width: 0.07, depth: 0.1, drop: 0.07, mat: timber('wood') },
    tie: { mat: timber('timber'), spacing: 0.0625, halfWidth: 0.15, thickness: 0.03 },
    station: { roof: mat('brick'), pillar: mat('timber'), trim: mat('yellow') },
    brake: mat('red'),
    blockBrake: mat('blue'),
    chain: mat('steel'),
  },
  steel: {
    gauge: 0.095,
    railSize: 0.04,
    rail: metal('white'),
    tubularRails: true,
    spine: { width: 0.085, depth: 0.075, drop: 0.07, mat: mat('blue') },
    tie: { mat: mat('steel'), spacing: 0.125, halfWidth: 0.125, thickness: 0.03 },
    station: { roof: mat('blue'), pillar: mat('white'), trim: mat('red') },
    brake: mat('red'),
    blockBrake: mat('yellow'),
    chain: mat('steel'),
  },
  suspended: {
    gauge: 0.09,
    railSize: 0.035,
    rail: metal('foam'),
    tubularRails: true,
    railRise: 0.25,
    spine: { width: 0.09, depth: 0.058, drop: -0.055, mat: mat('purple') },
    tie: { mat: mat('steel'), spacing: 0.125, halfWidth: 0.115, thickness: 0.03 },
    station: { roof: mat('purple'), pillar: mat('blue'), trim: mat('foam') },
    brake: mat('orange'),
    blockBrake: mat('yellow'),
    chain: mat('steel'),
  },
  junior: {
    gauge: 0.08,
    railSize: 0.036,
    rail: metal('yellow'),
    tubularRails: true,
    spine: { width: 0.07, depth: 0.06, drop: 0.06, mat: mat('green') },
    tie: { mat: mat('green'), spacing: 0.125, halfWidth: 0.105, thickness: 0.028 },
    station: { roof: mat('green'), pillar: mat('white'), trim: mat('yellow') },
    brake: mat('red'),
    blockBrake: mat('blue'),
    chain: mat('steel'),
  },
  'single-rail': {
    gauge: 0,
    railSize: 0.085,
    rail: metal('white'),
    spine: { width: 0.055, depth: 0.075, drop: 0.06, mat: mat('green') },
    tie: { mat: mat('green'), spacing: 0.25, halfWidth: 0.05, thickness: 0.03 },
    station: { roof: mat('green'), pillar: mat('white'), trim: mat('yellow') },
    brake: mat('red'),
    blockBrake: mat('blue'),
    chain: mat('steel'),
  },
  trough: {
    gauge: 0.18,
    railSize: 0.022,
    rail: metal('foam'),
    trough: { floorHalfWidth: 0.085, lipHeight: 0.09, mat: mat('steel') },
    tie: { mat: mat('blue'), spacing: 0.18, halfWidth: 0.16, thickness: 0.027 },
    station: { roof: mat('blue'), pillar: mat('foam'), trim: mat('orange') },
    brake: mat('orange'),
    blockBrake: mat('yellow'),
    chain: mat('white'),
  },
};

export interface SupportLook {
  /** A braced pair of posts, or a single tube. */
  kind: 'bent' | 'tube';
  mat: Material;
  brace: Material;
  /** Half the span between the posts of a bent. */
  half: number;
  size: number;
}

function tube(color: string, size: number, brace = 'steel'): SupportLook {
  return { kind: 'tube', mat: metal(color), brace: metal(brace), half: 0, size };
}

function bent(color: string, brace: string, half: number, size: number): SupportLook {
  return { kind: 'bent', mat: timber(color), brace: timber(brace), half, size };
}

export const SUPPORT_LOOKS: Record<CoasterFamily, SupportLook> = {
  wood: bent('timber', 'wood', 0.14, 0.065),
  steel: tube('white', 0.085),
  junior: tube('green', 0.06),
  mouse: { kind: 'bent', mat: mat('purple'), brace: mat('timber'), half: 0.1, size: 0.05 },
  coil: { kind: 'tube', mat: mat('orange'), brace: mat('steel'), half: 0.11, size: 0.078 },
  quarry: { kind: 'bent', mat: mat('wood'), brace: mat('steel'), half: 0.13, size: 0.06 },
  summit: { kind: 'tube', mat: mat('purple'), brace: mat('white'), half: 0.12, size: 0.065 },
  saddle: { kind: 'tube', mat: mat('green'), brace: mat('timber'), half: 0.07, size: 0.05 },
  skyline: { kind: 'tube', mat: mat('blue'), brace: mat('foam'), half: 0.13, size: 0.09 },
  switchback: { kind: 'bent', mat: mat('red'), brace: mat('wood'), half: 0.09, size: 0.047 },
  whirlpool: { kind: 'tube', mat: mat('pink'), brace: mat('blue'), half: 0.11, size: 0.06 },
  boardwalk: { kind: 'bent', mat: mat('timber'), brace: mat('white'), half: 0.16, size: 0.047 },
  alpine: { kind: 'bent', mat: mat('blue'), brace: mat('white'), half: 0.14, size: 0.06 },
  'iron-vortex': tube('steel', 0.09, 'red'),
  cloudbreaker: tube('blue', 0.11, 'white'),
  'horizon-giant': tube('timber', 0.125, 'yellow'),
  'cliff-plunge': tube('red', 0.1, 'white'),
  highstep: tube('green', 0.08, 'steel'),
  'night-talon': bent('purple', 'steel', 0.22, 0.067),
  'canopy-swing': bent('green', 'timber', 0.23, 0.061),
  'lantern-gliders': bent('yellow', 'steel', 0.18, 0.045),
  crosswind: bent('red', 'white', 0.21, 0.052),
  'kite-switchback': bent('blue', 'foam', 0.17, 0.05),
  'rail-pulse': bent('steel', 'pink', 0.2, 0.072),
  'sunray-flight': bent('blue', 'yellow', 0.23, 0.063),
  'starboard-glide': tube('blue', 0.067, 'foam'),
  'axis-shift': tube('steel', 0.11, 'yellow'),
  'ribbon-roll': tube('purple', 0.057, 'white'),
  'pinwheel-dash': tube('pink', 0.052, 'yellow'),
  'timber-turnabout': bent('timber', 'red', 0.14, 0.057),
  'estuary-run': bent('green', 'wood', 0.15, 0.06),
  'pocket-sled': tube('orange', 0.051, 'steel'),
  'magline-loop': tube('red', 0.071, 'purple'),
  'pressure-spike': tube('white', 0.103, 'orange'),
  'echo-drop': tube('steel', 0.083, 'blue'),
};
