import { beam, box, cylinder, mapMesh, material, polygon, rotateMesh } from '../../mesh';
import type { Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';

const wood = material(ramp('wood'));
const trim = material(ramp('timber'));
const green = material(ramp('green'));
const dark = material(ramp('animal-slate'));
const steel = material(ramp('steel'));
const glassPane = material(ramp('foam'), { levelBias: 1 });
const skyTint = material(ramp('glass'), { levelBias: 1 });
const cream = material(ramp('animal-ivory'), { levelBias: 1 });
const brass = material(ramp('animal-gold'), { levelBias: 1 });
const stone = material(ramp('stone'));
const berry = material(ramp('red'));
const steelLight = material(ramp('steel'), { levelBias: 1 });
const marineBlue = material(ramp('signal'));
const aquaGlass = material(ramp('foam'), { levelBias: 1 });
const pipeBlue = material(ramp('blue'));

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

/** Glass-roofed steel & timber Viewing Gallery Pavilion that spans over a perimeter footpath. */
function viewingPavilion(): Mesh {
  const mesh: Mesh = [];
  const cx = 0.42;
  const cy = 0.42;
  const eaveZ = 1.92;
  const ridgeZ = 2.42;
  // Four corner columns on dressed stone plinths, leaving the interior path completely unobstructed.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const px = sx * cx;
      const py = sy * cy;
      mesh.push(
        ...box([px - 0.065, py - 0.065, 0], [px + 0.065, py + 0.065, 0.22], stone),
        ...box([px - 0.04, py - 0.04, 0.2], [px + 0.04, py + 0.04, eaveZ], dark),
        ...box(
          [px - 0.055, py - 0.055, eaveZ - 0.08],
          [px + 0.055, py + 0.055, eaveZ + 0.02],
          brass,
        ),
      );
    }
  }
  // Perimeter fascia beams around the canopy eave.
  mesh.push(
    ...box([-cx - 0.06, -cy - 0.05, eaveZ - 0.05], [cx + 0.06, -cy + 0.05, eaveZ + 0.07], trim),
    ...box([-cx - 0.06, cy - 0.05, eaveZ - 0.05], [cx + 0.06, cy + 0.05, eaveZ + 0.07], trim),
    ...box([-cx - 0.05, -cy - 0.06, eaveZ - 0.05], [-cx + 0.05, cy + 0.06, eaveZ + 0.07], trim),
    ...box([cx - 0.05, -cy - 0.06, eaveZ - 0.05], [cx + 0.05, cy + 0.06, eaveZ + 0.07], trim),
    // Ridge beam & skylight rafters.
    ...box([-cx - 0.04, -0.045, ridgeZ - 0.04], [cx + 0.04, 0.045, ridgeZ + 0.06], dark),
  );
  // Sloped glass skylight panes on both sides of the ridge.
  mesh.push(
    ...polygon(
      [
        [-cx - 0.04, -cy - 0.04, eaveZ + 0.05],
        [cx + 0.04, -cy - 0.04, eaveZ + 0.05],
        [cx + 0.04, -0.03, ridgeZ + 0.03],
        [-cx - 0.04, -0.03, ridgeZ + 0.03],
      ],
      skyTint,
    ),
    ...polygon(
      [
        [-cx - 0.04, 0.03, ridgeZ + 0.03],
        [cx + 0.04, 0.03, ridgeZ + 0.03],
        [cx + 0.04, cy + 0.04, eaveZ + 0.05],
        [-cx - 0.04, cy + 0.04, eaveZ + 0.05],
      ],
      glassPane,
    ),
  );
  // Structural glass mullions across the skylight canopy.
  for (const x of [-cx, -0.14, 0.14, cx]) {
    mesh.push(
      ...beam([x, -cy - 0.03, eaveZ + 0.06], [x, 0, ridgeZ + 0.04], 0.038, steel),
      ...beam([x, cy + 0.03, eaveZ + 0.06], [x, 0, ridgeZ + 0.04], 0.038, steel),
    );
  }
  // Exhibit-facing viewing leaning rail along -y (rotated to +x by pathsideProp) with brass plaque.
  mesh.push(
    ...box([-cx + 0.04, -cy - 0.03, 0.68], [cx - 0.04, -cy + 0.03, 0.77], wood),
    ...box([-cx + 0.04, -cy - 0.02, 0.34], [cx - 0.04, -cy + 0.02, 0.4], dark),
    ...box([-0.16, -cy - 0.045, 0.56], [0.16, -cy + 0.04, 0.78], green),
    ...box([-0.12, -cy - 0.055, 0.61], [0.12, -cy - 0.04, 0.73], cream),
  );
  return pathsideProp(mesh);
}

