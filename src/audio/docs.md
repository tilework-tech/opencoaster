# Noridoc: Audio

Path: @/src/audio

### Overview

- Synthesizes park ambience, weather, warm tactile interface cues, animal calls, ride effects, a title/park theme, and per-ride music with the Web Audio API.
- Uses the main camera and worker snapshots to mix local sound without directing the simulation.
- Creates the audio context on a trusted user gesture and reads the mixer preferences from browser settings.

### How it fits into the larger codebase

- The browser frame loop passes the latest snapshot, main camera, viewport and pause state to the audio engine. In shared parks it also passes the full guest count alongside the sampled guest positions. [Bootstrap](../app/bootstrap/index.ts) · [AudioEngine](audio.ts) · [Multiplayer views](../multiplayer/docs.md)
- Session lifecycle transitions call `AudioEngine.setTitleScreen(false)` when entering a park and `setTitleScreen(true)` when returning to the title screen. [Save-load](../app/save-load/index.ts)
- The worker publishes construction, purchase and rider reaction cues. The client retains cues briefly across snapshots, and the engine consumes each event ID once. Paused edits can play as soon as their snapshots arrive. [Worker snapshots](../worker/docs.md)
- Options → Sound persists Master, Music, SFX and Ambience with separate **Ride music** (default on), **Park background music** (default off), and **Mute** controls. A saved Sound volume from older versions supplies the initial SFX and Ambience values. [Browser settings](../ui/settings.ts)

### Core Implementation

- `AudioEngine.unlock()` lazily creates and resumes one `AudioContext`. Once running, the engine starts the soundscape and plays the title theme while on the title screen. Entering a park fades the global park theme out by default (`parkMusicOn: false`) so gameplay highlights park ambience and diegetic positional ride music; enabling **Park background music** fades it back in and ducks it smoothly whenever ride music is audible. Music, SFX and Ambience route through separate gains to Master, and mute sets Master to zero while preserving all slider values. [AudioEngine](audio.ts)
- [synth.ts](synth.ts) generates audio buffers from fixed seeds and structured compositions using warm acoustic timbres (detuned pipe-organ choruses, soft brass/woodwind/marimba/celesta/pizzicato/strings envelopes, raised-cosine articulation), circular warm low-pass mastering (cutting harsh >4–5 kHz buzz), and a deterministic circular algorithmic room-reverb tail pre-warmed across the loop seam so every loop wraps cleanly without clicks or clipping.
- Every music loop is a structured 16–32 bar original composition with A/A'/B/A'' sections, breathing rests, counter-melodies, and harmonic turnarounds. Flagship themes live in [music/core-themes.ts](music/core-themes.ts) (`park`, `organ`, `upbeat`) and the twelve selectable ride styles live in [music/styles.ts](music/styles.ts), built with the phrasing helpers in [music/compose.ts](music/compose.ts):

  |  ID | Name             | Key         | Character                                                                         |
  | --: | ---------------- | ----------- | --------------------------------------------------------------------------------- |
  |   — | Title / Park     | `park`      | F major sunlit fairground overture (woodwind, brass, pizzicato, strings), 16 bars |
  |   1 | Carousel Organ   | `organ`     | G major + C major Trio 3/4 calliope waltz, 32 bars, 144 BPM                       |
  |   2 | Upbeat           | `upbeat`    | C major relaxed boardwalk groove (marimba, lead, pluck, brass), 16 bars, 114 BPM  |
  |   3 | Midway Waltz     | `waltz`     | F major pavilion waltz (strings, woodwind, calliope, celesta), 24 bars, 136 BPM   |
  |   4 | Lagoon Steel     | `steel`     | C major calypso (steel pan, marimba, hand percussion), 16 bars, 108 BPM           |
  |   5 | Moonlit Manor    | `manor`     | A harmonic minor 3/4 gothic music-box waltz (organ, celesta), 24 bars, 112 BPM    |
  |   6 | Starfield Drift  | `starfield` | D lydian cosmic pavilion (strings, celesta arpeggios, floating lead), 16 bars     |
  |   7 | Dusty Trail      | `trail`     | G major frontier rag-gallop (reed, banjo pluck, brass bridge), 16 bars, 120 BPM   |
  |   8 | Lantern Garden   | `lantern`   | D major pentatonic garden (koto pluck, bamboo woodwind, bells), 16 bars, 96 BPM   |
  |   9 | Canopy Drums     | `canopy`    | E dorian adventure groove (marimba, flute calls, tuned toms), 16 bars, 110 BPM    |
  |  10 | Neon Circuit     | `neon`      | A minor / C major warm melodic synthwave (pad, pulse, lead), 16 bars, 118 BPM     |
  |  11 | Gravel Rock      | `gravel`    | E mixolydian boardwalk cruiser (mellow drive guitar, organ), 16 bars, 124 BPM     |
  |  12 | Castle Courtyard | `castle`    | D dorian 6/8 renaissance faire jig (woodwind, reed, lute), 16 bars, 168 BPM       |
  |  13 | Sugar Rush       | `sugar`     | C major ragtime toybox (marimba, celesta, stride pizzicato), 16 bars, 118 BPM     |
  |  14 | Frost Chimes     | `frost`     | F lydian winter lullaby (celesta, bells, strings, woodwind), 16 bars, 96 BPM      |

