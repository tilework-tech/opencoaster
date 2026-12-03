# Phase 2: Zoo Features — Architecture Plan

Status: proposal, no code yet. Phase 2 starts after the Phase 1 (RCT2 v1) release.

Goal: add the broad gameplay of 2000s zoo-management games — fenced exhibits with gates, terrain/biome/foliage habitat suitability, animal species with needs, happiness and breeding, zookeepers and exhibit maintenance, and guests who view animals, learn and donate — on top of the existing OpenCoaster engine, in the same park as the rides.

Clean-room scope: the same rules as [CONTRIBUTING.md](../CONTRIBUTING.md) apply. We take genre mechanics only. Do not use the "Zoo Tycoon" or "Planet Zoo" names in the product, UI, or package names, and do not copy their art, audio, animal-thought text, UI layout, or per-species number tables. Write species data from public zoology sources (husbandry manuals, IUCN, encyclopaedias) and cite them in `docs/mechanics/zoo-*.md`.

## 1. Summary

- **Zoo is a domain module, not a fork.** New sim code lives in `src/sim/zoo/` and plugs into the existing `World`, `SYSTEM_ORDER`, commands, snapshot, save and research. A park without zoo content must hash and save exactly as it does today.
- **Fences become real wall elements.** Promote edge fences from `SmallScenery` with magic item indices to `ElementType.Wall` (the enum value exists but is never created), backed by a `BARRIER_CATALOG`. Gates are walls with a gate flag.
- **An exhibit is a derived region.** A deterministic flood fill over tiles, bounded by barrier walls and cliffs, produces a per-tile exhibit id. Exhibits are recomputed when walls or terrain change, not saved as geometry.
- **Habitat suitability is a low-cadence aggregate.** Each exhibit keeps a composition histogram (terrain, water, foliage by biome, rocks, shelters, area). Each species scores it against target bands in integer per-mille. The UI shows targets and current values, not just a score.
- **Animals are a new `EntityStore`** that moves on an exhibit-local tile grid, not the footpath graph. They render through a new snapshot layer and a lazy `animals/` atlas category built by the existing mesh-to-sprite generator.
- **Zookeepers are a new `StaffKind`** with a second movement mode: path graph to a gate, then exhibit grid inside. Handymen gain fence repair.
- **Guests get a new destination kind (viewing)** driven by a per-exhibit viewing index on path tiles next to see-through barriers. Donation boxes and info signs are catalog scenery linked to exhibits by adjacency. Donations become a ledger category, and zoo appeal feeds park rating and guest generation.

## 2. How the existing engine works (relevant parts)

