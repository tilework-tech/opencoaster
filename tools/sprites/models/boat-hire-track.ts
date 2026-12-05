import { PieceId } from '../../../src/sim/track/catalog';
import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { beam, cylinder, material } from '../mesh';
import type { Mesh } from '../mesh';
import { ramp } from '../palette';
import { offsetPoint, pieceFrames, toLevels } from './coaster/frames';

const paint = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const WOOD = paint('wood', { finish: 'wood' });
const TIMBER = paint('timber', { finish: 'wood' });
const IRON = paint('gloom', { finish: 'metal' });
const BRASS = paint('yellow', { finish: 'metal' });
const WHITE = paint('white', { finish: 'paint' });
const RED = paint('red', { finish: 'paint' });
const ORANGE = paint('orange', { finish: 'paint' });
const FOAM = paint('foam', { finish: 'paint' });

/**
 * Crisp harbor water-channel guideway for Harbor Boat Hire (`flat`, `smallLeft`, `smallRight`):
 * subtle submerged oak keel rails that join seamlessly piece-to-piece without obscuring the
 * animated lake surface, flanked by weathered timber harbor guide-posts with white maritime bands,
 * braided mooring rope booms with cork floats, and alternating red/white & orange/white channel
 * buoys with waterline foam collars.
 */
export function boatHireTrackMesh(piece: TrackPieceDef, dockMesh: Mesh): Mesh {
  if (piece.id === PieceId.harborDock) return dockMesh;

  const mesh: Mesh = [];
  const frames = pieceFrames(piece);
  const last = frames.length - 1;
  const isCurve = piece.headingDelta !== 0;
  // On 90-degree small turns (`smallRight` = +1, `smallLeft` = -1), smoothly pull the inner edge
  // slightly closer to the centerline around the 45-degree apex so every rail, rope, and marker
  // stays 100% inside the 3-tile footprint (no clipping on the inner corner tile) while matching
  // the exact end-to-end width of straight pieces at both connectors.
  const innerSign = piece.headingDelta === 1 ? 1 : -1;
  const railOffset = (index: number, side: number): number => {
    if (!isCurve || side !== innerSign) return 0.22;
    const bend = Math.sin((Math.PI * index) / last) ** 1.4;
    return 0.22 - 0.13 * bend;
  };
  const postOffset = (index: number, side: number): number => {
    if (!isCurve || side !== innerSign) return 0.238;
    const bend = Math.sin((Math.PI * index) / last) ** 1.4;
    return 0.238 - 0.148 * bend;
  };

  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!;
    const b = frames[i]!;

    // Submerged weathered-oak underwater guide rails + floating braided mooring rope along both sides
    for (const side of [-1, 1]) {
      const ra = side * railOffset(i - 1, side);
      const rb = side * railOffset(i, side);
      const pa = side * postOffset(i - 1, side);
      const pb = side * postOffset(i, side);
      mesh.push(
        // Subtle submerged dark timber guide rail just below waterline (connects seamlessly across joins)
        ...beam(offsetPoint(a, ra, -0.014), offsetPoint(b, rb, -0.014), 0.032, WOOD, 0.022),
        // Floating braided timber/hemp channel rope boom slightly above waterline
        ...beam(offsetPoint(a, pa, 0.044), offsetPoint(b, pb, 0.044), 0.015, TIMBER, 0.015),
      );
    }

    // Subtle submerged cross-tie plank every few frames to anchor the underwater guideway
    if (i % 4 === 2) {
      mesh.push(
        ...beam(
          offsetPoint(a, -railOffset(i - 1, -1), -0.022),
          offsetPoint(a, railOffset(i - 1, 1), -0.022),
          0.024,
          WOOD,
          0.015,
        ),
      );
    }

    // Small white floating cork marker bobbers along the mooring rope between posts
    if (i % 2 === 1 && i % 4 !== 0) {
      for (const side of [-1, 1]) {
        const cork = offsetPoint(a, side * postOffset(i - 1, side), 0.044);
        mesh.push(
          ...cylinder(cork[0], cork[1], cork[2] - 0.011, cork[2] + 0.015, 0.016, 0.014, 6, WHITE),
        );
      }
    }
  }

  // Place timber harbor guide-posts and alternating floating channel buoys at regular stations
  const stations = isCurve ? [2, 6, 10, 14, 17] : [2, 6];
  for (let markerIndex = 0; markerIndex < stations.length; markerIndex++) {
    const idx = stations[markerIndex]!;
    if (idx <= 0 || idx >= last) continue;
    const frame = frames[idx]!;
    const isBuoy = markerIndex % 2 === 1;
    const nearApex = isCurve && Math.abs(idx - last / 2) <= 3;
    for (const side of [-1, 1]) {
      // Skip oversized buoys right on the tight inner apex (keep rope + submerged rail crisp & continuous)
      if (nearApex && side === innerSign && isBuoy) continue;
      const p = offsetPoint(frame, side * postOffset(idx, side), 0);
      if (isBuoy) {
        // Floating nautical channel buoy with foam waterline ring, iron mooring collar & striped body
        const buoyAccent = side < 0 ? RED : ORANGE;
        mesh.push(
          ...cylinder(p[0], p[1], -0.006, 0.01, 0.048, 0.042, 8, FOAM),
          ...cylinder(p[0], p[1], 0.004, 0.024, 0.036, 0.038, 8, IRON),
          ...cylinder(p[0], p[1], 0.024, 0.068, 0.038, 0.032, 8, buoyAccent),
          ...cylinder(p[0], p[1], 0.068, 0.092, 0.032, 0.024, 8, WHITE),
          ...cylinder(p[0], p[1], 0.092, 0.114, 0.022, 0.01, 8, buoyAccent),
        );
      } else {
        // Weathered timber harbor guide-post piling with iron water-collar, white band & brass cap
        const rScale = nearApex && side === innerSign ? 0.78 : 1;
        mesh.push(
          ...cylinder(p[0], p[1], -0.045, 0.018, 0.034 * rScale, 0.032 * rScale, 8, IRON),
          ...cylinder(p[0], p[1], 0.018, 0.096, 0.032 * rScale, 0.028 * rScale, 8, WOOD),
          ...cylinder(p[0], p[1], 0.096, 0.128, 0.03 * rScale, 0.026 * rScale, 8, WHITE),
          ...cylinder(p[0], p[1], 0.128, 0.144, 0.026 * rScale, 0.015 * rScale, 8, BRASS),
        );
      }
    }
  }

  return toLevels(mesh);
}
