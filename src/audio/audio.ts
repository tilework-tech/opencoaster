import { TICK_RATE } from '../sim/core/constants';
import type { AudioSettings } from '../ui/settings';
import { RideInfo, RIDE_INFO_STRIDE, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { animalSpecies, animalState } from '../render/animal-art';
import { AnimalPoseState } from '../sim/zoo/animal-presentation';
import type { AnimalCallVoice } from '../sim/zoo/animal-presentation';
import { project } from '../render/projection';
import type { Camera } from '../render/renderer';
import { RIDE_CATALOG } from '../sim/rides/ride-types';
import type { RideType, RideTypeDef } from '../sim/rides/ride-types';
import {
  CHEER_VARIATIONS,
  renderAnimalCall,
  renderCheerVariation,
  renderMusicLoop,
  renderParkEffect,
  renderScreamVariation,
  renderUiCue,
  rideMusicStyle,
  SCREAM_VARIATIONS,
} from './synth';
import type { MusicStyle, ParkEffect, RideMusicStyle, UiCue } from './synth';
import { AudioProjection, ParkSoundscape, sampleBuffer } from './park-soundscape';
import type { AudioViewport } from './park-soundscape';

export { crowdLevel } from './park-soundscape';

export interface AudioLevels {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
}

/** Maximum simultaneous positional ride music voices so nearby rides never clash into cacophony. */
export const MAX_RIDE_MUSIC_VOICES = 2;

const RIDE_MUSIC_LEVEL = 0.28;
const SECONDARY_RIDE_MUSIC_SCALE = 0.58;
const PARK_THEME_LEVEL = 0.26;
/** Park theme steps back while a ride's music is audible, so the two never pile up. */
const PARK_THEME_DUCK = 0.35;
/** Small hysteresis advantage for currently playing rides so voices do not ping-pong at equal distances. */
const VOICE_HYSTERESIS = 0.06;
/** Snapshot cadence spaces calls at normal speed; the audio clock bounds them at fast speed. */
const ANIMAL_CALL_INTERVAL = 4 * TICK_RATE;
const ANIMAL_CALL_COOLDOWN = 3;
const ANIMAL_CALL_GAIN = 0.25;

const RIDE_INNER_RADIUS = 0.15;
const RIDE_OUTER_RADIUS = 1.15;
const RIDE_NEAR_CUTOFF_HZ = 6500;
const RIDE_FAR_CUTOFF_HZ = 1400;

export function soundLevels(settings: AudioSettings): AudioLevels {
  return {
    master: settings.muted ? 0 : settings.masterVolume,
    music: settings.musicOn || settings.parkMusicOn ? settings.musicVolume : 0,
    sfx: settings.sfxVolume,
    ambience: settings.ambienceVolume,
  };
}

/** Smooth raised-cosine distance falloff for positional ride music. */
export function rideMusicGain(distanceFromCenter: number): number {
  if (distanceFromCenter <= RIDE_INNER_RADIUS) return 1;
  if (distanceFromCenter >= RIDE_OUTER_RADIUS) return 0;
  const t = (distanceFromCenter - RIDE_INNER_RADIUS) / (RIDE_OUTER_RADIUS - RIDE_INNER_RADIUS);
  const c = Math.cos(t * Math.PI * 0.5);
  return c * c;
}

/** Subtle distance low-pass warmth so distant rides sound soft and atmospheric rather than tinny. */
export function rideMusicCutoff(distanceFromCenter: number): number {
  const t = Math.max(
    0,
    Math.min(1, (distanceFromCenter - RIDE_INNER_RADIUS) / (RIDE_OUTER_RADIUS - RIDE_INNER_RADIUS)),
  );
  return RIDE_NEAR_CUTOFF_HZ * (RIDE_FAR_CUTOFF_HZ / RIDE_NEAR_CUTOFF_HZ) ** t;
}

type PublicUiCue = 'click' | 'open' | 'close' | 'news';

const UI_CUE_LEVELS: Record<UiCue, number> = {
  click: 0.24,
  open: 0.26,
  close: 0.24,
  news: 0.28,
  register: 0.22,
  bell: 0.26,
};

interface MusicVoice {
  style: RideMusicStyle;
  gain: GainNode;
  filter: BiquadFilterNode | null;
  panner: StereoPannerNode;
  source: AudioBufferSourceNode;
  visibleFrame: number;
}

interface RideMusicCandidate {
  id: number;
  distance: number;
  effectiveDistance: number;
  pan: number;
  style: RideMusicStyle;
}

/** Main-thread, original procedural audio. It never owns or mutates simulation state. */
export class AudioEngine {
  private context: AudioContext | null = null;
  private buses: Record<keyof AudioLevels, GainNode> | null = null;
  private soundscape: ParkSoundscape | null = null;
  private parkTheme: GainNode | null = null;
  private onTitleScreen = true;
  private visible = true;
  private lastTick = -1;
  private lastAudioEvent = 0;
  private lastRegisterTime = Number.NEGATIVE_INFINITY;
  private lastBellTime = Number.NEGATIVE_INFINITY;
  private lastAnimalCallTime = Number.NEGATIVE_INFINITY;
  private lastRiderCueTime = Number.NEGATIVE_INFINITY;
  private lastBrakeTime = Number.NEGATIVE_INFINITY;
  private lastLaunchTime = Number.NEGATIVE_INFINITY;
  private lastSplashTime = Number.NEGATIVE_INFINITY;
  private lastPopTime = Number.NEGATIVE_INFINITY;
  private lastDrownTime = Number.NEGATIVE_INFINITY;
  private lastExplosionTime = Number.NEGATIVE_INFINITY;
  private lastPredationTime = Number.NEGATIVE_INFINITY;
  private lastWhistleTime = Number.NEGATIVE_INFINITY;
  private lastMarineChorusTime = Number.NEGATIVE_INFINITY;
  private lastApplauseTime = Number.NEGATIVE_INFINITY;
  private screamVariantCursor = 0;
  private cheerVariantCursor = 0;
  private detuneCursor = 0;
  private lastRideCount = 0;
  private updateFrame = 0;
  private readonly rideStates = new Map<number, number>();
  private pendingUiCue: { name: PublicUiCue; time: number } | null = null;
  private readonly uiBuffers = new Map<UiCue, AudioBuffer>();
  private readonly effectBuffers = new Map<ParkEffect, AudioBuffer>();
  private readonly screamBuffers: AudioBuffer[] = [];
  private readonly cheerBuffers: AudioBuffer[] = [];
  private readonly animalCallBuffers = new Map<AnimalCallVoice, AudioBuffer>();
  private readonly musicBuffers = new Map<MusicStyle, AudioBuffer>();
  private readonly musicVoices = new Map<number, MusicVoice>();
  private readonly topRides: RideMusicCandidate[] = Array.from(
    { length: MAX_RIDE_MUSIC_VOICES },
    () => ({
      id: -1,
      distance: Number.POSITIVE_INFINITY,
      effectiveDistance: Number.POSITIVE_INFINITY,
      pan: 0,
      style: 'organ' as RideMusicStyle,
    }),
  );
  private readonly projected = new Float64Array(2);
  private readonly cuePosition = new AudioProjection();

  constructor(
    private settings: AudioSettings,
    private readonly createContext = () => new AudioContext(),
  ) {}

  setSettings(settings: AudioSettings): void {
    this.settings = settings;
    if (!this.buses || !this.context) return;
    const levels = soundLevels(settings);
    if (!this.visible) levels.master = 0;
    for (const key of Object.keys(levels) as (keyof AudioLevels)[]) {
      this.buses[key].gain.setTargetAtTime(levels[key], this.context.currentTime, 0.04);
    }
    this.syncParkTheme(this.musicVoices.size > 0);
  }

  /** Switches between Title Screen (plays title theme) and active park gameplay (ambient + diegetic ride music unless parkMusicOn is enabled). */
  setTitleScreen(onTitle: boolean): void {
    if (this.onTitleScreen === onTitle) return;
    this.onTitleScreen = onTitle;
    this.syncParkTheme(this.musicVoices.size > 0);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.soundscape?.reset();
    this.setSettings(this.settings);
  }

  reset(): void {
    const now = this.context?.currentTime ?? 0;
    for (const voice of this.musicVoices.values()) this.stopVoice(voice, now);
    this.musicVoices.clear();
    this.rideStates.clear();
    this.soundscape?.reset();
    this.pendingUiCue = null;
    this.lastTick = -1;
    this.lastAudioEvent = 0;
    this.lastRegisterTime = Number.NEGATIVE_INFINITY;
    this.lastBellTime = Number.NEGATIVE_INFINITY;
    this.lastAnimalCallTime = Number.NEGATIVE_INFINITY;
    this.lastRiderCueTime = Number.NEGATIVE_INFINITY;
    this.lastBrakeTime = Number.NEGATIVE_INFINITY;
    this.lastLaunchTime = Number.NEGATIVE_INFINITY;
    this.lastSplashTime = Number.NEGATIVE_INFINITY;
    this.lastPopTime = Number.NEGATIVE_INFINITY;
    this.lastPredationTime = Number.NEGATIVE_INFINITY;
    this.lastRideCount = 0;
    this.updateFrame = 0;
    this.syncParkTheme(false);
  }

  async unlock(): Promise<void> {
    if (!this.context) {
      const ctx = this.createContext();
      this.context = ctx;
      const levels = soundLevels(this.settings);
      const master = ctx.createGain();
      master.gain.value = this.visible ? levels.master : 0;
      this.buses = {
        master,
        sfx: ctx.createGain(),
        music: ctx.createGain(),
        ambience: ctx.createGain(),
      };
      for (const key of ['sfx', 'music', 'ambience'] as const) {
        this.buses[key].gain.value = levels[key];
        this.buses[key].connect(master);
      }
      master.connect(ctx.destination);
    }
    const ctx = this.context;
    if (ctx.state !== 'running') await ctx.resume();
    if (this.context !== ctx || ctx.state !== 'running') return;
    if (!this.soundscape) {
      this.soundscape = new ParkSoundscape(ctx, this.buses!.ambience, this.buses!.sfx);
    }
    this.syncParkTheme(this.musicVoices.size > 0);
    const pending = this.pendingUiCue;
    this.pendingUiCue = null;
    if (pending && performance.now() - pending.time < 300) this.playUiCue(pending.name);
  }

  playUi(name: PublicUiCue): void {
    if (!this.context) return;
    if (this.context.state !== 'running') {
      if (!this.soundscape) this.pendingUiCue = { name, time: performance.now() };
      return;
    }
    this.playUiCue(name);
  }

  /** Instantaneous crisp balloon pop SFX with subtle pitch variation and stereo pan. */
  playBalloonPop(pan = 0): boolean {
    const ctx = this.context;
    if (!ctx || !this.buses || ctx.state !== 'running' || !this.visible) return false;
    const levels = soundLevels(this.settings);
    if (levels.master === 0 || levels.sfx === 0) return false;
    const now = ctx.currentTime;
    if (now - this.lastPopTime < 0.03) return false;
    this.lastPopTime = now;
    const clampedPan = Math.max(-1, Math.min(1, pan));
    this.playEffect('pop', 0.42, this.buses.sfx, clampedPan, this.nextPlaybackRate(0.92, 1.1));
    return true;
  }

  /** First-person water-ride splashdown SFX; safely no-ops when audio is muted, locked, or headless. */
  playWaterSplash(intensity = 0.85): boolean {
    const ctx = this.context;
    if (!ctx || !this.buses || ctx.state !== 'running' || !this.visible) return false;
    const levels = soundLevels(this.settings);
    if (levels.master === 0 || levels.sfx === 0) return false;
    const now = ctx.currentTime;
    if (now - this.lastSplashTime < 0.25) return false;
    this.lastSplashTime = now;
    const scale = Math.max(0.45, Math.min(1, Number.isFinite(intensity) ? intensity : 0.85));
    this.playEffect('splash', 0.46 * scale, this.buses.sfx, 0, this.nextPlaybackRate(0.94, 1.06));
    return true;
  }

  update(
    snapshot: Snapshot,
    viewport: AudioViewport,
    camera: Camera,
    options: { guestTotal?: number; paused?: boolean; speed?: number } = {},
  ): void {
    const ctx = this.context;
    if (this.onTitleScreen) {
      this.onTitleScreen = false;
    }
    if (snapshot.tick < this.lastTick) this.reset();
    if (!ctx || ctx.state !== 'running' || !this.soundscape || !this.visible) {
      this.lastTick = snapshot.tick;
      for (const event of snapshot.audioEvents)
        this.lastAudioEvent = Math.max(this.lastAudioEvent, event.id);
      return;
    }
    this.updateFrame++;
    const now = ctx.currentTime;
    const hyperSpeed = (options.speed ?? 1) >= 8;
    const sfxHyperDuck = hyperSpeed ? 0.65 : 1;
    const level = soundLevels(this.settings);
    const sfxAudible = level.master > 0 && level.sfx > 0;
    const rideMusicAudible = level.master > 0 && level.music > 0 && this.settings.musicOn;

    if (
      this.soundscape.update(
        snapshot,
        viewport,
        camera,
        options.guestTotal ?? snapshot.guests.count,
        options.paused ?? false,
      ) &&
      level.master > 0 &&
      level.ambience > 0
    ) {
      this.playEffect('thunder', 0.32, this.buses!.ambience);
    }
    for (const event of snapshot.audioEvents) {
      if (event.id <= this.lastAudioEvent) continue;
      this.lastAudioEvent = event.id;
      if (!sfxAudible) continue;
      if (event.type === 'register') {
        if (now - this.lastRegisterTime < (hyperSpeed ? 0.38 : 0.16)) continue;
        this.lastRegisterTime = now;
        this.playUiCue('register');
      } else if (event.type === 'scream' || event.type === 'cheer') {
        this.cuePosition.place(event.x, event.y, event.z, viewport, camera);
        const proximity = this.cuePosition.proximity;
        if (proximity <= 0 || now - this.lastRiderCueTime < (hyperSpeed ? 0.55 : 0.22)) continue;
        this.lastRiderCueTime = now;
        const scale = Math.max(0.35, Math.min(1, (event.intensity ?? 100) / 100));
        this.playRiderVocal(
          event.type,
          proximity * scale * 0.48 * sfxHyperDuck,
          this.buses!.sfx,
          this.cuePosition.pan,
        );
      } else if (
        event.type === 'brake' ||
        event.type === 'launch' ||
        event.type === 'splash' ||
        event.type === 'pop' ||
        event.type === 'drown' ||
        event.type === 'explosion' ||
        event.type === 'predation' ||
        event.type === 'whistle' ||
        event.type === 'marineChorus' ||
        event.type === 'applause'
      ) {
        this.cuePosition.place(event.x, event.y, event.z, viewport, camera);
        const proximity = this.cuePosition.proximity;
        if (proximity <= 0) continue;
        if (event.type === 'brake') {
          if (now - this.lastBrakeTime < (hyperSpeed ? 0.42 : 0.18)) continue;
          this.lastBrakeTime = now;
        } else if (event.type === 'launch') {
          if (now - this.lastLaunchTime < (hyperSpeed ? 0.5 : 0.25)) continue;
          this.lastLaunchTime = now;
        } else if (event.type === 'splash') {
          if (now - this.lastSplashTime < (hyperSpeed ? 0.45 : 0.2)) continue;
          this.lastSplashTime = now;
        } else if (event.type === 'pop') {
          if (now - this.lastPopTime < (hyperSpeed ? 0.12 : 0.03)) continue;
          this.lastPopTime = now;
        } else if (event.type === 'drown') {
          if (now - this.lastDrownTime < 0.28) continue;
          this.lastDrownTime = now;
        } else if (event.type === 'explosion') {
          if (now - this.lastExplosionTime < 0.18) continue;
          this.lastExplosionTime = now;
        } else if (event.type === 'predation') {
          if (now - this.lastPredationTime < 0.35) continue;
          this.lastPredationTime = now;
        } else if (event.type === 'whistle') {
          if (now - this.lastWhistleTime < (hyperSpeed ? 0.65 : 0.35)) continue;
          this.lastWhistleTime = now;
        } else if (event.type === 'marineChorus') {
          if (now - this.lastMarineChorusTime < (hyperSpeed ? 0.85 : 0.45)) continue;
          this.lastMarineChorusTime = now;
        } else if (event.type === 'applause') {
          if (now - this.lastApplauseTime < (hyperSpeed ? 0.9 : 0.5)) continue;
          this.lastApplauseTime = now;
        }
        const scale = Math.max(0.4, Math.min(1, (event.intensity ?? 90) / 100));
        const baseGain =
          event.type === 'explosion'
            ? 0.72
            : event.type === 'predation'
              ? 0.64
              : event.type === 'drown'
                ? 0.52
                : event.type === 'splash'
                  ? 0.5
                  : event.type === 'applause'
                    ? 0.48
                    : event.type === 'marineChorus'
                      ? 0.46
                      : event.type === 'whistle'
                        ? 0.42
                        : event.type === 'launch'
                          ? 0.44
                          : event.type === 'brake'
                            ? 0.38
                            : 0.42;
        this.playEffect(
          event.type,
          proximity * scale * baseGain * sfxHyperDuck,
          this.buses!.sfx,
          this.cuePosition.pan,
          this.nextPlaybackRate(0.95, 1.06),
        );
      } else {
        this.playEffect(event.type, 0.34 * sfxHyperDuck, this.buses!.sfx);
      }
    }
    if (snapshot.tick !== this.lastTick) {
      if (sfxAudible) this.updateAnimalCalls(snapshot, viewport, camera, ctx);
      this.lastTick = snapshot.tick;
    }

    let candidateCount = 0;
    for (let k = 0; k < MAX_RIDE_MUSIC_VOICES; k++) {
      const slot = this.topRides[k]!;
      slot.id = -1;
      slot.distance = Number.POSITIVE_INFINITY;
      slot.effectiveDistance = Number.POSITIVE_INFINITY;
    }

    for (let i = 0; i < snapshot.rides.count; i++) {
      const o = i * RIDE_INFO_STRIDE;
      const id = snapshot.rideInfo[o + RideInfo.Id]!;
      const phase = snapshot.rideInfo[o + RideInfo.Phase]!;
      const state = snapshot.rideInfo[o + RideInfo.State]!;
      const type = snapshot.rideInfo[o + RideInfo.Type]!;
      const x = snapshot.rideInfo[o + RideInfo.RideX]!;
      const y = snapshot.rideInfo[o + RideInfo.RideY]!;
      project(
        x * 256 + 128,
        y * 256 + 128,
        0,
        viewport.mapWidth,
        viewport.mapHeight,
        camera.rotation,
        this.projected,
      );
      const screenX = viewport.width / 2 + (this.projected[0]! - camera.x) * camera.zoom;
      const screenY = viewport.height / 2 + (this.projected[1]! - camera.y) * camera.zoom;
      const dx = (screenX - viewport.width / 2) / Math.max(1, viewport.width / 2);
      const dy = (screenY - viewport.height / 2) / Math.max(1, viewport.height / 2);
      const distance = Math.sqrt(dx * dx + dy * dy);
      const key = (state << 8) | phase;
      if (this.rideStates.get(id) !== undefined && this.rideStates.get(id) !== key) {
        if (
          phase === 5 &&
          sfxAudible &&
          Math.abs(dx) <= 1 &&
          Math.abs(dy) <= 1 &&
          now - this.lastBellTime >= (hyperSpeed ? 1.0 : 0.45)
        ) {
          this.lastBellTime = now;
          this.playUiCue('bell');
        }
      }
      this.rideStates.set(id, key);
      if (
        rideMusicAudible &&
        state === 1 &&
        Math.abs(dx) <= 1 &&
        Math.abs(dy) <= 1 &&
        rideMusicGain(distance) > 0
      ) {
        const effectiveDistance = this.musicVoices.has(id) ? distance - VOICE_HYSTERESIS : distance;
        // Insert into top-N closest rides without allocating
        let insertAt = -1;
        for (let k = 0; k < MAX_RIDE_MUSIC_VOICES; k++) {
          if (effectiveDistance < this.topRides[k]!.effectiveDistance) {
            insertAt = k;
            break;
          }
        }
        if (insertAt >= 0) {
          for (let k = MAX_RIDE_MUSIC_VOICES - 1; k > insertAt; k--) {
            const dst = this.topRides[k]!;
            const src = this.topRides[k - 1]!;
            dst.id = src.id;
            dst.distance = src.distance;
            dst.effectiveDistance = src.effectiveDistance;
            dst.pan = src.pan;
            dst.style = src.style;
          }
          const def: RideTypeDef | undefined = RIDE_CATALOG[type as RideType];
          const selected = snapshot.rideInfo[o + RideInfo.MusicStyle];
          const slot = this.topRides[insertAt]!;
          slot.id = id;
          slot.distance = distance;
          slot.effectiveDistance = effectiveDistance;
          slot.pan = dx;
          slot.style = rideMusicStyle(def?.category, selected);
          if (candidateCount < MAX_RIDE_MUSIC_VOICES) candidateCount++;
        }
      }
    }

    for (let k = 0; k < candidateCount; k++) {
      const slot = this.topRides[k]!;
      this.syncMusic(slot.id, slot.style, slot.distance, slot.pan, k);
    }

    if (this.lastRideCount !== snapshot.rides.count) {
      for (const id of this.rideStates.keys()) {
        let found = false;
        for (let i = 0; i < snapshot.rides.count; i++) {
          if (snapshot.rideInfo[i * RIDE_INFO_STRIDE + RideInfo.Id] === id) {
            found = true;
            break;
          }
        }
        if (!found) this.rideStates.delete(id);
      }
      this.lastRideCount = snapshot.rides.count;
    }
    for (const [id, voice] of this.musicVoices) {
      if (voice.visibleFrame !== this.updateFrame) {
        this.releaseVoice(voice, now);
        this.musicVoices.delete(id);
      }
    }
    this.syncParkTheme(this.musicVoices.size > 0);
  }

  dispose(): void {
    const now = this.context?.currentTime ?? 0;
    for (const voice of this.musicVoices.values()) this.stopVoice(voice, now);
    this.musicVoices.clear();
    this.uiBuffers.clear();
    this.animalCallBuffers.clear();
    this.musicBuffers.clear();
    this.effectBuffers.clear();
    this.screamBuffers.length = 0;
    this.cheerBuffers.length = 0;
    void this.context?.close();
    this.context = null;
    this.buses = null;
    this.soundscape = null;
    this.parkTheme = null;
  }

  private parkThemeTarget(hasRideMusic: boolean): number {
    const allowed = this.onTitleScreen
      ? this.settings.musicOn || this.settings.parkMusicOn
      : this.settings.parkMusicOn;
    if (!allowed) return 0;
    return hasRideMusic ? PARK_THEME_LEVEL * PARK_THEME_DUCK : PARK_THEME_LEVEL;
  }

  private syncParkTheme(hasRideMusic: boolean): void {
    const ctx = this.context;
    if (!ctx || !this.buses || ctx.state !== 'running') return;
    const target = this.parkThemeTarget(hasRideMusic);
    if (target > 0 && !this.parkTheme) {
      this.startParkTheme(target);
      return;
    }
    if (!this.parkTheme) return;
    const timeConstant = target === 0 ? 0.35 : 0.55;
    this.parkTheme.gain.setTargetAtTime(target, ctx.currentTime, timeConstant);
  }

  private startParkTheme(initialGain: number): void {
    const ctx = this.context!;
    this.parkTheme = ctx.createGain();
    this.parkTheme.gain.value = initialGain;
    this.parkTheme.connect(this.buses!.music);
    const source = ctx.createBufferSource();
    source.buffer = this.musicBuffer('park');
    source.loop = true;
    source.connect(this.parkTheme);
    source.start();
  }

  private updateAnimalCalls(
    snapshot: Snapshot,
    viewport: AudioViewport,
    camera: Camera,
    ctx: AudioContext,
  ): void {
    const { count, data } = snapshot.animals;
    const bucket = Math.floor(snapshot.tick / ANIMAL_CALL_INTERVAL);
    if (
      count === 0 ||
      this.lastTick < 0 ||
      bucket === Math.floor(this.lastTick / ANIMAL_CALL_INTERVAL) ||
      ctx.currentTime - this.lastAnimalCallTime < ANIMAL_CALL_COOLDOWN
    )
      return;
    for (let i = 0; i < count; i++) {
      const offset = ((bucket + i) % count) * SNAPSHOT_STRIDE;
      const packed = data[offset + 3]!;
      const species = animalSpecies(packed);
      if (!species || animalState(packed) === AnimalPoseState.Sleeping) continue;
      project(
        data[offset]!,
        data[offset + 1]!,
        data[offset + 2]!,
        viewport.mapWidth,
        viewport.mapHeight,
        camera.rotation,
        this.projected,
      );
      const dx = ((this.projected[0]! - camera.x) * camera.zoom) / Math.max(1, viewport.width / 2);
      const dy = ((this.projected[1]! - camera.y) * camera.zoom) / Math.max(1, viewport.height / 2);
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) continue;
      this.playAnimalCall(ctx, species.callVoice, dx, Math.hypot(dx, dy));
      this.lastAnimalCallTime = ctx.currentTime;
      return;
    }
  }

  private playAnimalCall(
    ctx: AudioContext,
    voice: AnimalCallVoice,
    pan: number,
    distance: number,
  ): void {
    let buffer = this.animalCallBuffers.get(voice);
    if (!buffer) {
      buffer = sampleBuffer(ctx, renderAnimalCall(voice, ctx.sampleRate));
      this.animalCallBuffers.set(voice, buffer);
    }
    this.playBuffer(buffer, ANIMAL_CALL_GAIN / (1 + distance), this.buses!.sfx, pan);
  }

  private musicBuffer(style: MusicStyle): AudioBuffer {
    let buffer = this.musicBuffers.get(style);
    if (!buffer) {
      const ctx = this.context!;
      // Music loops are warm-filtered below ~5.1 kHz, so 24 kHz (12 kHz Nyquist) preserves full
      // timbre while halving main-thread synthesis time and memory on 48 kHz devices.
      const rate = Math.min(ctx.sampleRate, 24_000);
      buffer = sampleBuffer(ctx, renderMusicLoop(style, rate), rate);
      this.musicBuffers.set(style, buffer);
    }
    return buffer;
  }

  private syncMusic(
    id: number,
    style: RideMusicStyle,
    distance: number,
    pan: number,
    rank: number,
  ): void {
    const ctx = this.context!;
    const now = ctx.currentTime;
    let voice = this.musicVoices.get(id);
    if (voice && voice.style !== style) {
      this.releaseVoice(voice, now);
      this.musicVoices.delete(id);
      voice = undefined;
    }
    const cutoff = rideMusicCutoff(distance);
    if (!voice) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const panner = ctx.createStereoPanner();
      const source = ctx.createBufferSource();
      source.buffer = this.musicBuffer(style);
      source.loop = true;
      let filter: BiquadFilterNode | null = null;
      if (typeof ctx.createBiquadFilter === 'function') {
        filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 0.7;
        filter.frequency.value = cutoff;
        source.connect(filter);
        filter.connect(panner);
      } else {
        source.connect(panner);
      }
      panner.connect(gain);
      gain.connect(this.buses!.music);
      source.start();
      voice = { style, gain, filter, panner, source, visibleFrame: this.updateFrame };
      this.musicVoices.set(id, voice);
    }
    voice.visibleFrame = this.updateFrame;
    voice.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.1);
    if (voice.filter) {
      voice.filter.frequency.setTargetAtTime(cutoff, now, 0.14);
    }
    const rankScale = rank === 0 ? 1 : SECONDARY_RIDE_MUSIC_SCALE;
    voice.gain.gain.setTargetAtTime(
      rideMusicGain(distance) * RIDE_MUSIC_LEVEL * rankScale,
      now,
      0.16,
    );
  }

  /** Fades a ride loop out, then stops and disconnects it, so leaving view does not click. */
  private releaseVoice(voice: MusicVoice, now: number): void {
    voice.gain.gain.setTargetAtTime(0, now, 0.08);
    this.stopVoice(voice, now + 0.35);
  }

  private stopVoice(voice: MusicVoice, when: number): void {
    voice.source.onended = () => {
      voice.source.disconnect();
      voice.filter?.disconnect();
      voice.panner.disconnect();
      voice.gain.disconnect();
    };
    voice.source.stop(when);
  }

  private nextPlaybackRate(min: number, max: number): number {
    // Low-discrepancy golden-ratio sequence so consecutive sounds never repeat identically.
    this.detuneCursor = (this.detuneCursor + 0.61803398875) % 1;
    return min + this.detuneCursor * (max - min);
  }

  private playRiderVocal(
    kind: 'scream' | 'cheer',
    level: number,
    route: AudioNode,
    pan: number,
  ): void {
    const ctx = this.context!;
    const pool = kind === 'scream' ? this.screamBuffers : this.cheerBuffers;
    const count = kind === 'scream' ? SCREAM_VARIATIONS : CHEER_VARIATIONS;
    const index =
      kind === 'scream' ? this.screamVariantCursor++ % count : this.cheerVariantCursor++ % count;
    let buffer = pool[index];
    if (!buffer) {
      const rate = Math.min(ctx.sampleRate, 24_000);
      const samples =
        kind === 'scream' ? renderScreamVariation(index, rate) : renderCheerVariation(index, rate);
      buffer = sampleBuffer(ctx, samples, rate);
      pool[index] = buffer;
    }
    this.playBuffer(buffer, level, route, pan, this.nextPlaybackRate(0.94, 1.07));
  }

  private playEffect(
    name: ParkEffect,
    level: number,
    route: AudioNode,
    pan?: number,
    playbackRate = 1,
  ): void {
    let buffer = this.effectBuffers.get(name);
    if (!buffer) {
      const ctx = this.context!;
      buffer = sampleBuffer(ctx, renderParkEffect(name, ctx.sampleRate));
      this.effectBuffers.set(name, buffer);
    }
    this.playBuffer(buffer, level, route, pan, playbackRate);
  }

  private playUiCue(name: UiCue): void {
    if (!this.context || !this.buses || this.context.state !== 'running') return;
    const levels = soundLevels(this.settings);
    if (levels.master === 0 || levels.sfx === 0) return;
    let buffer = this.uiBuffers.get(name);
    if (!buffer) {
      buffer = sampleBuffer(this.context, renderUiCue(name, this.context.sampleRate));
      this.uiBuffers.set(name, buffer);
    }
    this.playBuffer(buffer, UI_CUE_LEVELS[name], this.buses.sfx);
  }

  private playBuffer(
    buffer: AudioBuffer,
    level: number,
    route: AudioNode,
    pan?: number,
    playbackRate = 1,
  ): void {
    const ctx = this.context!;
    const source = ctx.createBufferSource();
    if (playbackRate !== 1 && source.playbackRate) source.playbackRate.value = playbackRate;
    const gain = ctx.createGain();
    const panner = pan === undefined ? undefined : ctx.createStereoPanner();
    if (panner) {
      panner.pan.value = pan!;
      source.connect(panner);
      panner.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.gain.value = level;
    gain.connect(route);
    source.buffer = buffer;
    source.onended = () => {
      source.disconnect();
      panner?.disconnect();
      gain.disconnect();
    };
    source.start();
  }
}