| Area         | Current shape                                                                                                                                                                                                              | Source                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Tick loop    | Deterministic sim in a worker, 40 ticks/s, integer state, `Prng`, fixed `SYSTEM_ORDER`                                                                                                                                     | `src/sim/core/simulation.ts`, [ARCHITECTURE.md](ARCHITECTURE.md)  |
| Entities     | Struct-of-arrays `EntityStore` with `*_SCHEMA`; stores wired into `World` by hand (guests, staff, vehicles, litter, rides)                                                                                                 | `src/sim/core/world.ts`, `entity-store.ts`                        |
| Map          | Per-tile columns (`vertexHeights`, `terrain` Grass/Sand/Dirt/Rock, derived `surface`, `waterLevel`, `ownership`, unused `flags` byte) plus a linked element pool per tile (`elType/elBase/elClear/elFlags u16/elData i32`) | `src/sim/map/tile-map.ts`                                         |
| Scenery      | `SCENERY_CATALOG` (append-only, index saved in `elData`); fences and hedges are `SmallScenery` with edge in `elFlags`; walls only block path walking                                                                       | `src/sim/map/scenery.ts`, `tile-map.ts:558-583`                   |
| Movement     | Guests and staff walk only on the path graph (`PathGraph`); staff off a path are teleported back                                                                                                                           | `src/sim/pathfinding/`, `src/sim/staff/staff-system.ts:78-108`    |
| Guest choice | `chooseDestination` is a fixed if-chain (toilet → umbrella → food → bench → souvenir → ride); generic over ride-store entries only                                                                                         | `src/sim/guests/guest-system.ts:485`                              |
| Staff        | Closed `StaffKind` (4 kinds), `orderFlags` Uint8 with all 8 bits used, update every 16 ticks by id                                                                                                                         | `src/sim/staff/staff-store.ts`                                    |
| Economy      | `LedgerCategory` with category-major history; `computeParkRating` from `EconomyInputs`                                                                                                                                     | `src/sim/economy/ledger.ts`, `park-rating.ts`                     |
| Research     | Inventions keyed by flat ride-type ids                                                                                                                                                                                     | `src/sim/research/research.ts`                                    |
| Snapshot     | Fixed named layers, 4 Int32 per entity, listed by hand in `createSnapshot`/`snapshotBuffers`                                                                                                                               | `src/worker/snapshot.ts`                                          |
| Rendering    | WebGL2 primary + Canvas2D fallback; per-kind `append*` methods duplicated in both; per-pixel depth from baked height maps; ground cache per 512² chunk                                                                     | `src/render/`                                                     |
| Sprites      | Procedural low-poly meshes rasterised with height maps (`tools/sprites`), plus an AI-cut terrain sheet; MaxRects atlas pages with lazy categories                                                                          | `tools/sprites/`, `tools/art/`                                    |
| UI           | `WindowManager` + entity windows with live viewport; tools from `TOOLBAR_BUTTON_SPECS`; edge drag already exists for walls                                                                                                 | `src/ui/`, `src/app/tools/index.ts:404`, `src/input/wall-edge.ts` |
| Save         | `[magic][header JSON][positional typed-array bytes]`, version whitelist (v37), trailing-column migrations                                                                                                                  | `src/save/save.ts`                                                |
| Scenario     | One objective from a closed `ObjectiveKind`; JSON scenarios ignore unknown root keys; restrictions hashed by tags so unrestricted parks keep their hash                                                                    | `src/sim/scenario/`                                               |

## 3. Feature mapping

### 3.1 Barriers, gates and exhibits

**Sim.**

- Add `BARRIER_CATALOG` (append-only, saved by index): `strength` (0–255), `height` (land levels), `climbProof`, `seeThrough` (guest visibility), `guestOnly` (decorative, does not contain animals), `cost`, `appeal`, `decayPerMonth`.
- Store barriers as `ElementType.Wall` elements. Proposed `elData` layout: bits 0–7 barrier index, 8–15 condition (255 = new), bit 16 gate, bits 17–31 reserved. `elFlags` keeps the edge (0–3) and slope mask as today. Migrate existing fence and hedge items to `Wall` elements in the save migration that ships Phase 2 (or in Phase 1, see guardrail G1).
- **Exhibit detection** (`src/sim/zoo/exhibits.ts`):
  - A tile edge is _closed_ if it has a containing barrier (not `guestOnly`, condition > 0) or a cliff of at least `CLIFF_CONTAIN_LEVELS` land levels. Water is open unless a species is water-contained (later).
  - Flood fill 4-connected tiles across open edges. A region is an exhibit if it does not reach the map edge, contains no path or ride tiles, and has an area of at least `MIN_EXHIBIT_TILES`.
  - Output: a derived `exhibitOf: Uint16Array` per tile (0 = none) and an `ExhibitStore` keyed by stable id.
  - **Stable ids**: on recompute, each new region takes the id of the previous exhibit it overlaps most (ties broken by lowest id); unmatched regions get the next id. Split and merge become explicit events (animals keep their exhibit by tile position).
  - **When**: recompute only the regions touching a changed edge or tile, triggered by a new `wallVersion` counter (next to `pathVersion`) and terrain height edits. Fill runs inside the command that changed the map, so the result is deterministic and per-tick cost is zero.
- A breach (condition reaches 0, wall removed, or a gate left open by a keeper) opens the region. Animals that were inside become `Escaped` and the exhibit becomes `Open` until it is closed again.
- Exhibit columns: id, area, region bounding box, composition histogram (see 3.2), suitability cache per resident species, waste level, food/water stock, donation total, name index, flags (open, quarantined).

**Commands.** `placeBarrier`, `removeBarrier`, `setGate`, `renameExhibit`. All go through the existing command union and feedback path; add a `Zoo` `FeedbackDomain`.

**Render.** Barrier sprites come from `tools/sprites/models/walls.ts` (edge × slope mask × view). Gates get an open/closed variant. Condition shows as a damaged variant below a threshold. Exhibit selection outlines reuse the patrol/land overlay mesh path with a new mode.

