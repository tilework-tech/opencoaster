# Noridoc: Multiplayer

Path: @/src/multiplayer

### Overview

- Shares one running park between a host and up to three invited players. Each guest has an ordered WebRTC DataChannel to the host.
- Exchanges invite and answer codes through the game UI. The same static frontend supports solo and multiplayer play.

### How it fits into the larger codebase

```text
Guest tools ── commands and previews ──▶ Host room ──▶ Host simulation worker
Guest UI    ◀── view updates and replies ───────────── Host SimClient
```

- [Bootstrap](../app/bootstrap/docs.md) connects the room to the multiplayer dialog and enters the park after the first baseline is ready. The [worker client](../worker/docs.md) supplies the same map, snapshot and preview interfaces to local and remote UI.
- The host worker applies edits, validates placement and funds, and owns the save, clock and scenario progression. Guest previews also use the host's worker. Guest command feedback goes back to the requesting player.

### Core Implementation

- [connection.ts](connection.ts) gathers ICE candidates before encoding each SDP description. The offer and answer must share a ticket, protocol version and build identity. [room.ts](room.ts) owns the player slots and the signaling, synchronization and disconnect states.
- [commands.ts](commands.ts) checks the shape and limits of guest requests before the host forwards them to its worker. Track placement resolves piece IDs through the sparse catalog and accepts the declared drive-mode range. Circuit completion uses the same placement shape checks and caps the length of the requested route. The host worker plans previews and applies the ride-family and construction rules at commit. Scenery-brush preview and placement both validate the same bounded tile-list input and allow only brush-eligible scenery or grounds flower beds. Monotonic request IDs prevent duplicates within a connection. Edits and previews have separate per-player rate limits.
- [view.ts](view.ts) trims the worker's pooled buffers to live rows, samples guests and other moving layers, and includes the full guest count for the HUD, park statistics and [crowd ambience](../audio/docs.md). An initial baseline contains the render map and view. Later updates include changed snapshot fields and runs of changed map values.
- [frames.ts](frames.ts) compresses updates and splits them into frames of at most 16 KiB or the negotiated message limit, whichever is smaller. The host attempts a view update at most five times per second per peer and bounds the send queue and bulk payload rate. Each delta names the previous revision so a guest can request a new baseline if it misses an update.

- Peer views keep the train audio column aligned with the sampled vehicle rows and carry recent rider reactions and successful construction cues. Only the host hears purchase cues. Each browser uses its own camera and mixer for playback.
- Zoo actions also travel as ordinary commands. The host calls the [zoo validator](../sim/zoo/commands.ts) for the action payload and the worker reports the result through ordinary command feedback. The peer view sends every live animal row with its matching stable ID and detail row.
- Peers issue the same theme, path, terrain, and station commands as the host. Map deltas carry terrain appearance separately from the visible surface and carry sign text keyed to the current scenery rows.

### Things to Know

- Allow direct WebRTC routes between browsers. STUN helps browsers discover candidates, and the game provides no TURN relay for networks that require one.
- Temporary disconnects can recover over the same channel. After a terminal disconnect the guest requests a fresh invite and receives a new baseline from the host's current park.
- The multiplayer protocol is separate from the save format. The host's ordinary save operation includes accepted queued edits and leaves the simulation tick unchanged.
- The [Playwright smoke spec](../../smoke/multiplayer.spec.ts) uses separate browser contexts, exchanges real invite codes, verifies shared construction through the host's exported save, and checks rejoining.

- The decoder bounds the Hedge Maze footprint in a guest’s ride-creation request and forwards hedge edits to the worker, where closed-ride and interior-edge rules apply.

Created and maintained by Nori.
