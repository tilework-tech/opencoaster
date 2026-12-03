/** Saved indexes are stable. The default preserves each ride family's original colours. */
export const RIDE_COLOURS = [
  { name: 'Original', rgb: 0 },
  { name: 'Crimson', rgb: 0xe24751 },
  { name: 'Lagoon', rgb: 0x32bbcf },
  { name: 'Gold', rgb: 0xefbb49 },
  { name: 'Forest', rgb: 0x53ae76 },
  { name: 'Orchid', rgb: 0xb477de },
  { name: 'Cobalt', rgb: 0x647be3 },
  { name: 'Copper', rgb: 0xe2834d },
] as const;

export function rideColourRgb(index: number): number {
  return RIDE_COLOURS[index]?.rgb ?? 0;
}

function validRideColour(index: unknown): boolean {
  return (
    typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index < RIDE_COLOURS.length
  );
}

export function validRideColours(track: unknown, vehicle: unknown): boolean {
  return (
    (track !== undefined || vehicle !== undefined) &&
    (track === undefined || validRideColour(track)) &&
    (vehicle === undefined || validRideColour(vehicle))
  );
}
