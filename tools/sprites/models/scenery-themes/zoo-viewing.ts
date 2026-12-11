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

/** Exhibit Info Sign before it is turned and squashed for scenery; the sign face looks toward -y. */
export function infoSignModel(): Mesh {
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
  return mesh;
}

function infoSign(): Mesh {
  return pathsideProp(infoSignModel());
}

/** Exhibit Donation Box before it is turned and squashed for scenery; the slot face looks toward -y. */
export function donationBoxModel(): Mesh {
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
  return mesh;
}

function donationBox(): Mesh {
  return pathsideProp(donationBoxModel());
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

/**
 * Translucent arched steel-and-mesh Aviary Canopy dome panel (1×1 tile).
 * Uses fine curved structural steel ribs and open woven wire netting with wide transparent gaps
 * so flying birds and strolling guests below remain vividly visible in both WebGL2 and Canvas2D.
 */
function aviaryMeshCanopy(): Mesh {
  const mesh: Mesh = [];
  const half = 0.485;
  const eaveZ = 0.02;
  const domeRise = 0.28;
  const domeZ = (x: number, y: number): number => {
    const nx = x / half;
    const ny = y / half;
    const arch = Math.max(0, 1 - 0.55 * (nx * nx + ny * ny));
    return eaveZ + domeRise * arch;
  };
  // Perimeter eaves tension ring beams so adjacent canopy panels join into a continuous vaulted roof.
  const corners: readonly (readonly [number, number])[] = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = corners[i]!;
    const [x1, y1] = corners[(i + 1) % 4]!;
    mesh.push(
      ...beam([x0, y0, eaveZ], [x1, y1, eaveZ], 0.028, steel),
      ...box([x0 - 0.032, y0 - 0.032, eaveZ - 0.02], [x0 + 0.032, y0 + 0.032, eaveZ + 0.036], dark),
      ...box(
        [x0 - 0.024, y0 - 0.024, eaveZ + 0.032],
        [x0 + 0.024, y0 + 0.024, eaveZ + 0.056],
        brass,
      ),
    );
  }
  // Curved diagonal steel dome ribs rising smoothly from all 4 corners to the central skylight boss.
  const segs = 5;
  for (const [cx, cy] of corners) {
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs;
      const t1 = (s + 1) / segs;
      const x0 = cx * (1 - t0);
      const y0 = cy * (1 - t0);
      const x1 = cx * (1 - t1);
      const y1 = cy * (1 - t1);
      mesh.push(...beam([x0, y0, domeZ(x0, y0)], [x1, y1, domeZ(x1, y1)], 0.022, steel));
    }
  }
  // Subtle curved mid-edge arch ribs along X=0 and Y=0 for crisp conservatory silhouette.
  for (let s = 0; s < segs * 2; s++) {
    const t0 = -1 + (s / (segs * 2)) * 2;
    const t1 = -1 + ((s + 1) / (segs * 2)) * 2;
    const a0 = t0 * half;
    const a1 = t1 * half;
    mesh.push(
      ...beam([a0, 0, domeZ(a0, 0)], [a1, 0, domeZ(a1, 0)], 0.016, steel),
      ...beam([0, a0, domeZ(0, a0)], [0, a1, domeZ(0, a1)], 0.016, steel),
    );
  }
  // Fine airy tensioned wire-mesh lattice strands (wide open transparent windows between strands!).
  for (const frac of [-0.52, 0.52]) {
    const pos = frac * half;
    for (let s = 0; s < 4; s++) {
      const u0 = (-1 + (s / 4) * 2) * half;
      const u1 = (-1 + ((s + 1) / 4) * 2) * half;
      mesh.push(
        ...beam([pos, u0, domeZ(pos, u0)], [pos, u1, domeZ(pos, u1)], 0.01, skyTint),
        ...beam([u0, pos, domeZ(u0, pos)], [u1, pos, domeZ(u1, pos)], 0.01, skyTint),
      );
    }
  }
  // Central skylight crown ring & brass finial boss.
  const apexZ = domeZ(0, 0);
  mesh.push(
    ...cylinder(0, 0, apexZ - 0.02, apexZ + 0.022, 0.075, 0.068, 8, dark),
    ...cylinder(0, 0, apexZ + 0.018, apexZ + 0.048, 0.04, 0.018, 8, brass),
  );
  return mesh;
}

