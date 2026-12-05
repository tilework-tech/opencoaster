import { beam, box, cylinder, polygon, quad, translateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import { animatedRide } from '../rides/common';
import {
  CAR_COLOURS,
  M,
  TAU,
  archCurve,
  dome,
  lantern,
  post,
  sculptedRider,
  steppedPlinth,
} from './parts';

const BASE_Z = 0.14;
const AXLE_Z = 1.46;
const ARM = 0.98;
const PIVOTS = [-0.56, 0.56] as const;
const CAR_DROP = 0.16;

/** Richly patterned tasselled Arabian flying carpet gondola with ornate golden end-rails & 12 seats. */
function flyingCarpet(withRiders: boolean): Mesh {
  const zDeck = -CAR_DROP;
  const mesh: Mesh = [
    // Woven crimson & gold fringed carpet base deck
    ...box([-0.39, -0.82, zDeck - 0.035], [0.39, 0.82, zDeck], M.gold),
    ...box([-0.36, -0.78, zDeck], [0.36, 0.78, zDeck + 0.055], M.crimson),
    // Woven Persian geometric carpet tapestry border & central royal-purple/turquoise medallion
    ...box([-0.28, -0.68, zDeck + 0.048], [0.28, 0.68, zDeck + 0.064], M.royalPurple),
    ...box([-0.19, -0.52, zDeck + 0.058], [0.19, 0.52, zDeck + 0.07], M.teal),
    ...box([-0.11, -0.26, zDeck + 0.064], [0.11, 0.26, zDeck + 0.076], M.gold),
    // Central cushioned velvet divider spine & golden safety lap-bar stanchions
    ...box([-0.055, -0.72, zDeck + 0.055], [0.055, 0.72, zDeck + 0.22], M.royalPurple),
    ...box([-0.065, -0.73, zDeck + 0.21], [0.065, 0.73, zDeck + 0.245], M.gold),
  ];

  // Upturned curled Persian carpet tips, ornate scrolled golden end-rails & side balustrades!
  for (const side of [-1, 1]) {
    // Ornate golden side rails & balusters
    mesh.push(
      ...beam(
        [side * 0.36, -0.76, zDeck + 0.05],
        [side * 0.36, 0.76, zDeck + 0.05],
        0.045,
        M.crimson,
      ),
      ...beam([side * 0.36, -0.76, zDeck + 0.16], [side * 0.36, 0.76, zDeck + 0.16], 0.032, M.gold),
    );
    for (let i = -3; i <= 3; i++) {
      mesh.push(...post(side * 0.36, i * 0.24, zDeck + 0.05, zDeck + 0.16, 0.016, M.gold));
    }

    // Upturned curled carpet bow & stern scroll tips with pointed gilded finial arch
    const endY = side * 0.78;
    const tipY = side * 0.94;
    mesh.push(
      ...quad(
        [
          [-0.36, endY, zDeck],
          [0.36, endY, zDeck],
          [0.26, tipY, zDeck + 0.14],
          [-0.26, tipY, zDeck + 0.14],
        ],
        M.crimson,
      ),
      ...quad(
        [
          [-0.24, endY + side * 0.02, zDeck + 0.03],
          [0.24, endY + side * 0.02, zDeck + 0.03],
          [0.16, tipY - side * 0.01, zDeck + 0.135],
          [-0.16, tipY - side * 0.01, zDeck + 0.135],
        ],
        M.royalPurple,
      ),
      // Gilded scrolled end-rail ogee crest framing each tip
      ...beam([-0.37, endY, zDeck + 0.06], [-0.26, tipY, zDeck + 0.17], 0.04, M.gold),
      ...beam([0.37, endY, zDeck + 0.06], [0.26, tipY, zDeck + 0.17], 0.04, M.gold),
      ...beam([-0.26, tipY, zDeck + 0.17], [0, tipY + side * 0.04, zDeck + 0.24], 0.042, M.gold),
      ...beam([0.26, tipY, zDeck + 0.17], [0, tipY + side * 0.04, zDeck + 0.24], 0.042, M.gold),
      // Hanging corner golden tassels dangling cleanly beneath the curled tips!
      ...[-0.32, 0.32].flatMap((tx) => [
        ...post(tx, tipY - side * 0.05, zDeck - 0.08, zDeck + 0.06, 0.022, M.gold),
        ...cylinder(tx, tipY - side * 0.05, zDeck - 0.14, zDeck - 0.07, 0.038, 0.018, 6, M.orange),
      ]),
    );

    // Rich row of golden & orange hanging fringe tassels along both carpet flanks
    for (let i = 0; i < 9; i++) {
      const ty = -0.72 + (i / 8) * 1.44;
      mesh.push(
        ...box(
          [side * 0.385 - 0.02, ty - 0.032, zDeck - 0.095],
          [side * 0.385 + 0.02, ty + 0.032, zDeck - 0.01],
          i % 2 === 0 ? M.gold : M.orange,
        ),
      );
    }
  }

  // 12 sculpted seats (6 rows × 2 sides) with golden lap bars & colorful riders
  for (let i = 0; i < 6; i++) {
    const ry = -0.62 + i * 0.248;
    for (const side of [-1, 1]) {
      const rx = side * 0.21;
      // Cushioned velvet bench seat & lap safety bar
      mesh.push(
        ...box([rx - 0.1, ry - 0.08, zDeck + 0.05], [rx + 0.1, ry + 0.08, zDeck + 0.11], M.navy),
        ...beam(
          [rx - 0.09, ry + 0.06, zDeck + 0.17],
          [rx + 0.09, ry + 0.06, zDeck + 0.17],
          0.02,
          M.gold,
        ),
      );
      if (withRiders) {
        mesh.push(
          ...sculptedRider(
            rx,
            ry,
            zDeck + 0.08,
            side > 0 ? 0 : Math.PI,
            CAR_COLOURS[(i * 2 + (side > 0 ? 0 : 1)) % CAR_COLOURS.length]!,
            i % 2 === 0 ? M.darkWood : M.chestnut,
          ),
        );
      }
    }
  }

  return mesh;
}

/** Magic Carpet, 1 x 4: Arabian stepped lantern stage, gilded filigree double pendulum arms & tasselled carpet. */
export function magicCarpet(frame: number): Mesh {
  const mesh: Mesh = [
    // Stepped Arabian palace stage plinth with gilded edging & royal crimson runner
    ...steppedPlinth(0.94, 3.84, BASE_Z, M.stoneDark, M.ivory, M.gold),
    ...box([-0.3, -1.78, BASE_Z], [0.3, 1.78, BASE_Z + 0.025], M.crimson),
    ...box([-0.33, -1.8, BASE_Z], [-0.29, 1.8, BASE_Z + 0.028], M.gold),
    ...box([0.29, -1.8, BASE_Z], [0.33, 1.8, BASE_Z + 0.028], M.gold),
    // Ornate golden genie-lamp / palace urn centerpiece resting on the center stage!
    ...cylinder(0, 0, BASE_Z + 0.02, BASE_Z + 0.08, 0.2, 0.16, 8, M.stone),
    ...cylinder(0, 0, BASE_Z + 0.08, BASE_Z + 0.16, 0.08, 0.14, 8, M.gold),
    ...dome(0, 0, BASE_Z + 0.15, 0.14, 0.08, 3, 8, M.gold),
    ...beam([0, 0.1, BASE_Z + 0.16], [0, 0.24, BASE_Z + 0.23], 0.036, M.gold),
    ...dome(0, 0, BASE_Z + 0.22, 0.045, 0.055, 3, 6, M.teal),
  ];

  // Four glowing Arabian brass lanterns mounted on ornate stage corner posts!
  for (const sx of [-0.41, 0.41]) {
    for (const sy of [-1.76, 1.76]) {
      mesh.push(
        ...box(
          [sx - 0.06, sy - 0.06, BASE_Z],
          [sx + 0.06, sy + 0.06, BASE_Z + 0.14],
          M.royalPurple,
        ),
        ...post(sx, sy, BASE_Z + 0.14, BASE_Z + 0.36, 0.022, M.gold),
        ...lantern(sx, sy, BASE_Z + 0.35, 1.15, M.gold, frame >= 0 ? M.warmGlow : M.lit),
      );
    }
  }

  // Ornate Arabian-fairground twin A-frame support towers with Moorish arch filigree & sunburst crown!
  for (const x of [-0.43, 0.43]) {
    // Stepped tower leg footings
    for (const sy of [-1.42, 1.42]) {
      mesh.push(
        ...box([x - 0.06, sy - 0.12, BASE_Z], [x + 0.06, sy + 0.12, BASE_Z + 0.16], M.navy),
      );
    }
    // Primary royal-purple & gold tapered A-frame tower legs
    mesh.push(
      ...beam([x, -1.42, BASE_Z + 0.12], [x, 0, AXLE_Z], 0.092, M.royalPurple),
      ...beam([x, 1.42, BASE_Z + 0.12], [x, 0, AXLE_Z], 0.092, M.royalPurple),
      // Inner gilded filigree struts
      ...beam([x, -1.24, BASE_Z + 0.12], [x, 0, AXLE_Z - 0.18], 0.042, M.gold),
      ...beam([x, 1.24, BASE_Z + 0.12], [x, 0, AXLE_Z - 0.18], 0.042, M.gold),
      // Moorish horseshoe/arch horizontal filigree cross-beam & arch curve between tower legs!
      ...beam([x, -0.92, 0.62], [x, 0.92, 0.62], 0.062, M.gold),
      ...archCurve(x, 0, 0.62, 0.68, 0.56, 0.04, 'y', 10, M.teal, 0.048),
      // Ornate sunburst medallion & royal crest mounted at the axle hub
      ...cylinder(x, 0, AXLE_Z - 0.12, AXLE_Z + 0.12, 0.14, 0.14, 8, M.gold, { capBottom: true }),
      ...box([x - 0.055, -0.1, AXLE_Z - 0.1], [x + 0.055, 0.1, AXLE_Z + 0.14], M.crimson),
    );
  }

  // Central gilded main axle housing & Arabian onion-dome crown finial!
  mesh.push(
    ...beam([-0.46, 0, AXLE_Z], [0.46, 0, AXLE_Z], 0.12, M.crimson),
    ...beam([-0.47, 0, AXLE_Z], [0.47, 0, AXLE_Z], 0.075, M.gold),
    ...cylinder(0, 0, AXLE_Z + 0.06, AXLE_Z + 0.14, 0.12, 0.14, 8, M.teal),
    ...dome(0, 0, AXLE_Z + 0.13, 0.14, 0.14, 4, 8, M.gold),
    ...post(0, 0, AXLE_Z + 0.25, AXLE_Z + 0.38, 0.02, M.gold),
  );

  // Double parallel gilded filigree pendulum arms + counterweights carrying the flying carpet!
  const a = frame < 0 ? 0 : (frame / 8) * TAU;
  const dy = Math.sin(a) * ARM;
  const dz = -Math.cos(a) * ARM;
  const cwScale = -0.34;

  for (const py of PIVOTS) {
    for (const x of [-0.32, 0.32]) {
      // Main twin-chord filigree arm spar from axle pivot down to carpet & up to counterweight
      const pTop: [number, number, number] = [x, py + dy * cwScale, AXLE_Z + dz * cwScale];
      const pMid: [number, number, number] = [x, py, AXLE_Z];
      const pBot: [number, number, number] = [x, py + dy, AXLE_Z + dz];
      mesh.push(
        ...beam(pMid, pBot, 0.056, M.ivory),
        ...beam(pMid, pBot, 0.032, M.gold),
        ...beam(pMid, pTop, 0.064, M.royalPurple),
        // Gilded teardrop counterweight bob at top of each pendulum arm
        ...box(
          [pTop[0] - 0.055, pTop[1] - 0.08, pTop[2] - 0.08],
          [pTop[0] + 0.055, pTop[1] + 0.08, pTop[2] + 0.08],
          M.gold,
        ),
        ...box(
          [pTop[0] - 0.042, pTop[1] - 0.065, pTop[2] - 0.065],
          [pTop[0] + 0.042, pTop[1] + 0.065, pTop[2] + 0.065],
          M.crimson,
        ),
      );
      // Gilded filigree accent diamond halfway along each arm
      const hY = py + dy * 0.5;
      const hZ = AXLE_Z + dz * 0.5;
      mesh.push(
        ...polygon(
          [
            [x, hY - 0.08, hZ],
            [x, hY, hZ + 0.1],
            [x, hY + 0.08, hZ],
            [x, hY, hZ - 0.1],
          ],
          M.gold,
        ),
      );
    }
    // Cross-axle linking each parallel arm pair at the top pivot
    mesh.push(...beam([-0.36, py, AXLE_Z], [0.36, py, AXLE_Z], 0.055, M.gold));
  }

  mesh.push(...translateMesh(flyingCarpet(frame >= 0), 0, dy, AXLE_Z + dz));
  return mesh;
}

export const model = animatedRide('Magic Carpet', magicCarpet);
