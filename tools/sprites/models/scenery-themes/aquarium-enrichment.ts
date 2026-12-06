import {
  beam,
  box,
  cylinder,
  material,
  polygon,
  quad,
  rotateX,
  rotateY,
  rotateZ,
} from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ramp } from '../../palette';

const coralPink = material(ramp('pink'), { levelBias: 1 });
const coralPurple = material(ramp('purple'), { levelBias: 1 });
const coralOrange = material(ramp('orange'), { levelBias: 1 });
const coralYellow = material(ramp('yellow'), { levelBias: 1 });
const coralTeal = material(ramp('signal'), { levelBias: 1 });
const coralRed = material(ramp('red'), { levelBias: 1 });
const reefStone = material(ramp('stone'));
const reefSand = material(ramp('paving'));
const darkSlate = material(ramp('animal-slate'));

const kelpDeep = material(ramp('green'));
const kelpSun = material(ramp('grass'), { levelBias: 1 });
const kelpGold = material(ramp('animal-gold'), { levelBias: 1 });

const hullWood = material(ramp('wood'), { finish: 'wood' });
const hullTimber = material(ramp('timber'), { finish: 'wood' });
const hullDark = material(ramp('animal-chestnut'), { finish: 'wood' });
const brass = material(ramp('animal-gold'), { finish: 'metal', levelBias: 1 });
const sailCream = material(ramp('animal-ivory'), { levelBias: 1 });
const glassDark = material(ramp('glass'));

const buoyRed = material(ramp('red'), { levelBias: 1 });
const buoyWhite = material(ramp('white'), { levelBias: 1 });
const buoyBlue = material(ramp('blue'), { levelBias: 1 });
const steel = material(ramp('steel'), { finish: 'metal' });

const TAU = Math.PI * 2;

/** Organic faceted ellipsoid / dome helper for brain corals, reef boulders, and buoy floats. */
function organicDome(
  cx: number,
  cy: number,
  z0: number,
  rx: number,
  ry: number,
  rz: number,
  mat: Material,
  rings = 4,
  segs = 8,
  fullSphere = false,
): Mesh {
  const out: Mesh = [];
  const latMin = fullSphere ? -Math.PI * 0.5 : 0;
  const latMax = Math.PI * 0.5;
  const layers: Vec3[][] = [];
  for (let r = 0; r <= rings; r++) {
    const phi = latMin + (r / rings) * (latMax - latMin);
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    const z = z0 + (fullSphere ? rz + sp * rz : sp * rz);
    const ring: Vec3[] = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * TAU;
      ring.push([cx + Math.cos(a) * rx * cp, cy + Math.sin(a) * ry * cp, Math.max(0, z)]);
    }
    layers.push(ring);
  }
  for (let r = 0; r < rings; r++) {
    const a = layers[r]!;
    const b = layers[r + 1]!;
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      out.push(...quad([a[s]!, a[sn]!, b[sn]!, b[s]!], mat));
    }
  }
  return out;
}

/** Tapered branching staghorn coral limb running from `a` to `b` with rounded tip. */
function coralBranch(a: Vec3, b: Vec3, rBase: number, rTip: number, mat: Material): Mesh {
  const out = beam(a, b, rBase * 2, mat, rBase * 2);
  out.push(
    ...organicDome(
      b[0],
      b[1],
      b[2] - rTip * 0.4,
      rTip * 1.1,
      rTip * 1.1,
      rTip * 1.1,
      mat,
      2,
      6,
      true,
    ),
  );
  return out;
}

