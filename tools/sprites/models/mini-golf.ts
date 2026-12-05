import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { PieceId } from '../../../src/sim/track/catalog';
import { beam, box, cylinder, loft, material, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { offsetPoint, pieceFrames, toLevels } from './coaster';
import { xCylinder, yCylinder } from './transport-track';

const paint = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const grass = paint('grass', { finish: 'masonry' });
const feltBright = paint('grass', { finish: 'masonry', levelBias: 1 });
const turfDark = paint('green', { finish: 'masonry' });
const white = paint('white', { finish: 'paint' });
const ballBright = paint('white', { fixedLevel: 4 });
const cream = paint('animal-ivory', { finish: 'paint' });
const red = paint('red', { finish: 'paint' });
const amber = paint('yellow', { finish: 'paint' });
const brass = paint('yellow', { finish: 'metal' });
const blue = paint('blue', { finish: 'paint' });
const water = paint('blue', { finish: 'glass' });
const foam = paint('foam', { finish: 'paint' });
const timber = paint('timber', { finish: 'wood' });
const wood = paint('wood', { finish: 'wood' });
const stone = paint('stone', { finish: 'masonry' });
const steel = paint('steel', { finish: 'metal' });
const iron = paint('gloom', { finish: 'metal' });
const rubber = paint('gloom', { finish: 'masonry' });
const skin = paint('skin', { finish: 'paint' });

/** Dark rubber tee-off mat with twin white/yellow tee markers centered at (cx, cy). */
function teeMat(cx: number, cy: number, z = 0.042): Mesh {
  return [
    ...box([cx - 0.075, cy - 0.12, z], [cx + 0.075, cy + 0.12, z + 0.012], rubber),
    ...cylinder(cx, cy - 0.085, z + 0.01, z + 0.032, 0.018, 0.014, 7, white),
    ...cylinder(cx, cy + 0.085, z + 0.01, z + 0.032, 0.018, 0.014, 7, white),
    ...cylinder(cx, cy, z + 0.012, z + 0.022, 0.012, 0.01, 6, amber),
  ];
}

/** Crisp white-rimmed putting cup with dark hole, tall fiberglass pin, and fluttering red pennant. */
function cupAndFlag(cx: number, cy: number, z = 0.042, pennantMat: Material = red): Mesh {
  return [
    // Subtle lighter collar ring + white cup liner + dark cup hole
    ...cylinder(cx, cy, z - 0.002, z + 0.006, 0.085, 0.085, 12, feltBright),
    ...cylinder(cx, cy, z, z + 0.012, 0.044, 0.044, 10, white),
    ...cylinder(cx, cy, z + 0.004, z + 0.015, 0.031, 0.031, 10, rubber),
    // Tall white fiberglass flagstick + brass finial + fluttering triangular red pennant
    ...beam([cx, cy, z + 0.005], [cx, cy, z + 0.31], 0.012, white),
    ...cylinder(cx, cy, z + 0.305, z + 0.326, 0.016, 0.01, 6, brass),
    ...polygon(
      [
        [cx, cy, z + 0.215],
        [cx, cy, z + 0.306],
        [cx + 0.135, cy + 0.02, z + 0.262],
      ],
      pennantMat,
    ),
    ...polygon(
      [
        [cx, cy, z + 0.306],
        [cx, cy, z + 0.215],
        [cx + 0.135, cy + 0.02, z + 0.262],
      ],
      pennantMat,
    ),
  ];
}

/** Small decorative white corner rail post with cap. */
function railPost(x: number, y: number, z = 0.042): Mesh {
  return [
    ...box([x - 0.022, y - 0.022, z - 0.012], [x + 0.022, y + 0.022, z + 0.044], white),
    ...box([x - 0.026, y - 0.026, z + 0.042], [x + 0.026, y + 0.026, z + 0.052], timber),
  ];
}

/** Framed straight putting green slab with timber outer skirt and crisp white wooden bumper rails. */
function framedStraightBase(x0: number, x1: number, halfW = 0.28, zTop = 0.042): Mesh {
  const mesh: Mesh = [
    // Subtle dark timber foundation skirt & bright emerald felt turf
    ...box([x0, -halfW - 0.025, 0.0], [x1, halfW + 0.025, 0.022], timber),
    ...box([x0, -halfW, 0.016], [x1, halfW, zTop], grass),
    // Crisp darker green apron border strips & bright central putting lane
    ...box([x0, -halfW + 0.015, zTop - 0.004], [x1, -halfW + 0.055, zTop + 0.004], turfDark),
    ...box([x0, halfW - 0.055, zTop - 0.004], [x1, halfW - 0.015, zTop + 0.004], turfDark),
    ...box([x0 + 0.02, -0.09, zTop - 0.003], [x1 - 0.02, 0.09, zTop + 0.003], feltBright),
    // Crisp white wooden perimeter bumper rails along both sides
    ...box([x0, -halfW - 0.02, zTop - 0.008], [x1, -halfW + 0.014, zTop + 0.036], white),
    ...box([x0, halfW - 0.014, zTop - 0.008], [x1, halfW + 0.02, zTop + 0.036], white),
  ];
  return mesh;
}

/** Hole A (Straight Green): Classic framed putting fairway with tee mat, rails, cup & red flag. */
function holeAStraight(): Mesh {
  return [
    ...framedStraightBase(-0.5, 0.5, 0.29),
    ...railPost(-0.44, -0.29),
    ...railPost(-0.44, 0.29),
    ...railPost(0.44, -0.29),
    ...railPost(0.44, 0.29),
    // Decorative small timber flower planters tucked outside the rails
    ...box([-0.08, -0.35, 0.0], [0.08, -0.3, 0.052], wood),
    ...cylinder(0, -0.325, 0.045, 0.082, 0.032, 0.024, 7, turfDark),
    ...cylinder(0, -0.325, 0.078, 0.094, 0.016, 0.012, 6, red),
    ...teeMat(-0.3, 0),
    ...cupAndFlag(0.26, 0),
  ];
}

/**
 * Hole B (Dogleg / L-Bend): 90-degree right-turning putting hole across (0,0), (1,0), (1,1)
 * with a bold 45-degree angled red-and-white bank bumper wall and corner cup.
 */
function holeBDogleg(): Mesh {
  const mesh: Mesh = [
    // Entry leg in (0,0): x in [-0.5, +0.5], y in [-0.28, +0.28]
    ...framedStraightBase(-0.5, 0.5, 0.28),
    ...railPost(-0.44, -0.28),
    ...railPost(-0.44, 0.28),
    ...teeMat(-0.28, 0),

    // Corner green in (1,0): x in [0.5, 1.3], y in [-0.28, 0.5]
    ...box([0.5, -0.305, 0.0], [1.31, 0.5, 0.022], timber),
    ...box([0.5, -0.28, 0.016], [1.29, 0.5, 0.042], grass),
    ...box([0.5, -0.09, 0.039], [1.06, 0.09, 0.045], feltBright),
    ...box([0.91, -0.06, 0.039], [1.09, 0.5, 0.045], feltBright),
    // Outer north rail up to the angled bumper wall & outer east rail below the bumper
    ...box([0.5, -0.3, 0.034], [0.92, -0.265, 0.078], white),
    ...box([1.265, 0.1, 0.034], [1.3, 0.5, 0.078], white),
    // Inner corner white L-rail wrapping from (0.5, 0.28) to (0.72, 0.28) to (0.72, 0.5)
    ...box([0.5, 0.265, 0.034], [0.735, 0.3, 0.078], white),
    ...box([0.7, 0.265, 0.034], [0.735, 0.5, 0.078], white),
    ...railPost(0.715, 0.285),

    // Signature 45-degree angled bank bumper wall across the NE corner of (1,0)
    // Alternating crimson-red and bright white bank cushions for crisp visual rebound!
    ...beam([0.88, -0.29, 0.065], [1.29, 0.12, 0.065], 0.068, wood, 0.062),
    ...beam([0.87, -0.28, 0.072], [0.98, -0.17, 0.072], 0.052, red, 0.056),
    ...beam([0.98, -0.17, 0.072], [1.08, -0.07, 0.072], 0.052, white, 0.056),
    ...beam([1.08, -0.07, 0.072], [1.18, 0.03, 0.072], 0.052, red, 0.056),
    ...beam([1.18, 0.03, 0.072], [1.28, 0.13, 0.072], 0.052, white, 0.056),
    // Brass-topped corner bumper anchor posts
    ...cylinder(0.89, -0.28, 0.04, 0.125, 0.028, 0.024, 8, timber),
    ...cylinder(0.89, -0.28, 0.122, 0.14, 0.032, 0.018, 8, brass),
    ...cylinder(1.28, 0.11, 0.04, 0.125, 0.028, 0.024, 8, timber),
    ...cylinder(1.28, 0.11, 0.122, 0.14, 0.032, 0.018, 8, brass),

    // Exit green in (1,1): x in [0.72, 1.28], y in [0.5, 1.5]
    ...box([0.695, 0.5, 0.0], [1.305, 1.5, 0.022], timber),
    ...box([0.72, 0.5, 0.016], [1.28, 1.5, 0.042], grass),
    ...box([0.735, 0.5, 0.038], [0.775, 1.5, 0.046], turfDark),
    ...box([1.225, 0.5, 0.038], [1.265, 1.5, 0.046], turfDark),
    ...box([0.91, 0.5, 0.039], [1.09, 1.44, 0.045], feltBright),
    ...box([0.7, 0.5, 0.034], [0.735, 1.5, 0.078], white),
    ...box([1.265, 0.5, 0.034], [1.3, 1.5, 0.078], white),
    ...railPost(0.715, 1.44),
    ...railPost(1.285, 1.44),
    ...cupAndFlag(1.0, 1.18),
  ];
  return mesh;
}

/** Hole C (Hill / Mound): 2-tile fairway with a sculpted raised emerald turf hump and contoured rails. */
function holeCHill(): Mesh {
  const mesh: Mesh = [
    // Flat entry apron & flat exit green
    ...framedStraightBase(-0.5, -0.02, 0.29),
    ...framedStraightBase(1.02, 1.5, 0.29),
    ...railPost(-0.44, -0.29),
    ...railPost(-0.44, 0.29),
    ...railPost(1.44, -0.29),
    ...railPost(1.44, 0.29),
    ...teeMat(-0.3, 0),
    ...cupAndFlag(1.26, 0),
  ];

  // Smooth sculpted raised turf mound from x = -0.02 to x = +1.02, cresting at x = +0.50 (z = 0.205)
  const samples = 10;
  const xStart = -0.02;
  const xEnd = 1.02;
  const halfW = 0.29;
  const hillZ = (u: number): number => 0.042 + 0.162 * Math.sin(u * Math.PI) ** 1.35;

  const section = (x: number, z: number): Vec3[] => [
    [x, -halfW - 0.02, 0.0],
    [x, -halfW, z],
    [x, -0.14, z + 0.008],
    [x, 0.14, z + 0.008],
    [x, halfW, z],
    [x, halfW + 0.02, 0.0],
  ];

  let prevX = xStart;
  let prevZ = hillZ(0);
  let prevSec = section(prevX, prevZ);
  for (let i = 1; i <= samples; i++) {
    const u = i / samples;
    const x = xStart + (xEnd - xStart) * u;
    const z = hillZ(u);
    const sec = section(x, z);
    // Solid earth/turf core beneath the mound so tile-clip boundaries (x = 0.5) never reveal a gap
    mesh.push(
      ...box(
        [prevX, -halfW - 0.015, 0.0],
        [x, halfW + 0.015, Math.min(prevZ, z) - 0.004],
        turfDark,
      ),
      // Loft turf mound body + bright center lane stripe on top of hill
      ...loft(prevSec, sec, i >= 4 && i <= 7 ? feltBright : grass),
    );
    // Contoured white wooden side rails climbing over the hump
    for (const side of [-1, 1]) {
      const y = side * halfW;
      mesh.push(
        ...beam([prevX, y, prevZ + 0.02], [x, y, z + 0.02], 0.032, white, 0.036),
        // Dark timber side skirting under the raised hill edges
        ...quad(
          [
            [prevX, y + side * 0.018, 0.0],
            [x, y + side * 0.018, 0.0],
            [x, y + side * 0.018, z - 0.004],
            [prevX, y + side * 0.018, prevZ - 0.004],
          ],
          turfDark,
        ),
      );
    }
    prevX = x;
    prevZ = z;
    prevSec = sec;
  }

  // Cute decorative hill-crest yardage marker posts flanking the summit
  for (const side of [-1, 1]) {
    mesh.push(
      ...cylinder(0.5, side * 0.34, 0.0, 0.24, 0.02, 0.016, 6, white),
      ...cylinder(0.5, side * 0.34, 0.23, 0.255, 0.026, 0.014, 6, amber),
    );
  }
  return mesh;
}

/**
 * Hole D (Windmill / Arch Obstacle): 2-tile fairway featuring a charming miniature timber-and-stucco
 * Dutch windmill archway straddling the lane with pitched red cap & 4 angled lattice sails.
 */
function holeDWindmill(): Mesh {
  const wx = 0.24; // Centered cleanly inside tile (0,0) so the tower is never cut by the x = 0.5 seam!
  const mesh: Mesh = [
    ...framedStraightBase(-0.5, 1.5, 0.3),
    ...railPost(-0.44, -0.3),
    ...railPost(-0.44, 0.3),
    ...railPost(1.44, -0.3),
    ...railPost(1.44, 0.3),
    ...teeMat(-0.32, 0),
    ...cupAndFlag(1.24, 0),

    // Stone plinth bases flanking the putting lane (leaving clear central archway y in [-0.11, +0.11])
    ...box([wx - 0.16, -0.28, 0.04], [wx + 0.16, -0.11, 0.175], stone),
    ...box([wx - 0.16, 0.11, 0.04], [wx + 0.16, 0.28, 0.175], stone),
    // Timber archway lintel beam & red decorative keystone header over the ball tunnel
    ...box([wx - 0.165, -0.285, 0.165], [wx + 0.165, 0.285, 0.205], timber),
    ...box([wx - 0.175, -0.12, 0.17], [wx + 0.175, 0.12, 0.212], red),
    // Tapered octagonal cream-stucco Dutch windmill tower above archway
    ...cylinder(wx, 0, 0.2, 0.42, 0.21, 0.145, 8, cream),
    // Timber vertical corner framing battens & stone cornice belt
    ...cylinder(wx, 0, 0.195, 0.218, 0.222, 0.222, 8, timber),
    ...cylinder(wx, 0, 0.405, 0.428, 0.16, 0.16, 8, timber),
    // Cute tiny dark arched upper windows on the sides
    ...box([wx - 0.03, -0.195, 0.27], [wx + 0.03, 0.195, 0.34], wood),
    // Pitched crimson-red conical cap roof & brass weathervane finial
    ...cylinder(wx, 0, 0.422, 0.555, 0.185, 0.018, 8, red),
    ...cylinder(wx, 0, 0.55, 0.59, 0.018, 0.008, 6, brass),
    // Front wooden rotor axle hub facing the golfer (-x side of tower)
    ...xCylinder(wx - 0.225, wx - 0.13, 0, 0.345, 0.034, 0.034, 8, wood),
    ...xCylinder(wx - 0.238, wx - 0.215, 0, 0.345, 0.022, 0.014, 8, brass),
  ];

  // Four classic 45-degree angled wooden-spar & cream-canvas windmill sails
  const hubX = wx - 0.215;
  const hubZ = 0.345;
  const sailLen = 0.235;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    const dy = Math.cos(a);
    const dz = Math.sin(a);
    const py = -dz;
    const pz = dy;
    const tipY = dy * sailLen;
    const tipZ = hubZ + dz * sailLen;
    // Main wooden sail stock spar
    mesh.push(...beam([hubX, 0, hubZ], [hubX, tipY, tipZ], 0.018, timber));
    // Cream canvas lattice sail panel offset cleanly along the trailing edge of the spar
    const r0 = 0.055;
    const r1 = sailLen - 0.01;
    const w = 0.068;
    const p0: Vec3 = [hubX - 0.005, dy * r0, hubZ + dz * r0];
    const p1: Vec3 = [hubX - 0.005, dy * r1, hubZ + dz * r1];
    const p2: Vec3 = [hubX - 0.005, dy * r1 + py * w, hubZ + dz * r1 + pz * w];
    const p3: Vec3 = [hubX - 0.005, dy * r0 + py * w, hubZ + dz * r0 + pz * w];
    mesh.push(...quad([p0, p1, p2, p3], cream), ...quad([p3, p2, p1, p0], cream));
    // Red outer sail rim bar for unmistakable classic-tycoon pop
    mesh.push(...beam(p1, p2, 0.012, red), ...beam(p2, p3, 0.011, timber));
  }

  // Cute decorative miniature hedge tufts on the exit green flanks
  for (const side of [-1, 1]) {
    mesh.push(
      ...cylinder(0.86, side * 0.34, 0.0, 0.09, 0.048, 0.036, 8, turfDark),
      ...cylinder(0.86, side * 0.34, 0.075, 0.11, 0.032, 0.016, 7, grass),
    );
  }
  return mesh;
}

