export type Rgb = readonly [number, number, number];

/** Shade levels per colour ramp, darkest to lightest. */
export const RAMP_LEVELS = 5;

const RAMPS: Record<string, readonly string[]> = {
  outline: ['#1e1a26'],
  asphalt: ['#333b4d', '#465066', '#5e687c', '#7c8494', '#a0a5ad'],
  paving: ['#6e5c56', '#8d7868', '#b29b7c', '#d5be94', '#f3e1b8'],
  dirt: ['#48322c', '#654534', '#855c3e', '#a7784b', '#c9985f'],
  brick: ['#5d262f', '#823736', '#ad4f40', '#d26d50', '#f0946a'],
  stone: ['#5c6272', '#7a808d', '#a0a2a4', '#c8c4b7', '#eee7d2'],
  steel: ['#2d364b', '#445169', '#617088', '#8695ab', '#b8c3ce'],
  white: ['#78819c', '#9da4ba', '#c5c9d6', '#e7e5df', '#fff9eb'],
  red: ['#4d1424', '#761d2c', '#a52a30', '#d23f36', '#f46449'],
  orange: ['#5b2619', '#863b1a', '#b7561c', '#e27c24', '#fcaa3f'],
  yellow: ['#6a4c16', '#987018', '#c89c1e', '#efc834', '#ffed74'],
  green: ['#143e2e', '#1f5b38', '#327e42', '#52a74f', '#85d165'],
  blue: ['#162456', '#223b80', '#3359b0', '#4c7dd6', '#78aaf4'],
  purple: ['#2e194e', '#4a2c77', '#6c46a0', '#9267c6', '#bc93e8'],
  pink: ['#592045', '#83315d', '#b14977', '#db6d92', '#f89cb6'],
  wood: ['#462720', '#683c27', '#8e5633', '#b57544', '#db9c5f'],
  timber: ['#644b39', '#87674a', '#ad865d', '#d0a873', '#eed297'],
  glass: ['#151f34', '#213454', '#314d78', '#4d76a8', '#8ebce2'],
  foam: ['#86d4e8', '#b0e8f5', '#d6f5fc', '#effcff', '#ffffff'],
  skin: ['#7b4c3c', '#a76d4f', '#d2956f', '#f1be94', '#ffe2bf'],
  gloom: ['#0b0a13', '#141220', '#1e1b2d', '#2c273b'],
  grass: ['#1c5830', '#2c7c38', '#45a240', '#69c74a', '#99e764'],
  'animal-gold': ['#694024', '#976237', '#c59152', '#e3b56f', '#f6d692'],
  'animal-chestnut': ['#382421', '#59392d', '#805137', '#a96f47', '#cf955c'],
  'animal-slate': ['#242633', '#3c4252', '#596374', '#7f8999', '#a7b0ba'],
  signal: ['#154a59', '#166d80', '#1398a9', '#39cfda', '#79fff2'],
  'animal-ivory': ['#988378', '#b6a698', '#d8c9b6', '#eee2ce', '#fff3de'],
};

/** Water base shades, darkest to lightest: rich deep sunlit lake-blue (#266898–#3884b6), low-contrast body under sky-lit ripples. */
const WATER_BLUES = ['#266898', '#2a6f9f', '#2e76a6', '#337dae', '#3884b6'];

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
    const t = i / (indices.length - 1);
    // Hue-shifted bridge: cool slate-violet in deep shadows, warm golden sunlight toward highlights.
    const cool = Math.max(0, 0.55 - t) * 2;
    const warm = Math.max(0, t - 0.35) / 0.65;
    const between = registerRgb([
      Math.max(0, Math.min(255, Math.round((dark[0] + light[0]) / 2 + 6 * warm - 3 * cool))),
      Math.max(0, Math.min(255, Math.round((dark[1] + light[1]) / 2 + 3 * warm - 1 * cool))),
      Math.max(0, Math.min(255, Math.round((dark[2] + light[2]) / 2 - 5 * warm + 5 * cool))),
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
