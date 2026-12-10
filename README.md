# Proof: isometric framerate pass

- `before/`, `after/`: stills from `bench/render/frame-time.mjs --still-dir`, game canvas only, held one tick after loading each save with the page clock frozen (`stills.json`: tick and snapshot hash, equal for both builds). `static` = zoom 1, `static-out` = zoom 0.5. Before = `main` b23b842.
- `diff/`: per-pixel max channel difference x16. `compare.txt`: max difference and differing pixel count per still.
- `closeups/`: before | after | diff x16 at 3x on the region with the largest Canvas2D differences.
- `lamps-off/`: Canvas2D with lamp lighting off. `main` switches its world canvas to a slower raster path after its first lamp glow; with lamps off it never does, and the two builds match (max difference 0 or 1).
- `bench/`: raw frame-time JSON and the before/after table.
