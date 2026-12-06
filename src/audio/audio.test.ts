import { describe, expect, it } from 'vitest';
import {
  AudioEngine,
  crowdLevel,
  MAX_RIDE_MUSIC_VOICES,
  rideMusicCutoff,
  rideMusicGain,
  soundLevels,
} from './audio';
import { DEFAULT_SETTINGS } from '../ui/settings';
import { createSnapshot, RideInfo, RIDE_INFO_STRIDE } from '../worker/snapshot';
import { RideType } from '../sim/rides/ride-types';
import { WeatherKind } from '../sim/weather/weather';
import { kmhToSpeedQ8 } from '../sim/vehicles/speed-units';
import { renderMusicLoop } from './synth';

class RecordingParam {
  value = 0;
  setValueAtTime(value: number): void {
    this.value = value;
  }
  setTargetAtTime(value: number): void {
    this.value = value;
  }
  exponentialRampToValueAtTime(value: number): void {
    this.value = value;
  }
}

class RecordingNode {
  static stopped = 0;
  static sources: RecordingNode[] = [];
  static filters: RecordingNode[] = [];
  static oscillators = 0;
  gain = new RecordingParam();
  pan = new RecordingParam();
  frequency = new RecordingParam();
  Q = new RecordingParam();
  type = 'sine';
  loop = false;
  buffer: unknown;
  output: RecordingNode | undefined;
  isGain = false;
  isDestination = false;
  isStopped = false;
  onended: (() => void) | null = null;
  connect(output: RecordingNode): void {
    this.output = output;
  }
  get outputGain(): number {
    return (
      (this.isGain ? this.gain.value : 1) * (this.output?.outputGain ?? Number(this.isDestination))
    );
  }
  disconnect(): void {}
  start(): void {
    RecordingContext.started++;
  }
  stop(): void {
    this.isStopped = true;
    RecordingNode.stopped++;
  }
}

class RecordingContext {
  static started = 0;
  currentTime = 0;
  sampleRate = 16;
  state = 'suspended';
  destination = Object.assign(new RecordingNode(), {
    isDestination: true,
  }) as unknown as AudioDestinationNode;
  createGain(): GainNode {
    const node = new RecordingNode();
    node.isGain = true;
    node.gain.value = 1;
    return node as unknown as GainNode;
  }
  createBiquadFilter(): BiquadFilterNode {
    const node = new RecordingNode();
    node.type = 'lowpass';
    RecordingNode.filters.push(node);
    return node as unknown as BiquadFilterNode;
  }
  createStereoPanner(): StereoPannerNode {
    return new RecordingNode() as unknown as StereoPannerNode;
  }
  createOscillator(): OscillatorNode {
    RecordingNode.oscillators++;
    return new RecordingNode() as unknown as OscillatorNode;
  }
  createBuffer(_channels: number, length: number): AudioBuffer {
    const data = new Float32Array(length);
    return { getChannelData: () => data } as unknown as AudioBuffer;
  }
  createBufferSource(): AudioBufferSourceNode {
    const source = new RecordingNode();
    RecordingNode.sources.push(source);
    return source as unknown as AudioBufferSourceNode;
  }
  async resume(): Promise<void> {
    await Promise.resolve();
    this.state = 'running';
  }
  async close(): Promise<void> {
    this.state = 'closed';
  }
}

