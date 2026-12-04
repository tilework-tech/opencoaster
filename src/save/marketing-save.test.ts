import { expect, it } from 'vitest';
import { hashWorld } from '../sim/core/hash';
import { applyEconomyCommand, EconomyResult } from '../sim/economy/actions';
import { TICKS_PER_WEEK } from '../sim/economy/calendar';
import { economySystem } from '../sim/economy/economy-system';
import { LedgerCategory } from '../sim/economy/ledger';
import { flatWorld } from '../sim/integration/fixtures';
import { allWorldViews, withoutColumns } from './legacy-save-fixtures';
import { deserialize, serialize } from './save';

function withLegacyCampaign(bytes: Uint8Array): Uint8Array {
  const oldBody = 8 + new DataView(bytes.buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, oldBody)));
  delete header.economy.activeCampaigns;
  Object.assign(header.economy, { campaignId: 1, campaignWeeksLeft: 2, campaignTarget: -1 });
  const encoded = new TextEncoder().encode(JSON.stringify(header));
  const result = new Uint8Array(8 + encoded.length + bytes.length - oldBody);
  result.set(bytes.subarray(0, 4));
  new DataView(result.buffer).setUint32(4, encoded.length, true);
  result.set(encoded, 8);
  result.set(bytes.subarray(oldBody), 8 + encoded.length);
  return result;
}

it.each([
  [50, TICKS_PER_WEEK - 4],
  [51, TICKS_PER_WEEK - 4],
  [51, TICKS_PER_WEEK],
])('resumes a v%i campaign starting at tick %i', (version, start) => {
  const world = flatWorld();
  world.tick = start;
  const animal = world.animals.spawn();
  world.animals.cols.escapeExhibit[animal] = 7;
  const legacy = withoutColumns(serialize(world), version, allWorldViews(world), []);
  const loaded = deserialize(withLegacyCampaign(legacy));
  expect(applyEconomyCommand(loaded, { type: 'startCampaign', campaignId: 0, weeks: 1 })).toBe(
    EconomyResult.Ok,
  );
  const restored = deserialize(serialize(loaded));
  expect(hashWorld(restored)).toBe(hashWorld(loaded));
  expect(restored.animals.cols.escapeExhibit[animal]).toBe(version === 51 ? 7 : 0);
  for (const tick of [TICKS_PER_WEEK, start + TICKS_PER_WEEK, 2 * TICKS_PER_WEEK]) {
    loaded.tick = restored.tick = tick;
    economySystem.update(loaded);
    economySystem.update(restored);
    expect(hashWorld(restored)).toBe(hashWorld(loaded));
  }
  expect(restored.economy.monthlyTotals[LedgerCategory.Marketing]).toBe(-75_000);
});
