/**
 * Stable ride music IDs, stored per ride. Style zero picks the ride category's default; the `key`
 * names the loop the audio engine renders, so the simulation stores only the integer ID.
 */
export const RIDE_MUSIC_STYLES = [
  { id: 0, name: 'Automatic', key: '' },
  { id: 1, name: 'Carousel Organ', key: 'organ' },
  { id: 2, name: 'Upbeat', key: 'upbeat' },
  { id: 3, name: 'Midway Waltz', key: 'waltz' },
  { id: 4, name: 'Lagoon Steel', key: 'steel' },
  { id: 5, name: 'Moonlit Manor', key: 'manor' },
  { id: 6, name: 'Starfield Drift', key: 'starfield' },
  { id: 7, name: 'Dusty Trail', key: 'trail' },
  { id: 8, name: 'Lantern Garden', key: 'lantern' },
  { id: 9, name: 'Canopy Drums', key: 'canopy' },
  { id: 10, name: 'Neon Circuit', key: 'neon' },
  { id: 11, name: 'Gravel Rock', key: 'gravel' },
  { id: 12, name: 'Castle Courtyard', key: 'castle' },
  { id: 13, name: 'Sugar Rush', key: 'sugar' },
  { id: 14, name: 'Frost Chimes', key: 'frost' },
] as const;

export type RideMusicEntry = (typeof RIDE_MUSIC_STYLES)[number];

/** Loop names of the selectable styles (every entry but Automatic). */
export type RideMusicKey = Exclude<RideMusicEntry['key'], ''>;

export const RIDE_MUSIC_AUTOMATIC = 0;

export const RIDE_MUSIC_STYLE_COUNT = RIDE_MUSIC_STYLES.length;

export function isRideMusicStyle(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < RIDE_MUSIC_STYLE_COUNT;
}

export function rideMusic(id: number): RideMusicEntry | undefined {
  return isRideMusicStyle(id) ? RIDE_MUSIC_STYLES[id] : undefined;
}