/** Sculpted Keeper Talk Podium & Feeding Point placed neatly at the edge of an exhibit footpath. */
function keeperTalkPodium(): Mesh {
  const mesh: Mesh = [];
  // Offset slightly toward the exhibit-facing edge (-y before pathsideProp rotation) so guests gather freely behind it.
  const oy = -0.22;
  // Base plinth & carved emerald/timber lectern cabinet.
  mesh.push(
    ...box([-0.24, oy - 0.16, 0], [0.24, oy + 0.16, 0.14], stone),
    ...box([-0.18, oy - 0.12, 0.12], [0.18, oy + 0.12, 1.05], green),
    ...box([-0.2, oy - 0.13, 0.12], [0.2, oy + 0.13, 0.24], wood),
    ...box([-0.2, oy - 0.13, 0.94], [0.2, oy + 0.13, 1.08], trim),
    // Front wildlife emblem plaque on podium face.
    ...box([-0.12, oy - 0.14, 0.46], [0.12, oy - 0.12, 0.82], cream),
    ...box([-0.08, oy - 0.15, 0.56], [0.08, oy - 0.135, 0.74], brass),
    // Angled speaking desk top & open field guide.
    ...box([-0.24, oy - 0.16, 1.06], [0.24, oy + 0.15, 1.18], wood),
    ...box([-0.15, oy - 0.08, 1.17], [0.15, oy + 0.09, 1.24], cream),
    // Gooseneck microphone & brass speaker horn.
    ...cylinder(0.14, oy - 0.04, 1.18, 1.54, 0.018, 0.018, 6, dark),
    ...cylinder(0.14, oy - 0.04, 1.5, 1.62, 0.042, 0.028, 8, brass),
    // Tall speaker/feeding-schedule mast beside the podium with emerald pennant sign & brass finial.
    ...cylinder(-0.22, oy, 0.12, 2.48, 0.026, 0.024, 8, dark),
    ...cylinder(-0.22, oy, 2.44, 2.54, 0.045, 0.022, 8, brass),
    ...box([-0.34, oy - 0.035, 1.92], [-0.08, oy + 0.035, 2.34], green),
    ...box([-0.31, oy - 0.045, 1.98], [-0.11, oy + 0.045, 2.28], brass),
    // Small feeding treat bucket on the ground beside the podium.
    ...cylinder(0.28, oy + 0.04, 0.02, 0.44, 0.09, 0.12, 8, trim),
    ...cylinder(0.28, oy + 0.04, 0.4, 0.5, 0.095, 0.075, 8, berry),
  );
  return pathsideProp(mesh);
}

function waterFilter(): Mesh {
  // Crisp 2x Retina marine bio-filtration & high-pressure pump unit on a concrete plinth.
  const mesh: Mesh = [
    // Heavy marine concrete pad & steel frame skid
    ...box([-0.38, -0.34, 0], [0.38, 0.34, 0.16], dark),
    ...box([-0.34, -0.3, 0.16], [0.34, 0.3, 0.24], steelLight),
    // Primary brushed stainless-steel cylindrical pressure vessel + domed cap + collar rings
    ...cylinder(-0.11, 0.02, 0.22, 1.56, 0.19, 0.19, 12, steelLight),
    ...cylinder(-0.11, 0.02, 1.54, 1.72, 0.17, 0.1, 12, marineBlue),
    ...cylinder(-0.11, 0.02, 1.7, 1.82, 0.075, 0.075, 10, brass),
    // Ribbed reinforcement bands around the filter drum
    ...cylinder(-0.11, 0.02, 0.56, 0.64, 0.205, 0.205, 12, dark),
    ...cylinder(-0.11, 0.02, 1.14, 1.22, 0.205, 0.205, 12, dark),
    // Secondary crystal-blue sight-glass clarity column showing clean turquoise flow!
    ...cylinder(0.18, -0.06, 0.34, 1.32, 0.105, 0.105, 10, aquaGlass),
    ...cylinder(0.18, -0.06, 0.24, 0.36, 0.125, 0.125, 10, dark),
    ...cylinder(0.18, -0.06, 1.3, 1.42, 0.125, 0.125, 10, dark),
    ...cylinder(0.18, -0.06, 0.52, 1.18, 0.088, 0.088, 10, marineBlue),
    // Blue-anodized intake & return manifold piping bridging vessel, sight-glass, and pump
    ...box([-0.14, -0.18, 1.36], [0.22, -0.04, 1.46], pipeBlue),
    ...box([-0.14, -0.18, 0.38], [0.22, -0.04, 0.48], pipeBlue),
    // Side electric impeller pump motor & cooling fins
    ...box([0.08, 0.1, 0.24], [0.32, 0.28, 0.68], pipeBlue),
    ...box([0.1, 0.12, 0.68], [0.3, 0.26, 0.78], dark),
    // Control panel & bright brass pressure gauge dial on the front face
    ...box([-0.24, -0.25, 0.78], [0.02, -0.17, 1.12], dark),
    ...box([-0.21, -0.265, 0.86], [-0.01, -0.24, 1.04], cream),
    ...box([-0.19, -0.275, 0.99], [-0.09, -0.255, 1.03], green),
    ...cylinder(0.02, -0.21, 1.44, 1.56, 0.06, 0.06, 8, brass),
  ];
  return pathsideProp(mesh);
}

export const ZOO_VIEWING_MODELS = {
  'exhibit-info-sign': infoSign,
  'exhibit-donation-box': donationBox,
  'zoo-viewing-pavilion': viewingPavilion,
  'keeper-talk-podium': keeperTalkPodium,
  'aquarium-water-filter': waterFilter,
};