describe('audio level controls', () => {
  it('scales park ambience with the number of guests in the snapshot', () => {
    expect(crowdLevel(0)).toBe(0);
    expect(crowdLevel(80)).toBeGreaterThan(crowdLevel(8));
    expect(crowdLevel(10_000)).toBeLessThanOrEqual(1);
  });

  it('attenuates positional ride music and warms its low-pass cutoff toward the edge of the view', () => {
    expect(rideMusicGain(0.1)).toBe(1);
    expect(rideMusicGain(0.5)).toBeGreaterThan(rideMusicGain(1));
    expect(rideMusicGain(1)).toBeGreaterThan(0);
    expect(rideMusicGain(1.5)).toBe(0);

    expect(rideMusicCutoff(0.1)).toBeGreaterThan(rideMusicCutoff(0.6));
    expect(rideMusicCutoff(0.6)).toBeGreaterThan(rideMusicCutoff(1.1));
    expect(rideMusicCutoff(1.1)).toBeGreaterThanOrEqual(1400);
  });

  it('applies mute without changing the saved source levels', () => {
    const levels = { ...DEFAULT_SETTINGS, sfxVolume: 0.5, musicVolume: 0.8, ambienceVolume: 0.3 };
    expect(soundLevels({ ...levels, muted: true })).toMatchObject({ master: 0 });
    expect(soundLevels({ ...levels, masterVolume: 0.6 })).toEqual({
      master: 0.6,
      sfx: 0.5,
      music: 0.8,
      ambience: 0.3,
    });
  });

  it('silences music alone when both Ride music and Park background music are off', () => {
    expect(
      soundLevels({ ...DEFAULT_SETTINGS, sfxVolume: 0.5, musicOn: false, parkMusicOn: false }),
    ).toMatchObject({
      sfx: 0.5,
      music: 0,
    });
    expect(
      soundLevels({ ...DEFAULT_SETTINGS, sfxVolume: 0.5, musicOn: false, parkMusicOn: true }),
    ).toMatchObject({
      sfx: 0.5,
      music: DEFAULT_SETTINGS.musicVolume,
    });
  });

  it('plays the title theme on the title screen and fades it off by default in park gameplay', async () => {
    RecordingNode.sources = [];
    const context = new RecordingContext();
    const engine = new AudioEngine(DEFAULT_SETTINGS, () => context as unknown as AudioContext);
    await engine.unlock();

    const parkLoop = renderMusicLoop('park', 16);
    const parkThemeSource = () =>
      RecordingNode.sources.find(
        (s) =>
          s.loop &&
          (s.buffer as AudioBuffer | undefined)?.getChannelData(0).length === parkLoop.length,
      );

    // Title screen plays the main theme by default.
    expect(parkThemeSource()).toBeDefined();
    expect(parkThemeSource()!.outputGain).toBeGreaterThan(0);

    // Entering the park fades global park background music off when parkMusicOn is false (default).
    engine.setTitleScreen(false);
    expect(parkThemeSource()!.outputGain).toBe(0);

    // Updating gameplay snapshots keeps global park music silent by default.
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(parkThemeSource()!.outputGain).toBe(0);

    // Returning to the title screen brings the title theme back.
    engine.reset();
    engine.setTitleScreen(true);
    expect(parkThemeSource()!.outputGain).toBeGreaterThan(0);
    engine.dispose();
  });

  it('plays optional in-park background music when enabled and ducks it near a ride', async () => {
    RecordingNode.sources = [];
    const context = new RecordingContext();
    const engine = new AudioEngine(
      { ...DEFAULT_SETTINGS, parkMusicOn: false },
      () => context as unknown as AudioContext,
    );
    engine.setTitleScreen(false);
    await engine.unlock();

    const parkLoop = renderMusicLoop('park', 16);
    const findParkTheme = () =>
      RecordingNode.sources.find(
        (s) =>
          s.loop &&
          (s.buffer as AudioBuffer | undefined)?.getChannelData(0).length === parkLoop.length,
      );

    // Not even started during gameplay while parkMusicOn is false.
    expect(findParkTheme()).toBeUndefined();

    // Toggling Park background music on starts it during gameplay.
    engine.setSettings({ ...DEFAULT_SETTINGS, parkMusicOn: true });
    const parkTheme = findParkTheme();
    expect(parkTheme).toBeDefined();
    const soloGain = parkTheme!.outputGain;
    expect(soloGain).toBeGreaterThan(0);

    // Panning near an open ride ducks the park theme cleanly.
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, rides: 1 });
    snapshot.rides.count = 1;
    snapshot.rideInfo[RideInfo.Id] = 7;
    snapshot.rideInfo[RideInfo.State] = 1;
    snapshot.rideInfo[RideInfo.RideX] = 4;
    snapshot.rideInfo[RideInfo.RideY] = 4;
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(parkTheme!.outputGain).toBeGreaterThan(0);
    expect(parkTheme!.outputGain).toBeLessThan(soloGain);

    // Toggling Park background music off fades it back to silence.
    engine.setSettings({ ...DEFAULT_SETTINGS, parkMusicOn: false });
    expect(parkTheme!.outputGain).toBe(0);
    engine.dispose();
  });

  it('keeps ride music silent while Ride music is switched off', async () => {
    RecordingContext.started = 0;
    const engine = new AudioEngine(
      { ...DEFAULT_SETTINGS, musicOn: false },
      () => new RecordingContext() as unknown as AudioContext,
    );
    await engine.unlock();
    const started = RecordingContext.started;
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, rides: 1 });
    snapshot.rides.count = 1;
    snapshot.rideInfo[RideInfo.Id] = 4;
    snapshot.rideInfo[RideInfo.State] = 1;
    snapshot.rideInfo[RideInfo.RideX] = 4;
    snapshot.rideInfo[RideInfo.RideY] = 4;
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(RecordingContext.started).toBe(started);
    engine.dispose();
  });

  it('caps simultaneous positional ride music to the closest rides and applies distance low-pass warmth', async () => {
    RecordingNode.sources = [];
    RecordingNode.filters = [];
    const context = new RecordingContext();
    const engine = new AudioEngine(DEFAULT_SETTINGS, () => context as unknown as AudioContext);
    engine.setTitleScreen(false);
    await engine.unlock();
    const baselineSources = RecordingNode.sources.length;

    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, rides: 4 });
    snapshot.rides.count = 4;
    const placements = [
      { id: 1, x: 4, y: 4, style: 1 }, // center (closest)
      { id: 2, x: 5, y: 4, style: 3 }, // near (2nd closest)
      { id: 3, x: 6, y: 5, style: 4 }, // farther
      { id: 4, x: 7, y: 6, style: 5 }, // farthest
    ];
    placements.forEach((ride, i) => {
      const o = i * RIDE_INFO_STRIDE;
      snapshot.rideInfo[o + RideInfo.Id] = ride.id;
      snapshot.rideInfo[o + RideInfo.Type] = RideType.MerryGoRound;
      snapshot.rideInfo[o + RideInfo.State] = 1;
      snapshot.rideInfo[o + RideInfo.RideX] = ride.x;
      snapshot.rideInfo[o + RideInfo.RideY] = ride.y;
      snapshot.rideInfo[o + RideInfo.MusicStyle] = ride.style;
    });

    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 128, zoom: 1, rotation: 0 },
    );

    const activeRideSources = RecordingNode.sources
      .slice(baselineSources)
      .filter((s) => s.loop && !s.isStopped);
    expect(activeRideSources).toHaveLength(MAX_RIDE_MUSIC_VOICES);

    // Closest ride plays louder and brighter than the 2nd ride.
    const [nearest, second] = activeRideSources;
    expect(nearest!.outputGain).toBeGreaterThan(second!.outputGain);
    expect(RecordingNode.filters).toHaveLength(MAX_RIDE_MUSIC_VOICES);
    expect(RecordingNode.filters[0]!.frequency.value).toBeGreaterThanOrEqual(
      RecordingNode.filters[1]!.frequency.value,
    );
    engine.dispose();
  });

  it('starts no audio before a gesture and consumes snapshot cues after unlock', async () => {
    RecordingContext.started = 0;
    const engine = new AudioEngine(
      DEFAULT_SETTINGS,
      () => new RecordingContext() as unknown as AudioContext,
    );
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(RecordingContext.started).toBe(0);
    await engine.unlock();
    const ambienceSources = RecordingContext.started;
    snapshot.tick = 1;
    snapshot.audioEvents = [{ id: 1, type: 'build' }];
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(RecordingContext.started).toBe(ambienceSources + 1);
    snapshot.tick = 2;
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(RecordingContext.started).toBe(ambienceSources + 1);
    engine.dispose();
  });

  it('plays tactile buffered UI cues without raw sine oscillators', async () => {
    RecordingContext.started = 0;
    RecordingNode.sources = [];
    RecordingNode.oscillators = 0;
    const engine = new AudioEngine(
      DEFAULT_SETTINGS,
      () => new RecordingContext() as unknown as AudioContext,
    );
    const unlocking = engine.unlock();
    engine.playUi('open');
    await unlocking;
    expect(RecordingContext.started).toBe(
      RecordingNode.sources.filter(({ loop }) => loop).length + 1,
    );
    engine.playUi('click');
    engine.playUi('close');
    engine.playUi('news');
    expect(RecordingNode.oscillators).toBe(0);
    engine.dispose();
  });

  it('stops positional ride music when the camera moves while the simulation is paused', async () => {
    RecordingNode.stopped = 0;
    const engine = new AudioEngine(
      DEFAULT_SETTINGS,
      () => new RecordingContext() as unknown as AudioContext,
    );
    await engine.unlock();
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, rides: 1 });
    snapshot.rides.count = 1;
    snapshot.rideInfo[RideInfo.Id] = 4;
    snapshot.rideInfo[RideInfo.State] = 1;
    snapshot.rideInfo[RideInfo.RideX] = 4;
    snapshot.rideInfo[RideInfo.RideY] = 4;
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(RecordingNode.stopped).toBe(0);
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 1000, y: 1000, zoom: 1, rotation: 0 },
    );
    expect(RecordingNode.stopped).toBe(1);
    engine.dispose();
  });

  it('resets event IDs and ride state when a different game starts', async () => {
    RecordingContext.started = 0;
    const engine = new AudioEngine(
      DEFAULT_SETTINGS,
      () => new RecordingContext() as unknown as AudioContext,
    );
    await engine.unlock();
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
    snapshot.tick = 80;
    snapshot.audioEvents = [{ id: 5, type: 'build' }];
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    const startedBeforeReset = RecordingContext.started;
    engine.reset();
    snapshot.tick = 90;
    snapshot.audioEvents = [{ id: 1, type: 'build' }];
    engine.update(
      snapshot,
      { width: 800, height: 600, mapWidth: 8, mapHeight: 8 },
      { x: 0, y: 0, zoom: 1, rotation: 0 },
    );
    expect(RecordingContext.started).toBe(startedBeforeReset + 1);
    engine.dispose();
  });

  it('plays the music style chosen for a ride instead of its automatic style', async () => {
    const engine = new AudioEngine(
      DEFAULT_SETTINGS,
      () => new RecordingContext() as unknown as AudioContext,
    );
    await engine.unlock();
    const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, rides: 1 });
    snapshot.rides.count = 1;
    snapshot.rideInfo[RideInfo.Id] = 4;
    snapshot.rideInfo[RideInfo.Type] = RideType.MerryGoRound;
    snapshot.rideInfo[RideInfo.State] = 1;
    snapshot.rideInfo[RideInfo.RideX] = 4;
    snapshot.rideInfo[RideInfo.RideY] = 4;
    const viewport = { width: 800, height: 600, mapWidth: 8, mapHeight: 8 };
    const camera = { x: 0, y: 0, zoom: 1, rotation: 0 as const };
    const playing = () => {
      const buffer = RecordingNode.sources.at(-1)!.buffer as AudioBuffer;
      return buffer.getChannelData(0);
    };

    RecordingNode.sources = [];
    engine.update(snapshot, viewport, camera);
    expect(playing()).toEqual(renderMusicLoop('organ', 16));

    RecordingNode.sources = [];
    snapshot.rideInfo[RideInfo.MusicStyle] = 10;
    engine.update(snapshot, viewport, camera);
    expect(playing()).toEqual(renderMusicLoop('neon', 16));
    expect(playing()).not.toEqual(renderMusicLoop('organ', 16));
    engine.dispose();
  });
});

