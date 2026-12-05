# Noridoc: Multiplayer

Path: @/src/multiplayer

### Overview

- Shares one running park between a host and up to three joined players. Each guest has an ordered WebRTC DataChannel to the host.
- Connects automatically with short 6-character room codes (e.g. `XK7P2M`) and 1-click `?join=CODE` links, while retaining a collapsed manual/offline SDP handshake for restricted networks.
- Streams moving entity updates at 15–20 Hz driven directly by Web Worker snapshots (preventing background-tab 1 Hz timer throttling) and interpolates entities at 60 FPS on guests via a zero-allocation `SnapshotInterpolator`.

### How it fits into the larger codebase

```text
Guest tools ── commands and previews ──▶ Host room ──▶ Host simulation worker
Guest UI    ◀── 15-20 Hz view updates ──────────────── Host SimClient.onSnapshot
                (60 FPS SnapshotInterpolator in SimClient.advanceRemote)
```

- [Bootstrap](../app/bootstrap/docs.md) connects the room to the multiplayer dialog, handles `?join=CODE` auto-join on startup, keeps hosted parks unpaused when the host switches browser tabs, and advances `SimClient.advanceRemote(now)` each animation frame.
- The host worker applies edits, validates placement and funds, and owns the save, clock and scenario progression. Guest previews also use the host's worker. Guest command feedback goes back to the requesting player.

### Core Implementation

- [signaling.ts](signaling.ts) generates unambiguous 6-character room codes (excluding `0/O/1/I/L`), builds and parses `?join=` links, and composes a pluggable multi-transport signaling bus: same-origin `BroadcastChannel` for instant local-tab pairing plus redundant public MQTT-over-WSS relays (or a dedicated server via `VITE_SIGNALING_URL`). Envelopes carry protocol/build metadata, short 30 s TTLs, and message IDs for cross-relay deduplication. Up to three guests join the same room code without separate per-player invites.
- [connection.ts](connection.ts) gathers ICE candidates for SDP offers and answers and encodes/decodes manual base64 fallback codes with protocol, build, and ticket checks.
- [room.ts](room.ts) owns player slots, signaling handshake orchestration, live RTT ping telemetry, and worker-driven synchronization. Host updates fire immediately from `SimClient.onSnapshot` at `BASE_VIEW_MS = 55` ms (~18 Hz) with immediate DataChannel draining and adaptive backpressure step-down (`MAX_VIEW_MS = 250` ms) when `bufferedAmount` rises. When a guest command mutates park state, the host bypasses the periodic view timer for an immediate map-delta flush (while still respecting backpressure and `SEND_QUEUE`) and attaches `ackedRequestId` to the `ViewUpdate` once the post-command worker snapshot is published.
- [optimistic.ts](optimistic.ts) implements instant 0 ms guest-side optimistic construction projection on top of `Replica`'s untouched authoritative host baseline for paths, queues, path additions, scenery, trees, walls, zoo barriers, terrain sculpting, water, track pieces, and flat rides/stalls. Entries reconcile atomically when the host's `ViewUpdate` carries a matching `ackedRequestId`, and roll back immediately on host refusal, rejection, or timeout. Local build SFX plays immediately on guest click while `SimClient` suppresses the duplicate host audio echo.
- [interpolator.ts](interpolator.ts) implements a zero-allocation `SnapshotInterpolator` hooked into `SimClient` in remote mode. On each received update it pre-resolves stable ID matches (`guestIds`, `staffIds`, `animalIds`, `(rideId, ordinal)` car rows, and `RideInfo.Id`) with teleport snap guards; on each `requestAnimationFrame` it updates positions, wrapped car headings, `tick`, `RideInfo.PhaseProgress`, and `RideInfo.TowerCabinLevel` in place with zero heap allocations. `applyOverlay` patches optimistic construction layers onto the current frame without disturbing moving-entity interpolation timing.
- [commands.ts](commands.ts) validates and rate-limits guest commands and previews before forwarding to the host worker.
- [view.ts](view.ts) trims pooled worker buffers to live rows, uses zero-allocation `SnapshotLayer` comparisons in `diffView`, and sends incremental snapshot and map deltas.
- [frames.ts](frames.ts) gzip-compresses updates and fragments them into frames up to 16 KiB or the negotiated DataChannel limit.

### Things to Know

- Allow direct WebRTC routes between browsers. STUN helps browsers discover candidates, and the game provides no TURN relay for networks that require one.
- Manual copy/paste Offer/Answer codes remain available under the collapsed **Manual / offline handshake** section in the Multiplayer modal for air-gapped or WSS-blocked networks.
- Temporary disconnects can recover over the same channel. After a terminal disconnect the guest can re-enter the room code or request a fresh invite.
- [smoke/multiplayer-room-code.spec.ts](../../smoke/multiplayer-room-code.spec.ts) verifies cross-context `?join=CODE` auto-join over live WSS relays, same-browser `BroadcastChannel` multi-guest join, shared construction, and backgrounded-host sync cadence; [smoke/multiplayer.spec.ts](../../smoke/multiplayer.spec.ts) preserves four-player manual handshake and save-export coverage.

Created and maintained by Nori.
