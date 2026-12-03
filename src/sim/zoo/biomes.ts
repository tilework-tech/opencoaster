/** Stable bits. A scenery item may contribute to more than one biome. */
export const enum Biome {
  Savanna = 1 << 0,
  Rainforest = 1 << 1,
  Tundra = 1 << 2,
  Desert = 1 << 3,
  Wetland = 1 << 4,
}
