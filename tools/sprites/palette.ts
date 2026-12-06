export type Rgb = readonly [number, number, number];

/** Shade levels per colour ramp, darkest to lightest. */
export const RAMP_LEVELS = 5;

const RAMPS: Record<string, readonly string[]> = {
  outline: ['#2a1c18'],
  asphalt: ['#41464f', '#525863', '#676e7a', '#7f8794', '#9aa2af'],
  paving: ['#867054', '#a18968', '#bda37e', '#d6be98', '#ecd7b4'],
  dirt: ['#583c24', '#704d2f', '#89603b', '#a37649', '#bc8e5b'],
  brick: ['#753526', '#944432', '#b35740', '#cf6e52', '#e78c6d'],
  stone: ['#747068', '#8f8a80', '#aba69a', '#c8c3b6', '#e6e1d3'],
  steel: ['#3a4048', '#505862', '#68727e', '#8591a0', '#a6b3c2'],
  white: ['#8a8a96', '#acacb6', '#cbcbd2', '#e4e2e0', '#f8f4ec'],
  red: ['#5e1a1c', '#7f2326', '#a32d2f', '#c93d38', '#e5594a'],
  orange: ['#6a3010', '#8c4414', '#b3591a', '#d97a26', '#f2a040'],
  yellow: ['#7a5c12', '#a07c18', '#c8a020', '#e8c53a', '#fbe36a'],
  green: ['#1d4a28', '#2a6335', '#3a7d42', '#53a053', '#7cc26c'],
  blue: ['#1c2f5e', '#284382', '#3659a8', '#4c76c9', '#6f9be6'],
  purple: ['#3d2257', '#55337a', '#70499c', '#8f66bd', '#b08ad8'],
  pink: ['#6e2a48', '#8f3a5c', '#b44f74', '#d46f90', '#ee94b0'],
  wood: ['#56321c', '#734426', '#925a34', '#b27345', '#cf915d'],
  timber: ['#7b5a38', '#96704a', '#b08a5e', '#c9a574', '#e0c28f'],
  glass: ['#1b2230', '#26344a', '#33496a', '#4a6a94', '#7ea2c8'],
  foam: ['#86d4e8', '#b0e8f5', '#d6f5fc', '#effcff', '#ffffff'],
  skin: ['#8a5a3c', '#b07650', '#d49a72', '#efbf9a', '#ffdcc0'],
  gloom: ['#0c0908', '#14100e', '#1d1713', '#2a1f19'],
  grass: ['#266927', '#358533', '#48a33e', '#62c24b', '#86dc64'],
  'animal-gold': ['#694024', '#976237', '#c59152', '#e3b56f', '#f6d692'],
  'animal-chestnut': ['#382421', '#59392d', '#805137', '#a96f47', '#cf955c'],
  'animal-slate': ['#242633', '#3c4252', '#596374', '#7f8999', '#a7b0ba'],
  signal: ['#154a59', '#166d80', '#1398a9', '#39cfda', '#79fff2'],
  'animal-ivory': ['#988378', '#b6a698', '#d8c9b6', '#eee2ce', '#fff3de'],
};

/** Water base shades, darkest to lightest. */
const WATER_BLUES = ['#1f9ac8', '#24a1ce', '#28a7d3', '#2daed9', '#32b5de'];

function hex(value: string): Rgb {
  const n = Number.parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const PALETTE: Rgb[] = [];
const rampIndices = new Map<string, number[]>();

function register(color: string): number {
  return registerRgb(hex(color));
}

function registerRgb(rgb: Rgb): number {
  const existing = PALETTE.findIndex((c) => c[0] === rgb[0] && c[1] === rgb[1] && c[2] === rgb[2]);
  if (existing >= 0) return existing;
  PALETTE.push(rgb);
  return PALETTE.length - 1;
}

for (const [name, colors] of Object.entries(RAMPS)) rampIndices.set(name, colors.map(register));

const waterIndices = WATER_BLUES.map(register);

/** Palette indices of a named ramp, darkest first. */
export function ramp(name: string): number[] {
  const indices = rampIndices.get(name);
  if (!indices) throw new Error(`Unknown palette ramp ${name}`);
  return indices;
}

export const OUTLINE = ramp('outline')[0];

export function waterColor(shade: number): number {
  return waterIndices[Math.max(0, Math.min(waterIndices.length - 1, shade))];
}

const worldRamps = new Map<readonly number[], number[]>();
const shadeBelow: number[] = [];
for (const indices of rampIndices.values()) {
  const steps = [indices[0]];
  for (let i = 1; i < indices.length; i++) {
    const dark = PALETTE[indices[i - 1]];
    const light = PALETTE[indices[i]];
    const warmth = i / (indices.length - 1);
    const between = registerRgb([
      Math.min(255, Math.round((dark[0] + light[0]) / 2 + 5 * warmth)),
      Math.min(255, Math.round((dark[1] + light[1]) / 2 + 2 * warmth)),
      Math.max(0, Math.round((dark[2] + light[2]) / 2 - 4 * warmth)),
    ]);
    shadeBelow[between] = steps.at(-1)!;
    shadeBelow[indices[i]] = between;
    steps.push(between, indices[i]);
  }
  worldRamps.set(indices, steps);
}

export function worldRamp(indices: readonly number[]): readonly number[] {
  return worldRamps.get(indices) ?? indices;
}

export function contactShade(index: number): number {
  return shadeBelow[index] ?? index;
}

if (PALETTE.length > 255) throw new Error('Palette exceeds 255 opaque entries');
