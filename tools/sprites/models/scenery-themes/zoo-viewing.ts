import { box, cylinder, mapMesh, material, polygon, rotateMesh } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';

const wood = material(ramp('wood'));
const trim = material(ramp('timber'));
const green = material(ramp('green'));
const dark = material(ramp('animal-slate'));
const cream = material(ramp('animal-ivory'), { levelBias: 1 });
const brass = material(ramp('animal-gold'), { levelBias: 1 });

/** Directional scenery faces +x at rotation zero. */
function pathsideProp(mesh: Mesh): Mesh {
  return rotateMesh(
    mapMesh(mesh, ([x, y, z]) => [x, y, z * 0.34]),
    1,
  );
}

function infoSign(): Mesh {
  const mesh = [
    ...box([-0.3, -0.15, 0], [0.3, 0.13, 0.17], dark),
    ...box([-0.245, -0.04, 0.1], [-0.173, 0.04, 1.75], wood),
    ...box([0.173, -0.04, 0.1], [0.245, 0.04, 1.75], wood),
    ...box([-0.31, -0.08, 1.01], [0.31, 0.058, 1.94], wood),
    ...box([-0.323, -0.09, 1.89], [0.323, 0.069, 1.985], trim),
    ...box([-0.298, -0.095, 0.987], [0.298, 0.059, 1.07], trim),
    ...box([-0.27, -0.099, 1.1], [0.27, -0.08, 1.87], green),
    ...box([-0.249, -0.11, 1.18], [0.249, -0.099, 1.68], cream),
    ...box([-0.216, -0.117, 1.757], [0.19, -0.11, 1.807], brass),
  ];
  const mark = (points: readonly (readonly [number, number])[]) =>
    polygon(
      points.map(([x, z]): Vec3 => [x, -0.118, z]),
      green,
    );
  mesh.push(
    ...mark([
      [-0.221, 1.32],
      [-0.219, 1.49],
      [-0.159, 1.53],
      [-0.098, 1.51],
      [-0.086, 1.41],
      [-0.139, 1.43],
      [-0.151, 1.3],
      [-0.177, 1.3],
      [-0.179, 1.408],
      [-0.202, 1.32],
    ]),
    ...mark([
      [-0.139, 1.48],
      [-0.105, 1.6],
      [-0.056, 1.624],
      [-0.025, 1.58],
      [-0.102, 1.51],
    ]),
  );
  for (const [z, end] of [
    [1.56, 0.209],
    [1.46, 0.21],
    [1.36, 0.164],
    [1.26, 0.186],
  ])
    mesh.push(...box([-0.013, -0.12, z], [end, -0.112, z + 0.035], dark));
  return pathsideProp(mesh);
}

function donationBox(): Mesh {
  const mesh = [
    ...box([-0.156, -0.14, 0], [0.156, 0.14, 0.15], dark),
    ...box([-0.089, -0.084, 0.115], [0.089, 0.084, 0.79], green),
    ...box([-0.22, -0.16, 0.68], [0.22, 0.16, 1.53], green),
    ...box([-0.224, -0.164, 0.69], [0.224, 0.164, 0.8], dark),
    ...box([-0.237, -0.176, 1.49], [0.237, 0.176, 1.586], dark),
    ...box([-0.21, -0.15, 1.58], [0.21, 0.15, 1.65], brass),
    ...box([-0.109, -0.024, 1.65], [0.109, 0.024, 1.665], dark),
    ...box([-0.134, -0.173, 0.943], [0.134, -0.16, 1.393], cream),
    ...cylinder(0, -0.049, 1.665, 1.689, 0.039, 0.039, 8, brass),
  ];
  mesh.push(
    ...polygon(
      [
        [-0.083, -0.181, 1.25],
        [0, -0.181, 1.31],
        [0.083, -0.181, 1.25],
        [0.072, -0.181, 1.12],
        [0, -0.181, 1.043],
        [-0.072, -0.181, 1.12],
      ],
      brass,
    ),
    ...box([-0.011, -0.188, 1.1], [0.011, -0.181, 1.274], green),
    ...box([-0.051, -0.188, 1.163], [0.051, -0.181, 1.204], green),
  );
  return pathsideProp(mesh);
}

export const ZOO_VIEWING_MODELS = {
  'exhibit-info-sign': infoSign,
  'exhibit-donation-box': donationBox,
};
