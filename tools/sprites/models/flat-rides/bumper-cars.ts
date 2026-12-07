import { beam, box, cylinder, rotateZ, translateMesh } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ARCH, M, TAU, post, sculptedRider, torusRing } from './parts';

/**
 * Positions of `count` cars on an arena `half` tiles from the centre to its fence. Idle cars wait in
 * two neat rows along the -y side; operating cars weave and gently bump on paths that never repeat
 * within eight frames while staying comfortably inside the perimeter bumper rails.
 */
export function bumperCarPositions(
  frame: number,
  count: number,
  half: number,
): Array<{ at: Vec3; heading: number }> {
  const margin = 0.42;
  const span = Math.max(0.5, half - margin);
  return Array.from({ length: count }, (_, k) => {
    if (frame < 0) {
      const cols = Math.min(6, count);
      const col = k % cols;
      const row = Math.floor(k / cols);
      const x = -span + (cols === 1 ? span : (col / (cols - 1)) * (2 * span));
      const y = -span + 0.08 + row * 0.48;
      return { at: [x, y, 0] as Vec3, heading: Math.PI / 2 };
    }
    const t = ((frame + k * 0.41) / 8) * TAU;
    const ax = span * (0.48 + (0.46 * ((k * 7 + 1) % 5)) / 4);
    const ay = span * (0.46 + (0.48 * ((k * 3 + 2) % 4)) / 3);
    const p = 1 + (k % 3);
    const q = 1 + ((k + 1) % 2);
    const phaseX = k * 1.15;
    const phaseY = k * 1.85 + 0.4;
    const x = ax * Math.sin(p * t + phaseX);
    const y = ay * Math.sin(q * t + phaseY);
    const dx = ax * p * Math.cos(p * t + phaseX);
    const dy = ay * q * Math.cos(q * t + phaseY);
    return { at: [x, y, 0] as Vec3, heading: Math.atan2(dy, dx) };
  });
}

/**
 * High-detail fairground dodgem car oriented along +x at local origin, rotated by `heading`:
 * thick wrap-around rubber bumper ring, sculpted teardrop body, chrome grille & trim, headlights,
 * taillights, steering wheel, seated rider, and tall contact pole reaching the spark mesh.
 */
export function sculptedBumperCar(
  x: number,
  y: number,
  floorZ: number,
  roofZ: number,
  heading: number,
  bodyColor: Material,
  riderColor: Material,
  withRider: boolean,
  spark: boolean,
): Mesh {
  const local: Mesh = [
    // Wrap-around thick matte rubber bumper ring (oval silhouette)
    ...box([-0.19, -0.135, 0.004], [0.19, 0.135, 0.056], ARCH.rubber),
    ...cylinder(0.145, 0, 0.004, 0.056, 0.135, 0.135, 8, ARCH.rubber, { capBottom: true }),
    ...cylinder(-0.145, 0, 0.004, 0.056, 0.135, 0.135, 8, ARCH.rubber, { capBottom: true }),
    // Brushed chrome rub-rail beading hugging the bumper waist
    ...box([-0.195, -0.14, 0.052], [0.195, 0.14, 0.064], ARCH.chrome),
    // Sculpted lower painted enamel shell (nose tapers slightly forward)
    ...box([-0.16, -0.11, 0.06], [0.14, 0.11, 0.14], bodyColor),
    ...cylinder(0.125, 0, 0.06, 0.135, 0.108, 0.092, 8, bodyColor),
    ...cylinder(-0.135, 0, 0.06, 0.155, 0.108, 0.098, 8, bodyColor),
    // Brushed chrome Art-Deco hood spear & side trim strips
    ...box([0.04, -0.022, 0.138], [0.185, 0.022, 0.154], ARCH.chrome),
    ...box([-0.15, -0.118, 0.098], [0.12, -0.106, 0.116], ARCH.chrome),
    ...box([-0.15, 0.106, 0.098], [0.12, 0.118, 0.116], ARCH.chrome),
    // Front chrome grille & twin glowing headlights
    ...box([0.19, -0.058, 0.068], [0.222, 0.058, 0.118], ARCH.chrome),
    ...box([0.175, -0.095, 0.088], [0.215, -0.056, 0.126], M.lit),
    ...box([0.175, 0.056, 0.088], [0.215, 0.095, 0.126], M.lit),
    // Rear chrome tailfin bumper & ruby taillights
    ...box([-0.225, -0.082, 0.078], [-0.195, -0.048, 0.118], M.redGlow),
    ...box([-0.225, 0.048, 0.078], [-0.195, 0.082, 0.118], M.redGlow),
    // Recessed dark leather cockpit bench & padded backrest
    ...box([-0.12, -0.085, 0.11], [0.05, 0.085, 0.142], ARCH.darkWood),
    ...box([-0.155, -0.09, 0.14], [-0.085, 0.09, 0.21], ARCH.burgundy),
    // Tinted curved windscreen cowl & dashboard
    ...box([0.05, -0.085, 0.138], [0.095, 0.085, 0.195], ARCH.tintedGlass),
    // Angled steering column & sculpted steering wheel ring
    ...beam([0.08, 0, 0.13], [0.035, 0, 0.195], 0.018, ARCH.gunmetal),
    ...torusRing(0.032, 0, 0.198, 0.036, 0.014, 8, 'yz', ARCH.rubber),
    // Rear contact pole collar & spring base
    ...cylinder(-0.16, 0, 0.14, 0.21, 0.028, 0.022, 6, ARCH.chrome),
    // Contact pole reaching cleanly up to the overhead electrical spark mesh
    ...post(-0.16, 0, 0.2, roofZ - floorZ, 0.014, ARCH.steelPlate),
  ];

  // Animated electric contact spark where pole touches the overhead spark mesh!
  if (spark) {
    const sz = roofZ - floorZ - 0.01;
    local.push(
      ...box([-0.195, -0.035, sz - 0.025], [-0.125, 0.035, sz + 0.025], M.cyanGlow),
      ...box([-0.18, -0.02, sz - 0.04], [-0.14, 0.02, sz + 0.04], M.lit),
    );
  }

  if (withRider) {
    local.push(...sculptedRider(-0.025, 0, 0.115, 0, riderColor, M.darkWood));
  }

  return translateMesh(rotateZ(local, heading), x, y, floorZ);
}
