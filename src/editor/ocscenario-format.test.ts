import { describe, expect, it } from 'vitest';
import { deserialize, SAVE_VERSION, serialize } from '../save/save';
import { Simulation } from '../sim/core/simulation';
import { generateEditorPreset, placeEditorEntrance } from '../sim/editor/editor-commands';
import { OWNED } from '../sim/map/tile-map';
import { SceneryItem } from '../sim/map/scenery';
import { RideType } from '../sim/rides/ride-types';
import { SCENARIOS } from '../sim/scenario/catalog';
import { ObjectiveKind } from '../sim/scenario/scenario';
import { createMemoryCustomScenarioStore } from './custom-scenarios-store';
import {
  decodeScenarioImport,
  draftFromBuiltInScenario,
  draftToScenarioDef,
  encodeOcScenario,
} from './ocscenario-format';
import { createDraft } from './scenario-draft';

describe('.ocscenario format and custom scenarios store', () => {
  it('keeps SAVE_VERSION at v59 and round-trips sheer cliffs, rides, paths, scenery, entrance, and objective losslessly', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);

    const sim = new Simulation({ seed: 42, width: 32, height: 32 });
    generateEditorPreset(sim.world, {
      kind: 'flat',
      width: 32,
      height: 32,
      surface: 'grass',
      seed: 42,
    });
    // Sculpt a 3-level sheer cliff pit, move entrance, place path, ride, and scenery.
    sim.enqueue({ type: 'lowerLand', x: 10, y: 10, width: 3, height: 3, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 10, y: 10, width: 3, height: 3, sheer: true });
    sim.enqueue({ type: 'lowerLand', x: 10, y: 10, width: 3, height: 3, sheer: true });
    sim.enqueue({ type: 'placePath', x: 16, y: 16 });
    sim.enqueue({ type: 'placeScenery', x: 18, y: 16, item: SceneryItem.OakTree, rotation: 1 });
    sim.enqueue({ type: 'createRide', rideType: RideType.MerryGoRound, x: 20, y: 16, dir: 0 });
    sim.applyPendingCommands();
    expect(placeEditorEntrance(sim.world, 6, 16, 'west')).toBe(true);

    const draft = createDraft('custom-cliff-roundtrip');
    draft.name = 'Sheer Cliff Oasis';
    draft.description = 'Built live in the isometric editor.';
    draft.finance.startingCash = 777_000;
    draft.objective = { kind: 'guests', target: 400, byYear: 3 };

    const worldBytes = serialize(sim.world);
    const encoded = encodeOcScenario(draft, worldBytes, 'data:image/png;base64,iVBORw0KGgo=');
    const decoded = decodeScenarioImport(encoded, 'sheer-cliff-oasis.ocscenario');

    expect(decoded.kind).toBe('ocscenario');
    if (decoded.kind !== 'ocscenario') throw new Error('expected ocscenario');
    expect(decoded.draft.name).toBe('Sheer Cliff Oasis');
    expect(decoded.draft.finance.startingCash).toBe(777_000);
    expect(decoded.thumbnailDataUrl).toBe('data:image/png;base64,iVBORw0KGgo=');

    const def = draftToScenarioDef(decoded.draft, 32, 32);
    expect(def.objective.kind).toBe(ObjectiveKind.Guests);
    expect(def.objective.target).toBe(400);

    // Restored world preserves the exact sheer cliff, ride, scenery, entrance, and ownership.
    const restored = deserialize(decoded.worldBytes);
    expect(restored.map.heights[restored.map.index(11, 11)]).toBe(3);
    expect(restored.map.heights[restored.map.index(9, 11)]).toBe(6);
    expect(restored.map.slope[restored.map.index(9, 11)]).toBe(0);
    expect(restored.rides.count).toBe(1);
    expect(restored.map.isWalkable(restored.map.index(16, 16))).toBe(true);
    expect(restored.park.entranceX).toBe(6);
    expect(restored.park.entranceY).toBe(16);
    expect(restored.map.ownership[restored.map.index(6, 16)]! & OWNED).toBeTruthy();
  });

  it('imports legacy .json scenario files and binary .ocsave files seamlessly', () => {
    const legacy = createDraft('custom-legacy-park');
    legacy.name = 'Legacy Meadow';
    const legacyBytes = new TextEncoder().encode(JSON.stringify(legacy));
    const decodedLegacy = decodeScenarioImport(legacyBytes, 'legacy-meadow.json');
    expect(decodedLegacy.kind).toBe('legacy-json');
    expect(decodedLegacy.draft.name).toBe('Legacy Meadow');

    const sim = new Simulation({ seed: 5, width: 24, height: 24 });
    sim.world.economy.cash = 123_400;
    const saveBytes = serialize(sim.world);
    const decodedSave = decodeScenarioImport(saveBytes, 'my-cool-park.ocsave');
    expect(decodedSave.kind).toBe('ocsave');
    expect(decodedSave.draft.name).toBe('my cool park');
    expect(decodedSave.draft.finance.startingCash).toBe(123_400);
  });

  it('converts built-in scenarios into editable remix drafts', () => {
    const first = SCENARIOS[0]!;
    const remix = draftFromBuiltInScenario(first);
    expect(remix.name).toBe(`${first.name} (Remix)`);
    expect(remix.id.startsWith('custom-')).toBe(true);
    expect(remix.finance.startingCash).toBe(first.startingCash);
    const def = draftToScenarioDef(remix, first.mapWidth, first.mapHeight);
    expect(def.objective.kind).toBe(first.objective.kind);
  });

  it('saves, lists newest-first, loads, and deletes custom scenarios in the store', async () => {
    const store = createMemoryCustomScenarioStore();
    const d1 = createDraft('custom-one');
    d1.name = 'First Park';
    const d2 = createDraft('custom-two');
    d2.name = 'Second Park';

    await store.put({
      id: d1.id,
      name: d1.name,
      savedAt: 1000,
      mapWidth: 48,
      mapHeight: 48,
      objectiveText: 'Objective: have fun.',
      startingCash: 500_000,
      draft: d1,
      worldBytes: new Uint8Array([1, 2, 3]),
    });
    await store.put({
      id: d2.id,
      name: d2.name,
      savedAt: 2000,
      mapWidth: 64,
      mapHeight: 64,
      objectiveText: 'Objective: attract 200 guests.',
      startingCash: 800_000,
      draft: d2,
      worldBytes: new Uint8Array([4, 5, 6]),
    });

    const listed = await store.list();
    expect(listed.map((m) => m.id)).toEqual(['custom-two', 'custom-one']);

    const loaded = await store.get('custom-one');
    expect(loaded?.name).toBe('First Park');
    expect(Array.from(loaded!.worldBytes)).toEqual([1, 2, 3]);

    await store.remove('custom-two');
    expect((await store.list()).map((m) => m.id)).toEqual(['custom-one']);
  });
});
