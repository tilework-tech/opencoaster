/** Stable appearance IDs, stored per ride. Style zero keeps the ride family's default art. */
export const STATION_STYLES = [
  { id: 0, name: 'Ride default', sprite: '' },
  { id: 1, name: 'Copper Canopy', sprite: 'copper-canopy' },
  { id: 2, name: 'Glass Pavilion', sprite: 'glass-pavilion' },
  { id: 3, name: 'Timber Depot', sprite: 'timber-depot' },
] as const;

export function stationStyle(id: number): (typeof STATION_STYLES)[number] | undefined {
  return STATION_STYLES.find((style) => style.id === id);
}
