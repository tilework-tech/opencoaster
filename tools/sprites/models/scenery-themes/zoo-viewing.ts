import { box, mapMesh, material, rotateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import { ramp } from '../../palette';

const wood = material(ramp('wood'));
const teal = material(ramp('green'));
const dark = material(ramp('steel'));
const cream = material(ramp('white'));
const brass = material(ramp('yellow'));

/** Directional scenery is measured in physical tile units and faces +x at rotation zero. */
function pathsideProp(mesh: Mesh): Mesh {
  return rotateMesh(
    mapMesh(mesh, ([x, y, z]) => [x, y, z * 0.34]),
    1,
  );
}

function infoSign(): Mesh {
  return pathsideProp([
    ...box([-0.25, -0.04, 0], [-0.19, 0.02, 1.75], wood),
    ...box([0.19, -0.04, 0], [0.25, 0.02, 1.75], wood),
    ...box([-0.3, -0.06, 1.0], [0.3, 0.05, 1.95], teal),
    ...box([-0.26, -0.072, 1.11], [0.26, -0.06, 1.82], cream),
    ...box([-0.21, -0.079, 1.51], [-0.07, -0.072, 1.71], teal),
    ...box([-0.01, -0.079, 1.62], [0.2, -0.072, 1.68], wood),
    ...box([-0.01, -0.079, 1.48], [0.18, -0.072, 1.53], wood),
    ...box([-0.21, -0.079, 1.28], [0.16, -0.072, 1.34], wood),
  ]);
}

function donationBox(): Mesh {
  return pathsideProp([
    ...box([-0.1, -0.1, 0], [0.1, 0.1, 0.8], wood),
    ...box([-0.21, -0.15, 0.7], [0.21, 0.15, 1.57], teal),
    ...box([-0.23, -0.17, 1.57], [0.23, 0.17, 1.67], brass),
    ...box([-0.11, -0.027, 1.67], [0.11, 0.027, 1.69], dark),
    ...box([-0.12, -0.157, 1.03], [0.12, -0.15, 1.36], cream),
    ...box([-0.025, -0.163, 1.09], [0.025, -0.157, 1.3], teal),
    ...box([-0.075, -0.163, 1.16], [0.075, -0.157, 1.23], teal),
  ]);
}

export const ZOO_VIEWING_MODELS = {
  'exhibit-info-sign': infoSign,
  'exhibit-donation-box': donationBox,
};