it('calls from visible animals on the effects bus and stays quiet offscreen, paused or muted', async () => {
  const context = new RecordingContext();
  const settings = { ...DEFAULT_SETTINGS, musicOn: false };
  const engine = new AudioEngine(settings, () => context as unknown as AudioContext);
  await engine.unlock();
  const ambienceSources = RecordingContext.started;
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0, animals: 1 });
  snapshot.animals.count = 1;
  snapshot.animalIds[0] = 42;
  snapshot.animals.data.set([128, 128, 0, 1 << 8]);
  const viewport = { width: 160, height: 120, mapWidth: 8, mapHeight: 8 };
  const visible = { x: 0, y: 0, zoom: 1, rotation: 0 as const };

  engine.update(snapshot, viewport, visible);
  snapshot.tick = 600;
  engine.update(snapshot, viewport, { ...visible, x: 1000 });
  expect(RecordingContext.started).toBe(ambienceSources);
  engine.update(snapshot, viewport, visible);
  expect(RecordingContext.started).toBe(ambienceSources);

  context.currentTime = 15;
  snapshot.tick = 1200;
  engine.update(snapshot, viewport, visible);
  engine.update(snapshot, viewport, visible);
  expect(RecordingContext.started).toBe(ambienceSources + 1);
  expect(RecordingNode.sources.at(-1)?.loop).toBe(false);

  context.currentTime = 16;
  snapshot.tick = 1800;
  engine.update(snapshot, viewport, visible);
  expect(RecordingContext.started).toBe(ambienceSources + 1);

  engine.setSettings({ ...settings, muted: true });
  context.currentTime = 30;
  snapshot.tick = 2400;
  engine.update(snapshot, viewport, visible);
  expect(RecordingContext.started).toBe(ambienceSources + 1);
  engine.dispose();
});

