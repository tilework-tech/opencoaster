# Noridoc: App Input

Path: @/src/app/input

### Overview

- Wires browser resize, visibility, keyboard, wheel and pointer events to camera and game actions.
- Adapts the reusable gesture recognizer to the app's camera, UI and tool callbacks, including object hover, per-tool desktop context-click actions, person drag gestures, and forced selection from touch holds.

### How it fits into the larger codebase

- [bootstrap](../bootstrap/docs.md) provides the renderer, `SimClient`, camera, selected-tool access and tool action callbacks.
- Gesture recognition comes from [src/input](../../input/docs.md); screen projection and tile picking use [src/render](../../render/docs.md).
- Canvas actions are delegated to [tool handling](../tools/docs.md); this module does not issue map-edit commands itself. Person drag callbacks pass through to that controller, which validates a drop and sends the simulation command. Footpath line drags go through `PathDragHandlers`, and a drag that starts in piece mode pans instead. Patrol drags travel through the pointer paint callback, which picks and de-duplicates tiles before the tool controller sends per-worker patrol commands.
- Wall scenery, Zoo barrier, keeper gate and Biome brush drags share the wall gesture callbacks in the [tool controller](../tools/docs.md). The controller uses the gesture endpoints as the Biome brush rectangle.

### Core Implementation

- `connectCameraInput` installs DOM event handlers, tracks held keys, updates render dimensions, and connects pointer gestures to pan, smooth continuous pinch zoom, midpoint-anchored rotation (syncing the HUD compass immediately), selection and paint callbacks. On the game `<canvas>` only, it suppresses Safari native `gesture*` and multi-touch `touchstart`/`touchmove` page-zoom defaults (plus `attachTouchFallback` when `PointerEvent` is unavailable) while keeping mobile sheets and scrollable lists scrolling naturally. Window-level `pointerup`/`pointercancel` listeners clean up pointers released outside the canvas. Pointer twist and the keyboard shortcuts resolve rotation through the shared camera helper using the current map and latest track snapshot, so elevated surfaces can define the focus. Select-mode mouse movement asks the renderer for the topmost alpha-mask target; tool handling displays its name and a screen-space outline. Pointer movement also uses `pickTile` against projected terrain triangles for build-hover state and selection fallback; interpolated patrol drag samples are spaced no more than 12 CSS pixels apart and repeated samples that resolve to the same tile are suppressed. Shift is forwarded to the tool command and the renderer's patrol preview mode, so the preview switches to removal styling as the pointer gesture changes.
- The canvas context menu is always suppressed, so the browser menu never appears over the map. The right-click is then routed by the selected tool:

| Tool           | Right-click                                                                   |
| -------------- | ----------------------------------------------------------------------------- |
| Select         | Forced object selection using the sprite picker, with tile lookup as fallback |
| Patrol         | Removes the patrol tile, the same as a Shift-click                            |
| Footpaths      | Removes the path under the pointer                                            |
| Any other tool | Single-tile scenery removal (a ride on the tile opens its window instead)     |

- Patrol right-click removal is a deliberate departure from RCT2/OpenRCT2, where right-click does not remove patrol tiles ([OpenRCT2 #25646](https://github.com/OpenRCT2/OpenRCT2/pull/25646)): the patrol tool here only adds on a plain tap rather than toggling, so right-click gives desktop players a removal gesture besides Shift. `e2e/context-menu.spec.ts` checks that both suppress the browser menu.
- In Select mode, a mouse drag attempts person pickup at the drag origin; a successful pickup suppresses camera panning until release. On touch, a 900 ms hold attempts person pickup and subsequent movement drops the person, while a hold without a pickup forces selection. Hovering on desktop shows the picked object's name and outline; touch users get object selection through a hold. Footpaths uses a touch hold to remove a path.
- The gesture recognizer routes `press` and mouse hover/leave to the Land controller or the matching Clear scenery / Water `AreaController`, depending on the selected tool. Land receives terrain-edit drags, path line mode receives path-run drags, and Patrol receives interpolated paint samples. Patrol context-click uses the same tile command path with removal enabled. Shift-click and the staff window's Remove tiles action also remove the selected worker's block.
- Placement hover gives the tool controller the projected tile and pointer position for edge picking and the Biome brush outline. Wall drag callbacks forward movement and release to preview a run or paint rectangle before sending commands. Pointer cancellation clears the gesture and hover preview.
- `centreOnTile` projects a map tile into camera coordinates for locate actions.
- While the construction window is active, [CoasterPanel](../../ui/coaster-panel.ts) handles its build, demolition, chain lift and bank shortcuts before the general key map. The input handler preserves editable controls, modified keys, IME composition and native button activation. Holding a construction shortcut triggers only one action.
- Input is gated by active-game and overlay callbacks; visibility changes update app pause state.

### Things to Know

- Pointer and wheel positions use CSS-pixel coordinates, while the renderer applies a capped device-pixel ratio to its backing buffer. Rotation controls are independent of the active map tool and floating windows; they update the shared camera state used by the renderer.
- Bootstrap reads only held WASD and Arrow keys for continuous panning. Editable controls keep their native keyboard behavior. Z and X turn the camera, and R turns the piece being placed.

Created and maintained by Nori.

- Hover refresh: `connectCameraInput` remembers the last hovering mouse position and exposes `refreshHover` (via `registerRefreshHover`); the frame loop calls it whenever the camera (x, y, zoom, rotation) or `sim.map` changes, so outlines, tooltips and tool previews follow what is under a stationary cursor. Covered by `e2e/hover-refresh.spec.ts`.
