# Noridoc: Track Designs

Path: @/src/designs

### Overview

- Saved and built-in coaster and water ride blueprints in an original `.ocdesign` JSON format (not TD6). A design stores a name, the ride type, an optional operating mode (`rideMode`, used for open `RideMode.Shuttle` layouts), an ordered list of `[pieceName, mode]` pairs, and optional observed ride ratings.
- [builtin.ts](builtin.ts) ships curated, park-usable compact designs across coaster families plus Log Flume and River Rapids, written as space-separated piece names (`:lift`, `:waterLift`, `:launch`, `:brake`, `:block`, `:cable`, `:hold`). All built-in designs fit inside Starter Park's buildable area.
- Players place a design from the New attraction window's **Designs** tab, save a finished coaster from its ride window with **Save design** (under a fresh name such as "Wooden Roller Coaster 1 (2)" when the name is taken; it also downloads an `.ocdesign` file), and add a file to their designs with **Import design file**.

### How it fits into the larger codebase

```
 New attraction ──Designs tab──> designs-pane.ts ──chooseDesign──> app/ride-setup
                                      │                               ├─ hover plan ──> renderer
                                      │ library.ts (localStorage)     └─ confirmed plan ──> SimClient
 Ride window ──Save design──> save-ride.ts ──exportDesign(snapshot)──> library.ts
```

- This is main-thread code. Placing a design sends ordinary simulation commands (`createRide`, `placeTrack`, `placeRideEntrance`, `placeRideExit`, `setRideStatus`).
- Selecting a card arms the Ride tool and keeps the Designs picker open. The active card reads the ride setup controller's pending selection. Hovering a tile previews the entire layout anchored at the station. R and the inline Rotate design button turn the layout. Shift+Page Up, Shift+Page Down and the station height buttons adjust the station elevation above the terrain. [Designs pane](designs-pane.ts) · [Ride setup](../app/ride-setup/docs.md)
- The map preview and build share the placement plan. On a valid tap, ride setup captures the checked plan before requesting creation, then submits the captured track and boarding commands once the worker confirms the ride ID. [Design planner](planner.ts)
- The ride window calls [saveRideDesign](save-ride.ts). It reads the circuit from the snapshot with [exportDesign](export.ts), using `snapshotPiece` from [track-selection.ts](../ui/track-selection.ts), saves it to the library and downloads it through `downloadBytes` in [dom.ts](../ui/dom.ts).
- Validation leans on the track simulation: `pieceByName`, `pieceExit` and `rotateTile` from [track](../sim/track/docs.md), `modeAllowed` from [construction.ts](../sim/track/construction.ts), `trackRulesRefusal` from [piece-rules.ts](../sim/track/piece-rules.ts) and `MAX_PIECES_PER_RIDE` from [track-store.ts](../sim/track/track-store.ts).

### Core Implementation

- `planDesign` chains `pieceExit` from the anchor tile, station elevation and heading, using the same geometry as the construction cursor. The plan includes the rotated footprint and puts the entrance and exit alongside the first leading station tile with both side tiles clear of the track. Boarding commands are followed by a test-run command.
- `designRefusal` runs each piece and mode through the ride type's `trackRules` (`trackRulesRefusal`). It names the first piece the ride type cannot build.
- `designCost` is the ride price, plus the price of every piece, plus two path tiles for the entrance and exit. The card shows this as an estimate because existing paths can reduce construction cost. Ride-setup refuses the tap up front when the park's cash is below the estimate.
- `parseDesign` accepts `.ocdesign` text or parsed JSON and throws `Track design: …` errors. It checks the format and version, a non-empty name within the length limit, a tracked ride type, known piece names, modes the piece can carry (`modeAllowed`), a leading station and at most `MAX_PIECES_PER_RIDE` pieces. Pieces are stored by catalog name, so files survive changes to the sparse piece-id ranges. Version 1 accepts an optional `ratings` object with a complete in-range excitement, intensity and nausea triple in hundredths. The parser drops invalid ratings metadata and keeps the blueprint usable.
- `exportDesign` refuses a ride that is missing, does not use track, is not closed, or has pieces outside the circuit. It starts the design at the first station of a station run and copies the snapshot's ratings when the ride has completed testing.
- [library.ts](library.ts) keeps the player's designs in `localStorage` under `opencoaster.designs.v1`, sorted by name. A design saved under an existing name replaces it; entries that no longer parse, and corrupt storage, are skipped. A module-level revision counter rises on every save or removal, and the Designs pane redraws its saved list only when that counter changes.
- Both built-in and saved design cards use the plan to display the isometric track centerline and the tile bounds of the track plus any planned station access tiles. Cards show the ride type, cost, and excitement, intensity and nausea. They use observed ratings from a tested saved ride or a completed built-in design run on flat ground with the default train and no scenery. Older and untested designs use labeled estimates from track geometry and the ride type's ratings formula. Site and test conditions can change the ratings after placement. [Design preview](design-preview.ts) · [Built-in ratings](builtin.ts) · [Ride ratings](../sim/vehicles/vehicle-ratings.ts)
- Each design becomes available when research unlocks its ride type. Saved designs expose a separate Delete action.

### Things to Know

- The full layout appears translucently before building. [Ride setup](../app/ride-setup/docs.md) tints it red and reports the reason when the snapshot check predicts refusal. Picking or importing a design with a piece its ride type cannot build reports `designRefusal`'s message.
- The worker validates each construction command. If the worker refuses a piece partway through, the earlier pieces stay and the player can finish the circuit in the construction window. Switching tools or starting manual entrance or exit placement clears a design awaiting a tap.
- Designs can be placed in single-player parks only; `chooseDesign` refuses in a shared park. A design is a burst of commands, and guests in a shared park are rate-limited per second, so a guest's placement would be cut short.
- Choosing an ordinary ride type clears `pendingDesign`, so a design is only laid on the next ride created through the Designs tab.
- Every built-in design stays at or above its station level. The [simulation tests](planner.test.ts) place each design on clear, flat ground facing all four directions and require a closed circuit with an entrance and exit. They require each test run to complete, compare its measured ratings with the values shown on the built-in card, and check that every operating train completes the circuit and returns to the station.
- The browser flow is covered by [e2e/track-designs.spec.ts](../../e2e/track-designs.spec.ts).

Created and maintained by Nori.