/**
 * Hole E (Bridge / Water Hazard): 2-tile fairway with a recessed sparkling blue miniature water pond,
 * stone edging, lily pads, arched wooden plank footbridge with white handrails, and island cup green.
 */
function holeEWaterBridge(): Mesh {
  const mesh: Mesh = [
    // Entry tee green (x in [-0.5, +0.08]) & island putting green (x in [+0.94, +1.5])
    ...framedStraightBase(-0.5, 0.08, 0.29),
    ...framedStraightBase(0.94, 1.5, 0.3),
    ...railPost(-0.44, -0.29),
    ...railPost(-0.44, 0.29),
    ...railPost(0.06, -0.29),
    ...railPost(0.06, 0.29),
    ...railPost(0.96, -0.3),
    ...railPost(0.96, 0.3),
    ...railPost(1.44, -0.3),
    ...railPost(1.44, 0.3),
    ...teeMat(-0.3, 0),
    ...cupAndFlag(1.26, 0),

    // Recessed miniature sparkling blue water hazard pond (x in [0.06, 0.96], y in [-0.36, +0.36])
    ...box([0.05, -0.38, 0.0], [0.97, 0.38, 0.028], stone),
    ...box([0.09, -0.33, 0.018], [0.93, 0.33, 0.034], water),
    // Crisp white water-ripple foam highlights & floating emerald lily pads (placed clear of x=0.5)
    ...box([0.16, -0.26, 0.033], [0.36, -0.235, 0.038], foam),
    ...box([0.62, 0.22, 0.033], [0.84, 0.245, 0.038], foam),
    ...cylinder(0.27, 0.24, 0.034, 0.044, 0.052, 0.05, 8, turfDark),
    ...cylinder(0.28, 0.245, 0.042, 0.054, 0.016, 0.01, 6, red),
    ...cylinder(0.74, -0.24, 0.034, 0.044, 0.048, 0.046, 8, turfDark),
    // Rounded grey decorative stone boulders along the pond banks
    ...cylinder(0.18, -0.36, 0.015, 0.072, 0.056, 0.04, 7, stone),
    ...cylinder(0.82, 0.36, 0.015, 0.068, 0.052, 0.036, 7, stone),
    ...cylinder(0.34, -0.37, 0.015, 0.058, 0.042, 0.03, 7, stone),
    ...cylinder(0.68, -0.36, 0.015, 0.064, 0.048, 0.034, 7, stone),
  ];

  // Arched wooden plank footbridge spanning across the water pond from x = 0.04 to x = 0.98
  const spans = 8;
  const bx0 = 0.04;
  const bx1 = 0.98;
  const halfBridge = 0.145;
  const bridgeZ = (u: number): number => 0.042 + 0.08 * Math.sin(u * Math.PI);

  let px = bx0;
  let pz = bridgeZ(0);
  for (let i = 1; i <= spans; i++) {
    const u = i / spans;
    const x = bx0 + (bx1 - bx0) * u;
    const z = bridgeZ(u);
    const midX = (px + x) / 2;
    const midZ = (pz + z) / 2;
    // Wooden deck planks & dark wood arch stringers
    mesh.push(
      ...quad(
        [
          [px, -halfBridge, pz],
          [x, -halfBridge, z],
          [x, halfBridge, z],
          [px, halfBridge, pz],
        ],
        i % 2 === 0 ? timber : wood,
      ),
      ...beam([px, -halfBridge, pz - 0.014], [x, -halfBridge, z - 0.014], 0.024, wood, 0.026),
      ...beam([px, halfBridge, pz - 0.014], [x, halfBridge, z - 0.014], 0.024, wood, 0.026),
      // Crisp white arched footbridge handrails along both sides
      ...beam([px, -halfBridge, pz + 0.085], [x, -halfBridge, z + 0.085], 0.018, white, 0.018),
      ...beam([px, halfBridge, pz + 0.085], [x, halfBridge, z + 0.085], 0.018, white, 0.018),
      // Vertical handrail posts at bridge bays
      ...beam([midX, -halfBridge, midZ], [midX, -halfBridge, midZ + 0.088], 0.016, white),
      ...beam([midX, halfBridge, midZ], [midX, halfBridge, midZ + 0.088], 0.016, white),
    );
    px = x;
    pz = z;
  }

  return mesh;
}

