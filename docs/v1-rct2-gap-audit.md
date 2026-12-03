# v1 gap audit: OpenCoaster vs. base RollerCoaster Tycoon 2

Audit of `main` at `5b47730c` (2026-12-03). It compares what OpenCoaster ships today with **base RCT2** (2002, no Wacky Worlds or Time Twister) and turns the gaps into a v1 burn-down plan that a swarm of agents can work on in parallel.

Clean-room rules from [CONTRIBUTING.md](../CONTRIBUTING.md) apply to every item below. The RCT2 lists name behaviour and content categories only. Every ride, theme, scenario and asset must be an original design under an original name. Licensed content (the Six Flags parks and scenery) is out of scope.

Related audits, which stay authoritative for mechanics formulas: [mechanics/gap-audit.md](mechanics/gap-audit.md) (17 ranked mechanics gaps) and [fidelity/](fidelity/) (UI, world, track, rides, guests and economy specs, plus the October live audit).

## Sources

- RCT2 base content inventory: the folder split in the OpenRCT2 object repository, which keeps base RCT2 objects (`objects/rct2/`) apart from the expansions (`rct2ww/`, `rct2tt/`). Only names and categories were read. https://github.com/OpenRCT2/objects/tree/master/objects/rct2
- Base scenario list: https://github.com/OpenRCT2/OpenRCT2/blob/develop/src/openrct2/scenario/ScenarioSources.cpp
- Objective types: OpenRCT2 `src/openrct2/scenario/ScenarioObjective.h`
- Feature list: https://en.wikipedia.org/wiki/RollerCoaster_Tycoon_2
- RCT2 manual: https://cdn.akamai.steamstatic.com/steam/apps/285330/manuals/manual.pdf
- Boosters (RCT2 has only launched lifts; RCT1-style boosters were dropped), single forum source, medium confidence: https://forums.openrct2.org/topic/1369-boosters-for-some-coasters
- OpenCoaster: code inventory of `src/sim/**`, `src/ui/**`, `src/save/save.ts`, the README "What's not there yet" section, and `gh pr list`.

Confidence notes: the gentle/thrill split follows the in-game ride tabs (medium). Hypercoaster, Hyper-Twister, Reverser, Steeplechase and Wooden Wild Mouse are RCT1-origin objects that ship in RCT2's data (medium). The fandom "Complete Rides List" returned HTTP 402 and could not be cross-checked.

## Headline numbers

| Area                                                       |                           Base RCT2 |                                                                                                                      OpenCoaster `main` |             Coverage |
| ---------------------------------------------------------- | ----------------------------------: | --------------------------------------------------------------------------------------------------------------------------------------: | -------------------: |
| Coaster types                                              |                                 ~35 |                                                                                           4 (Wooden, Steel Looping, Junior, Wild Mouse) |                 ~11% |
| Gentle + thrill flat rides                                 |                                 ~27 | 9 (Merry-Go-Round, Ferris Wheel, Haunted House, Spiral Slide, Observation Tower, Swinging Ship, Twist, Top Spin, Enterprise) + Go-Karts |                 ~35% |
| Water rides                                                | 7 types (Boat Hire with 6 vehicles) |                                                                                                             2 (Log Flume, River Rapids) |                 ~29% |
| Transport rides                                            |                                   6 |                                                                                              3 (Miniature Railway, Monorail, Chairlift) |                  50% |
| Shops, stalls, facilities                                  |                                 ~35 |                                                                                              13 (11 stalls, Information Kiosk, Toilets) |                 ~35% |
| Guest items                                                |                                 ~45 |                                                                                                                                      12 |                 ~27% |
| Track pieces (shared vocabulary)                           |      ~250 elements across all types |                                                                                                                           99 `PieceId`s |                    — |
| Scenery groups                                             |         29 (27 excluding Six Flags) |                                                                                                      7 menu groups, 32 items, no themes |        ~0% of themes |
| Path surfaces / queue colours / railings                   |                          ~8 / 4 / 6 |                                                                      3 surfaces (Tarmac, Crazy Paving, Dirt), 1 queue style, 0 railings |                  low |
| Terrain surfaces / edge styles                             |                             ~10 / 4 |                                                                                                         4 (Grass, Sand, Dirt, Rock) / 1 |           ~40% / 25% |
| Built-in scenarios                                         |         26 (21 excluding Six Flags) |                                                                                                12 (11 scenarios + Open Grounds sandbox) | ~57% of non-licensed |
| Objective types                                            |                                  11 |                                                                             11 `ObjectiveKind`s (no Monthly Food Income; others mapped) |                 ~90% |
| Scenario Editor / Coaster Designer / Track Designs Manager |                     yes / yes / yes |                                                                                                                            no / no / no |                   0% |
| Ride music styles                                          |                                  30 |                                                                                                          0 (procedural ride audio only) |                   0% |

