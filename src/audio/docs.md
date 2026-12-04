# Noridoc: Audio

Path: @/src/audio

### Overview

- Synthesizes park ambience, weather, interface cues, animal calls, ride effects, a park theme, and per-ride music with the Web Audio API.
- Uses the main camera and worker snapshots to mix local sound without directing the simulation.
- Creates the audio context on a trusted user gesture and reads the mixer preferences from browser settings.

### How it fits into the larger codebase

- The browser frame loop passes the latest snapshot, main camera, viewport and pause state to the audio engine. In shared parks it also passes the full guest count alongside the sampled guest positions. [Bootstrap](../app/bootstrap/index.ts) · [AudioEngine](audio.ts) · [Multiplayer views](../multiplayer/docs.md)
- The worker publishes construction, purchase and rider reaction cues. The client retains cues briefly across snapshots, and the engine consumes each event ID once. Paused edits can play as soon as their snapshots arrive. [Worker snapshots](../worker/docs.md)
- Options → Sound persists Master, Music, SFX and Ambience with the separate Music on and mute controls. A saved Sound volume from older versions supplies the initial SFX and Ambience values. [Browser settings](../ui/settings.ts)

### Core Implementation

- `AudioEngine.unlock()` lazily creates and resumes one `AudioContext`. Once it is running, the engine starts the soundscape and park theme. Music, SFX and Ambience route through separate gains to Master. Music on gates the Music bus, and mute sets Master to zero while preserving all slider values. [AudioEngine](audio.ts)
- [synth.ts](synth.ts) generates audio buffers from fixed seeds and note events. It blends voice-band noise with syllabic swells for the crowd and mixes short droplets into the rain loop. The same synthesis module renders metallic chain strikes, rolling track noise, distant thunder, rider voices and construction effects. Music notes wrap across loop boundaries so the track can keep playing without a seam.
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
- The [soundscape](park-soundscape.ts) mixes a quiet park-wide crowd bed with a louder layer scaled to an estimate of visible guests. It bounds the number of projected guest rows and smooths the gain as the camera or crowd moves. Rain grows stronger during storms, and thunder recurs at irregular intervals on the audio clock while storm weather lasts.
- The soundscape uses signed coaster speeds from the snapshot to drive panned chain-lift clacking and high-speed track roar. It picks the loudest eligible train for each loop and fades motion sounds when paused. Occupied trains emit positioned screams on steep drops and cheers on inversions. Viewport proximity and an audio-clock cooldown limit rider cues.
- Animal call buffers are cached by species call voice and play through SFX with camera-derived panning and attenuation. Build, placement and demolition have distinct construction effects. Purchases are coalesced per simulation tick and rate-limited at playback. [Synthesis](synth.ts) · [AudioEngine](audio.ts) · [Animal presentation](../sim/zoo/animal-presentation.ts)
- UI callbacks provide click, window open/close, and ticker chime cues. A ride voice is a looped buffer of its style; its stereo pan follows the ride's projected horizontal position and its gain falls with distance from the viewport centre. Only open rides inside the viewport get a voice, and a ride state or phase change into the Loading phase plays a bell.
- The park theme ducks while a ride music voice is playing. Ride music fades as it leaves the viewport, and completed one-shot effect nodes disconnect from the mixer.
- `bench:audio` measures the main-thread snapshot update with a warmed synthetic park and reports p50/p95/p99; `--strict` enforces p99 below 0.5 ms.

### Things to Know

- Mixer settings and playback state belong to the browser. Snapshot audio data is transient, and audio consumes no simulation RNG draws. Animal calls require an awake animal inside the main viewport. Advancing simulation ticks gate their timing, and the audio clock enforces a cooldown at faster simulation speeds. [AudioEngine](audio.ts)
- Browser autoplay policy requires a trusted pointer or keyboard gesture. The engine can retry when a later gesture arrives, and it consumes snapshot cue IDs observed while audio is locked without playing them. [Bootstrap](../app/bootstrap/index.ts)
- Hiding the tab fades Master, and returning to the title fades the park ambience and clears positional voices. The park theme can still play on the title screen. [AudioEngine](audio.ts)
- Each style is rendered once per audio context, the first time a visible open ride plays it, on the main thread: about 40–200 ms at 48 kHz per style. Rendering all fourteen ride styles at 16 kHz is part of [synth.test.ts](synth.test.ts).
- Music selection has no effect on guests or ratings yet ([gap audit](../../docs/mechanics/gap-audit.md) row 16).
- The benchmark measures JavaScript update and scheduling overhead with a recording context. Browser audio rendering and physical-device performance are outside that measurement.
- All audio is generated by OpenCoaster code. Do not add source-game recordings, samples, or copied audio assets.

Created and maintained by Nori.