/**
 * Sculpted natural hardwood branching Aviary Perch Tree with mossy stone bird-bath basin,
 * elevated wooden perching limbs, tropical leaf sprays, and hanging fruit enrichment ring.
 */
function aviaryPerchTree(): Mesh {
  const mesh: Mesh = [];
  // Mossy stone circular bird-bath & root planter plinth at the base.
  mesh.push(
    ...cylinder(0, 0, 0, 0.14, 0.34, 0.31, 10, stone),
    ...cylinder(0, 0, 0.12, 0.2, 0.31, 0.27, 10, stone),
    // Sparkling shallow turquoise bird-bath water pool beside the trunk.
    ...cylinder(0.11, -0.08, 0.18, 0.23, 0.15, 0.15, 10, skyTint),
    ...cylinder(0.11, -0.08, 0.21, 0.235, 0.1, 0.1, 8, glassPane),
    // Sculpted gnarled hardwood root flare & main crooked trunk.
    ...beam([-0.14, 0.08, 0.14], [-0.04, 0.04, 0.44], 0.11, wood),
    ...beam([0.05, 0.12, 0.14], [-0.03, 0.04, 0.4], 0.085, trim),
    ...beam([-0.04, 0.04, 0.4], [-0.01, 0.02, 1.05], 0.092, wood),
    ...beam([-0.01, 0.02, 1.0], [0.02, -0.01, 1.52], 0.072, wood),
  );
  // Three graceful forked perching limbs reaching outward at ideal bird-perching height.
  mesh.push(
    // High central-left main perch branch + smooth horizontal wooden perch crossbar.
    ...beam([0.02, -0.01, 1.46], [-0.26, -0.14, 1.72], 0.052, trim),
    ...beam([-0.24, -0.13, 1.7], [0.22, -0.13, 1.7], 0.036, wood),
    // Right-side elevated sun-perch bough.
    ...beam([0.0, 0.01, 1.24], [0.28, 0.16, 1.6], 0.048, trim),
    ...beam([0.28, 0.16, 1.6], [0.35, 0.12, 1.74], 0.034, wood),
    // Mid-level side branch with hanging brass & tropical berry enrichment ring.
    ...beam([-0.02, 0.02, 0.94], [-0.28, 0.18, 1.18], 0.046, trim),
    ...cylinder(-0.24, 0.16, 0.88, 1.16, 0.012, 0.012, 6, dark),
    ...cylinder(-0.24, 0.16, 0.78, 0.89, 0.068, 0.068, 8, brass),
    ...cylinder(-0.24, 0.16, 0.76, 0.84, 0.046, 0.046, 8, berry),
    // Lower resting branch overlooking the bird-bath.
    ...beam([0.01, 0.0, 0.72], [0.22, -0.18, 0.96], 0.044, wood),
  );
  // Crisp sunlit emerald tropical leaf clusters crowning the outer twig tips.
  const leaves: readonly (readonly [number, number, number, number])[] = [
    [-0.29, -0.15, 1.78, 0.11],
    [-0.22, -0.22, 1.84, 0.09],
    [0.34, 0.14, 1.78, 0.12],
    [0.26, 0.22, 1.72, 0.09],
    [-0.3, 0.2, 1.24, 0.1],
    [0.24, -0.2, 1.02, 0.085],
    [0.02, 0.02, 1.82, 0.1],
  ];
  for (const [lx, ly, lz, r] of leaves) {
    mesh.push(...cylinder(lx, ly, lz - r * 0.45, lz + r * 0.55, r * 0.65, r * 1.05, 7, green));
  }
  return pathsideProp(mesh);
}