const viewport = { width: 160, height: 120, mapWidth: 8, mapHeight: 8 };
const camera = { x: 0, y: 16, zoom: 1, rotation: 0 as const };
const distant = { ...camera, x: 1000 };

it('mixes the visible crowd over a quieter park-wide bed', async () => {
  RecordingNode.sources = [];
  const context = new RecordingContext();
  const settings = { ...DEFAULT_SETTINGS, musicOn: false };
  const engine = new AudioEngine(settings, () => context as unknown as AudioContext);
  await engine.unlock();
  const snapshot = createSnapshot({ guests: 2, staff: 0, vehicles: 0, litter: 0, rides: 0 });
  snapshot.guests.count = 2;
  snapshot.guests.data.set([128, 128, 0, 0, 160, 128, 0, 0]);
  const audibleGain = () => Math.max(...RecordingNode.sources.map((source) => source.outputGain));
  engine.update(snapshot, viewport, camera);
  const nearby = audibleGain();
  context.currentTime = 1;
  engine.update(snapshot, viewport, distant);
  expect(audibleGain()).toBeGreaterThan(0);
  expect(audibleGain()).toBeLessThan(nearby);
  engine.setSettings({ ...settings, ambienceVolume: 0 });
  expect(audibleGain()).toBe(0);
  engine.dispose();
});

