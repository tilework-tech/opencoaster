# Sprite pop-in proof (Everbloom Manor, cold load, 100 Mbps / 20 ms, Playwright 1280x800)

`<renderer>-<build>-strip.png`: screencast frames 2.0–8.0 s after Start, every 0.5 s.
before = 813ce09^ (dea052f), main = Pages build of main, fix = fix/sprite-load-no-popin.

`bench-*.tsv` columns: build, atlas requests, atlas bytes, last decode ms, veil ready ms, visually complete (1%) ms, visually complete (0.1%) ms.
