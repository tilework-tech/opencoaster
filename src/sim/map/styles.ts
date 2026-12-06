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
  { key: 'tarmac', label: 'Tarmac', color: '#565b66', palette: 'asphalt', pattern: 'asphalt' },
  {
    key: 'crazy-paving',
    label: 'Crazy paving',
    color: '#c4b08e',
    palette: 'paving',
    pattern: 'paving',
  },
  { key: 'dirt', label: 'Dirt', color: '#a87748', palette: 'dirt', pattern: 'gravel' },
  { key: 'ash', label: 'Ash', color: '#b2aca0', palette: 'stone', pattern: 'gravel' },
  { key: 'road', label: 'Road', color: '#434852', palette: 'asphalt', pattern: 'road' },
  {
    key: 'terracotta',
    label: 'Terracotta tarmac',
    color: '#b85947',
    palette: 'brick',
    pattern: 'asphalt',
  },
  { key: 'forest', label: 'Forest tarmac', color: '#447c50', palette: 'green', pattern: 'asphalt' },
  { key: 'ocean', label: 'Ocean tarmac', color: '#3e6d9e', palette: 'blue', pattern: 'asphalt' },
  { key: 'plum', label: 'Plum tarmac', color: '#835280', palette: 'purple', pattern: 'asphalt' },
  { key: 'queue-blue', label: 'Blue queue', color: '#4378bd', palette: 'blue', pattern: 'brick' },
  {
    key: 'queue-green',
    label: 'Green queue',
    color: '#4e9654',
    palette: 'green',
    pattern: 'brick',
  },
  { key: 'queue-gold', label: 'Gold queue', color: '#d4a234', palette: 'yellow', pattern: 'brick' },
  {
    key: 'queue-violet',
    label: 'Violet queue',
    color: '#9662bc',
    palette: 'purple',
    pattern: 'brick',
  },
  {
    key: 'boardwalk',
    label: 'Wooden boardwalk',
    color: '#a66838',
    palette: 'wood',
    pattern: 'planks',
  },
  { key: 'brick', label: 'Brick paving', color: '#bc5f46', palette: 'brick', pattern: 'brickwork' },
] as const;

export const DEFAULT_QUEUE_STYLE = {
  key: 'queue',
  label: 'Rose queue',
  color: '#cc6a8e',
  palette: 'pink',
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
  { id: LandMaterial.Grass, key: 'grass', label: 'Grass', color: '#54ba44' },
  { id: LandMaterial.Sand, key: 'sand', label: 'Sand', color: '#f0d386' },
  { id: LandMaterial.Dirt, key: 'dirt', label: 'Dirt', color: '#9e6b40' },
  { id: LandMaterial.Rock, key: 'rock', label: 'Rock', color: '#90969f' },
  { id: LandMaterial.Meadow, key: 'meadow', label: 'Meadow', color: '#6cc83e' },
  { id: LandMaterial.RoseSand, key: 'rose-sand', label: 'Rose sand', color: '#dc774d' },
  { id: LandMaterial.Basalt, key: 'basalt', label: 'Basalt', color: '#595168' },
  { id: LandMaterial.Frost, key: 'frost', label: 'Frost', color: '#bce6f5' },
  { id: LandMaterial.Checker, key: 'checker', label: 'Chequerboard', color: '#bab4c8' },
  { id: LandMaterial.Grid, key: 'grid', label: 'Gridded slate', color: '#5b7082' },
  { id: LandMaterial.SavannaGrass, key: 'savanna-grass', label: 'Savanna grass', color: '#bfa844' },
  {
    id: LandMaterial.RainforestFloor,
    key: 'rainforest-floor',
    label: 'Rainforest floor',
    color: '#4d6938',
  },
  { id: LandMaterial.TundraSnow, key: 'tundra-snow', label: 'Tundra snow', color: '#eaf5fc' },
  { id: LandMaterial.DesertSand, key: 'desert-sand', label: 'Desert sand', color: '#eaa958' },
  { id: LandMaterial.WetlandMud, key: 'wetland-mud', label: 'Wetland mud', color: '#586d4d' },
] as const;

export const TERRAIN_EDGES = [
  { key: 'natural', label: 'Natural edge', color: '#9c633b' },
  { key: 'masonry', label: 'Stone edge', color: '#8c8b86' },
  { key: 'ice', label: 'Ice edge', color: '#78cbe8' },
  { key: 'timber', label: 'Timber edge', color: '#9d6237' },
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
