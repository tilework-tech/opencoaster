# Noridoc: Scenario Editor

Path: @/src/editor

### Overview

- The **Isometric Scenario Editor** launches directly into the live OpenCoaster WebGL2 / Canvas2D engine (`editorMode: true`) with a docked 5-step top wizard bar:
  1. **Landscape & Water** — Full-map Land (sloped ramps & sheer vertical cliffs), Water, Clear, and a **New / Terrain Preset…** switcher (Blank Flat, Generated Landscape presets with Reroll, Remix any built-in scenario, or Import `.ocscenario` / `.ocsave` / legacy `.json`).
  2. **Park Borders & Gate** — Live isometric Ownership Painter (`Park Land`, `Land for Sale`, `Rights for Sale`, `Outside Park` in `1×1`, `3×3`, `5×5` brushes) with translucent isometric overlays + live **Place Park Entrance** tool (`R`/`Z` rotate, green/red preview, auto-levelled approach footpath & map-edge spawn).
  3. **Build Park (Optional)** — Full access to Paths, Rides & Coasters, Scenery (all themes), and Zoo tools for `$0` while simulation stays paused.
  4. **Rules, Cash & Unlocks** — 3-tab panel for Objective & Info, Finances & Pricing, and Rides & Scenery Unlocks (with 1-click presets).
  5. **Save & Play** — Live Readiness Checklist with 1-click Fix jumps, **Play Scenario Now!** (transitions live world to Day 1), **Save to My Scenarios** (IndexedDB `custom-scenarios-store.ts`, surfaced in the Title Screen's Custom Scenarios tab), and lossless `.ocscenario` export.
- `Ctrl+Z` / `Cmd+Z` and the top bar's `Undo (Ctrl+Z)` button undo Step 2 ownership strokes, Park Entrance placements, and construction edits without colliding with plain `Z` rotate.

### How it fits into the larger codebase

- `World.editorMode` is runtime-only (never serialized or hashed), keeping `SAVE_VERSION` unchanged at v59.
- `.ocscenario` (`ocscenario-format.ts`) wraps authored scenario metadata and a lossless base64 v59 binary world snapshot. Legacy `.json` scenario files (`scenario-draft.ts` / `parseScenarioFile`) remain 100% supported.
- All editor-specific UI styles live in `src/editor/editor.css`.

Created and maintained by Nori.
