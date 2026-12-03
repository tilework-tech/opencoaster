# Noridoc: Ride Setup

Path: @/src/app/ride-setup

### Overview

- Coordinates ride creation and the follow-up steps required to make a ride usable.
- Owns ride placement state, placement feedback and client-side visual previews.

### How it fits into the larger codebase

- [bootstrap](../bootstrap/docs.md) supplies the worker client, UI, camera, coaster panel and preview elements.
- Ride selections originate in [src/ui](../../ui/docs.md); tile actions arrive from [app tools](../tools/docs.md).
- Commands are sent through [SimClient](../../worker/sim-client.ts), while the latest snapshots determine when creation or placement feedback has arrived.

### Core Implementation

- `createRideSetup` handles ride-type selection, ride/entrance/exit placement requests, and tracks pending work until snapshot feedback advances the flow.
- Ride ghosts and valid placement targets are projected for display; worker-side command validation remains authoritative.
- Observation Tower placement keeps an 8–64 level height selection and a price label in step with the worker's authoritative construction command, passes `towerHeight` with the create command, and previews the ghost at that height. The height control is refreshed every frame from `drawRidePlacementPreview`, so it appears as soon as the ride type is chosen.
- Flat rides and track rides, including Log Flume and River Rapids, place entrances and exits around the complete ride footprint or all coaster station-piece footprints. Candidate geometry and visible validity are derived from the snapshot, while the worker validates each placement command. A candidate tile is shown as occupied when a track piece footprint cell sits within two land levels above its ground; snapshot track z is already in world units, so it is compared directly against `Z_STEP`-scaled ground heights.
- Track design placement: `chooseDesign` (from the New Ride window's Designs tab, see [src/designs](../../designs/docs.md)) refuses in a shared park, otherwise calls `chooseRideType` with the design's ride type and stores the design as `pendingDesign`. While a design is pending, `rotatePlacement` (T) turns the station facing for any ride type, and a tile tap is refused with the price when the park's cash is below `designCost`. When the snapshot shows the new track ride, `placeDesign` reads its tile and the land height there and sends every command from `planDesign` (pieces, entrance, exit, test run), then clears `pendingDesign`. Choosing an ordinary ride type also clears it.
- Valid and invalid boarding candidates remain pointer and keyboard targets. Their accessible labels and status feedback identify the blocking condition; worker feedback is retained instead of being replaced by the next generic prompt.
- After the exit of a flat ride is placed and its queue is not yet connected to a path, setup prompts for the queue: it opens Footpaths in line mode with Queue line on, pulses a highlight on the entrance tile and clears the prompt when the ride's queue connects or the player leaves the Footpaths tool. The ride window's "Build queue" action starts the same prompt (`promptQueue`). For a Hedge Maze whose queue is already connected when the exit is placed, setup arms the Maze tool instead (`editMaze`), so the player can lay out the hedges next; otherwise the maze gets the normal queue prompt.
- Stalls and facilities have no entrance or exit step. The placement ghost carries a facing: until the player turns it, `autoStallFacing` points the window at a usable footpath (current facing first, then +x, +y, -x, -y, following OpenRCT2's auto-rotation), and once the player presses T or the "Rotate stall (T)" button (also shown on touch) the chosen facing is kept. The facing is sent with `createRide` as the ride's `dir`; the worker opens the stall on creation.
- The stall preview overlay outlines the front tile (green when it serves guests, red otherwise) and draws a T-shaped arrow out of the window edge. The verdict comes from `stallFrontProblemInMap` over the snapshot map, with the floor from the same `stallFloorLevel` the simulation uses (see [rides](../../sim/rides/docs.md#stall-storefronts)), so the preview and the simulation apply one rule. Tool status names the window's screen direction in the current camera view and either the serving footpath or the exact reason it would not serve.
- After a stall is built, status reads "X is open, serving from the footpath at x, y" or "X is open but guests cannot reach it: <reason>", from the snapshot's `RideInfo.Dir` and `RideInfo.StallFront`. The built stall's front (tracked by ride id, read from its current snapshot row) stays highlighted while the cursor remains on its tile, then the preview resumes.
- Turning a built stall (the ride window's "Turn stall" button calls `placeRidePart(rideId, 'entrance')`) shows targets on the four neighbouring tiles, each judged with the same front rule (`stallTurnProblem`); their labels read "Turn the window to face tile x, y" or "Window cannot face tile x, y: <reason>". Confirming sends `placeRideEntrance`. Setup stays active until the worker's feedback for that command is `Ok`, then opens the ride window and reports "X turned: it now serves from the footpath at x, y"; a refusal keeps the targets up with the worker's reason.

### Things to Know

- Design placement sends all its commands at once on the creation snapshot and does not wait for feedback between pieces; a refused piece leaves the earlier pieces standing.
- Pending creation records existing ride IDs before a request so the next snapshot can identify the newly created instance even when multiple rides share a type.
- A stall whose front has no usable footpath is still open; guests ignore it until a path serves its window. Its internal entrance coordinate is always the front tile, not a separate entrance object.
- An entrance placement requested for a stall still sends `placeRideEntrance`; the worker treats it as "turn to face this tile" and refuses with the reason when that front would not serve. The stall's `EntrancePlaced` flag is not used to finish the turn, since it only means "the front serves" and may already be set before the turn.

Created and maintained by Nori.
