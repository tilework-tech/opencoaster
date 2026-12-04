/** Stable IDs stored in the low four bits of the path appearance byte. */
export const enum PathStyle {
  Tarmac = 0,
  CrazyPaving = 1,
  Dirt = 2,
  Ash = 3,
  Road = 4,
  Terracotta = 5,
  Forest = 6,
  Ocean = 7,
  Plum = 8,
  QueueBlue = 9,
  QueueGreen = 10,
  QueueGold = 11,
  QueueViolet = 12,
  Boardwalk = 13,
  Brick = 14,
}

export const enum PathRailing {
  Default = 0,
  Timber = 1,
  Iron = 2,
  Stone = 3,
  Copper = 4,
  Glass = 5,
  Rope = 6,
}

const STYLE_MASK = 15;
const APPEARANCE_SHIFT = 4;

export const PATH_STYLES = [
  { key: 'tarmac', label: 'Tarmac', color: '#55565a', palette: 'asphalt', pattern: 'asphalt' },
  {
    key: 'crazy-paving',
    label: 'Crazy paving',
    color: '#a9a193',
    palette: 'paving',
    pattern: 'paving',
  },
  { key: 'dirt', label: 'Dirt', color: '#987047', palette: 'dirt', pattern: 'gravel' },
  { key: 'ash', label: 'Ash', color: '#a49e91', palette: 'stone', pattern: 'gravel' },
  { key: 'road', label: 'Road', color: '#414049', palette: 'asphalt', pattern: 'road' },
  {
    key: 'terracotta',
    label: 'Terracotta tarmac',
    color: '#a1554b',
    palette: 'brick',
    pattern: 'asphalt',
  },
  { key: 'forest', label: 'Forest tarmac', color: '#4c7354', palette: 'green', pattern: 'asphalt' },
  { key: 'ocean', label: 'Ocean tarmac', color: '#47658c', palette: 'blue', pattern: 'asphalt' },
  { key: 'plum', label: 'Plum tarmac', color: '#795072', palette: 'purple', pattern: 'asphalt' },
  { key: 'queue-blue', label: 'Blue queue', color: '#5175a8', palette: 'blue', pattern: 'brick' },
  {
    key: 'queue-green',
    label: 'Green queue',
    color: '#628554',
    palette: 'green',
    pattern: 'brick',
  },
  { key: 'queue-gold', label: 'Gold queue', color: '#b59442', palette: 'yellow', pattern: 'brick' },
  {
    key: 'queue-violet',
    label: 'Violet queue',
    color: '#986cab',
    palette: 'purple',
    pattern: 'brick',
  },
  {
    key: 'boardwalk',
    label: 'Wooden boardwalk',
    color: '#986540',
    palette: 'wood',
    pattern: 'planks',
  },
  { key: 'brick', label: 'Brick paving', color: '#aa6350', palette: 'brick', pattern: 'brickwork' },
] as const;

export const DEFAULT_QUEUE_STYLE = {
  key: 'queue',
  label: 'Rose queue',
  color: '#b77d9d',
  palette: 'brick',
  pattern: 'brick',
} as const;

export const PATH_RAILINGS = [
  { key: 'default', label: 'Default', rail: 'white', post: 'red', bars: 2 },
  { key: 'timber', label: 'Timber', rail: 'wood', post: 'timber', bars: 2 },
  { key: 'iron', label: 'Iron', rail: 'steel', post: 'asphalt', bars: 3 },
  { key: 'stone', label: 'Stone', rail: 'stone', post: 'paving', bars: 1 },
  { key: 'copper', label: 'Copper', rail: 'orange', post: 'brick', bars: 2 },
  { key: 'glass', label: 'Glass', rail: 'glass', post: 'steel', bars: 1 },
  { key: 'rope', label: 'Rope', rail: 'yellow', post: 'timber', bars: 1 },
] as const;

export type PathSpriteStyle = (typeof PATH_STYLES)[number]['key'] | 'queue';

export function pathAppearance(style: PathStyle, railing: PathRailing): number {
  return style | (railing << APPEARANCE_SHIFT);
}

export function pathSurfaceAppearance(appearance: number, queue: boolean) {
  const style = PATH_STYLES[appearance & STYLE_MASK] ?? PATH_STYLES[PathStyle.Tarmac];
  if (queue) return style.pattern === 'brick' ? style : DEFAULT_QUEUE_STYLE;
  return style.pattern === 'brick' ? PATH_STYLES[PathStyle.Tarmac] : style;
}

export function pathRailingAppearance(appearance: number): PathRailing {
  const railing = appearance >> APPEARANCE_SHIFT;
  return PATH_RAILINGS[railing] ? railing : PathRailing.Default;
}