// ============================================================================
// 1. CORAL REEF CLUSTER (ID 10081, height = 2, maxZ ~ 0.76)
// ============================================================================
function coralReefCluster(): Mesh {
  const mesh: Mesh = [];

  // Layered limestone reef rock shelf & warm sandy base
  mesh.push(
    ...organicDome(-0.04, 0.02, 0, 0.42, 0.36, 0.16, reefStone, 3, 10),
    ...organicDome(0.16, -0.14, 0, 0.26, 0.22, 0.22, reefSand, 3, 8),
    ...organicDome(-0.2, -0.1, 0, 0.22, 0.2, 0.18, reefStone, 3, 8),
  );

  // Magenta & orchid Staghorn Coral towering antlers (left-back focal)
  const stagBase: Vec3 = [-0.14, -0.06, 0.14];
  const stagBranches: readonly [Vec3, Vec3, number, Material][] = [
    [stagBase, [-0.18, -0.1, 0.56], 0.046, coralPink],
    [[-0.17, -0.09, 0.42], [-0.32, -0.18, 0.68], 0.034, coralPink],
    [[-0.16, -0.08, 0.48], [-0.04, -0.2, 0.74], 0.032, coralPink],
    [stagBase, [-0.28, 0.06, 0.5], 0.04, coralPurple],
    [[-0.24, 0.04, 0.38], [-0.36, 0.15, 0.62], 0.028, coralPurple],
    [stagBase, [-0.02, 0.04, 0.48], 0.038, coralPink],
    [[-0.04, 0.02, 0.36], [0.06, 0.12, 0.64], 0.028, coralPink],
  ];
  for (const [a, b, r, mat] of stagBranches) {
    mesh.push(...coralBranch(a, b, r, r * 0.78, mat));
  }

  // Tangerine & golden ribbed Brain Coral domes (front-right focal)
  mesh.push(
    ...organicDome(0.18, 0.08, 0.06, 0.19, 0.17, 0.21, coralOrange, 4, 10),
    ...organicDome(0.18, 0.08, 0.14, 0.13, 0.11, 0.16, coralYellow, 3, 8),
    ...organicDome(0.28, -0.12, 0.08, 0.12, 0.11, 0.13, coralRed, 3, 8),
  );

  // Teal Sea Fan Coral lacy undulating fronds fanning upright on the right flank
  const fanBase: Vec3 = [0.1, -0.22, 0.16];
  const fanTips: readonly Vec3[] = [
    [0.02, -0.34, 0.6],
    [0.14, -0.34, 0.7],
    [0.26, -0.3, 0.64],
    [0.34, -0.22, 0.5],
  ];
  for (const tip of fanTips) {
    mesh.push(...beam(fanBase, tip, 0.026, coralTeal, 0.022));
  }
  // Delicate lacy sea-fan cross-ribs
  mesh.push(
    ...polygon([fanBase, fanTips[0]!, fanTips[1]!, [0.1, -0.28, 0.44]], coralTeal),
    ...polygon([fanBase, fanTips[1]!, fanTips[2]!, [0.22, -0.26, 0.42]], coralTeal),
    ...polygon([fanBase, fanTips[2]!, fanTips[3]!, [0.26, -0.22, 0.34]], coralTeal),
  );

  // Clustered Sea Anemones with sunny golden & crimson polyp tentacles nestled in front
  const anemoneCenters: readonly [number, number, number, Material][] = [
    [-0.08, 0.24, 0.08, coralYellow],
    [-0.24, 0.22, 0.06, coralRed],
    [0.04, 0.28, 0.06, coralPink],
  ];
  for (const [ax, ay, az, tipMat] of anemoneCenters) {
    mesh.push(...cylinder(ax, ay, az, az + 0.07, 0.055, 0.068, 8, coralPurple));
    for (let t = 0; t < 6; t++) {
      const a = (t / 6) * TAU;
      mesh.push(
        ...beam(
          [ax + Math.cos(a) * 0.025, ay + Math.sin(a) * 0.025, az + 0.06],
          [ax + Math.cos(a) * 0.08, ay + Math.sin(a) * 0.08, az + 0.17],
          0.02,
          tipMat,
        ),
      );
    }
  }

  return mesh;
}