**Save schema: version 37** (`SAVE_VERSION = SHOP_ITEMS_SAVE_VERSION` in `src/save/save.ts`; v35 bench seats, v36 Observation Tower height, v37 shop items).

## Open PRs that already cover items

All five are open and **all except #155 are `CONFLICTING`** with `main`. #173 and #174 both still claim **save v33**, four versions behind `main` (v37). Each needs a rebase onto v38+ with a new migration before it can merge.

| PR   | Scope                                                                                              | Gap-audit item             | State and action                                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #155 | Playwright e2e runtime: sprite prep once per run, timing reporter, quarantined clean-main failures | QA                         | Open, mergeable. Full-suite timing and CI still pending. Owner: W8.                                                                                                |
| #156 | RCT2 ride ratings, Q8 test metrics, intensity/nausea gates                                         | mechanics gap #5           | Superseded by #174. Close once #174 lands.                                                                                                                         |
| #157 | RCT2 park rating and guest generation                                                              | mechanics gap #1           | Superseded by #174. Close once #174 lands.                                                                                                                         |
| #173 | Guest wayfinding: lost countdowns, junction memory, exit search                                    | mechanics gap #6           | Conflicting, save v33. Rebase after #174 and take the next version. Owner: W1.                                                                                     |
| #174 | Combines #156 and #157, then retunes all scenario objectives                                       | mechanics gaps #1, #5, #12 | Conflicting, save v33, rewrites every `scenarios/*.json`. Land it **first** because it moves balance numbers that every other workstream tunes against. Owner: W1. |

## 1. Coasters and tracked rides

