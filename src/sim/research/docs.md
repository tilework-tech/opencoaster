# Noridoc: Research Simulation

Path: @/src/sim/research

### Overview

- Owns scenario research state, category-gated progress, funding levels, invention priority, and the set of unlocked items.
- The research system updates progress at weekly boundaries and pays one quarter of the selected monthly funding amount at each weekly boundary.
- Research state governs available ride types, scenery themes and Zoo catalog items.

### How it fits into the larger codebase

- [World](../core/world.ts) owns research state; [core simulation](../core/simulation.ts) applies research actions and checks unlocks before accepting `createRide` commands.
- [Scenario setup](../scenario/docs.md) supplies each park's ordered invention list and starting unlocked items. Applying a scenario replaces the world's invention catalog and unlock set from that scenario, derives funding and enabled categories from the inventions still locked, and resets priority, target and progress.
- The research system runs in the fixed [simulation order](../core/simulation.ts); it charges through the [economy API](../economy/api.ts), with monthly rollover processed later in that same tick order.
- [Scenery map commands](../map/map-commands.ts) check the same theme availability for the placement preview and the committed command. The worker publishes the locked theme IDs in [research snapshots](../../worker/snapshot.ts) for the picker and news UI.
- Research state is included in [save/load](../../save/docs.md) and deterministic state hashing through the world model.

### Core Implementation

- [research.ts](research.ts) defines funding, state, save helpers, unlock queries, and the `setFunding`, `setCategories`, and `setPriority` actions. The scenario setup path copies invention records and rebuilds unlocked state, so starting availability is not inherited from a prior/default world state.
- [research-system.ts](research-system.ts) charges weekly quarters of the selected monthly funding amount even when no invention is eligible, accrues work weekly when funding and an enabled category allow progress, and adds completed item ids to `unlocked`.
- The player priority list is considered first; remaining eligible inventions retain scenario order. Changing the current target resets progress, while excess work carries to the next invention.
- Core ride creation calls `isUnlocked` and reports `RideResult.ResearchRequired` for a locked ride type. [Scenery research](scenery-research.ts) derives each theme’s invention key by adding `0x10000` to the stable item ID assigned to that theme. The key is shared by the whole theme. Existing research records and the weekly funding system handle it under the Scenery & Theming category.

### Things to Know

- Funding levels charge $0, $100, $200, or $400 per month and add 0, 21, 28, or 42 work units per week. An invention's work requirement is scenario data.
- An empty category mask pauses progress but does not pause monthly funding charges. Items available at scenario start are already in `unlocked`; an empty remaining invention queue starts with no funding and no enabled research categories.
- Priority actions reject unknown or duplicate item IDs. An empty priority list follows scenario order.
- Themes are available by default. A scenario restricts a theme by adding its research key as an invention. The built-in [scenario catalog](../scenario/catalog.ts) adds Aviation to new Starter Park games. Egyptian, Space and Spooky are available from day one in Starter Park. New Sandbox games have no scenery research locks.
- New scenario parks start with Lion, Plains zebra, African savanna elephant, American bison, Red fox and Common ostrich by default. [Zoo research](zoo-research.ts) appends the remaining species to the scenario invention queue and preserves explicit starting or research assignments. Sandbox starts with the full species catalog available.
- Saves store their own invention list, unlocked ids, funding, category mask and progress. Loading restores this saved research state instead of reapplying the current scenario catalog, preserving parks created with older scenario availability. Legacy saves stored invention cost and progress in cents; `upgradeLegacyResearchSave` converts those values to current work units. Saves without a priority list resume in scenario order.

Created and maintained by Nori.