// ============================================================================
// 2. KELP FOREST (ID 10082, height = 3, maxZ ~ 1.18)
// ============================================================================
function kelpForest(): Mesh {
  const mesh: Mesh = [];

  // Mossy rocky holdfast reef boulders anchoring the kelp stalks
  mesh.push(
    ...organicDome(0, 0, 0, 0.38, 0.34, 0.13, reefStone, 3, 10),
    ...organicDome(-0.18, 0.14, 0, 0.2, 0.18, 0.15, darkSlate, 3, 8),
    ...organicDome(0.2, -0.12, 0, 0.22, 0.18, 0.14, reefSand, 3, 8),
  );

  // 7 graceful swaying kelp stipes rising through the water column with ruffled leaf blades & golden gas bladders!
  const stalks: readonly {
    x: number;
    y: number;
    h: number;
    swayX: number;
    swayY: number;
    phase: number;
    bright: boolean;
  }[] = [
    { x: -0.04, y: -0.04, h: 1.18, swayX: 0.14, swayY: 0.06, phase: 0.0, bright: true },
    { x: -0.2, y: -0.14, h: 1.06, swayX: 0.12, swayY: 0.08, phase: 1.1, bright: false },
    { x: 0.16, y: -0.1, h: 1.12, swayX: 0.13, swayY: -0.05, phase: 2.2, bright: true },
    { x: -0.18, y: 0.16, h: 0.96, swayX: 0.11, swayY: 0.05, phase: 0.6, bright: true },
    { x: 0.2, y: 0.15, h: 0.9, swayX: 0.12, swayY: -0.07, phase: 1.8, bright: false },
    { x: 0.02, y: 0.22, h: 0.84, swayX: 0.1, swayY: 0.04, phase: 2.8, bright: true },
    { x: 0.04, y: -0.24, h: 0.88, swayX: 0.11, swayY: -0.04, phase: 3.4, bright: false },
  ];

  for (const s of stalks) {
    const segs = 6;
    const mat = s.bright ? kelpSun : kelpDeep;
    const pts: Vec3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const wave = Math.sin(t * Math.PI * 1.35 + s.phase) * 0.06 * t;
      const px = Math.max(-0.42, Math.min(0.42, s.x + s.swayX * t * t + wave));
      const py = Math.max(-0.42, Math.min(0.42, s.y + s.swayY * t + wave * 0.5));
      pts.push([px, py, 0.08 + t * (s.h - 0.08)]);
    }
    for (let i = 0; i < segs; i++) {
      mesh.push(...beam(pts[i]!, pts[i + 1]!, 0.024, kelpDeep));
      // Alternating ruffled kelp leaf blades + sunny gas bladder (pneumatocyst)
      if (i >= 1) {
        const p = pts[i]!;
        const side = i % 2 === 0 ? 1 : -1;
        const angle = s.phase + i * 1.15;
        const dx = Math.cos(angle) * 0.14 * side;
        const dy = Math.sin(angle) * 0.14 * side;
        const tipX = Math.max(-0.45, Math.min(0.45, p[0] + dx));
        const tipY = Math.max(-0.45, Math.min(0.45, p[1] + dy));
        const tipZ = Math.min(s.h, p[2] + 0.12);
        const midX = (p[0] + tipX) * 0.5;
        const midY = (p[1] + tipY) * 0.5;
        const midZ = (p[2] + tipZ) * 0.5;
        // Broad ruffled kelp frond diamond
        mesh.push(
          ...polygon(
            [
              p,
              [midX - dy * 0.22, midY + dx * 0.22, midZ + 0.035],
              [tipX, tipY, tipZ],
              [midX + dy * 0.22, midY - dx * 0.22, midZ - 0.025],
            ],
            mat,
          ),
          // Golden-olive gas bladder bulb at blade base
          ...organicDome(
            p[0] + dx * 0.16,
            p[1] + dy * 0.16,
            p[2] - 0.015,
            0.022,
            0.022,
            0.024,
            kelpGold,
            2,
            5,
            true,
          ),
        );
      }
    }
  }

  return mesh;
}

