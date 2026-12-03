# Noridoc: Audio

Path: @/src/audio

### Overview

- Synthesizes park ambience, weather, interface cues, animal calls, ride effects, a park theme, and per-ride music with the Web Audio API.
- Keeps browser audio playback on the main thread; snapshots carry simulation-generated construction cues.
- Reads sound volume, music volume, Music on, and mute from browser settings and creates no audio context until a user gesture.

### How it fits into the larger codebase

- The browser frame loop passes the latest snapshot, main camera, and viewport to the audio engine. Simulation proceeds independently of playback. [Bootstrap](../app/bootstrap/index.ts) · [AudioEngine](audio.ts)
- Successful map, ride, and track construction changes are copied into `Snapshot.audioEvents` by [worker/snapshot.ts](../worker/snapshot.ts), then consumed once by the audio engine.
- The Options window calls back into the main-thread settings owner, which persists sound volume, music volume, Music on, and mute with the existing player settings.

### Core Implementation

- `AudioEngine.unlock()` lazily creates and resumes one `AudioContext` in response to pointer or keyboard input. It renders the crowd bed and rain loops and the park theme loop, then starts them; ride music loops are rendered later, on first use. No game audio assets are used.
- [synth.ts](synth.ts) holds the pure, deterministic generators. The crowd murmur and rain are band-limited noise (murmur 180–1200 Hz with a slow swell, rain 1.5–6 kHz) made into seamless loops. Music is written as note events and rendered into one loop per style. Notes wrap past the loop end into its start, so every loop is a whole number of bars and repeats without a seam. Voices: reed, pad, lead (triangle), bass, pluck, kick, hat, bell (FM with an inharmonic 1.4 modulator ratio), steel (FM steel pan), snare (noise plus tone), tom (pitched drum with a falling pitch), square and pulse (PolyBLEP band-limited, 50% and 25% duty), calliope (organ pipe with vibrato) and drive (soft-clipped saw).
- `park` (C major, 100 BPM, eight bars), `organ` (fairground-style G major waltz, 120 BPM) and `upbeat` (E minor, 150 BPM) are written out in synth.ts. The twelve further ride styles live in [music/styles.ts](music/styles.ts); each loop is at most about 11.5 s:

  |  ID | Name             | Key         | Character                                                                |
  | --: | ---------------- | ----------- | ------------------------------------------------------------------------ |
  |   3 | Midway Waltz     | `waltz`     | F major calliope waltz, 3/4, 168 BPM                                     |
  |   4 | Lagoon Steel     | `steel`     | C major calypso, steel pans and hand percussion, 112 BPM                 |
  |   5 | Moonlit Manor    | `manor`     | A harmonic minor, organ chords, heartbeat drum and echoing bells, 84 BPM |
  |   6 | Starfield Drift  | `starfield` | Whole-tone augmented pads, drone and echoing bells, 64 BPM               |
  |   7 | Dusty Trail      | `trail`     | G major pentatonic gallop with harmonica lead, 132 BPM                   |
  |   8 | Lantern Garden   | `lantern`   | D major pentatonic plucks over a fifth drone with temple bells, 90 BPM   |
  |   9 | Canopy Drums     | `canopy`    | E minor pentatonic over layered toms and a marimba ostinato, 116 BPM     |
  |  10 | Neon Circuit     | `neon`      | A minor techno, four-on-the-floor, pulse arpeggio, 128 BPM               |
  |  11 | Gravel Rock      | `gravel`    | E mixolydian overdriven power fifths with a backbeat, 140 BPM            |
  |  12 | Castle Courtyard | `castle`    | D dorian jig in 6/8 over a drone                                         |
  |  13 | Sugar Rush       | `sugar`     | C major chiptune: square lead, pulse arpeggio, triangle bass, 150 BPM    |
  |  14 | Frost Chimes     | `frost`     | F lydian pads under bell arpeggios and a chime melody, 96 BPM            |

- Melodies of the twelve styles come from `phrase()` in [music/phrase.ts](music/phrase.ts): a seeded random walk along the style's scale (mostly steps, occasional leaps), each bar's first note on a chord tone, a repeated motif moved to follow the chords and a last note on the tonic. `pattern()` writes drum parts from step strings such as `X..x`. The seeds are fixed, so the same notes are rendered every time. [music/rng.ts](music/rng.ts) holds the shared xorshift generator and [music/types.ts](music/types.ts) the `Note`, `Voice` and `LoopSpec` types.
- `rideMusicStyle(category, selected)` picks a ride's loop. `selected` is the ride's `RideInfo.MusicStyle`, an ID from [ride-music.ts](../sim/rides/ride-music.ts). IDs 1 and above name a loop. Automatic (0) and unknown IDs use the category default: `gentle` and `transport` rides get the organ loop, everything else the upbeat loop. Changing a ride's style replaces its voice with a fade.
- Snapshot updates scale the crowd bed by the guest count, adjust rain ambience, consume purchase and construction cues, detect weather and station-phase changes, and start or stop panned music for active rides inside the camera viewport.
- Animal calls use a seeded blend of pitched harmonics and noise with tapered syllables. The engine caches synthesized buffers by species call voice, then plays them through the shared sound gain with stereo position and attenuation derived from the camera. [Synthesis](synth.ts) · [AudioEngine](audio.ts) · [Animal presentation](../sim/zoo/animal-presentation.ts)
- Actual vehicle drop and chain-lift segment events produce intensity-scaled screams and ride-specific clanks. Purchases are coalesced to one register event per simulation tick and rate-limited by the audio engine; recurring park income does not produce purchase sounds. Storm transitions can produce thunder.
- UI callbacks provide click, window open/close, and ticker chime cues. A ride voice is a looped buffer of its style; its stereo pan follows the ride's projected horizontal position and its gain falls with distance from the viewport centre. Only open rides inside the viewport get a voice, and a ride state or phase change into the Loading phase plays a bell.
- Shared gain nodes control sound and music levels. Turning Music off sets the music bus to zero, and no ride voices are created while the music level is zero. The park theme ducks while any ride voice is audible. Audio nodes for completed effects are disconnected. Ride voices fade out before they stop, so leaving view or disposing the engine does not click.
- `bench:audio` measures the main-thread snapshot update with a warmed synthetic park and reports p50/p95/p99; `--strict` enforces p99 below 0.5 ms.

### Things to Know

- Audio state lives in the browser, outside the save and simulation hash. Animal calls require audible sound settings and an awake animal whose projected position is inside the main viewport. Advancing snapshot ticks gate calls during play, and a cooldown on the audio clock limits playback at faster simulation speeds. [AudioEngine](audio.ts)
- Browser autoplay policy requires a pointer or keyboard gesture before playback can begin; snapshots received earlier do not start sounds retroactively. Clicks on interactive controls play the interface cue after requesting unlock. [Bootstrap](../app/bootstrap/index.ts)
- Each style is rendered once per audio context, the first time a visible open ride plays it, on the main thread: about 40–200 ms at 48 kHz per style. Rendering all fourteen ride styles at 16 kHz is part of [synth.test.ts](synth.test.ts).
- Music selection has no effect on guests or ratings yet ([gap audit](../../docs/mechanics/gap-audit.md) row 16).
- The benchmark measures JavaScript update and scheduling overhead with a recording context. Browser audio rendering and physical-device performance are outside that measurement.
- All audio is generated by OpenCoaster code. Do not add source-game recordings, samples, or copied audio assets.

Created and maintained by Nori.