**UI.** A Zoo toolbar group with a Barrier tool (reuses `wallDrag` and `nearestWallEdge`) and a Gate tool. Placing the last fence piece of a loop shows "Exhibit created" feedback and opens the exhibit window.

### 3.2 Terrain, biomes, foliage and habitat suitability

**Sim.**

- Extend land `terrain` with new materials (for example savanna grass, short grass, snow, mud, gravel, forest floor, desert sand). Keep `terrain` (land material) separate from the derived `Surface` draw class; new materials take indices after the current maximum (`Surface` mixes water, path and queue today).
- Foliage, rocks, logs, shelters and enrichment objects are `SCENERY_CATALOG` entries with new optional fields: `biome` (bitmask), `habitat` role (`foliage | rock | shelter | enrichment | feeder | water`), `shelterCapacity`. They are ordinary scenery for placement and rendering.
- Add a **Biome brush** terrain tool: paints a material over an area (sends one area command, like existing terrain tools).
- **Composition** (`src/sim/zoo/habitat.ts`): per exhibit, integer counts of tiles per terrain material, water tiles, foliage per biome, rocks, shelters (capacity), enrichment objects, elevation range. Rebuilt for an exhibit when its region or any tile or element inside it changes (dirty flag per exhibit), at most once per `HABITAT_REBUILD_TICKS`.
- **Suitability**: `SpeciesDef.habitat` lists target bands, for example `{ terrain: { savannaGrass: [500, 800] }, water: [50, 150], foliage: { savanna: [100, 300] }, rocksMin, shelterPerAnimal, tilesPerAnimal }` in per-mille. Each band scores 0–1000 by distance from the band. The exhibit score is a weighted integer mean, cached per species and exhibit.
- **Lesson from the genre**: opaque suitability frustrated players. Each band result is exposed to the UI so it can show _current vs target_ per factor, not a single number.

**Render.** New terrain materials are generated procedurally in `tools/sprites` (as rock is today), not from the AI-cut terrain sheet, whose 20×4 grid is hardcoded in `tools/art/prepare.ts`. Add a suitability heatmap overlay that reuses `appendSurfaceTile` with a new mode and a per-instance value; Canvas2D gets the matching overlay path.

### 3.3 Animals

**Data.** `SPECIES_CATALOG` in `src/sim/zoo/species.ts`, modelled on `RIDE_CATALOG` (source table + factory + computed defaults): id, display name, size class, diet, needs decay rates, habitat bands, group size min/max, space per animal, barrier requirement (minimum strength and height, climb-proof), compatibility mask, guest popularity, lifespan, maturity age, gestation, litter size, price, monthly food cost, research category, sprite key, call voice. Start with about 12 original-art species across 4–5 biomes.

**Store.** `ANIMAL_SCHEMA` (integer columns only):

| Group         | Columns                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| Identity      | `species` u8, `sex` u8, `ageDays` u16, `parentA`/`parentB` i32 (ids)                                      |
| Position      | `x`, `y`, `z` i32 (fixed-point like guests), `heading` u8, `state` u8, `stateTimer` u16, `targetTile` i32 |
| Placement     | `exhibit` u16                                                                                             |
| Needs (0–255) | `hunger`, `thirst`, `rest`, `social`, `space`, `privacy`, `enrichment`, `health`                          |
| Derived       | `happiness` u8, `happinessTarget` u8, `stress` u8                                                         |
| Life cycle    | `pregnancyTicks` u16, `flags` u8 (sick, juvenile, adopted)                                                |

