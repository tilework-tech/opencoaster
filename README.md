# Proof: 3D Coaster Cam biome-matched horizons (feat/pov-biome-horizons)

Matched BEFORE (origin/main 3d1a517) vs AFTER captures, Playwright + SwiftShader WebGL2 (backend asserted `webgl2`) and forced Canvas2D, 1280x720.
Each park is a real scenario terrain recipe with a flat centre pad and an Anvil Braid coaster; the lead car is frozen on the crest straight (progress 0.12-0.16) so both builds share one camera.

| Biome | Scenario |
|---|---|
| tundra | frostfall-summit |
| desert | ember-canyon |
| tropical-coast | lantern-bay |
| savanna | acacia-reserve |
| highland | basalt-reach |
| temperate | bramblewood-hollow (day + Golden Hour) |

`compare/` holds side-by-side BEFORE | AFTER frames. Scorecard (horizon band rows 38-62%):

| Capture | BEFORE horizon green % | AFTER horizon green % | BEFORE mean RGB | AFTER mean RGB |
|---|---|---|---|---|
| desert-canvas2d-day-ahead | 42.2 | 0.0 | 149,192,185 | 185,186,190 |
| desert-canvas2d-day-side | 37.1 | 0.0 | 149,193,194 | 180,189,200 |
| desert-webgl2-day-ahead | 29.3 | 5.9 | 145,171,169 | 161,164,157 |
| desert-webgl2-day-side | 30.9 | 9.0 | 148,179,175 | 173,169,151 |
| desert-webgl2-golden-hour-ahead | 0.0 | 0.0 | 164,91,61 | 167,88,60 |
| desert-webgl2-golden-hour-side | 0.0 | 0.0 | 173,97,63 | 165,86,60 |
| highland-canvas2d-day-ahead | 42.2 | 0.0 | 149,192,185 | 151,175,198 |
| highland-canvas2d-day-side | 37.0 | 0.0 | 149,193,194 | 152,181,207 |
| highland-webgl2-day-ahead | 33.0 | 1.0 | 141,171,175 | 123,143,155 |
| highland-webgl2-day-side | 34.4 | 3.3 | 147,180,184 | 131,154,167 |
| savanna-canvas2d-day-ahead | 42.2 | 0.0 | 149,192,185 | 178,193,197 |
| savanna-canvas2d-day-side | 36.7 | 0.0 | 149,193,194 | 174,195,206 |
| savanna-webgl2-day-ahead | 38.8 | 9.3 | 141,172,164 | 160,179,172 |
| savanna-webgl2-day-side | 36.0 | 6.4 | 148,181,176 | 167,188,185 |
| temperate-canvas2d-day-ahead | 42.2 | 42.2 | 149,192,185 | 149,192,185 |
| temperate-canvas2d-day-side | 37.0 | 36.7 | 149,193,194 | 149,193,194 |
| temperate-webgl2-day-ahead | 35.3 | 35.2 | 135,164,157 | 135,164,156 |
| temperate-webgl2-day-side | 31.9 | 31.7 | 150,179,167 | 150,179,167 |
| temperate-webgl2-golden-hour-ahead | 0.0 | 0.0 | 168,93,58 | 168,93,58 |
| temperate-webgl2-golden-hour-side | 0.0 | 0.0 | 179,99,60 | 179,99,60 |
| tropical-coast-canvas2d-day-ahead | 38.6 | 1.3 | 147,191,188 | 145,202,229 |
| tropical-coast-canvas2d-day-side | 35.8 | 3.4 | 149,193,195 | 148,202,230 |
| tropical-coast-webgl2-day-ahead | 33.8 | 3.8 | 150,182,181 | 160,200,217 |
| tropical-coast-webgl2-day-side | 34.4 | 6.7 | 151,186,184 | 161,202,219 |
| tundra-canvas2d-day-ahead | 42.2 | 0.0 | 149,192,185 | 187,217,244 |
| tundra-canvas2d-day-side | 36.8 | 0.0 | 149,193,194 | 182,215,244 |
| tundra-webgl2-day-ahead | 34.9 | 18.7 | 131,166,160 | 126,151,148 |
| tundra-webgl2-day-side | 32.9 | 7.8 | 146,181,181 | 147,170,177 |