**Have:** 4 coaster types. 99 shared track pieces: station, flat, 25°/60° slopes and transitions, small/medium/large curves (flat, banked, sloped, sloped-banked), bank transitions, vertical loops, corkscrews, S-bends, small and large helices, and a water splash drop. Per-piece flags for chain lift, brakes and launch. Tunnels and trenches. Continuous-circuit, block-sectioned and race modes. Multiple trains. Piece-by-piece editing from a selected piece. Ratings, test results and G-forces (being recalibrated in #174).

**Missing, base RCT2 coaster types** (each needs an original name and art):

| Family               | Base RCT2 types                                                                                                                                                                                                                           | New track or vehicle capability needed                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sit-down steel       | Corkscrew, Twister, Hypercoaster, Hyper-Twister, Giga, Vertical Drop, Stand-up, Mine Train, Spiral, Bobsleigh, Steeplechase                                                                                                               | Half loops, in-line twists, barrel rolls, steep 90° pieces (Vertical Drop), holding brakes, cable lift (Giga), half-pipe/bobsleigh trough geometry, steeplechase single-rail                     |
| Inverted / suspended | Inverted, Suspended Swinging, Mini Suspended, Compact Inverted (Boomerang and Vertical Shuttle variants), Inverted Hairpin, Inverted Impulse                                                                                              | Inverted vehicle attachment, swinging car physics, shuttle (forwards/backwards) modes, quarter loops                                                                                             |
| Specialty            | Flying, Lay-down, Multi-Dimension, Heartline Twister, Spinning Wild Mouse, Wooden Wild Mouse, Virginia Reel, Side-Friction, Reverser, Water Coaster, Mini (Toboggan / car variants), Air-Powered Vertical, LIM Launched, Reverse Freefall | Vehicle pitch states (flying/lay-down), seat rotation (4D), heartline rolls, spinning cars, reverser element, water-coaster boat sections, launched lift (LIM, air) and reverse-freefall shuttle |

**Missing track features:** on-ride photo section (also sells an item, see §3); boosters as such are not base RCT2 (launch already exists, which is enough); per-ride vehicle colour schemes and station/entrance styles; track design save/load (§5).

## 2. Gentle, thrill, water and transport rides

| Category         | Have                                                                         | Missing from base RCT2                                                                                                                    |
| ---------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Gentle (flat)    | Merry-Go-Round, Ferris Wheel, Haunted House, Spiral Slide, Observation Tower | 3D Cinema, Circus, Crooked House, Flying Saucers, Dodgems, **Maze** (built from hedge pieces; needs its own build tool and guest pathing) |
| Gentle (tracked) | —                                                                            | Car Ride, Ghost Train, Mini Golf, Mini Helicopters, Monster Trucks (simple tracked rides; reuse the track vocabulary)                     |
| Thrill           | Swinging Ship, Twist, Top Spin, Enterprise, Go-Karts                         | Launched Freefall, Roto-Drop, Magic Carpet, Motion Simulator, Space Rings, Swinging Inverter Ship                                         |
| Water            | Log Flume, River Rapids                                                      | Boat Hire (free-roaming boats in a water-bounded course; 6 vehicle variants), Dinghy Slide, River Rafts, Splash Boats, Submarine          |
| Transport        | Miniature Railway, Monorail, Chairlift                                       | Lift (vertical elevator), Monorail Cycles, Suspended Monorail                                                                             |

Ride-side mechanics still open (from [mechanics/gap-audit.md](mechanics/gap-audit.md)): ride music assignment and its guest effect (#16), crashes feeding casualties into park rating (#17), repair durations and the park-rating uptime term (#4 remainder).

## 3. Stalls, shops and guest items

**Have:** Food Stall, Drink Stall, Burger, Chips, Ice Cream, Candyfloss, Pizza, Popcorn, Balloon, Hat, Souvenir stalls, Information Kiosk, Toilets. 12 items (Balloon, Map, Umbrella, Drink, Burger, Chips, Ice Cream, Candyfloss, Pizza, Popcorn, Hat, T-Shirt). Purchase rules, carried items, litter containers, stall window, storefront orientation.

**Missing:**

- **Facilities:** First Aid (nausea and vomit recovery), Cash Machine (guests top up cash; needs a guest "out of money" loop).
- **Food stalls:** Hot Dog, Fried Chicken, Toffee Apple, Doughnut, Cookie, Funnel Cake, Pretzel, Sub Sandwich, Roast Sausage, Seafood, and the noodle and soup stalls (Beef Noodles, Fried Rice Noodles, Wonton Soup, Meatball Soup).
- **Drink stalls:** Coffee, Hot Chocolate, Iced Tea, Lemonade, Fruit Juice, Soybean Milk, Sujeonggwa.
- **Souvenirs:** Sunglasses, cuddly toy (Souvenir stall), T-Shirt stall. The on-ride photo is sold by the coaster, not a stall.
- **Item behaviour** (from [mechanics/shops-stalls.md](mechanics/shops-stalls.md)): eating over time, balloon release, temperature-driven demand for the new hot and cold drinks, item-specific litter.

## 4. Scenery, themes, paths and terrain

**Have:** 32 small scenery items in 7 menu groups (trees, shrubs, gardens, rocks, fountains/statues, a "Themed" group, fences). Wall and Banner element types exist in `tile-map.ts`, but only fences use walls and banners are never placed. Path additions: bin, bench (with seated guests), shelter, lamp. Queue lines with snaking and links. Raised paths and bridges. Land raise, lower, flatten and smooth. Water raise and lower. Land and construction-rights purchase. Clear-scenery tool. Day/night lighting.

**Missing:**

- **Themed scenery sets.** Base RCT2 has 27 non-licensed groups; OpenCoaster has no themes. Make about 15 original themes covering the same ground: classical/ancient, desert pyramids, mars, prehistoric, jungle, snow and ice, medieval/castle, spooky/creepy, space, wild west, pagoda/eastern, mine, mechanical, candy/wonderland, pirate, sports, urban, abstract, plus giant garden. Each needs small items, large multi-tile pieces, and matching walls and roofs.
- **Large (multi-tile) scenery.** The `LargeScenery` element type exists, but no placement tool or items use it.
- **Walls and roofs** placed piece by piece on tile edges and at height, beyond the two fence types.
- **Banners and signs**, with editable text that guests can read for directions (path signs).
- **Path additions:** jumping fountains, queue-line TV.
- **Paths:** coloured tarmac (4), ash, road, queue colours (4), railings (6 styles).
- **Terrain:** grass clumps, sand colours, martian, ice, chequerboard and grid surfaces. Edge styles (rock, ice, wood). Underground view, so ride sections below ground can be seen.
- **Ride station and entrance styles** (~12) and park entrance styles (3).
- **Research unlocks scenery groups.** The README notes research unlocks rides but not scenery.

## 5. Scenarios, sandbox and editor

**Have:** 11 original scenarios (Starter, Meadowbrook, Riverside Fairground, Seaside Promenade, Lantern Bay, Bramblewood Hollow, Copper Ridge, Glacier Point, Tidewater Docks, Thunderhead Mesa, Mossgrove Isle) plus the Open Grounds sandbox. Generated preview images. Climate per scenario. Restrictions on trees, landscaping, height, ride types and marketing. Irregular land parcels. JSON scenario files (`scenario-file.ts`). Objectives: Guests, ParkValue, GuestsAndRating, RepayLoanAndParkValue, MonthlyIncome, QualifyingRides, BuildRides, QualifyingCoasters, CompleteCoasters, BestRide, HaveFun.

**Missing:**

- **Scenario count and grouping.** Base RCT2 has 21 non-licensed scenarios across Beginner (5), Challenging (4), Expert (6) and Other tabs. Target **at least 21 original scenarios** with a Beginner/Challenging/Expert/Other picker (currently 11). Each needs a winning strategy proven with `pnpm balance`.
- **Objective kinds:** Monthly Food/Stall Income (`MonthlyIncome` with a category mask may cover it; verify, then expose it). Confirm deadline semantics against RCT2 (mechanics gap #12).
- **Scenario Editor:** landscape, park boundary and land-for-sale painting, objectives, available rides and scenery, starting cash, loan and climate. Export to the existing JSON scenario format.
- **Roller Coaster Designer and Track Designs:** save a built coaster as a design file (original `.ocdesign` format, not TD6), browse designs in the New Ride window, place them as a ghost, and ship a starter pack of original designs.
- **Map sizes:** sandbox map size selection.
- **Research selection:** scenario-specific research lists, including scenery groups (mechanics gap #7).

## 6. Core mechanics, UI, audio and feature parity

| Area                             | State                         | Remaining gap                                                                                                                            | Size           |
| -------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Park rating and guest generation | Old model on `main`           | Land #174 (mechanics #1)                                                                                                                 | M (done in PR) |
| Ride ratings and test metrics    | Partly calibrated             | Land #174 (mechanics #5); rate every new ride type                                                                                       | M per family   |
| Guest wayfinding                 | Basic                         | Land #173 (mechanics #6)                                                                                                                 | M (done in PR) |
| Guest needs and thoughts         | Done (#159)                   | Cadence validation; thoughts for new items and facilities                                                                                | S              |
| Finances                         | Done (#166)                   | Interest rounding                                                                                                                        | S              |
| Breakdowns and staff             | Done (#158, #172)             | Repair durations, mechanic call time-out, monthly complaint news                                                                         | S              |
| Research and marketing           | Done (#171)                   | Scenario research lists, scenery unlocks (#7), campaign economics (#8)                                                                   | M              |
| Awards                           | Present                       | Validate predicates and effects (#11)                                                                                                    | S              |
| Weather                          | 4 states                      | RCT2 transitions and consequences (#14)                                                                                                  | M              |
| Land pricing                     | Fixed prices                  | Scenario-configured prices (#15)                                                                                                         | S              |
| Crashes                          | Ride closes                   | Casualties into park rating and news (#17)                                                                                               | S              |
| Audio                            | Procedural SFX and ride audio | 30 RCT2-style music styles → about 12–15 original procedural styles; per-ride music choice; music raises ride rating and guest happiness | M              |
| Guest list window                | Present                       | Filter by thought, summarised thoughts, "guests on ride" and "guests in queue" views                                                     | S              |
| Ride window                      | Present                       | Vehicle and track colour schemes, station style, music tab, on-ride photo income                                                         | M              |
| Park window                      | Present                       | Verify all 7 RCT2 tabs (View, Rating, Guests, Admission, Stats, Objective, Awards) and the rating graph                                  | S              |
| Options                          | Present                       | Currency, units and date format; autosave interval                                                                                       | S              |
| Title / scenario picker          | Present                       | Difficulty tabs, completion records (best company value per scenario)                                                                    | S              |
| E2E suite                        | Slow                          | Land #155; keep `pnpm e2e:quick` under 5 minutes as content grows                                                                        | S              |
| P2P multiplayer                  | Absent                        | Out of scope here; tracked by the separate feasibility spike                                                                             | —              |

## Hot spots that cause merge conflicts

Without the prep below, almost every content PR edits the same few files:

| File                                          | Why it conflicts                                                             | Prep fix (W0)                                                                                                                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/sim/rides/ride-types.ts` (972 lines)     | `RideType` is an auto-incrementing enum and `RIDE_CATALOG` is a single array | Give every member an explicit numeric value; reserve ID ranges per workstream; split the definitions into `ride-types/{coasters,flat,water,transport,stalls}.ts`, collected by an index |
| `src/sim/track/catalog.ts` (`PieceId`)        | One object literal of piece IDs and one piece table                          | Reserve piece-ID ranges; let families register pieces from their own module                                                                                                             |
| `src/sim/rides/shop-items.ts`                 | `ShopItem` enum and the item table                                           | Explicit values and reserved ranges                                                                                                                                                     |
| `src/sim/map/scenery.ts`                      | `SceneryItem` enum and the catalog                                           | Explicit values; a `scenery/themes/<theme>.ts` file per theme                                                                                                                           |
| `src/save/save.ts` (870 lines)                | Every format change bumps `SAVE_VERSION` and adds an inline migration        | A migration registry (`src/save/migrations/v38-*.ts`); see save rules below                                                                                                             |
| `src/render/webgl2-renderer.ts` (3,789 lines) | Per-ride drawing special cases                                               | Per-family render modules registered by ride type; new rides add a module, not a branch                                                                                                 |
| `tools/sprites/models/*.ts`                   | One model file per category                                                  | One file per new ride or theme                                                                                                                                                          |
| `src/sim/scenario/scenarios/*.json`           | #174 retunes all of them                                                     | No edits to existing scenario files until #174 merges; new scenarios are new files                                                                                                      |

### Reserved ID ranges (set by W0)

| Workstream                             | `RideType` | `PieceId` | `ShopItem`            | `SceneryItem`           |
| -------------------------------------- | ---------- | --------- | --------------------- | ----------------------- |
| Existing                               | 1–32       | 0–98      | 0–12                  | existing                |
| W2 Coaster track vocabulary            | —          | 100–299   | 40–41 (on-ride photo) | —                       |
| W3 Coaster families                    | 100–199    | —         | —                     | —                       |
| W4 Flat rides and Maze                 | 200–249    | —         | —                     | 9000–9099 (maze hedges) |
| W5 Water, transport and tracked gentle | 250–299    | 300–399   | —                     | —                       |
| W6 Stalls and items                    | 300–349    | —         | 13–39                 | —                       |
| W7 Scenery and world                   | —          | —         | —                     | 1000–8999 (by theme)    |

### Save-schema rules

1. `main` is at **v37**. Version numbers are not reserved ahead of time because merge order is unknown. A PR takes `max(main) + 1` when it rebases before merge, and the PR that lands second rebases again.
2. Adding catalog entries (ride types, pieces, items, scenery) with stable, append-only IDs needs **no** version bump. Bump only for new entity columns, new header fields, or changed meanings.
3. One bump per PR. Every bump adds a migration file under `src/save/migrations/` and a legacy fixture test (`src/save/legacy-save-fixtures.ts`).
4. Expected order of the first bumps: #174 → v38, #173 → v39, then whichever content PR adds columns first.
5. Entity columns go in the owning module's `*_SCHEMA` (see AGENTS.md); hashing and save follow from that.

## v1 burn-down plan: 9 workstreams

**W0 must merge first** (target: 1–2 days). After that, W1–W8 run in parallel. Dependencies on other workstreams are listed per stream; wherever possible, a dependent stream works against stubs until the work it needs lands.

### W0: Foundations and conflict-proofing (blocking, small)

- **Owns:** the ID-range refactor of `ride-types.ts`, `track/catalog.ts` `PieceId`, `shop-items.ts` and `scenery.ts` (explicit values; no behaviour change); the split of `ride-types.ts` into per-category modules; `src/save/migrations/` registry; a ride render-module registry in `src/render/`; a ride-family and theme registry for `tools/sprites/models/`.
- **Save:** none (pure refactor; the hash must not change, so prove it with existing determinism tests).
- **Done when:** all existing tests and `pnpm e2e:quick` pass with no diff in sim hashes; this document's ID-range table is enforced by a unit test.

### W1: Ratings, park rating and guest behaviour (land open PRs)

- **Owns:** `src/sim/economy/{park-rating,guest-generation,awards,marketing}*`, `src/sim/guests/**`, `src/sim/pathfinding/**`, `src/sim/rides/ride-bonus-value.ts`, rating coefficients in `coaster-system.ts`/`ride-results.ts`, edits to existing `scenarios/*.json` (objective retune).
- **Work:** rebase and land #174 (v38), close #156/#157, rebase and land #173 (v39). Then the remaining mechanics gaps #2, #11, #14, #15 and #17, and the rating formulas for every new ride family. Ratings are table rows each family adds to; W1 reviews them.
- **Save:** v38, v39, and more if needed.
- **Depends on:** W0.

### W2: Coaster track vocabulary and vehicle physics

- **Owns:** `src/sim/track/**` (pieces 100–299), `src/sim/vehicles/**`, `src/ui/track-tool.ts`, `src/ui/coaster-panel.ts`, `src/ui/track-preview*.ts`, track sprite models.
- **Work:** half loops, in-line twists, barrel rolls, heartline rolls, quarter loops, 90° vertical pieces, holding brakes, cable lift, launched lift, on-ride photo section (plus its item 40), reverser element, water-coaster sections; inverted, suspended-swinging, spinning, flying/lay-down pitch and 4D seat-rotation vehicle attachments; shuttle (forwards/backwards) and reverse-freefall modes in `ride-modes.ts`.
- **Save:** likely one bump (vehicle orientation and spin columns).
- **Depends on:** W0. Unblocks W3 piece by piece; publish a capability matrix in `src/sim/track/docs.md` as pieces land.

### W3: Coaster families (content)

- **Owns:** `src/sim/rides/ride-types/coasters.ts` (IDs 100–199), coaster vehicle and track art (`tools/sprites/models/coasters/<family>.ts`), per-family render modules, golden rating fixtures.
- **Work, in order of value:** (a) types that need no new pieces: Corkscrew, Mine Train, Spiral, Steeplechase, Hypercoaster, Wooden Wild Mouse, Virginia Reel, Side-Friction, Bobsleigh; (b) types that need W2 pieces: Twister, Hyper-Twister, Giga, Vertical Drop, Stand-up, Inverted, Suspended Swinging, Mini Suspended, Compact Inverted (+ shuttle variants), Inverted Hairpin, Inverted Impulse, Flying, Lay-down, Multi-Dimension, Heartline, Spinning Wild Mouse, Reverser, Water Coaster, Mini/Toboggan, LIM Launched, Air-Powered Vertical, Reverse Freefall.
- **Save:** none expected (catalog only).
- **Depends on:** W0, and W2 for group (b). Ratings are reviewed by W1.

### W4: Flat rides and Maze

- **Owns:** `src/sim/rides/ride-types/flat.ts` (IDs 200–249), flat-ride sim modules (one file per ride, like `observation-tower.ts`), `tools/sprites/models/flat-rides/<ride>.ts`, flat-ride render modules, a new `src/sim/rides/maze.ts` and maze build tool under `src/app/tools/maze/`.
- **Work:** 3D Cinema, Circus, Crooked House, Flying Saucers, Dodgems, Launched Freefall, Roto-Drop, Magic Carpet, Motion Simulator, Space Rings, Swinging Inverter Ship, Maze.
- **Save:** Maze hedge layout needs a bump (or stores hedges as scenery 9000–9099 with no bump; prefer that).
- **Depends on:** W0.

### W5: Water, transport and tracked gentle rides

- **Owns:** `src/sim/rides/ride-types/{water,transport}.ts` (IDs 250–299), their piece IDs 300–399, `src/sim/rides/boat-hire.ts` (new), water and transport art and render modules.
- **Work:** Boat Hire (6 vehicle variants), Dinghy Slide, River Rafts, Splash Boats, Submarine (below-water rendering), Lift, Monorail Cycles, Suspended Monorail, Car Ride, Ghost Train, Mini Golf (hole interactions), Mini Helicopters, Monster Trucks.
- **Save:** Boat Hire needs free-roaming vehicle positions; likely one bump.
- **Depends on:** W0. Uses the existing piece vocabulary; asks W2 only for suspended-monorail attachment (shared with Suspended Swinging).

### W6: Stalls, facilities and guest items

- **Owns:** `src/sim/rides/shop-items.ts` (items 13–39), `src/sim/rides/ride-types/stalls.ts` (IDs 300–349), `stall-front.ts`, `src/ui/windows/stall-items.ts`, stall art, `docs/mechanics/shops-stalls.md`.
- **Work:** First Aid, Cash Machine (with a "running out of cash" guest loop), the ~20 food stalls and ~7 drink stalls listed in §3, Sunglasses, cuddly toy, T-Shirt stall, eating over time, balloon release, new thoughts for these items.
- **Guest-code boundary:** item effects go through data in `shop-items.ts`. Changes to `guest-system.ts` are limited to one hook PR reviewed by W1.
- **Save:** eating over time adds a guest column (one bump).
- **Depends on:** W0.

### W7: Scenery themes, paths and terrain

- **Owns:** `src/sim/map/{scenery,scenery-effects,paths,land,land-tool,terrain}.ts`, `src/sim/map/scenery/themes/**` (new), `tile-map.ts` surface and edge enums, `src/ui/windows/{scenery-picker,path-window,land-window}.ts`, `tools/sprites/models/scenery*/**`, research scenery unlocks in `src/sim/research/**`.
- **Work:** about 15 original themes with small and large scenery and walls/roofs; large-scenery placement; walls and roofs at height; banners and signs; jumping fountains, queue TV; path colours, ash, road, queue colours, railings; new terrain surfaces and edge styles; underground view; station/entrance styles and park entrances; scenery research groups.
- **Save:** path railing/colour and terrain edge columns, banner text (one or two bumps).
- **Depends on:** W0. Station styles are read by ride renderers through a registry W7 defines, so W3–W5 only add a style lookup.

### W8: Scenarios, editor, track designs, UI and audio

- **Owns:** `src/sim/scenario/**` (new scenario files only until #174 lands), `src/ui/{scenario-dialog,title-screen}.ts`, a new `src/editor/**` (Scenario Editor), a new `src/designs/**` (track design export, import and placement), `src/audio/**`, `src/ui/windows/{guest-window,park-window,ride-window,news-window}.ts`, `src/ui/settings.ts`, `e2e/**` infrastructure (#155).
- **Work:**
  1. Land #155.
  2. Ten or more new original scenarios (to reach ≥21), with difficulty tabs and completion records; each needs a winning strategy proven with `pnpm balance`.
  3. Scenario Editor.
  4. Coaster designer and track designs: `.ocdesign` format, a design browser in the New Ride window, ghost placement, and a starter design pack.
  5. Procedural music styles, per-ride music selection and the music rating and happiness effect, coordinated with W1.
  6. Guest list filters; ride colour schemes; Park window tab parity; options for currency and units.
- **Save:** track designs are separate files and need no save bump. Per-ride music and colour schemes add ride columns (one bump). Scenario completion records live in local storage, not saves.
- **Depends on:** W0. New scenarios should use new rides only once they merge. The track design format depends on the W2 piece-ID ranges, which are stable after W0.

### Suggested sequencing and swarm size

```
Day 0–2   W0 ──────────► (W1 rebases #174 → v38 in parallel; no other bumps until it merges)
Day 2+    W1  W2  W4  W5  W6  W7  W8   (7 agents)
Day 5+    W3 (a) starts; W3 (b) follows W2 pieces as they land
```

- **Highest-value v1 order:** W0 → W1 (#174, #173) → W3(a) + W4 + W6 (visible content per merge) → W2 → W3(b) + W5 → W7 → W8 editor and designs.
- **v1 exit bar:** ≥25 coaster types; all flat, water and transport rides listed in §2; all stalls and facilities in §3; ≥10 themes; ≥21 scenarios with proven wins; Scenario Editor; track designs; music. Mechanics gaps #1–#8 closed; `pnpm check` and `pnpm e2e` green.
- **Each content PR must include:** clean-room original naming and art, rating fixture, research placement, e2e for its build tool path (select by role or label), and an entry in the relevant `docs/mechanics/*.md` with sources.

## Known unknowns

- The exact gentle/thrill category split, and which RCT1-origin coaster types career scenarios offer for research, could not be confirmed against a primary source.
- Ride-rating coefficients for new families have no public vanilla source beyond OpenRCT2 behaviour, so they stay calibration targets, not compatibility requirements.
- Whether #174's retune survives new content: W1 should rerun `pnpm balance -- --scenario all` after each content wave.