// ============================================================================
// 3. SUNKEN SHIPWRECK (ID 10083, height = 3, maxZ ~ 1.18)
// ============================================================================
function sunkenShipwreck(): Mesh {
  const mesh: Mesh = [];

  // Sandy seabed drift & mossy keel boulders
  mesh.push(
    ...organicDome(0.02, 0.04, 0, 0.44, 0.36, 0.12, reefSand, 3, 10),
    ...organicDome(-0.26, -0.18, 0, 0.18, 0.16, 0.14, reefStone, 3, 8),
  );

  // Tilted weathered wooden galleon bow section (facing +x, angled gracefully upward & listing slightly!)
  const hull: Mesh = [];
  // Keel timber beam
  hull.push(...box([-0.34, -0.05, 0.04], [0.24, 0.05, 0.12], hullDark));

  // Tapered starboard & port planked hull walls converging to a dramatic pointed ship's prow!
  for (const side of [-1, 1] as const) {
    // Lower hull planking
    hull.push(
      ...quad(
        [
          [-0.32, side * 0.22, 0.08],
          [0.08, side * 0.2, 0.08],
          [0.08, side * 0.24, 0.34],
          [-0.32, side * 0.26, 0.28],
        ],
        hullWood,
      ),
      // Tapered prow hull cheek converging to stempost at x = 0.32
      ...quad(
        [
          [0.08, side * 0.2, 0.08],
          [0.32, side * 0.02, 0.16],
          [0.36, side * 0.02, 0.44],
          [0.08, side * 0.24, 0.34],
        ],
        hullWood,
      ),
      // Gunwale rail cap & weathered trim
      ...beam([-0.32, side * 0.25, 0.29], [0.08, side * 0.24, 0.35], 0.048, hullTimber),
      ...beam([0.08, side * 0.24, 0.35], [0.36, side * 0.02, 0.45], 0.048, hullTimber),
      // Exposed broken hull ribs sticking out of the split stern!
      ...beam([-0.32, side * 0.22, 0.08], [-0.36, side * 0.25, 0.38], 0.032, hullDark),
      ...beam([-0.22, side * 0.22, 0.08], [-0.24, side * 0.25, 0.4], 0.03, hullDark),
      ...beam([-0.1, side * 0.22, 0.08], [-0.1, side * 0.25, 0.39], 0.03, hullDark),
    );
    // Brass-rimmed porthole on each side of the hull
    hull.push(
      ...box([0.0, side * 0.22, 0.18], [0.1, side * 0.265, 0.28], brass),
      ...box([0.02, side * 0.23, 0.2], [0.08, side * 0.275, 0.26], glassDark),
    );
  }
  // Sloped weathered planked foredeck & bow stempost
  hull.push(
    ...polygon(
      [
        [-0.24, -0.22, 0.24],
        [0.08, -0.21, 0.28],
        [0.32, 0, 0.37],
        [0.08, 0.21, 0.28],
        [-0.24, 0.22, 0.24],
      ],
      hullTimber,
    ),
    // Bold angled bowsprit spar jutting forward from the prow
    ...beam([0.22, 0, 0.36], [0.46, 0, 0.56], 0.044, hullTimber),
    ...beam([0.28, 0, 0.14], [0.36, 0, 0.46], 0.052, hullDark),
  );

  // Broken mainmast rising dramatically to z = 1.18 with tilted yardarm & tattered cream sail!
  hull.push(
    ...beam([-0.04, 0, 0.12], [-0.08, -0.04, 1.16], 0.068, hullWood),
    // Crow's nest wooden rim collar
    ...cylinder(-0.068, -0.028, 0.84, 0.91, 0.105, 0.12, 8, hullTimber),
    // Tilted cracked cross-yardarm
    ...beam([-0.07, -0.34, 0.72], [-0.06, 0.28, 0.92], 0.04, hullTimber),
    // Tattered ivory sail cloth draping off the broken yardarm
    ...polygon(
      [
        [-0.04, -0.28, 0.74],
        [-0.04, 0.22, 0.9],
        [0.08, 0.14, 0.58],
        [0.04, -0.06, 0.64],
        [0.06, -0.22, 0.52],
      ],
      sailCream,
    ),
  );

  // List the whole shipwreck slightly (dramatic sunken angle) while keeping z >= 0 and maxZ <= 1.18
  const tiltedHull = rotateX(rotateY(hull, -0.08, 0, 0.24), 0.11, 0, 0.2);
  for (const tri of tiltedHull) {
    mesh.push({
      material: tri.material,
      v: tri.v.map(([x, y, z]): Vec3 => [
        Math.max(-0.46, Math.min(0.46, x)),
        Math.max(-0.46, Math.min(0.46, y)),
        Math.max(0.01, Math.min(1.18, z)),
      ]) as [Vec3, Vec3, Vec3],
    });
  }

  // Marine life colonizing the wreck: vibrant coral patch, kelp tuft & sunken brass treasure chest!
  mesh.push(
    ...coralBranch([0.16, 0.22, 0.14], [0.24, 0.34, 0.38], 0.032, 0.025, coralPink),
    ...coralBranch([0.18, 0.24, 0.24], [0.3, 0.26, 0.44], 0.025, 0.02, coralTeal),
    ...beam([-0.24, 0.2, 0.1], [-0.32, 0.32, 0.42], 0.024, kelpSun),
    // Half-buried weathered treasure chest with brass bands beside the bow!
    ...rotateZ(box([0.14, -0.36, 0.02], [0.34, -0.22, 0.16], hullDark), 0.3, 0.24, -0.29),
    ...rotateZ(box([0.15, -0.365, 0.12], [0.33, -0.215, 0.17], brass), 0.3, 0.24, -0.29),
  );

  return mesh;
}

