import { describe, expect, it } from 'vitest';
import { AudioEngine, crowdLevel, rideMusicGain, soundLevels } from './audio';
import { DEFAULT_SETTINGS } from '../ui/settings';
import { createSnapshot, RideInfo } from '../worker/snapshot';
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
  gain = new RecordingParam();
  pan = new RecordingParam();
  frequency = new RecordingParam();
  type = 'sine';
  loop = false;
  buffer: unknown;
  output: RecordingNode | undefined;
  isGain = false;
  isDestination = false;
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
  createStereoPanner(): StereoPannerNode {
    return new RecordingNode() as unknown as StereoPannerNode;
  }
  createOscillator(): OscillatorNode {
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

  it('attenuates positional ride music toward the edge of the view', () => {
    expect(rideMusicGain(0.5)).toBeGreaterThan(rideMusicGain(1));
    expect(rideMusicGain(1.5)).toBe(0);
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

  it('silences music alone when the Music on setting is off', () => {
    expect(soundLevels({ ...DEFAULT_SETTINGS, sfxVolume: 0.5, musicOn: false })).toMatchObject({
      sfx: 0.5,
      music: 0,
    });
  });

  it('keeps ride music silent while Music is switched off', async () => {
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

  it('plays a UI cue issued while the first gesture is resuming audio', async () => {
    RecordingContext.started = 0;
    RecordingNode.sources = [];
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