/** Sculpted Mini Golf track geometry for connectors (station, flat, small turns) and Holes A–E. */
export function miniGolfTrack(piece: TrackPieceDef): Mesh {
  if (piece.id === PieceId.puttingGreen) return toLevels(holeAStraight());
  if (piece.id === PieceId.golfHoleB) return toLevels(holeBDogleg());
  if (piece.id === PieceId.golfHoleC) return toLevels(holeCHill());
  if (piece.id === PieceId.golfHoleD) return toLevels(holeDWindmill());
  if (piece.id === PieceId.golfHoleE) return toLevels(holeEWaterBridge());

  const mesh: Mesh = [];
  const frames = pieceFrames(piece);
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!;
    const b = frames[i]!;
    // Raised manicured emerald fairway with timber sub-base & crisp white wooden side rails
    mesh.push(
      ...beam(offsetPoint(a, 0, 0.012), offsetPoint(b, 0, 0.012), 0.45, timber, 0.018),
      ...beam(offsetPoint(a, 0, 0.026), offsetPoint(b, 0, 0.026), 0.41, grass, 0.03),
      ...beam(offsetPoint(a, 0, 0.042), offsetPoint(b, 0, 0.042), 0.16, feltBright, 0.008),
    );
    for (const side of [-1, 1]) {
      mesh.push(
        ...beam(
          offsetPoint(a, side * 0.215, 0.054),
          offsetPoint(b, side * 0.215, 0.054),
          0.032,
          white,
          0.034,
        ),
      );
    }
  }
  // Station starter platform: checkered tee mat & miniature wooden putter rack
  if (piece.id === PieceId.Station) {
    mesh.push(
      ...teeMat(0, 0, 0.042),
      ...box([-0.14, 0.22, 0.04], [0.14, 0.29, 0.115], timber),
      ...box([-0.15, 0.215, 0.11], [0.15, 0.295, 0.13], red),
    );
  }
  return toLevels(mesh);
}