/**
 * Sculpted 2× Retina Aquarium Bleachers / Splash Zone facing -y (rotated to +x at rotation 0).
 * Three ascending marine-blue stadium tiers, bright blue-and-white front-row "Splash Zone" railing
 * with aquatic wave placard, and a striped ocean-blue & cream shade awning overhead.
 */
function aquariumBleachers(): Mesh {
  const mesh: Mesh = [];
  const halfW = 0.44;
  // Marine concrete & steel stepped stadium deck descending toward the tank edge (-y).
  mesh.push(
    // Ground foundation pad (low in front so pass-through guests stand cleanly in the Splash Zone)
    ...box([-halfW, -0.42, 0], [halfW, 0.44, 0.12], stone),
    // Side concrete stair stringers & blue fascia trim
    ...box([-halfW, -0.34, 0.1], [-halfW + 0.065, 0.44, 0.44], stone),
    ...box([halfW - 0.065, -0.34, 0.1], [halfW, 0.44, 0.44], stone),
    ...box([-halfW, 0.04, 0.42], [-halfW + 0.065, 0.44, 0.96], stone),
    ...box([halfW - 0.065, 0.04, 0.42], [halfW, 0.44, 0.96], stone),
    // Tier 1 (Front-row Splash Zone bench, closest to the tank)
    ...box([-halfW + 0.05, -0.22, 0.12], [halfW - 0.05, -0.02, 0.36], steelLight),
    ...box([-halfW + 0.04, -0.25, 0.34], [halfW - 0.04, -0.01, 0.44], aquaGlass),
    // Tier 2 (Middle stadium tier — vibrant ocean blue)
    ...box([-halfW + 0.05, 0.0, 0.12], [halfW - 0.05, 0.22, 0.68], steel),
    ...box([-halfW + 0.04, -0.02, 0.66], [halfW - 0.04, 0.22, 0.78], marineBlue),
    ...box([-halfW + 0.06, 0.18, 0.78], [halfW - 0.06, 0.24, 0.94], cream),
    // Tier 3 (Top stadium tier — deep marine blue with rear safety rail)
    ...box([-halfW + 0.05, 0.22, 0.12], [halfW - 0.05, 0.43, 1.04], steel),
    ...box([-halfW + 0.04, 0.2, 1.02], [halfW - 0.04, 0.43, 1.15], pipeBlue),
    ...box([-halfW + 0.04, 0.38, 1.15], [halfW - 0.04, 0.44, 1.4], cream),
    ...box([-halfW + 0.04, 0.39, 1.38], [halfW - 0.04, 0.44, 1.46], marineBlue),
  );
  // Central white aisle steps cutting crisply up the tiers.
  mesh.push(
    ...box([-0.08, -0.28, 0.12], [0.08, -0.04, 0.24], cream),
    ...box([-0.08, -0.04, 0.24], [0.08, 0.18, 0.56], cream),
    ...box([-0.08, 0.18, 0.56], [0.08, 0.4, 0.9], cream),
  );
  // Front-row blue-and-white "SPLASH ZONE" safety railing & striped banner along -y tank edge!
  const railY = -0.38;
  for (const px of [-halfW + 0.05, -0.15, 0.15, halfW - 0.05]) {
    mesh.push(
      ...cylinder(px, railY, 0.12, 0.76, 0.024, 0.024, 8, steelLight),
      ...cylinder(px, railY, 0.74, 0.82, 0.032, 0.024, 8, brass),
    );
  }
  mesh.push(
    // Top crisp white handrail & lower safety rail
    ...box([-halfW + 0.04, railY - 0.025, 0.7], [halfW - 0.04, railY + 0.025, 0.78], cream),
    ...box([-halfW + 0.04, railY - 0.02, 0.44], [halfW - 0.04, railY + 0.02, 0.5], pipeBlue),
    // Vibrant blue-and-white front Splash Zone placard panels
    ...box([-halfW + 0.06, railY - 0.035, 0.22], [halfW - 0.06, railY + 0.015, 0.66], marineBlue),
    ...box([-halfW + 0.1, railY - 0.045, 0.3], [halfW - 0.1, railY - 0.025, 0.58], cream),
    // Bold aqua wave stripes across the front Splash Zone sign
    ...box([-0.3, railY - 0.052, 0.46], [0.3, railY - 0.038, 0.53], pipeBlue),
    ...box([-0.26, railY - 0.052, 0.34], [0.26, railY - 0.038, 0.41], aquaGlass),
  );
  // Brushed-steel canopy columns & colorful striped marine shade awning over the upper tiers.
  const eaveBackZ = 2.18;
  const eaveFrontZ = 2.48;
  for (const sx of [-1, 1]) {
    const px = sx * (halfW - 0.05);
    mesh.push(
      ...cylinder(px, 0.38, 1.04, eaveBackZ + 0.06, 0.03, 0.028, 8, steelLight),
      ...beam([px, 0.38, eaveBackZ], [px, -0.18, eaveFrontZ], 0.034, steel),
      ...beam([px, 0.38, 1.64], [px, 0.04, eaveBackZ + 0.16], 0.024, dark),
    );
  }
  // Alternating marine-blue, crisp white, and bright aqua awning stripes + coral accent valance.
  const stripeCount = 6;
  const totalW = halfW * 2 + 0.04;
  const stripeW = totalW / stripeCount;
  const stripeMats = [pipeBlue, cream, aquaGlass, cream, marineBlue, cream] as const;
  for (let i = 0; i < stripeCount; i++) {
    const x0 = -halfW - 0.02 + i * stripeW;
    const x1 = x0 + stripeW;
    const mat = stripeMats[i % stripeMats.length]!;
    mesh.push(
      ...polygon(
        [
          [x0, 0.44, eaveBackZ],
          [x1, 0.44, eaveBackZ],
          [x1, -0.2, eaveFrontZ],
          [x0, -0.2, eaveFrontZ],
        ],
        mat,
      ),
      // Front scalloped valance drop facing the tank
      ...box([x0, -0.22, eaveFrontZ - 0.14], [x1, -0.18, eaveFrontZ + 0.02], mat),
    );
  }
  // Golden brass crest bar along the front eave of the canopy.
  mesh.push(
    ...box(
      [-halfW - 0.02, -0.23, eaveFrontZ - 0.02],
      [halfW + 0.02, -0.18, eaveFrontZ + 0.04],
      brass,
    ),
  );
  return pathsideProp(mesh);
}

