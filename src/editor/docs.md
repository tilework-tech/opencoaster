# Noridoc: Scenario Editor

Path: @/src/editor

### Overview

- The title-screen Scenario Editor authors shareable OpenCoaster scenario JSON. Players can sculpt terrain, paint ownership and sale rights, position an entrance, and set build availability, finances, climate, objectives, and restrictions.
- Scenario files describe how to start a new park. The in-game Save / Load menu stores an ongoing park and its simulation state in the separate [game save format](../save/docs.md).

### How it fits into the larger codebase

- The editor opens inside the [title screen](../ui/title-screen.ts), which keeps the draft in memory when players return to the title menu. **Play scenario** hands the validated scenario definition to the regular [new-game flow](../app/save-load/docs.md), where the park has the same Zoo tools as a built-in scenario.
- The editor and the built-in scenario catalog share the [scenario JSON parser](../sim/scenario/scenario-file.ts). The editor prepares an isolated world using [the same map and entrance generation as the worker](../sim/scenario/scenario-layout.ts) and renders it with the [scenario preview renderer](../sim/scenario/scenario-preview.ts). The preview regenerates when a map setting changes or a paint stroke commits.

### Core Implementation

- **Landscape** contains the map size, terrain, entrance and paint controls. A drag commits an inclusive tile rectangle. With the map focused, arrow keys move the cursor and Space paints a tile. **Undo map edit** restores the previous terrain and parcel recipes while preserving other settings.
- The first ownership stroke converts the default margin-generated ownership into equivalent parcels. Later parcels override earlier ones. The scenario parser requires connected owned land with room for the entire entrance apron, and the editor checks that the entrance path fits within it. The generation process levels that apron and connects it to the map edge.
- **Park setup**, **Objectives and rules**, **Rides**, and **Scenery** edit the scenario document. Each attraction can start available, enter the research queue, be omitted from the build list, or be forbidden by a park rule. Checked scenery themes start unlocked. Unchecked themes go into the research queue so they start locked under the [scenery availability rules](../sim/research/scenery-research.ts). Basic scenery is always available.
- **Save scenario file** downloads the JSON. **Open file** parses the document and generates its preview before replacing the current draft. Terrain or entrance validation errors appear in the editor, and a failed import keeps the prior draft.

### Things to Know

- Imports need an entrance and terrain recipe. The editor limits hills and lakes to 64 combined to keep preview generation bounded. Existing recipe fields such as tree stands, prebuilt rides and named Zoo research are carried through. The [draft reader](scenario-draft.ts) preserves named Zoo research in the source document so the scenario parser resolves those entries once per parse. Imported IDs outside the custom namespace are prefixed with `custom-` to keep them out of the built-in scenario progress records.
- The authored draft stays in memory until the page is closed or reloaded. Save the JSON and reopen it to continue editing across visits.

Created and maintained by Nori.