/** Persisted terrain material IDs. The gaps preserve the established grass, sand, dirt and rock IDs. */
export const enum LandMaterial {
  Grass = 0,
  Sand = 1,
  Dirt = 4,
  Rock = 5,
  Meadow = 7,
  RoseSand = 8,
  Basalt = 9,
  Frost = 10,
  Checker = 11,
  Grid = 12,
  SavannaGrass = 13,
  RainforestFloor = 14,
  TundraSnow = 15,
  DesertSand = 16,
  WetlandMud = 17,
}

export const enum TerrainEdgeStyle {
  Natural = 0,
  Masonry = 1,
  Ice = 2,
  Timber = 3,
}

export const TERRAIN_MATERIALS = [
  { id: LandMaterial.Grass, key: 'grass', label: 'Grass', color: '#5c9c50' },
  { id: LandMaterial.Sand, key: 'sand', label: 'Sand', color: '#d5bd80' },
  { id: LandMaterial.Dirt, key: 'dirt', label: 'Dirt', color: '#806445' },
  { id: LandMaterial.Rock, key: 'rock', label: 'Rock', color: '#888486' },
  { id: LandMaterial.Meadow, key: 'meadow', label: 'Meadow', color: '#668b3d' },
  { id: LandMaterial.RoseSand, key: 'rose-sand', label: 'Rose sand', color: '#bf8465' },
  { id: LandMaterial.Basalt, key: 'basalt', label: 'Basalt', color: '#5b4552' },
  { id: LandMaterial.Frost, key: 'frost', label: 'Frost', color: '#b8d6d9' },
  { id: LandMaterial.Checker, key: 'checker', label: 'Chequerboard', color: '#a999aa' },
  { id: LandMaterial.Grid, key: 'grid', label: 'Gridded slate', color: '#515f68' },
  { id: LandMaterial.SavannaGrass, key: 'savanna-grass', label: 'Savanna grass', color: '#9c914e' },
  {
    id: LandMaterial.RainforestFloor,
    key: 'rainforest-floor',
    label: 'Rainforest floor',
    color: '#594a30',
  },
  { id: LandMaterial.TundraSnow, key: 'tundra-snow', label: 'Tundra snow', color: '#d3e1e1' },
  { id: LandMaterial.DesertSand, key: 'desert-sand', label: 'Desert sand', color: '#d7ac69' },
  { id: LandMaterial.WetlandMud, key: 'wetland-mud', label: 'Wetland mud', color: '#64614b' },
] as const;

export const TERRAIN_EDGES = [
  { key: 'natural', label: 'Natural edge', color: '#806445' },
  { key: 'masonry', label: 'Stone edge', color: '#72747a' },
  { key: 'ice', label: 'Ice edge', color: '#81b5c5' },
  { key: 'timber', label: 'Timber edge', color: '#946545' },
] as const;

export type TerrainMaterialKey = (typeof TERRAIN_MATERIALS)[number]['key'];

export const TERRAIN_MATERIAL_BY_KEY = Object.fromEntries(
  TERRAIN_MATERIALS.map((material) => [material.key, material.id]),
) as Readonly<Record<TerrainMaterialKey, LandMaterial>>;

const MATERIAL_BY_ID = Object.fromEntries(
  TERRAIN_MATERIALS.map((material) => [material.id, material]),
) as Partial<Record<number, (typeof TERRAIN_MATERIALS)[number]>>;

// A saved terrain byte uses the low nibble for material IDs and bits 4–5 for cliff
// edges. Bit 6 extends the material ID without moving any existing edge or material.
const TERRAIN_EDGE_MASK = 0x30;
const TERRAIN_MATERIAL_HIGH = 0x40;

function terrainMaterialId(appearance: number): number {
  return (appearance & STYLE_MASK) | ((appearance & TERRAIN_MATERIAL_HIGH) >> 2);
}

export function terrainMaterial(tileAppearance: number) {
  return MATERIAL_BY_ID[terrainMaterialId(tileAppearance)] ?? TERRAIN_MATERIALS[0];
}

export function terrainEdge(tileAppearance: number) {
  return (
    TERRAIN_EDGES[(tileAppearance & TERRAIN_EDGE_MASK) >> APPEARANCE_SHIFT] ?? TERRAIN_EDGES[0]
  );
}

export function terrainAppearance(
  material: number | undefined,
  appearance: number,
  edge?: number,
): number {
  const id = material ?? terrainMaterialId(appearance);
  return (
    (id & STYLE_MASK) |
    ((id & 0x10) << 2) |
    (edge === undefined ? appearance & TERRAIN_EDGE_MASK : edge << APPEARANCE_SHIFT)
  );
}