/**
 * Sculpted 2× Retina Marine Show Podium facing -y (rotated to +x at rotation 0).
 * Elevated poolside trainer deck with marine-blue lectern, microphone & whistle stand,
 * overflowing fish feeding bucket, and tall aquatic show pennant mast.
 */
function marineShowPodium(): Mesh {
  const mesh: Mesh = [];
  const oy = -0.18;
  // Poolside non-slip trainer stage platform with white-and-blue safety trim & rear step.
  mesh.push(
    ...box([-0.38, oy - 0.22, 0], [0.38, oy + 0.24, 0.18], stone),
    ...box([-0.36, oy - 0.2, 0.16], [0.36, oy + 0.22, 0.28], steelLight),
    // Bright marine-blue & white poolside trim strip along the front edge
    ...box([-0.38, oy - 0.23, 0.18], [0.38, oy - 0.18, 0.29], marineBlue),
    ...box([-0.34, oy - 0.24, 0.22], [0.34, oy - 0.21, 0.27], cream),
    // Rear entry step for the Aquarist
    ...box([-0.2, oy + 0.22, 0], [0.2, oy + 0.34, 0.12], stone),
    // Sculpted ocean-blue trainer lectern cabinet with crisp white front panel & brass wave emblem
    ...box([-0.2, oy - 0.14, 0.28], [0.2, oy + 0.1, 1.12], pipeBlue),
    ...box([-0.22, oy - 0.16, 0.28], [0.22, oy + 0.12, 0.4], dark),
    ...box([-0.23, oy - 0.16, 1.04], [0.23, oy + 0.12, 1.18], cream),
    ...box([-0.14, oy - 0.165, 0.52], [0.14, oy - 0.13, 0.94], cream),
    ...box([-0.1, oy - 0.175, 0.62], [0.1, oy - 0.155, 0.84], aquaGlass),
    ...box([-0.08, oy - 0.182, 0.7], [0.08, oy - 0.165, 0.77], brass),
    // Angled clipboard / show cue sheet on top of lectern
    ...box([-0.16, oy - 0.08, 1.18], [0.14, oy + 0.08, 1.26], marineBlue),
    ...box([-0.12, oy - 0.05, 1.25], [0.1, oy + 0.06, 1.29], cream),
    // Gooseneck microphone & brass whistle/megaphone speaker horn
    ...cylinder(0.15, oy - 0.06, 1.18, 1.62, 0.018, 0.018, 8, dark),
    ...cylinder(0.15, oy - 0.06, 1.58, 1.72, 0.048, 0.026, 10, brass),
    // Silver/brass trainer whistle resting on front rail
    ...cylinder(-0.14, oy - 0.1, 1.18, 1.27, 0.028, 0.022, 8, brass),
    // Stainless-steel & marine-blue fish feeding bucket beside the lectern, brimming with silver fish!
    ...cylinder(0.29, oy + 0.02, 0.28, 0.72, 0.1, 0.13, 10, steelLight),
    ...cylinder(0.29, oy + 0.02, 0.64, 0.72, 0.135, 0.135, 10, marineBlue),
    ...cylinder(0.29, oy + 0.02, 0.7, 0.82, 0.11, 0.085, 8, aquaGlass),
    // Sculpted protruding silver fish tails inside the bucket
    ...box([0.24, oy - 0.02, 0.76], [0.33, oy + 0.04, 0.89], steelLight),
    ...box([0.28, oy + 0.02, 0.78], [0.36, oy + 0.07, 0.91], cream),
    // Tall aquatic show banner mast with vibrant marine-blue & aqua pennant + brass finial
    ...cylinder(-0.29, oy + 0.02, 0.28, 2.58, 0.028, 0.024, 8, steelLight),
    ...cylinder(-0.29, oy + 0.02, 2.54, 2.66, 0.052, 0.024, 10, brass),
    // Dual-tone marine show pennant banner (vivid ocean blue + aqua wave + golden trim)
    ...box([-0.42, oy - 0.03, 1.9], [-0.12, oy + 0.05, 2.44], pipeBlue),
    ...box([-0.39, oy - 0.042, 1.98], [-0.15, oy + 0.062, 2.36], aquaGlass),
    ...box([-0.36, oy - 0.05, 2.1], [-0.18, oy + 0.07, 2.24], cream),
    ...box([-0.42, oy - 0.035, 2.4], [-0.12, oy + 0.055, 2.47], brass),
  );
  return pathsideProp(mesh);
}

export const ZOO_VIEWING_MODELS = {
  'exhibit-info-sign': infoSign,
  'exhibit-donation-box': donationBox,
  'zoo-viewing-pavilion': viewingPavilion,
  'keeper-talk-podium': keeperTalkPodium,
  'aquarium-water-filter': waterFilter,
  'aviary-mesh-canopy': aviaryMeshCanopy,
  'aviary-perch-tree': aviaryPerchTree,
  'aquarium-bleachers': aquariumBleachers,
  'marine-show-podium': marineShowPodium,
};