// ============================================================================
// 4. DOLPHIN JUMP RING BUOY (ID 10084, height = 2, maxZ ~ 0.78, aquatic: 'surface')
// ============================================================================
function dolphinJumpRing(): Mesh {
  const mesh: Mesh = [];

  // Twin anchored crimson-and-white floating pontoon buoys resting on the waterline (z = 0..0.11)
  for (const side of [-1, 1] as const) {
    mesh.push(
      ...organicDome(0, side * 0.32, 0.0, 0.16, 0.11, 0.095, buoyRed, 3, 10),
      ...organicDome(0, side * 0.32, 0.04, 0.12, 0.085, 0.075, buoyWhite, 3, 8),
      // Brass clamp collar holding the vertical jump ring stanchion
      ...cylinder(0, side * 0.32, 0.07, 0.15, 0.048, 0.042, 8, brass),
    );
  }
  // Marine-blue cross-stabilizer floating bar & underwater tether collar
  mesh.push(
    ...box([-0.04, -0.32, 0.02], [0.04, 0.32, 0.07], buoyBlue),
    ...cylinder(0, 0, 0.0, 0.09, 0.06, 0.05, 8, steel),
    // Bright crimson & white marker flags on the outer pontoon floats
    ...cylinder(0, -0.36, 0.08, 0.28, 0.015, 0.014, 6, steel),
    ...box([-0.01, -0.45, 0.19], [0.02, -0.36, 0.27], buoyRed),
    ...cylinder(0, 0.36, 0.08, 0.28, 0.015, 0.014, 6, steel),
    ...box([-0.01, 0.36, 0.19], [0.02, 0.45, 0.27], buoyRed),
  );

  // Bold circular crimson-and-white candy-striped acrobatic Jump Ring arching above the water!
  // Oriented in the Y-Z plane (facing +x so marine mammals leap cleanly through along +x/-x!)
  const ringR = 0.33;
  const centerZ = 0.41;
  const segs = 16;
  const tubeThickness = 0.072;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * TAU;
    const a1 = ((i + 1) / segs) * TAU;
    const p0: Vec3 = [0, Math.cos(a0) * ringR, centerZ + Math.sin(a0) * ringR];
    const p1: Vec3 = [0, Math.cos(a1) * ringR, centerZ + Math.sin(a1) * ringR];
    const mat = i % 2 === 0 ? buoyRed : buoyWhite;
    mesh.push(...beam(p0, p1, tubeThickness, mat, tubeThickness));
  }
  // Top brass crest medallion at the apex of the hoop (z <= 0.78)
  mesh.push(...box([-0.045, -0.045, 0.72], [0.045, 0.045, 0.78], brass));

  return mesh;
}

export const AQUARIUM_ENRICHMENT_MODELS = {
  'coral-reef-cluster': coralReefCluster,
  'kelp-forest': kelpForest,
  'sunken-shipwreck': sunkenShipwreck,
  'dolphin-jump-ring': dolphinJumpRing,
};
