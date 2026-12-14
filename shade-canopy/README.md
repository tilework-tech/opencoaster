# Shade canopy reproduction

Baseline on OpenCoaster main at f5a64f9913729456f267acc87f702ee696018fd4 with the deployed sprite atlas 9a5dea3b94ac62bc776c. The browser runs use Chrome at 1440 × 950, zoom 2.4, and check the actual renderer. Each JSON record includes the placement label, simulation reading in thousandths and displayed shelter row.

| Placement in a 5 × 5 enclosure with two zebras | WebGL2 | Canvas2D |
| --- | --- | --- |
| Canopy entirely inside, away from fences | 0 → 4, 81.3% → 98% | 0 → 4, 81.3% → 98% |
| Both tiles inside, one on the fence line | Blocked in all four rotations | Blocked in all four rotations |
| Only the second tile inside | Blocked in all four rotations | Blocked in all four rotations |
| Outside | Price only, 0 | Price only, 0 |

The fences are placed on the inside tiles. The Arctic and Rainforest filters hide the canopy. All, Savanna and Desert show it. Choosing All in the penguin enclosure gives 4 shelter and raises suitability from 56.5% to 73.1%. In a mixed enclosure of two animals, both species rows show a target of 1 even though scoring uses 2.

## PR 380

On the fix, the exhibit window reads 4 / ≥ 2 after placing one canopy. The panel and simulation agree. In both renderers the Savanna exhibit moved from 81.3% to 98% suitability for all four rotations at each of the three placements. The penguin exhibit moved from 56.5% to 73.1%. The biome filters are unchanged. Both species in the mixed exhibit now show the shared target of 2.

| Placement | WebGL2 | Canvas2D |
| --- | --- | --- |
| Across fence | [Before](before-WebGL2-Savanna-cross-hover.png) · [Preview](after-WebGL2-Savanna-cross-hover.png) · [After](after-WebGL2-Savanna-cross0.png) | [Before](before-Canvas2D-Savanna-cross-hover.png) · [Preview](after-Canvas2D-Savanna-cross-hover.png) · [After](after-Canvas2D-Savanna-cross0.png) |
| All rotations and placements | [Readings](after-WebGL2-Savanna.json) | [Readings](after-Canvas2D-Savanna.json) |
| Outside exhibits | [No credit](after-WebGL2-Savanna-outside-hover.png) | [No credit](after-Canvas2D-Savanna-outside-hover.png) |
| Shared fence, west anchor | [West +4](shared-WebGL2-0-hover.png) | [West +4](shared-Canvas2D-0-hover.png) |
| Shared fence, east anchor | [East +4](shared-WebGL2-1-hover.png) | [East +4](shared-Canvas2D-1-hover.png) |
| Both exhibit readings, each direction | [4/0 then 0/4](shared-WebGL2.json) | [4/0 then 0/4](shared-Canvas2D.json) |

## Repeat locally

Copy the TypeScript files from this directory into the game's .local directory. Run pnpm dev --port 4173. The Playwright config uses /usr/bin/google-chrome and SwiftShader. Adjust executablePath for other installations.

```sh
# Baseline at f5a64f9
pnpm exec playwright test -c .local/pw.config.ts repro.spec.ts
pnpm exec vitest run -c .local/vitest.config.ts .local/shade-canopy.test.ts

# Fixed branch
STAGE=after pnpm exec playwright test -c .local/pw.config.ts
pnpm exec vitest run --maxWorkers=1 src/sim/integration/shade-canopy.test.ts src/sim/zoo/habitat.test.ts src/app/tools/scenery-preview.test.ts src/multiplayer/optimistic.test.ts src/sim/map/tile-inspector.test.ts
```

The baseline simulation script has seven failures and one passing obstruction control on main at f5a64f9. The branch adds regression coverage for handover after a stall is removed, both directions of shared-fence ownership, animal access, multiplayer and inspector edits. The browser tests create the exhibit through simulation commands, import the save, open the game tools and click the map. The JSON records include the displayed label and the worker readings.
