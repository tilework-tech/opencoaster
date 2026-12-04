import { box, cylinder, material } from '../mesh';
import type { Mesh } from '../mesh';
import { ramp } from '../palette';

const PAPER = material(ramp('white'));
const RED = material(ramp('red'));
const GREEN = material(ramp('green'));
const YELLOW = material(ramp('yellow'));
const BLUE = material(ramp('blue'));
const TAN = material(ramp('dirt'));

export function trashMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.04, 0.035, 0.025, 8, RED, { capBottom: true }),
    ...box([-0.04, -0.025, 0.025], [-0.008, 0.03, 0.035], PAPER),
    ...box([0.01, -0.035, 0.025], [0.04, 0.025, 0.035], YELLOW),
  ];
}

export function vomitMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.015, 0.05, 0.02, 12, GREEN, { capBottom: true }),
    ...cylinder(-0.035, 0.006, 0, 0.012, 0.025, 0.015, 8, GREEN, { capBottom: true }),
    ...cylinder(0.035, -0.012, 0, 0.012, 0.025, 0.015, 8, GREEN, { capBottom: true }),
  ];
}

export function canMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.05, 0.03, 0.03, 8, material(ramp('steel')), { capBottom: true }),
    ...cylinder(0, 0, 0.05, 0.055, 0.022, 0.022, 8, RED),
  ];
}

export function burgerBoxMesh(): Mesh {
  return [
    ...box([-0.05, -0.04, 0], [0.05, 0.04, 0.035], PAPER),
    ...box([-0.05, -0.04, 0.035], [0.05, -0.01, 0.045], YELLOW),
    ...box([-0.04, 0.0, 0.035], [0.03, 0.035, 0.04], RED),
  ];
}

export function exhibitWasteMesh(): Mesh {
  const soil = material(ramp('dirt'));
  return [
    ...cylinder(-0.02, 0.02, 0, 0.035, 0.045, 0.018, 7, soil, { capBottom: true }),
    ...cylinder(0.04, -0.015, 0, 0.024, 0.029, 0.012, 6, soil, { capBottom: true }),
    ...cylinder(-0.02, 0.02, 0.032, 0.02, 0.022, 0.008, 7, soil),
  ];
}

export function drinkCupMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.048, 0.022, 0.031, 8, BLUE, { capBottom: true }),
    ...cylinder(0, 0, 0.048, 0.053, 0.033, 0.032, 8, PAPER),
    ...cylinder(0.008, 0, 0.053, 0.075, 0.005, 0.005, 5, RED),
  ];
}

export function friesBoxMesh(): Mesh {
  return [
    ...box([-0.033, -0.042, 0], [0.033, 0.042, 0.025], RED),
    ...box([-0.033, -0.042, 0.025], [0.033, -0.015, 0.031], YELLOW),
  ];
}

export function iceCreamConeMesh(): Mesh {
  return cylinder(0, 0, 0, 0.075, 0.006, 0.035, 7, TAN, { capBottom: true });
}

export function stickMesh(): Mesh {
  return box([-0.07, -0.007, 0], [0.07, 0.007, 0.012], TAN);
}

export function pizzaBoxMesh(): Mesh {
  return [
    ...box([-0.057, -0.057, 0], [0.057, 0.057, 0.015], TAN),
    ...box([-0.045, -0.045, 0.015], [0.045, 0.045, 0.019], PAPER),
    ...cylinder(0, 0, 0.019, 0.023, 0.024, 0.024, 8, RED),
  ];
}

export function popcornBoxMesh(): Mesh {
  return [
    ...box([-0.03, -0.036, 0], [0.03, 0.036, 0.043], PAPER),
    ...box([-0.03, -0.03, 0.043], [0.03, -0.014, 0.046], RED),
    ...box([-0.03, 0.014, 0.043], [0.03, 0.03, 0.046], RED),
  ];
}

export function wrapperMesh(): Mesh {
  return [
    ...box([-0.046, -0.028, 0], [0.035, 0.04, 0.009], PAPER),
    ...box([-0.021, -0.038, 0.009], [0.047, 0.015, 0.017], YELLOW),
  ];
}

export function bowlMesh(): Mesh {
  return [
    ...cylinder(0, 0, 0, 0.026, 0.025, 0.046, 10, PAPER, { capBottom: true }),
    ...cylinder(0, 0, 0.026, 0.029, 0.04, 0.042, 10, RED),
  ];
}

export function cartonMesh(): Mesh {
  return [
    ...box([-0.027, -0.035, 0], [0.027, 0.035, 0.053], YELLOW),
    ...box([-0.021, -0.028, 0.053], [0.021, 0.028, 0.063], PAPER),
  ];
}
