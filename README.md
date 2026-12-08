# Proof: hand-built 3D Coaster Cam models (feat/hifi-pov-models)

BEFORE = `main` @ dea052f (Save v62). AFTER = `feat/hifi-pov-models`.

Every capture comes from `pov-model-fixture.html` on the branch under test: a flat 64×64 park
with one built-in coaster (Anvil Braid = steel looper with over-the-shoulder restraints, Briar
Cyclone = wooden coaster) and a Conifer, Oak, Giant Sequoia and Palm planted beside the track,
rendered by the real `CoasterPovWebGL2Renderer` / `CoasterPovCanvas2DFallback` (Playwright,
SwiftShader WebGL2, 1280×720). The camera either orbits a model (turntable close-ups) or sits at
the seated rider's eye (`*-eye-*`). The train is parked at 14% of the circuit for every shot.

- `pairs/` — labelled side-by-side BEFORE | AFTER
- `before/`, `after/` — full-resolution originals
- `before-timing.json`, `after-timing.json` — rider-view frame costs (`cpuMsPerFrame` = JS build + submit per frame; `fullFrameMs` = frame forced to completion, i.e. SwiftShader software rasterisation) and renderer stats (triangles, draw calls)

Final AFTER set captured from feat/hifi-pov-models @ the commit named in the PR.
