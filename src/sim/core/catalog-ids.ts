/** Inclusive allocations for persistent catalog IDs. Existing IDs must never be reassigned. */
const allocations = {
  ride: [
    [1, 32, 'existing'],
    [100, 199, 'W3'],
    [200, 249, 'W4'],
    [250, 299, 'W5'],
    [300, 349, 'W6'],
  ],
  track: [
    [0, 98, 'existing'],
    [100, 299, 'W2'],
    [300, 399, 'W5'],
  ],
  shop: [
    [0, 12, 'existing'],
    [13, 39, 'W6'],
    [40, 41, 'W2'],
  ],
  scenery: [
    [0, 31, 'existing'],
    [1000, 8999, 'W7'],
    [9000, 9099, 'W4'],
    [9200, 9219, 'Z6'],
    [10000, 10099, 'Z2'],
  ],
} as const;

export function catalogIdOwner(catalog: keyof typeof allocations, id: number) {
  if (!Number.isInteger(id)) return undefined;
  return allocations[catalog].find(([first, last]) => id >= first && id <= last)?.[2];
}
