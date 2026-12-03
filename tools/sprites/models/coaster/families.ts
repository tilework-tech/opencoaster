import type { CoasterFamily, TrackArt } from '../../../../src/render/coaster-art';
import { material } from '../../mesh';
import type { Material } from '../../mesh';
import { ramp } from '../../palette';

const mat = (name: string): Material => material(ramp(name));

export interface TrackLook {
  /** Half the distance between the rail centres, or zero for a single rail. */
  gauge: number;
  railSize: number;
  rail: Material;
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
    rail: mat('steel'),
    stringers: { width: 0.07, depth: 0.1, drop: 0.07, mat: mat('wood') },
    tie: { mat: mat('timber'), spacing: 0.0625, halfWidth: 0.15, thickness: 0.03 },
    station: { roof: mat('brick'), pillar: mat('timber'), trim: mat('yellow') },
    brake: mat('red'),
    blockBrake: mat('blue'),
    chain: mat('steel'),
  },
  steel: {
    gauge: 0.095,
    railSize: 0.04,
    rail: mat('white'),
    spine: { width: 0.085, depth: 0.075, drop: 0.07, mat: mat('blue') },
    tie: { mat: mat('steel'), spacing: 0.125, halfWidth: 0.125, thickness: 0.03 },
    station: { roof: mat('blue'), pillar: mat('white'), trim: mat('red') },
    brake: mat('red'),
    blockBrake: mat('yellow'),
    chain: mat('steel'),
  },
  junior: {
    gauge: 0.08,
    railSize: 0.036,
    rail: mat('yellow'),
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
    rail: mat('white'),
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
    rail: mat('foam'),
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

export const SUPPORT_LOOKS: Record<CoasterFamily, SupportLook> = {
  wood: { kind: 'bent', mat: mat('timber'), brace: mat('wood'), half: 0.14, size: 0.055 },
  steel: { kind: 'tube', mat: mat('white'), brace: mat('steel'), half: 0.1, size: 0.075 },
  junior: { kind: 'tube', mat: mat('green'), brace: mat('steel'), half: 0.1, size: 0.06 },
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
};
