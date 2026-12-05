import { project } from '../render/projection';
import type { Camera } from '../render/renderer';
import { kmhToSpeedQ8 } from '../sim/vehicles/speed-units';
import { WeatherKind } from '../sim/weather/weather';
import { isRidingGuestRow, SNAPSHOT_STRIDE } from '../worker/snapshot';
import type { Snapshot } from '../worker/snapshot';
import { renderChainLift, renderCrowdMurmur, renderRain, renderTrackRoar } from './synth';

export interface AudioViewport {
  width: number;
  height: number;
  mapWidth: number;
  mapHeight: number;
}

export function sampleBuffer(
  context: AudioContext,
  samples: Float32Array,
  sampleRate = context.sampleRate,
): AudioBuffer {
  const buffer = context.createBuffer(1, samples.length, sampleRate);
  buffer.getChannelData(0).set(samples);
  return buffer;
}

export class AudioProjection {
  private readonly projected = new Float64Array(2);
  x = 0;
  y = 0;

  place(x: number, y: number, z: number, viewport: AudioViewport, camera: Camera): void {
    project(x, y, z, viewport.mapWidth, viewport.mapHeight, camera.rotation, this.projected);
    this.x = ((this.projected[0]! - camera.x) * camera.zoom) / Math.max(1, viewport.width / 2);
    this.y = ((this.projected[1]! - camera.y) * camera.zoom) / Math.max(1, viewport.height / 2);
  }

  /** Distance to the viewport edge, including a short audible margin immediately outside it. */
  get proximity(): number {
    return Math.max(0, 1 - Math.max(Math.abs(this.x), Math.abs(this.y)) / 1.18);
  }

  get pan(): number {
    return Math.max(-1, Math.min(1, this.x));
  }
}

export function crowdLevel(guests: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, guests) / 500));
}

interface TrainVoice {
  gain: AudioParam;
  pan: AudioParam;
}

const ROAR_START = kmhToSpeedQ8(28);
const ROAR_FULL = kmhToSpeedQ8(95);
const CROWD_SAMPLES = 512;

/** Four continuous voices, with the loudest train in each mode setting its level and pan. */
export class ParkSoundscape {
  private readonly crowd: AudioParam;
  private readonly rain: AudioParam;
  private readonly chain: TrainVoice;
  private readonly roar: TrainVoice;
  private readonly position = new AudioProjection();
  private nextCrowdSample = 0;
  private nextThunder: number | null = null;

  constructor(
    private readonly context: AudioContext,
    ambience: AudioNode,
    sfx: AudioNode,
  ) {
    const rate = context.sampleRate;
    this.crowd = this.loop(renderCrowdMurmur(rate), ambience);
    this.rain = this.loop(renderRain(rate), ambience);
    this.chain = this.trainVoice(renderChainLift(rate), sfx);
    this.roar = this.trainVoice(renderTrackRoar(rate), sfx);
  }

  reset(): void {
    const now = this.context.currentTime;
    this.nextCrowdSample = 0;
    this.nextThunder = null;
    this.crowd.setTargetAtTime(0, now, 0.12);
    this.rain.setTargetAtTime(0, now, 0.12);
    this.chain.gain.setTargetAtTime(0, now, 0.08);
    this.roar.gain.setTargetAtTime(0, now, 0.08);
  }

  update(
    snapshot: Snapshot,
    viewport: AudioViewport,
    camera: Camera,
    guestTotal: number,
    paused: boolean,
  ): boolean {
    const now = this.context.currentTime;
    if (now >= this.nextCrowdSample) {
      this.nextCrowdSample = now + 0.12;
      const { count, data } = snapshot.guests;
      const samples = Math.min(count, CROWD_SAMPLES);
      let visible = 0;
      for (let i = 0; i < samples; i++) {
        const offset = Math.floor((i * count) / samples) * SNAPSHOT_STRIDE;
        if (isRidingGuestRow(data[offset + 3]!)) continue;
        this.position.place(data[offset]!, data[offset + 1]!, data[offset + 2]!, viewport, camera);
        if (Math.abs(this.position.x) <= 1 && Math.abs(this.position.y) <= 1) visible++;
      }
      const nearby = samples > 0 ? (visible / samples) * guestTotal : 0;
      this.crowd.setTargetAtTime(
        0.05 * crowdLevel(guestTotal) + 0.21 * crowdLevel(nearby),
        now,
        0.32,
      );

      const weather = snapshot.weather.kind;
      const rainLevel =
        weather === WeatherKind.Storm ? 0.19 : weather === WeatherKind.Rain ? 0.11 : 0;
      this.rain.setTargetAtTime(rainLevel, now, 0.45);
    }

    this.updateTrains(snapshot, viewport, camera, paused, now);
    if (snapshot.weather.kind !== WeatherKind.Storm) {
      this.nextThunder = null;
      return false;
    }
    if (this.nextThunder === null) this.nextThunder = now + 3 + Math.random() * 5;
    if (now < this.nextThunder) return false;
    this.nextThunder = now + 9 + Math.random() * 12;
    return true;
  }

  private updateTrains(
    snapshot: Snapshot,
    viewport: AudioViewport,
    camera: Camera,
    paused: boolean,
    now: number,
  ): void {
    let chain = 0;
    let chainPan = 0;
    let roar = 0;
    let roarPan = 0;
    const { count, data } = snapshot.vehicles;
    if (!paused) {
      for (let i = 0; i < count; i++) {
        const speed = snapshot.vehicleAudio?.[i] ?? 0;
        if (speed >= 0 && speed <= ROAR_START) continue;
        const offset = i * SNAPSHOT_STRIDE;
        this.position.place(data[offset]!, data[offset + 1]!, data[offset + 2]!, viewport, camera);
        const proximity = this.position.proximity;
        if (speed < 0) {
          if (proximity > chain) {
            chain = proximity;
            chainPan = this.position.pan;
          }
        } else {
          const level = proximity * Math.min(1, (speed - ROAR_START) / (ROAR_FULL - ROAR_START));
          if (level > roar) {
            roar = level;
            roarPan = this.position.pan;
          }
        }
      }
    }
    this.chain.gain.setTargetAtTime(0.3 * chain, now, 0.12);
    this.roar.gain.setTargetAtTime(0.44 * roar, now, 0.15);
    if (chain > 0) this.chain.pan.setTargetAtTime(chainPan, now, 0.1);
    if (roar > 0) this.roar.pan.setTargetAtTime(roarPan, now, 0.1);
  }

  private trainVoice(samples: Float32Array, route: AudioNode): TrainVoice {
    const panner = this.context.createStereoPanner();
    panner.connect(route);
    return { gain: this.loop(samples, panner), pan: panner.pan };
  }

  private loop(samples: Float32Array, route: AudioNode): AudioParam {
    const gain = this.context.createGain();
    gain.gain.value = 0;
    gain.connect(route);
    const source = this.context.createBufferSource();
    source.buffer = sampleBuffer(this.context, samples);
    source.loop = true;
    source.connect(gain);
    source.start();
    return gain.gain;
  }
}
