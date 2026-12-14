# Shade canopy reproduction

Baseline on OpenCoaster main at f5a64f9913729456f267acc87f702ee696018fd4 with the deployed sprite atlas 9a5dea3b94ac62bc776c. The browser runs use Chrome at 1440 × 950, zoom 2.4, and check the actual renderer. Each JSON record includes the placement label, simulation reading in thousandths and displayed shelter row.

| Placement in a 5 × 5 enclosure with two zebras | WebGL2 | Canvas2D |
| --- | --- | --- |
| Canopy entirely inside, away from fences | 0 → 4, 81.3% → 98% | 0 → 4, 81.3% → 98% |
| Both tiles inside, one on the fence line | Blocked in all four rotations | Blocked in all four rotations |
| Only the second tile inside | Blocked in all four rotations | Blocked in all four rotations |
| Outside | Price only, 0 | Price only, 0 |

The fences are placed on the inside tiles. The Arctic and Rainforest filters hide the canopy. All, Savanna and Desert show it. Choosing All in the penguin enclosure gives 4 shelter and raises suitability from 56.5% to 73.1%. In a mixed enclosure of two animals, both species rows show a target of 1 even though scoring uses 2.

## Repeat locally

Copy the four TypeScript files from this directory into the game's .local directory. Run the game with pnpm dev on port 5173. The Playwright config uses /usr/bin/google-chrome and SwiftShader. Adjust executablePath for other installations.

```sh
pnpm exec playwright test -c .local/pw.config.ts
pnpm exec vitest run -c .local/vitest.config.ts .local/shade-canopy.test.ts
```

The six browser cases check the baseline. Pass STAGE=after to check the expected fix. The unit tests specify desired behavior. On the baseline seven fail and the path and ordinary wall control passes.