/**
 * Four distinct sculpted Mini Golf player poses:
 * 0 = Walking with putter at side
 * 1 = Putting stroke / leaning over ball
 * 2 = Watching ball roll down the fairway
 * 3 = Celebrating with both arms & putter raised overhead!
 */
export function miniGolfGolfer(variant: number): Mesh {
  const shirt = variant === 3 ? amber : blue;
  if (variant === 1) {
    // Putting / Swinging: athletic putting crouch with both arms gripping steel putter low
    return [
      ...cylinder(-0.02, -0.028, 0.042, 0.112, 0.018, 0.02, 7, iron),
      ...cylinder(-0.02, 0.028, 0.042, 0.112, 0.018, 0.02, 7, iron),
      ...box([-0.034, -0.04, 0.038], [0.018, -0.012, 0.058], white),
      ...box([-0.034, 0.012, 0.038], [0.018, 0.04, 0.058], white),
      // Forward-leaning torso + head + sporty red golf visor
      ...cylinder(0.004, 0, 0.11, 0.19, 0.03, 0.036, 8, shirt),
      ...cylinder(0.018, 0, 0.188, 0.238, 0.025, 0.027, 8, skin),
      ...cylinder(0.014, 0, 0.23, 0.252, 0.029, 0.021, 8, red),
      ...box([0.028, -0.024, 0.23], [0.062, 0.024, 0.242], red),
      // Arms angled down gripping the steel putter mid-stroke
      ...beam([0.012, -0.036, 0.172], [0.058, -0.016, 0.125], 0.016, skin),
      ...beam([0.012, 0.036, 0.172], [0.058, 0.016, 0.125], 0.016, skin),
      ...beam([0.058, 0, 0.132], [0.105, -0.056, 0.046], 0.012, steel),
      ...box([0.092, -0.078, 0.042], [0.122, -0.034, 0.062], steel),
    ];
  }

  if (variant === 2) {
    // Watching putt: standing upright, right hand raised shading eyes, left hand resting on putter
    return [
      ...cylinder(-0.01, -0.022, 0.042, 0.118, 0.017, 0.019, 7, iron),
      ...cylinder(-0.01, 0.022, 0.042, 0.118, 0.017, 0.019, 7, iron),
      ...box([-0.024, -0.034, 0.038], [0.018, -0.008, 0.056], white),
      ...box([-0.024, 0.008, 0.038], [0.018, 0.034, 0.056], white),
      // Tall upright polo torso + head + red cap
      ...cylinder(-0.006, 0, 0.115, 0.2, 0.03, 0.036, 8, white),
      ...box([-0.026, -0.034, 0.145], [0.016, 0.034, 0.165], red),
      ...cylinder(-0.002, 0, 0.198, 0.248, 0.025, 0.027, 8, skin),
      ...cylinder(-0.006, 0, 0.24, 0.262, 0.029, 0.021, 8, red),
      ...box([0.008, -0.024, 0.24], [0.044, 0.024, 0.252], red),
      // Right hand raised to visor watching ball roll + left hand leaning on upright putter
      ...beam([0.0, 0.035, 0.184], [0.028, 0.03, 0.232], 0.015, skin),
      ...beam([0.0, -0.035, 0.184], [0.042, -0.048, 0.148], 0.015, skin),
      ...beam([0.044, -0.048, 0.155], [0.044, -0.054, 0.045], 0.011, steel),
      ...box([0.034, -0.072, 0.042], [0.062, -0.038, 0.058], steel),
    ];
  }

  if (variant === 3) {
    // Celebrating!: triumphant wide stance, both arms raised high holding the putter overhead!
    return [
      ...cylinder(-0.01, -0.026, 0.042, 0.118, 0.018, 0.02, 7, iron),
      ...cylinder(-0.01, 0.026, 0.042, 0.118, 0.018, 0.02, 7, iron),
      ...box([-0.024, -0.038, 0.038], [0.02, -0.01, 0.056], white),
      ...box([-0.024, 0.01, 0.038], [0.02, 0.038, 0.056], white),
      ...cylinder(-0.006, 0, 0.115, 0.2, 0.03, 0.036, 8, shirt),
      ...cylinder(-0.002, 0, 0.198, 0.248, 0.025, 0.027, 8, skin),
      ...cylinder(-0.006, 0, 0.24, 0.262, 0.029, 0.021, 8, red),
      ...box([0.008, -0.024, 0.24], [0.044, 0.024, 0.252], red),
      // Both arms raised high in a celebratory V holding the steel putter aloft overhead!
      ...beam([0.0, -0.035, 0.184], [0.008, -0.072, 0.285], 0.016, skin),
      ...beam([0.0, 0.035, 0.184], [0.008, 0.072, 0.285], 0.016, skin),
      ...beam([0.008, -0.105, 0.288], [0.008, 0.105, 0.288], 0.012, steel),
      ...box([-0.004, 0.095, 0.275], [0.022, 0.128, 0.304], steel),
    ];
  }

  // Variant 0: Walking smoothly between holes with putter carried across right shoulder
  return [
    ...cylinder(0.018, -0.022, 0.042, 0.116, 0.017, 0.019, 7, iron),
    ...cylinder(-0.024, 0.022, 0.042, 0.116, 0.017, 0.019, 7, iron),
    ...box([0.004, -0.034, 0.038], [0.044, -0.008, 0.056], white),
    ...box([-0.038, 0.008, 0.038], [0.002, 0.034, 0.056], white),
    // Crisp blue polo torso + head + red visor cap
    ...cylinder(-0.004, 0, 0.114, 0.198, 0.03, 0.036, 8, shirt),
    ...cylinder(0.0, 0, 0.196, 0.246, 0.025, 0.027, 8, skin),
    ...cylinder(-0.004, 0, 0.238, 0.26, 0.029, 0.021, 8, red),
    ...box([0.01, -0.024, 0.238], [0.046, 0.024, 0.25], red),
    // Swinging left arm & right arm carrying steel putter angled beside hip
    ...beam([0.0, -0.036, 0.18], [0.032, -0.044, 0.132], 0.015, skin),
    ...beam([0.0, 0.036, 0.18], [-0.022, 0.046, 0.135], 0.015, skin),
    ...beam([-0.052, 0.046, 0.215], [0.048, 0.046, 0.095], 0.011, steel),
    ...box([-0.068, 0.034, 0.205], [-0.04, 0.062, 0.228], steel),
    // Small white golf bag strap / ball pocket accent
    ...yCylinder(-0.01, -0.034, 0.034, 0.125, 0.012, 0.012, 6, white),
  ];
}

/** Crisp bright white 3D golf ball with subtle turf contact shadow, high contrast on green felt. */
export function miniGolfBall(): Mesh {
  return toLevels([
    // Subtle dark turf contact shadow disk underneath ball
    ...cylinder(0, 0, 0.0, 0.004, 0.032, 0.032, 10, turfDark),
    // Compact faceted bright white golf ball sized cleanly to fit the cup while staying crisp at 2.3x zoom
    ...cylinder(0, 0, 0.004, 0.022, 0.018, 0.029, 10, white),
    ...cylinder(0, 0, 0.022, 0.044, 0.029, 0.025, 10, ballBright),
    ...cylinder(0, 0, 0.044, 0.056, 0.025, 0.01, 10, ballBright),
  ]);
}