**System** (`animal-system.ts`, one `SYSTEM_ORDER` slot after staff, before guests so guests see this tick's animals):

- Staggered by `(tick + id) % ANIMAL_UPDATE_STRIDE` (8), like guests.
- **Movement**: an `ExhibitGrid` that implements the `PathGraph` interface over tiles where `exhibitOf == exhibit` and the slope is walkable (water tiles only for swimming species). Animals pick a weighted target tile (food, water, shelter, enrichment, a random tile) and walk with BFS over the exhibit grid, reusing the guest path buffer pattern. Exhibits are small, so BFS stays cheap; cap search size.
- **Needs**: decay per species; satisfied by feeders (filled by keepers), water tiles, shelters, enrichment objects, group size within range, guest crowding at the fence (privacy), and space per animal.
- **Happiness**: target = f(needs, suitability, compatibility of tankmates); actual happiness moves a bounded step toward it per update, like the guest happiness target.
- **Health and death**: low happiness or hunger lowers health; sickness rolls via `Prng`; death removes the entity and raises a park news event and rating penalty.
- **Breeding**: monthly check per exhibit — mature opposite-sex pair, happiness above threshold, space available, group below max → pregnancy → birth of a juvenile. Juveniles raise guest interest.
- **Escape**: each month, per exhibit, compare the strongest resident's `power` with the weakest barrier's `strength × condition`; breach damages the wall. Escaped animals move on the open terrain grid (including paths) with a simple flee/wander rule; guests near them panic (reuse vandalism/panic hooks). Keepers or a new capture command return them.

**Snapshot.** New `animals` layer, 4 Int32 per row: x, y, z, `(species << 16) | (state << 8) | (dir << 2) | ageVariant`. Add an `animalInfo` detail table (needs, happiness, exhibit) for the animal window, like guest details.

**Render.** `tools/sprites/models/animals.ts` meshes, posed per species. Rough cost: 12–20 species × 4 directions × (4 walk + 3 eat + 2 sleep) ≈ 430–720 frames, one or two atlas pages plus depth pages in a lazy `animals/` category (one line in `tools/art/categories.ts`). Juveniles are the adult mesh scaled at render time if the depth model allows it, or a scaled variant. Add `appendAnimals` to both renderers, `animal` to object picking, `follow-target` and `object-kinds`.

**Audio.** Procedural animal calls in `src/audio/synth.ts`, triggered for camera-visible animals like ride voices.

### 3.4 Zookeepers and maintenance

- New `StaffKind.Zookeeper` with orders: feed, clean, check health, (later) treat. Widen `orderFlags` to Uint16 (guardrail G3).
- **Two movement modes.** Path mode uses the existing navigator to reach the path tile outside a gate of an assigned exhibit. Exhibit mode switches to the `ExhibitGrid` through the gate, walks to feeders and waste, and returns the same way. The "snap back to path" relocation in `staff-system.ts` must apply only in path mode.
- Gates are closed except while a keeper is passing through; a keeper who is interrupted (fired, picked up) closes the gate in the same tick so no breach happens by accident.
- **Assignment** mirrors patrol areas: a list of exhibit ids per keeper; unassigned keepers take the neediest reachable exhibit (by waste and food stock), spread across ticks by id.
- **Waste**: per-exhibit waste counter, plus a small capped number of waste decals for display. Waste lowers suitability, animal health and guest viewing appeal.
- **Food**: feeders hold stock; keepers refill; cost is booked as `AnimalFood` expense.
- **Barrier repair**: handymen gain a "repair barriers" order that inspects walls next to paths and restores condition, using the existing staff work spreading.
- **Vets** (optional, later): treat sick animals and run a quarantine flag on an exhibit.

### 3.5 Guests: viewing, education and donations

- **Viewing index** (`src/sim/zoo/viewing.ts`): per exhibit, the list of path tiles on the outside of a `seeThrough` barrier edge, rebuilt when `wallVersion` or `pathVersion` changes. Visibility of an animal from a viewing tile is "within `VIEW_RANGE` tiles" (no line-of-sight ray casting in v1).
- **Destination**: a new guest state `Viewing` and goal column. Add a step to `chooseDestination` that scores exhibits by species popularity, animal happiness, number of animals visible from the exhibit's viewing tiles, juvenile bonus, novelty for this guest, and distance, and picks a reachable viewing tile. Guests stand and watch for a few seconds, then gain happiness and a thought ("These animals look happy" / "These animals look miserable"). Add `GuestThought` values.
- **Per-guest columns**: `exhibitsSeen` (small bitset or count), `education` u8, `lastExhibit` u16.
- **Education**: info signs (scenery next to an exhibit) and a later kiosk/talk building raise `education` when a guest views an exhibit that has one. Education raises donation size and adds to zoo appeal.
- **Donations**: donation box is a scenery item placed on a tile next to a path and linked to the nearest exhibit within one tile. After viewing, a guest donates with a probability and amount driven by animal happiness, education and guest cash. Booked to a new `Donations` ledger category and per-exhibit totals.
- **Adoption** (simple): a one-off income when the player "adopts out" a newborn to another zoo, plus an appeal bonus; no network or external services.
- **Park rating and generation**: add `zooAppeal` (species diversity, average animal happiness, exhibit quality, education) to `EconomyInputs`; it contributes to `computeParkRating` and guest generation. Animal deaths and escapes are penalties, like casualties.

### 3.6 Economy, research and scenarios

- Ledger categories: `Donations`, `AnimalPurchases`, `AnimalFood`, `AnimalCare`. Requires category-keyed ledger history in saves (guardrail G7).
- Research: species and barriers become research items in their own namespace (guardrail G6). Research categories: Animals, Habitat.
- Scenarios: an optional `zoo` section in scenario JSON (enabled flag, starting species, available biomes). New objective kinds: species count, happy-animal count, births, zoo appeal, donations. Hashing follows the restrictions pattern (tagged, absent = unchanged hash).
- Ship 3–4 zoo or hybrid scenarios with original maps and names.

### 3.7 Save schema

One save-version bump block for Phase 2:

- **Header JSON** gains a `zoo` object: exhibit store metadata (ids, names, flags, totals, food stock, waste), keeper assignments, `wallVersion`, species research state. Old saves lack it and load as no-zoo parks.
- **Body**: append an `animals` store section after track (or a tagged section if G2 lands in Phase 1).
- **Map**: barrier walls use the existing element pool and `elData`, so no new map columns. `exhibitOf` and composition caches are derived on load and must be rebuilt deterministically before the first tick; `hashWorld` hashes the stored state, plus the exhibit store.
- **Migration**: existing fence and hedge `SmallScenery` → `Wall` elements with full condition (unless done in Phase 1).

### 3.8 Performance budget

- Budget: 500 animals, 30 exhibits, 40 keepers alongside the existing 5,000-guest benchmark, adding at most 0.4 ms p99 per tick. Add `--animals`, `--exhibits`, `--keepers` to `pnpm bench` and a seeded zoo map.
- Rules: stagger animal updates; flood fill and composition only on change; viewing index only on wall/path change; no per-tick allocation; BFS limited to the exhibit's bounding box.

## 4. Phase 2 workstreams

Run W0 first. Then W1–W7 run in parallel against the W0 contracts; W8 follows once the vertical slice works.

```
W0 Foundations ──┬─ W1 Barriers & exhibits ─────┐
                 ├─ W2 Terrain, biomes, habitat ─┤
                 ├─ W3 Animal sim ───────────────┼─ M1 vertical slice ─ W8 Scenarios & balance
                 ├─ W4 Animal art & audio ───────┤
                 ├─ W5 Keepers & maintenance ────┤
                 ├─ W6 Guests, education, money ─┤
                 └─ W7 Zoo UI ───────────────────┘
```

| #   | Workstream                         | Scope                                                                                                                                                                                                                                                                                                                                                          | Depends on                                       | Main paths                                                                |
| --- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------- |
| W0  | Foundations (one PR series, small) | `src/sim/zoo/` module; catalog type definitions (`SpeciesDef`, `BarrierDef`, habitat fields on scenery); `ExhibitIndex` interface (`exhibitOf(tile)`, `composition(id)`, `viewingTiles(id)`); empty `AnimalStore` wired into `World`, hash, save section and snapshot layer; zoo command and feedback domain stubs; zoo feature flag in scenarios; bench flags | Phase 1 guardrails                               | `src/sim/core`, `src/save`, `src/worker`                                  |
| W1  | Barriers & exhibits                | `Wall` elements, barrier catalog, gates, condition/decay, flood fill with stable ids, `wallVersion`, breach detection, migration of existing fences                                                                                                                                                                                                            | W0                                               | `src/sim/map`, `src/sim/zoo/exhibits.ts`                                  |
| W2  | Terrain, biomes, habitat           | New terrain materials (sim + procedural textures), foliage/rock/shelter scenery, biome brush, composition and suitability scoring, heatmap overlay                                                                                                                                                                                                             | W0                                               | `src/sim/map`, `src/sim/zoo/habitat.ts`, `tools/sprites`, `src/render`    |
| W3  | Animal sim                         | Species catalog data with cited sources, needs, `ExhibitGrid` movement, happiness, health, breeding, aging, death, escapes                                                                                                                                                                                                                                     | W0; uses a fixture `ExhibitIndex` until W1 lands | `src/sim/zoo/animal-*.ts`, `docs/mechanics/zoo-animals.md`                |
| W4  | Animal art & audio                 | Animal meshes and animations, atlas category, `appendAnimals` in both renderers, picking, follow target, animal calls                                                                                                                                                                                                                                          | W0 snapshot row format                           | `tools/sprites/models/animals.ts`, `src/render`, `src/input`, `src/audio` |
| W5  | Keepers & maintenance              | Zookeeper kind, orders, two-mode movement through gates, feeding/cleaning, waste, handyman repair, hire UI entry                                                                                                                                                                                                                                               | W0; W1 gates (stub gate edges until then)        | `src/sim/staff`, `src/sim/zoo/keepers.ts`                                 |
| W6  | Guests, education, money           | Viewing index, guest viewing state and scoring, thoughts, info signs, donation boxes, ledger categories, zoo appeal in park rating and generation                                                                                                                                                                                                              | W0; W1 viewing tiles                             | `src/sim/guests`, `src/sim/economy`, `src/sim/zoo/viewing.ts`             |
| W7  | Zoo UI                             | Zoo toolbar group, barrier/gate/biome tools, buy-animal window (species, requirements), exhibit window (animals, habitat current-vs-target, maintenance, donations), animal window, overlay toggle, e2e specs                                                                                                                                                  | W0 commands and snapshot tables                  | `src/ui`, `src/app/tools`, `e2e/`                                         |
| W8  | Scenarios & balance                | Research tree entries, objective kinds, 3–4 scenarios, balance harness support for zoo scenarios, tuning, docs                                                                                                                                                                                                                                                 | M1                                               | `src/sim/scenario`, `scenarios/`, `bench/`, `docs/`                       |

**Milestones.**

- **M1 vertical slice**: build a closed fence with a gate, paint terrain, buy one species, animals wander and show happiness from suitability, guests view them. Playable and covered by an e2e spec.
- **M2 operations**: keepers feed and clean, barriers decay and get repaired, donations and education work, zoo appeal moves park rating.
- **M3 life cycle and content**: breeding, deaths, escapes, full species set, zoo scenarios, balance pass.

**Rules for parallel work.** Each workstream owns its files; shared files (`world.ts`, `simulation.ts` `SYSTEM_ORDER`, `save.ts`, `snapshot.ts`, `hash.ts`) are touched only in W0 or in small, separately reviewed PRs. Every workstream adds a determinism test (same seed + commands → same hash, and save → load → continue) for its new state.

## 5. Phase 1 guardrails

Small changes to make (or at least not make harder) during RCT2 v1 work. Each one helps Phase 1 too.

| #   | Guardrail                                                                                                                                                                                                                                                                                                                                      | Why                                                                                                                               | Cost now                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| G1  | **One definition of an edge wall.** Replace the three disagreeing checks (`isWallScenery`, the `data >= 5 && data <= 7` range in `tile-map.ts:678`, and `category === Fences` in `occupancy.ts` / `map-commands.ts:470`) with a catalog flag. Better: create real `ElementType.Wall` elements when Phase 1 adds more fence/wall scenery.       | Fixes a live Hedge inconsistency (preview and occupancy treat it as full-tile, pathing as an edge). Phase 2 barriers build on it. | Small                                 |
| G2  | **Tagged save sections.** Move the save body from positional slicing (`STORE_NAMES` order) to named, length-prefixed sections; append new stores at the end.                                                                                                                                                                                   | Every Phase 1 store or column added today shifts offsets and grows version-specific slice code.                                   | Medium, once                          |
| G3  | **Do not spend the last free bits.** Path `elFlags` has no free bits and staff `orderFlags` (Uint8) is full. Widen `orderFlags` to Uint16 the next time staff orders change; put new path additions in a new element or column, not in path bits. Reserve the unused `TileMap.flags` byte in `map/docs.md` instead of leaving it undocumented. | Zookeeper orders and zoo path objects need room.                                                                                  | Small                                 |
| G4  | **Register snapshot layers and renderer appenders from one table.** `createSnapshot`, `snapshotBuffers`, both renderers, picking, `follow-target` and `object-kinds` each hand-list entity kinds; remove hardcoded atlas slot ranges (`webgl2-renderer.ts:3518`).                                                                              | Phase 1 adds more entity kinds too (e.g. more staff or ride vehicles); Phase 2 adds animals.                                      | Medium                                |
| G5  | **Terrain material table.** Keep land material separate from `Surface`; replace duplicated surface-name ternaries (`webgl2-renderer.ts:2044`, `:2206`, `canvas2d-renderer.ts:587`) and the duplicated `TerrainSurface` type with one table; generate new materials procedurally.                                                               | RCT2 parity needs more terrain types anyway; Phase 2 adds biomes.                                                                 | Small                                 |
| G6  | **Namespace research ids** (`{kind, id}` or category-coded ranges) before scenery or other non-ride items become researchable.                                                                                                                                                                                                                 | Species and barriers become research items.                                                                                       | Small if done before scenery research |
| G7  | **Category-keyed ledger history in saves.** `restoreLedger` copies a category-major array raw, so a new category misaligns old saves.                                                                                                                                                                                                          | Phase 1 may add categories (e.g. for new income types); Phase 2 adds four.                                                        | Small                                 |
| G8  | **Destination providers, not a longer if-chain.** When Phase 1 adds more non-ride guest destinations, give them a common "candidate + score + approach tile" interface instead of more branches in `chooseDestination`.                                                                                                                        | Viewing exhibits becomes one more provider.                                                                                       | Only when touched                     |
| G9  | **Movement mode on entities.** Keep `PathGraph` an interface and make staff "snap back to path" conditional on a movement mode rather than global.                                                                                                                                                                                             | Keepers and animals move off-path.                                                                                                | Small                                 |
| G10 | **Optional scenario feature sections** follow the restrictions pattern: absent section = unchanged hash and behaviour. Consider allowing more than one objective if Phase 1 needs it.                                                                                                                                                          | Zoo scenarios add a `zoo` section and new objectives.                                                                             | Already the pattern                   |
| G11 | **Everything through commands.** If the P2P multiplayer spike picks lockstep, zoo actions must be plain commands with no main-thread state. Keep new Phase 1 tools on that rule too.                                                                                                                                                           | Multiplayer compatibility.                                                                                                        | None                                  |
| G12 | **Append-only catalogs with stable string ids** in scenario files and saves.                                                                                                                                                                                                                                                                   | Species, barriers and foliage join the same catalogs.                                                                             | None                                  |

## 6. Open questions

1. **Same park or separate mode?** This plan assumes zoo content can sit in the same park as rides, gated per scenario by the `zoo` flag. A separate "zoo mode" would be simpler to balance but loses the hybrid appeal.
2. **Species count and art style for v1.** Proposed about 12 species. Aquatic exhibits (tanks, shows) and walk-through exhibits are out of scope for Phase 2.
3. **Cliff and water containment.** Allow cliffs as barriers from the start (needed for natural-looking exhibits), or require fences only in v1 to avoid the genre's known pit exploits?
4. **Line of sight.** v1 uses a distance rule for viewing. Real occlusion (trees, rocks blocking view) is deferred.
5. **Product naming and theming** for the zoo content, given the clean-room naming rule.
6. **Multiplayer.** Depends on the outcome of the P2P spike; no zoo-specific blockers expected if G11 holds.

## 7. Sources

Genre mechanics used for this plan, read for behaviour only:

- Zoo Tycoon (2001): https://en.wikipedia.org/wiki/Zoo_Tycoon_(2001_video_game)
- Zoo Tycoon 2: https://en.wikipedia.org/wiki/Zoo_Tycoon_2
- Planet Zoo barriers, terrain and cleanliness: https://www.pcgamesn.com/planet-zoo/habitat-cleanliness-barriers-terrain
- Planet Zoo feeding, breeding and stress: https://www.pcgamesn.com/planet-zoo/animals-feeding-breeding-stress
- Player reports on barrier rules and performance with many animals: https://forums.frontier.co.uk/threads/barrier-height-requirements-too-high-on-some-animals.545487 , https://forums.frontier.co.uk/threads/some-suggestions-for-decreasing-lag.545034
- Mechanics vs expression in game copyright: https://en.wikipedia.org/wiki/Tetris_Holding,_LLC_v._Xio_Interactive,_Inc.

Code references are from `main` at 5b47730c.
