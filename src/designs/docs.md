# Noridoc: Track Designs

Path: @/src/designs

### Overview

- Saved and built-in coaster blueprints in an original `.ocdesign` JSON format (not TD6). A design stores a name, the ride type and an ordered list of `[pieceName, mode]` pairs that starts at a station. It does not store positions, terrain, scenery or colours.
- [builtin.ts](builtin.ts) ships original starter designs for several coaster types, written as space-separated piece names (`:lift` marks a chain lift) with a helper that mirrors a circuit left-for-right.
- Players place a design from the New Ride window's **Designs** tab, save a finished coaster from its ride window with **Save design** (which also downloads an `.ocdesign` file), and add a file to their designs with **Import design file**.

### How it fits into the larger codebase

```
 New Ride window ──Designs tab──> designs-pane.ts ──chooseDesign──> app/ride-setup
   (ui/windows/ride-select.ts)        │                               │ createRide (normal tap)
                                      │ library.ts (localStorage)     │ then planDesign commands
 Ride window ──Save design──> save-ride.ts ──exportDesign(snapshot)───┘ via SimClient
```

- This is main-thread code. Placing a design sends ordinary simulation commands (`createRide`, `placeTrack`, `placeRideEntrance`, `placeRideExit`, `setRideStatus`), so it needs no new sim command, no save change and no multiplayer reader change.
- [ride-select.ts](../ui/windows/ride-select.ts) adds the `designs` tab and delegates its pane to [designs-pane.ts](designs-pane.ts). Picking a design calls `GameUIActions.chooseDesign` ([ui-types.ts](../ui/ui-types.ts)), which [bootstrap](../app/bootstrap/index.ts) forwards to [ride-setup](../app/ride-setup/docs.md). Ride-setup arms the Ride tool with the design's ride type and keeps the design as `pendingDesign`; `T` turns the station.
- The next tile tap creates the ride as usual. When ride-setup sees the new ride in a snapshot, it sends every command from [planDesign](planner.ts) for that ride, anchored on the ride's tile, the land height there and the chosen facing.
- The ride window calls [saveRideDesign](save-ride.ts). It reads the circuit from the snapshot with [exportDesign](export.ts), using `snapshotPiece` from [track-selection.ts](../ui/track-selection.ts), saves it to the library and downloads it through `downloadBytes` in [dom.ts](../ui/dom.ts).
- Validation leans on the track simulation: `pieceByName`, `pieceExit` and `rotateTile` from [track](../sim/track/docs.md), `modeAllowed` from [construction.ts](../sim/track/construction.ts), `trackRulesRefusal` from [piece-rules.ts](../sim/track/piece-rules.ts) and `MAX_PIECES_PER_RIDE` from [track-store.ts](../sim/track/track-store.ts).

### Core Implementation

- `planDesign` chains `pieceExit` from the anchor tile, the ground level and the heading. This is the same geometry the construction cursor uses, so the planned positions match what the simulation would build piece by piece, with no round trip. The entrance and exit go either side of the first leading station tile whose two side tiles are not under the track, followed by a test run. It also returns the tiles under the track.
- `designRefusal` runs each piece and mode through the ride type's `trackRules` (`trackRulesRefusal`). It names the first piece the ride type cannot build.
- `designCost` is the ride price, plus the price of every piece, plus two path tiles for the entrance and exit. It is the exact spend on empty ground. Ride-setup refuses the tap up front when the park's cash is below it.
- `parseDesign` accepts `.ocdesign` text or parsed JSON and throws `Track design: …` errors. It checks the format and version, a non-empty name within the length limit, a tracked ride type, known piece names, modes the piece can carry (`modeAllowed`), a leading station and at most `MAX_PIECES_PER_RIDE` pieces. Pieces are stored by catalog name, so files survive changes to the sparse piece-id ranges.
- `exportDesign` refuses a ride that is missing, does not use track, is not closed, or has pieces outside the circuit. It starts the design at the first station of a station run.
- [library.ts](library.ts) keeps the player's designs in `localStorage` under `opencoaster.designs.v1`, sorted by name. A design saved under an existing name replaces it; entries that no longer parse, and corrupt storage, are skipped. A module-level revision counter rises on every save or removal, and the Designs pane redraws its saved list only when that counter changes.
- The Designs pane lists built-in designs first, then saved ones (only saved ones have Delete). Each row shows the ride type, piece count and `designCost`; rows are hidden until research has unlocked the ride type, mirroring the ride cards.

### Things to Know

- Placement is not transactional. If the simulation refuses a piece partway through (an occupied tile, unowned land, height cap or scenario restriction), the pieces before it stay. The player finishes the circuit with the normal construction window, which opens on the new ride.
- There is no multi-piece ghost yet. The placement prompt shows the price, and the simulation's normal feedback reports refusals.
- Designs can be placed in single-player parks only; `chooseDesign` refuses in a shared park. Guests in a shared park are rate-limited per second, and the guest command reader still checks `pieceType` against the dense `PIECES` array, so it rejects the sparse ids of later track catalogs.
- Choosing an ordinary ride type clears `pendingDesign`, so a design is only laid on the next ride created through the Designs tab.
- Every built-in design stays at or above its station level, so it can be placed on any flat buildable ground. Their tests place each one facing all four directions in a real `Simulation` and require a closed circuit with an entrance, an exit and a test run.
- The browser flow is covered by [e2e/track-designs.spec.ts](../../e2e/track-designs.spec.ts).

Created and maintained by Nori.