- `rideMusicStyle(category, selected)` picks a ride's loop. `selected` is the ride's `RideInfo.MusicStyle`, an ID from [ride-music.ts](../sim/rides/ride-music.ts). IDs 1 and above name a loop. Automatic (0) and unknown IDs use the category default: `gentle` and `transport` rides get the organ loop, everything else the upbeat loop. Changing a ride's style replaces its voice with a smooth fade.
- Positional ride music caps simultaneous voices cleanly (`MAX_RIDE_MUSIC_VOICES = 2`, closest rides with small distance hysteresis and secondary voice attenuation) so nearby rides never clash into cacophony. Each ride voice uses a smooth raised-cosine distance falloff (`rideMusicGain`), stereo panning, and a per-voice low-pass filter (`rideMusicCutoff`) that warms distant rides smoothly.
- UI feedback cues (`click`, `open`, `close`, `news`, `register`, `bell`) are pre-rendered in [synth.ts](synth.ts) as warm tactile wooden/mechanical clicks and subtle celesta/brass chimes rather than raw sine oscillators.
- The [soundscape](park-soundscape.ts) mixes a quiet park-wide crowd bed with a louder layer scaled to an estimate of visible guests, rain/thunder, chain-lift clacking, high-speed track roar, and positioned screams/cheers.
- Animal call buffers are cached by species call voice and play through SFX with camera-derived panning and attenuation. Build, placement and demolition have distinct construction effects. Purchases are coalesced per simulation tick and rate-limited at playback. [Synthesis](synth.ts) · [AudioEngine](audio.ts) · [Animal presentation](../sim/zoo/animal-presentation.ts)
- `bench:audio` measures the main-thread snapshot update with a warmed synthetic park and reports p50/p95/p99; `--strict` enforces p99 below 0.5 ms.

### Things to Know

- Mixer settings and playback state belong to the browser. Snapshot audio data is transient, and audio consumes no simulation RNG draws. Animal calls require an awake animal inside the main viewport. Advancing simulation ticks gate their timing, and the audio clock enforces a cooldown at faster simulation speeds. [AudioEngine](audio.ts)
- Browser autoplay policy requires a trusted pointer or keyboard gesture. The engine can retry when a later gesture arrives, and it consumes snapshot cue IDs observed while audio is locked without playing them. [Bootstrap](../app/bootstrap/index.ts)
- Hiding the tab fades Master, and returning to the title fades park ambience, clears positional voices, and resumes the title theme when music is enabled. [AudioEngine](audio.ts)
- Each music style is rendered once per audio context at up to 24 kHz (well above the ~4–5 kHz warmth filter) on first use and cached for the session.
- All audio is 100% original procedural audio generated by OpenCoaster code. Do not add source-game recordings, samples, or copied audio assets.

Created and maintained by Nori.
