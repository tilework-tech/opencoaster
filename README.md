# Coaster Cam framerate pass: proof

- `stills/*-before.png` / `*-after.png`: the same benchmark frame (`pov-bench.html`, 40-frame circuit of the park's longest ride, seeded sim) rendered on `main` and on the PR branch. `pixel-diffs.jsonl` lists the max per-channel difference for all 48 captured pairs (5 parks × 2 renderers × 4 frames in day light, plus 2 parks × 2 renderers × 2 frames in golden hour): every pair is 0.
- `bench/before-*.json` / `after-*.json`: per-park frame-time results (200-frame circuit), from `tools/pov-bench/run.ts`.