it('allows thunder throughout a storm and cancels it when the weather clears', async () => {
  RecordingNode.sources = [];
  const context = new RecordingContext();
  const engine = new AudioEngine(
    { ...DEFAULT_SETTINGS, musicOn: false },
    () => context as unknown as AudioContext,
  );
  await engine.unlock();
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 0, litter: 0 });
  const strikes = () => RecordingNode.sources.filter(({ loop }) => !loop);
  const rain = () =>
    Math.max(
      ...RecordingNode.sources.filter(({ loop }) => loop).map((source) => source.outputGain),
    );
  snapshot.weather.kind = WeatherKind.Storm;
  engine.update(snapshot, viewport, camera);
  const stormRain = rain();
  expect(stormRain).toBeGreaterThan(0);
  context.currentTime = 30;
  engine.update(snapshot, viewport, camera);
  expect(strikes()).toHaveLength(1);
  context.currentTime = 60;
  engine.update(snapshot, viewport, camera);
  expect(strikes()).toHaveLength(2);
  snapshot.weather.kind = WeatherKind.Rain;
  context.currentTime = 90;
  engine.update(snapshot, viewport, camera);
  expect(strikes()).toHaveLength(2);
  expect(rain()).toBeGreaterThan(0);
  expect(rain()).toBeLessThan(stormRain);
  snapshot.weather.kind = WeatherKind.Sunny;
  context.currentTime = 91;
  engine.update(snapshot, viewport, camera);
  expect(rain()).toBe(0);
  engine.dispose();
});

it('limits train motion and rider reactions to the vicinity and plays paused edits once', async () => {
  RecordingNode.sources = [];
  const context = new RecordingContext();
  const engine = new AudioEngine(
    { ...DEFAULT_SETTINGS, musicOn: false },
    () => context as unknown as AudioContext,
  );
  await engine.unlock();
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 1, litter: 0 });
  snapshot.vehicles.count = 1;
  snapshot.vehicles.data.set([128, 128, 0, 1]);
  snapshot.vehicleAudio[0] = -kmhToSpeedQ8(10);
  engine.update(snapshot, viewport, camera);
  const audibleLoops = () =>
    RecordingNode.sources.filter((source) => source.loop && source.outputGain > 0);
  expect(audibleLoops()).toHaveLength(1);
  const chain = audibleLoops()[0];

  snapshot.vehicleAudio[0] = kmhToSpeedQ8(75);
  context.currentTime = 1;
  engine.update(snapshot, viewport, camera);
  expect(audibleLoops()).toHaveLength(1);
  expect(audibleLoops()[0]).not.toBe(chain);

  const shots = () => RecordingNode.sources.filter(({ loop }) => !loop);
  snapshot.audioEvents = [{ type: 'scream', id: 1, x: 128, y: 128, z: 0 }];
  context.currentTime = 2;
  engine.update(snapshot, viewport, distant);
  expect(audibleLoops()).toHaveLength(0);
  expect(shots()).toHaveLength(0);

  snapshot.audioEvents = [{ type: 'cheer', id: 2, x: 128, y: 128, z: 0 }];
  context.currentTime = 3;
  engine.update(snapshot, viewport, camera);
  expect(shots()).toHaveLength(1);

  snapshot.audioEvents = [{ type: 'place', id: 3 }];
  engine.update(snapshot, viewport, camera, { paused: true });
  engine.update(snapshot, viewport, camera, { paused: true });
  expect(audibleLoops()).toHaveLength(0);
  expect(shots()).toHaveLength(2);
  engine.dispose();
});

