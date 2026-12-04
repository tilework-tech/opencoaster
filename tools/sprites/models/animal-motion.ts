import { ANIMAL_POSES } from '../../../src/render/animal-art';
import type { AnimalPose } from '../../../src/render/animal-art';

const TAU = Math.PI * 2;

export function animalMotion(pose: AnimalPose, frame: number) {
  const cycle = frame / ANIMAL_POSES[pose].frames;
  const wave = Math.sin(cycle * TAU);
  const pulse = (1 - Math.cos(cycle * TAU)) / 2;
  return {
    cycle,
    wave,
    breath: pose === 'sleep' ? pulse * 0.025 : pulse * 0.012,
    nibble: pose === 'eat' ? pulse : 0,
    stride: pose === 'walk' || pose === 'stalk' || pose === 'play',
    stalk: pose === 'stalk',
    play: pose === 'play',
    asleep: pose === 'sleep',
  };
}

/** The foot sweeps backwards along the ground before returning in a raised arc. */
export function stepFoot(cycle: number, offset: number, stride: number, clearance: number) {
  const phase = (cycle + offset) % 1;
  const stance = 0.625;
  if (phase < stance) return { x: stride * (0.5 - phase / stance), lift: 0 };
  const swing = (phase - stance) / (1 - stance);
  return {
    x: (-stride * Math.cos(swing * Math.PI)) / 2,
    lift: clearance * Math.sin(swing * Math.PI),
  };
}