it('plays wooden vs steel track roar, cycles scream variations, and plays balloon pop and mechanical SFX', async () => {
  RecordingNode.sources = [];
  const context = new RecordingContext();
  const engine = new AudioEngine(
    { ...DEFAULT_SETTINGS, musicOn: false },
    () => context as unknown as AudioContext,
  );
  await engine.unlock();
  const snapshot = createSnapshot({ guests: 0, staff: 0, vehicles: 1, litter: 0 });
  snapshot.vehicles.count = 1;
  snapshot.vehicles.data.set([128, 128, 0, 1]);
  const audibleLoops = () =>
    RecordingNode.sources.filter((source) => source.loop && source.outputGain > 0);

  // Steel coaster activates steel roar only
  snapshot.vehicleAudio[0] = kmhToSpeedQ8(75);
  snapshot.vehicleAudioStyle![0] = 0;
  engine.update(snapshot, viewport, camera);
  expect(audibleLoops()).toHaveLength(1);
  const steelLoop = audibleLoops()[0];

  // Wood coaster activates wood roar only (distinct voice from steel)
  snapshot.vehicleAudioStyle![0] = 1;
  context.currentTime = 1;
  engine.update(snapshot, viewport, camera);
  expect(audibleLoops()).toHaveLength(1);
  expect(audibleLoops()[0]).not.toBe(steelLoop);

  // Positional brake, launch, splash, and cycling screams all play cleanly
  const shots = () => RecordingNode.sources.filter(({ loop }) => !loop);
  snapshot.audioEvents = [
    { type: 'launch', id: 1, x: 128, y: 128, z: 0, intensity: 95 },
    { type: 'brake', id: 2, x: 128, y: 128, z: 0, intensity: 85 },
    { type: 'splash', id: 3, x: 128, y: 128, z: 0, intensity: 90 },
    { type: 'scream', id: 4, x: 128, y: 128, z: 0, intensity: 80 },
  ];
  context.currentTime = 2;
  engine.update(snapshot, viewport, camera);
  expect(shots()).toHaveLength(4);
  const firstScreamBuffer = shots()[3]!.buffer;

  // Next scream uses a different variation buffer
  snapshot.audioEvents = [{ type: 'scream', id: 5, x: 128, y: 128, z: 0, intensity: 80 }];
  context.currentTime = 3;
  engine.update(snapshot, viewport, camera);
  expect(shots()).toHaveLength(5);
  expect(shots()[4]!.buffer).not.toBe(firstScreamBuffer);

  // Instant balloon pop respects cooldown and mute
  context.currentTime = 4;
  expect(engine.playBalloonPop(0.35)).toBe(true);
  expect(shots()).toHaveLength(6);
  // Cooldown prevents immediate double-fire within 30ms
  context.currentTime = 4.01;
  expect(engine.playBalloonPop(0.35)).toBe(false);
  expect(shots()).toHaveLength(6);
  // Fires again after cooldown
  context.currentTime = 4.05;
  expect(engine.playBalloonPop(-0.5)).toBe(true);
  expect(shots()).toHaveLength(7);
  // Positional predation roar + scream plays and respects mute
  snapshot.audioEvents = [{ type: 'predation', id: 6, x: 128, y: 128, z: 0, intensity: 100 }];
  context.currentTime = 4.5;
  engine.update(snapshot, viewport, camera);
  expect(shots()).toHaveLength(8);
  // Respects mute
  engine.setSettings({ ...DEFAULT_SETTINGS, muted: true });
  context.currentTime = 5;
  expect(engine.playBalloonPop(0)).toBe(false);
  snapshot.audioEvents = [{ type: 'predation', id: 7, x: 128, y: 128, z: 0, intensity: 100 }];
  context.currentTime = 5.5;
  engine.update(snapshot, viewport, camera);
  expect(shots()).toHaveLength(8);
  engine.dispose();
});
