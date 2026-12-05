import type { TrackPieceDef } from '../../../src/sim/track/track-types';
import { PieceId, PIECES } from '../../../src/sim/track/catalog';
import { RIDE_CATALOG } from '../../../src/sim/rides/ride-types';
import { LIFT_RISE_LEVELS } from '../../../src/sim/track/pieces/water-transport';
import { DISTRICT_RIDES } from '../../../src/render/ride-modules/district-tracks';
import { beam, box, cylinder, loft, mapMesh, material, polygon, quad } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { offsetPoint, orientVehicle, pieceFrames, toLevels } from './coaster';
import {
  axleWheel,
  HEADLAMP_MAT,
  LANTERN_GLOW_MAT,
  loftStations,
  seatedPassenger,
  xCylinder,
  yCylinder,
} from './transport-track';
import type { TransportStyle } from './transport-track';

type Style = (typeof DISTRICT_RIDES)[number]['style'];

const paint = (name: string, options?: Parameters<typeof material>[1]) =>
  material(ramp(name), options);

const steel = paint('steel', { finish: 'metal' });
const iron = paint('gloom', { finish: 'metal' });
const brass = paint('yellow', { finish: 'metal' });
const white = paint('white', { finish: 'paint' });
const glass = paint('glass', { finish: 'glass' });
const timber = paint('timber', { finish: 'wood' });
const wood = paint('wood', { finish: 'wood' });
const rubber = paint('gloom', { finish: 'masonry' });
const stone = paint('stone', { finish: 'masonry' });
const asphalt = paint('asphalt', { finish: 'masonry' });
const paving = paint('paving', { finish: 'masonry' });
const grass = paint('grass', { finish: 'masonry' });
const greenPaint = paint('green', { finish: 'paint' });
const water = paint('blue', { finish: 'glass' });
const foam = paint('foam', { finish: 'paint' });
const amber = paint('yellow', { finish: 'paint' });
const red = paint('red', { finish: 'paint' });
const blue = paint('blue', { finish: 'paint' });
const orange = paint('orange', { finish: 'paint' });
const purple = paint('purple', { finish: 'paint' });
const skin = paint('skin', { finish: 'paint' });

/** Weathered plank boat-hire pier with timber pilings, white safety railings, cleats & life ring. */
function dockTrack(): Mesh {
  const mesh: Mesh = [
    // Heavy sub-deck stringers & weathered timber plank deck
    ...box([-0.47, -0.37, -0.055], [0.47, 0.37, -0.015], wood),
    ...box([-0.47, -0.37, -0.015], [0.47, 0.37, 0.035], timber),
    // Timber rub-rail bumpers along the water edges
    ...box([-0.48, -0.39, -0.035], [0.48, -0.36, 0.04], wood),
    ...box([-0.48, 0.36, -0.035], [0.48, 0.39, 0.04], wood),
  ];

  // Plank seam lines across the pier deck
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.13;
    mesh.push(...box([x - 0.01, -0.36, 0.033], [x + 0.01, 0.36, 0.042], wood));
  }

  // Timber mooring pilings + crisp white dock railings + mid rails along both sides
  for (const side of [-1, 1]) {
    const y = side * 0.36;
    mesh.push(
      ...beam([-0.45, y, 0.155], [0.45, y, 0.155], 0.024, white, 0.022),
      ...beam([-0.45, y, 0.095], [0.45, y, 0.095], 0.016, white, 0.014),
    );
    for (const px of [-0.4, 0, 0.4]) {
      mesh.push(
        ...cylinder(px, y, -0.08, 0.18, 0.032, 0.028, 8, wood),
        ...cylinder(px, y, 0.178, 0.196, 0.03, 0.018, 8, white),
      );
    }
  }

  // Steel mooring bollards & coiled rope + red/white life preserver ring on dockside post
  mesh.push(
    ...cylinder(0.35, 0.25, 0.035, 0.115, 0.026, 0.022, 8, steel),
    ...cylinder(0.35, 0.25, 0.11, 0.128, 0.034, 0.034, 8, brass),
    ...cylinder(-0.35, -0.25, 0.035, 0.115, 0.026, 0.022, 8, steel),
    ...cylinder(-0.35, -0.25, 0.11, 0.128, 0.034, 0.034, 8, brass),
    // Red-and-white life ring hung on the +y rail
    ...yCylinder(0.0, 0.372, 0.398, 0.12, 0.046, 0.046, 10, red),
    ...yCylinder(0.0, 0.37, 0.4, 0.12, 0.022, 0.022, 8, white),
  );

  return toLevels(mesh);
}

/** Ornate scenic lift shaft with 4 iron lattice columns, X-bracing, hoist cables & crown pavilion. */
function liftTrack(accent: Material): Mesh {
  const height = LIFT_RISE_LEVELS / 4;
  const mesh: Mesh = [
    // Stepped stone landing plaza & metallic threshold plate
    ...box([-0.38, -0.38, -0.05], [0.38, 0.38, 0.025], stone),
    ...box([-0.32, -0.32, 0.025], [0.32, 0.32, 0.042], steel),
  ];

  // Four corner iron tower columns with lattice cross-bracing on the rear & side faces
  const corners: readonly [number, number][] = [
    [-0.24, -0.26],
    [0.24, -0.26],
    [0.24, -0.1],
    [-0.24, -0.1],
  ];
  for (const [cx, cy] of corners) {
    mesh.push(...beam([cx, cy, 0.02], [cx, cy, height], 0.036, steel));
  }
  const bays = 4;
  for (let b = 0; b < bays; b++) {
    const z0 = 0.04 + ((height - 0.08) * b) / bays;
    const z1 = 0.04 + ((height - 0.08) * (b + 1)) / bays;
    // Back face X-brace & horizontal tie bars
    mesh.push(
      ...beam([-0.24, -0.26, z0], [0.24, -0.26, z1], 0.016, iron),
      ...beam([0.24, -0.26, z0], [-0.24, -0.26, z1], 0.016, iron),
      ...beam([-0.24, -0.26, z1], [0.24, -0.26, z1], 0.018, steel),
    );
    // Side face struts
    for (const sx of [-0.24, 0.24]) {
      mesh.push(
        ...beam([sx, -0.26, z0], [sx, -0.1, z1], 0.014, steel),
        ...beam([sx, -0.26, z1], [sx, -0.1, z1], 0.016, steel),
      );
    }
  }
  // Twin vertical hoist guide rails & central steel lift cable
  mesh.push(
    ...beam([-0.12, -0.18, 0.02], [-0.12, -0.18, height], 0.02, iron),
    ...beam([0.12, -0.18, 0.02], [0.12, -0.18, height], 0.02, iron),
    ...beam([0, 0, 0.04], [0, 0, height], 0.014, steel),
  );

  // Crown machine-room pavilion with brass cornice & hipped accent roof
  mesh.push(
    ...box([-0.34, -0.34, height - 0.035], [0.34, 0.34, height + 0.015], steel),
    ...box([-0.3, -0.3, height + 0.015], [0.3, 0.3, height + 0.1], accent),
    ...box([-0.33, -0.33, height + 0.095], [0.33, 0.33, height + 0.115], brass),
    // Tapered hipped roof crown & finial
    ...cylinder(0, 0, height + 0.115, height + 0.21, 0.36, 0.06, 4, accent, { phase: Math.PI / 4 }),
    ...cylinder(0, 0, height + 0.21, height + 0.26, 0.024, 0.008, 6, brass),
  );

  return toLevels(mesh);
}

/** Style-specific sculpted guideway/track for every district water, transport & gentle ride. */
function routeTrack(style: Style, piece: TrackPieceDef, accent: Material): Mesh {
  if (style === 'dock') return dockTrack();
  if (style === 'lift') return liftTrack(accent);

  const mesh: Mesh = [];
  const frames = pieceFrames(piece);

  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!;
    const b = frames[i]!;

    if (style === 'channel') {
      // Sculpted fiberglass/concrete water chute with curved inner bed, foam ribbons & accent rim
      const trough = (f: typeof a): Vec3[] => [
        offsetPoint(f, -0.25, 0.015),
        offsetPoint(f, -0.25, 0.105),
        offsetPoint(f, -0.2, 0.105),
        offsetPoint(f, -0.18, 0.045),
        offsetPoint(f, 0.18, 0.045),
        offsetPoint(f, 0.2, 0.105),
        offsetPoint(f, 0.25, 0.105),
        offsetPoint(f, 0.25, 0.015),
      ];
      mesh.push(
        ...loft(trough(a), trough(b), accent),
        ...quad(
          [
            offsetPoint(a, -0.19, 0.065),
            offsetPoint(a, 0.19, 0.065),
            offsetPoint(b, 0.19, 0.065),
            offsetPoint(b, -0.19, 0.065),
          ],
          water,
        ),
      );
      if (i % 2 === 1) {
        mesh.push(
          ...beam(offsetPoint(a, -0.12, 0.07), offsetPoint(b, -0.12, 0.07), 0.018, foam, 0.008),
          ...beam(offsetPoint(a, 0.12, 0.07), offsetPoint(b, 0.12, 0.07), 0.018, foam, 0.008),
        );
      }
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.23, 0.112),
            offsetPoint(b, side * 0.23, 0.112),
            0.032,
            white,
            0.016,
          ),
        );
      }
    } else if (style === 'submarine') {
      // Submerged dark riveted steel guideway with concrete ballast ties & yellow marker rails
      mesh.push(
        ...beam(offsetPoint(a, 0, 0.015), offsetPoint(b, 0, 0.015), 0.18, iron, 0.035),
        ...beam(offsetPoint(a, -0.095, 0.04), offsetPoint(b, -0.095, 0.04), 0.026, amber, 0.024),
        ...beam(offsetPoint(a, 0.095, 0.04), offsetPoint(b, 0.095, 0.04), 0.026, amber, 0.024),
      );
      if (i % 2 === 1) {
        mesh.push(
          ...beam(offsetPoint(a, -0.15, 0.005), offsetPoint(a, 0.15, 0.005), 0.04, stone, 0.024),
        );
      }
    } else if (style === 'hanging') {
      // Heavy overhead box-girder beamway with purple fascia trim & cantilevered portal piers
      const railH = 0.42;
      mesh.push(
        ...beam(offsetPoint(a, 0, railH), offsetPoint(b, 0, railH), 0.14, steel, 0.075),
        ...beam(
          offsetPoint(a, 0, railH + 0.038),
          offsetPoint(b, 0, railH + 0.038),
          0.155,
          accent,
          0.024,
        ),
        ...beam(
          offsetPoint(a, -0.068, railH - 0.035),
          offsetPoint(b, -0.068, railH - 0.035),
          0.022,
          iron,
          0.02,
        ),
        ...beam(
          offsetPoint(a, 0.068, railH - 0.035),
          offsetPoint(b, 0.068, railH - 0.035),
          0.022,
          iron,
          0.02,
        ),
      );
      if (i === Math.floor(frames.length / 2) || (frames.length > 6 && i % 4 === 2)) {
        const postBase = offsetPoint(a, 0.24, 0);
        const postTop = offsetPoint(a, 0.24, railH + 0.01);
        const beamHub = offsetPoint(a, 0, railH + 0.01);
        const kneeLow = offsetPoint(a, 0.24, railH - 0.14);
        const kneeIn = offsetPoint(a, 0.08, railH - 0.01);
        mesh.push(
          ...beam(postBase, postTop, 0.042, steel),
          ...beam(postTop, beamHub, 0.042, steel),
          ...beam(kneeLow, kneeIn, 0.024, iron),
          ...box(
            [postBase[0] - 0.05, postBase[1] - 0.05, postBase[2]],
            [postBase[0] + 0.05, postBase[1] + 0.05, postBase[2] + 0.035],
            stone,
          ),
        );
      }
    } else if (style === 'cycle' || style === 'helicopter') {
      // Sleek elevated steel monorail guideway with twin safety curbs & center traction rail
      const railH = 0.11;
      mesh.push(
        ...beam(
          offsetPoint(a, 0, railH - 0.025),
          offsetPoint(b, 0, railH - 0.025),
          0.18,
          steel,
          0.055,
        ),
        ...beam(
          offsetPoint(a, 0, railH + 0.012),
          offsetPoint(b, 0, railH + 0.012),
          0.034,
          iron,
          0.018,
        ),
      );
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.095, railH + 0.015),
            offsetPoint(b, side * 0.095, railH + 0.015),
            0.028,
            accent,
            0.03,
          ),
        );
      }
      if (i === Math.floor(frames.length / 2)) {
        const p = a.position;
        mesh.push(
          ...cylinder(p[0], p[1], 0, p[2] + railH - 0.04, 0.036, 0.028, 8, steel),
          ...box([p[0] - 0.05, p[1] - 0.05, 0], [p[0] + 0.05, p[1] + 0.05, 0.028], stone),
        );
      }
    } else if (style === 'truck') {
      // Raised rugged timber-plank quarry track roadbed clearly above grass with crimson guard rails
      mesh.push(
        ...beam(offsetPoint(a, 0, 0.026), offsetPoint(b, 0, 0.026), 0.44, wood, 0.036),
        ...beam(offsetPoint(a, 0, 0.044), offsetPoint(b, 0, 0.044), 0.36, timber, 0.014),
        // Central steel guide slot bar
        ...beam(offsetPoint(a, 0, 0.056), offsetPoint(b, 0, 0.056), 0.028, iron, 0.016),
      );
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.22, 0.068),
            offsetPoint(b, side * 0.22, 0.068),
            0.042,
            accent,
            0.042,
          ),
        );
      }
      if (i % 2 === 1) {
        mesh.push(
          ...beam(offsetPoint(a, -0.2, 0.052), offsetPoint(a, 0.2, 0.052), 0.022, wood, 0.01),
        );
      }
    } else if (style === 'golf') {
      // Raised manicured putting fairway with crisp white wooden bumper rails
      mesh.push(...beam(offsetPoint(a, 0, 0.024), offsetPoint(b, 0, 0.024), 0.42, grass, 0.032));
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.215, 0.052),
            offsetPoint(b, side * 0.215, 0.052),
            0.032,
            white,
            0.032,
          ),
        );
      }
    } else if (style === 'ghost') {
      // Spooky raised dark cobblestone & iron track bed with purple side rails
      mesh.push(
        ...beam(offsetPoint(a, 0, 0.022), offsetPoint(b, 0, 0.022), 0.28, asphalt, 0.034),
        ...beam(offsetPoint(a, 0, 0.046), offsetPoint(b, 0, 0.046), 0.028, steel, 0.016),
      );
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.125, 0.052),
            offsetPoint(b, side * 0.125, 0.052),
            0.03,
            accent,
            0.03,
          ),
        );
      }
      if (i % 2 === 1) {
        mesh.push(
          ...beam(offsetPoint(a, -0.14, 0.038), offsetPoint(a, 0.14, 0.038), 0.026, iron, 0.014),
        );
      }
    } else {
      // Vintage car roadbed (`style === 'car'`): raised warm timber/paving country road + steel guide rail
      mesh.push(
        ...beam(offsetPoint(a, 0, 0.024), offsetPoint(b, 0, 0.024), 0.34, paving, 0.034),
        ...beam(offsetPoint(a, 0, 0.048), offsetPoint(b, 0, 0.048), 0.028, steel, 0.018),
      );
      for (const side of [-1, 1]) {
        mesh.push(
          ...beam(
            offsetPoint(a, side * 0.16, 0.048),
            offsetPoint(b, side * 0.16, 0.048),
            0.034,
            timber,
            0.028,
          ),
          ...beam(
            offsetPoint(a, side * 0.175, 0.062),
            offsetPoint(b, side * 0.175, 0.062),
            0.016,
            accent,
            0.018,
          ),
        );
      }
    }
  }

  // Sculpted putting green with white-rimmed cup, flagstick, fluttering pennant & mini-golf arch
  if (piece.id === PieceId.puttingGreen) {
    mesh.push(
      ...box([-0.46, -0.28, 0.01], [0.46, 0.28, 0.042], grass),
      // White painted perimeter bumper rails around green
      ...box([-0.47, -0.29, 0.035], [0.47, -0.26, 0.072], white),
      ...box([-0.47, 0.26, 0.035], [0.47, 0.29, 0.072], white),
      ...box([0.44, -0.29, 0.035], [0.47, 0.29, 0.072], white),
      // White-rimmed putting cup & dark hole
      ...cylinder(0.26, 0.08, 0.042, 0.052, 0.042, 0.042, 10, white),
      ...cylinder(0.26, 0.08, 0.046, 0.055, 0.03, 0.03, 10, rubber),
      // Fiberglass pin flagstick & fluttering bright yellow pennant
      ...beam([0.26, 0.08, 0.045], [0.26, 0.08, 0.34], 0.012, white),
      ...polygon(
        [
          [0.26, 0.08, 0.25],
          [0.26, 0.08, 0.338],
          [0.39, 0.095, 0.295],
        ],
        amber,
      ),
      // Red-and-white mini-golf arch obstacle ahead of the cup
      ...beam([-0.08, -0.18, 0.042], [-0.08, -0.18, 0.17], 0.024, red),
      ...beam([-0.08, 0.18, 0.042], [-0.08, 0.18, 0.17], 0.024, red),
      ...beam([-0.08, -0.19, 0.17], [-0.08, 0.19, 0.17], 0.028, white, 0.028),
    );
  }

  return toLevels(mesh);
}

/** Lofted pointed wooden boat hull helper for harbor hire boats. */
function boatHull(
  len: number,
  halfW: number,
  keelZ: number,
  gunwaleZ: number,
  outerMat: Material,
  innerMat: Material,
  trimMat: Material,
): Mesh {
  const ring = (x: number, w: number, bottom: number, top: number): Vec3[] => [
    [x, -w * 0.45, bottom],
    [x, -w, (bottom + top) * 0.55],
    [x, -w * 0.92, top],
    [x, -w * 0.72, top],
    [x, -w * 0.62, bottom + 0.024],
    [x, w * 0.62, bottom + 0.024],
    [x, w * 0.72, top],
    [x, w * 0.92, top],
    [x, w, (bottom + top) * 0.55],
    [x, w * 0.45, bottom],
    [x, -w * 0.45, bottom],
  ];
  const s0 = ring(-len, halfW * 0.62, keelZ + 0.01, gunwaleZ);
  const s1 = ring(-len * 0.4, halfW, keelZ, gunwaleZ);
  const s2 = ring(len * 0.35, halfW * 0.96, keelZ, gunwaleZ + 0.006);
  const s3 = ring(len, halfW * 0.14, keelZ + 0.028, gunwaleZ + 0.025);

  const mesh: Mesh = [
    ...loftStations([s0, s1, s2, s3], outerMat, { capStart: outerMat, capEnd: outerMat }),
    ...box(
      [-len * 0.72, -halfW * 0.56, keelZ + 0.02],
      [len * 0.52, halfW * 0.56, keelZ + 0.036],
      innerMat,
    ),
  ];
  for (const [from, to] of [
    [s0, s1],
    [s1, s2],
    [s2, s3],
  ] as const) {
    for (const e of [2, 7]) mesh.push(...beam(from[e]!, to[e]!, 0.014, trimMat));
  }
  return mesh;
}

/** Sculpted Harbor Boat Hire (6 distinct hulls) + channel boats (Meadow Rafts & Breakwater Splash). */
function boat(style: Style, accent: Material, variant: number): Mesh {
  // Channel rides: Meadow Rafts (circular green raft) and Breakwater Splash Boats (wide yellow splash boat)
  if (style === 'channel') {
    if (accent === greenPaint) {
      // Meadow Rafts: circular leisure raft with rubber bumper ring, timber floor & riders
      const mesh: Mesh = [
        ...cylinder(0, 0, -0.02, 0.024, 0.145, 0.165, 14, rubber, { capBottom: true }),
        ...cylinder(0, 0, 0.024, 0.068, 0.165, 0.14, 14, greenPaint),
        ...cylinder(0, 0, 0.025, 0.048, 0.118, 0.118, 12, timber),
        ...cylinder(0, 0, 0.048, 0.1, 0.018, 0.016, 8, steel),
        ...cylinder(0, 0, 0.092, 0.108, 0.042, 0.042, 10, amber),
      ];
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        const rx = Math.cos(a) * 0.088;
        const ry = Math.sin(a) * 0.088;
        mesh.push(...seatedPassenger(rx, ry, 0.048, k % 2 === 0 ? white : orange, skin, iron, 0.8));
      }
      return mesh;
    }

    // Breakwater Splash Boats: wide-beam yellow & white splash boat with 3 bench rows & riders
    const mesh: Mesh = [
      ...boatHull(0.24, 0.155, -0.01, 0.095, accent, timber, white),
      // High flared splash-deflector bow shield & rubber bumper
      ...box([0.155, -0.115, 0.082], [0.23, 0.115, 0.135], white),
      ...box([0.21, -0.09, 0.045], [0.255, 0.09, 0.085], rubber),
    ];
    for (const [idx, x] of [-0.11, -0.01, 0.09].entries()) {
      mesh.push(
        ...box([x - 0.022, -0.11, 0.032], [x + 0.022, 0.11, 0.064], blue),
        ...beam([x + 0.034, -0.105, 0.092], [x + 0.034, 0.105, 0.092], 0.012, steel),
      );
      for (const side of [-0.055, 0.055]) {
        mesh.push(
          ...seatedPassenger(
            x,
            side,
            0.062,
            (idx + (side > 0 ? 1 : 0)) % 2 === 0 ? red : white,
            skin,
            wood,
            0.8,
          ),
        );
      }
    }
    return mesh;
  }

  // Harbor Boat Hire — 6 distinctly sculpted watercraft!
  // 0: Wooden Rowboat with thwart benches & twin angled oars
  if (variant === 0) {
    const mesh = boatHull(0.21, 0.105, -0.045, 0.048, wood, timber, timber);
    mesh.push(
      ...box([-0.08, -0.075, 0.015], [-0.035, 0.075, 0.038], timber),
      ...box([0.04, -0.07, 0.015], [0.085, 0.07, 0.038], timber),
      // Twin wooden oars resting in brass oarlocks
      ...beam([-0.02, -0.08, 0.055], [-0.14, -0.22, 0.015], 0.012, timber),
      ...beam([-0.02, 0.08, 0.055], [-0.14, 0.22, 0.015], 0.012, timber),
      ...box([-0.175, -0.24, 0.005], [-0.125, -0.2, 0.032], red),
      ...box([-0.175, 0.2, 0.005], [-0.125, 0.24, 0.032], red),
      ...seatedPassenger(-0.055, 0, 0.035, blue, skin, wood, 0.78),
    );
    return mesh;
  }

  // 1: Iconic White Swan Pedal Boat with graceful curved neck, orange beak & blue seats
  if (variant === 1) {
    const mesh = boatHull(0.2, 0.12, -0.045, 0.062, white, blue, white);
    mesh.push(
      // Sculpted swan wings along both flanks
      ...box([-0.14, -0.132, 0.035], [0.08, -0.102, 0.105], white),
      ...box([-0.14, 0.102, 0.035], [0.08, 0.132, 0.105], white),
      // Graceful curved swan neck rising from bow + head + bright orange beak
      ...beam([0.14, 0, 0.052], [0.18, 0, 0.155], 0.034, white),
      ...beam([0.18, 0, 0.155], [0.145, 0, 0.225], 0.032, white),
      ...cylinder(0.165, 0, 0.205, 0.245, 0.028, 0.024, 8, white),
      ...xCylinder(0.185, 0.235, 0, 0.222, 0.018, 0.005, 8, orange),
      // Tail feathers & twin pedal seats
      ...polygon(
        [
          [-0.2, -0.07, 0.055],
          [-0.25, 0, 0.115],
          [-0.2, 0.07, 0.055],
        ],
        white,
      ),
      ...box([-0.08, -0.075, 0.02], [-0.02, 0.075, 0.058], blue),
      ...seatedPassenger(-0.045, -0.038, 0.052, red, skin, iron, 0.75),
      ...seatedPassenger(-0.045, 0.038, 0.052, amber, skin, wood, 0.75),
    );
    return mesh;
  }

  // 2: Sleek Forest-Green Touring Canoe with upturned bow/stern decks & paddle
  if (variant === 2) {
    const mesh = boatHull(0.25, 0.082, -0.045, 0.048, greenPaint, timber, wood);
    mesh.push(
      // Pointed upturned bow & stern end caps
      ...beam([0.21, 0, 0.048], [0.27, 0, 0.085], 0.026, greenPaint),
      ...beam([-0.21, 0, 0.048], [-0.27, 0, 0.085], 0.026, greenPaint),
      ...box([-0.1, -0.055, 0.015], [-0.06, 0.055, 0.036], timber),
      ...box([0.06, -0.055, 0.015], [0.1, 0.055, 0.036], timber),
      ...beam([-0.02, -0.15, 0.058], [0.06, 0.15, 0.035], 0.012, timber),
      ...seatedPassenger(-0.075, 0, 0.034, orange, skin, iron, 0.76),
    );
    return mesh;
  }

  // 3: Crimson Sport Kayak with decked hull, oval cockpit rim & double-bladed paddle
  if (variant === 3) {
    const mesh = boatHull(0.26, 0.072, -0.042, 0.042, red, iron, white);
    mesh.push(
      // Enclosed streamlined fore and aft kayak decks
      ...box([0.05, -0.065, 0.032], [0.22, 0.065, 0.054], red),
      ...box([-0.22, -0.065, 0.032], [-0.07, 0.065, 0.054], red),
      // White raised cockpit coaming ring
      ...cylinder(-0.01, 0, 0.04, 0.058, 0.058, 0.056, 10, white, { capTop: false }),
      // Double-bladed kayak paddle held across cockpit
      ...beam([0.02, -0.22, 0.095], [0.02, 0.22, 0.075], 0.01, steel),
      ...box([0.005, -0.26, 0.085], [0.035, -0.2, 0.11], amber),
      ...box([0.005, 0.2, 0.06], [0.035, 0.26, 0.085], amber),
      ...seatedPassenger(-0.015, 0, 0.032, amber, skin, iron, 0.78),
    );
    return mesh;
  }

  // 4: White & Navy Pleasure Sailboat with billowing triangular mainsail, jib & red mast pennant
  if (variant === 4) {
    const mesh = boatHull(0.22, 0.11, -0.048, 0.055, white, timber, blue);
    mesh.push(
      // Blue waterline racing stripe & foredeck
      ...box([-0.14, -0.112, 0.012], [0.14, 0.112, 0.032], blue),
      ...box([0.04, -0.095, 0.042], [0.19, 0.095, 0.062], white),
      // Tall aluminum mast & horizontal boom
      ...beam([0.03, 0, 0.05], [0.03, 0, 0.42], 0.015, steel),
      ...beam([0.03, 0, 0.13], [-0.18, 0.025, 0.135], 0.012, steel),
      // Billowing crisp white triangular mainsail
      ...polygon(
        [
          [0.03, 0, 0.135],
          [0.03, 0, 0.405],
          [-0.175, 0.035, 0.14],
        ],
        white,
      ),
      // Triangular foresail jib
      ...polygon(
        [
          [0.035, 0, 0.14],
          [0.035, 0, 0.36],
          [0.195, -0.018, 0.072],
        ],
        foam,
      ),
      // Red masthead burgee pennant
      ...polygon(
        [
          [0.03, 0, 0.4],
          [0.03, 0, 0.425],
          [-0.045, 0.01, 0.412],
        ],
        red,
      ),
      ...seatedPassenger(-0.06, -0.02, 0.04, blue, skin, white, 0.76),
    );
    return mesh;
  }

  // 5: Classic Electric Canopy Launch with mahogany deck, curved glass windscreen & striped awning
  const mesh = boatHull(0.23, 0.115, -0.045, 0.062, purple, timber, white);
  mesh.push(
    // Glossy foredeck & wrap-around glass windscreen
    ...box([0.06, -0.1, 0.045], [0.21, 0.1, 0.072], wood),
    ...box([0.05, -0.098, 0.068], [0.125, 0.098, 0.122], glass),
    ...beam([0.05, -0.098, 0.124], [0.125, -0.098, 0.124], 0.01, steel),
    ...beam([0.05, 0.098, 0.124], [0.125, 0.098, 0.124], 0.01, steel),
    ...beam([0.125, -0.098, 0.124], [0.125, 0.098, 0.124], 0.01, steel),
    // Striped sun-canopy awning on four slender brass stanchions
    ...beam([-0.15, -0.092, 0.06], [-0.15, -0.092, 0.195], 0.01, brass),
    ...beam([-0.15, 0.092, 0.06], [-0.15, 0.092, 0.195], 0.01, brass),
    ...beam([0.03, -0.092, 0.06], [0.03, -0.092, 0.195], 0.01, brass),
    ...beam([0.03, 0.092, 0.06], [0.03, 0.092, 0.195], 0.01, brass),
    ...box([-0.165, -0.105, 0.192], [0.045, 0.105, 0.212], white),
    ...box([-0.165, -0.042, 0.196], [0.045, 0.042, 0.216], purple),
    ...seatedPassenger(-0.07, 0, 0.045, white, skin, iron, 0.78),
  );
  return mesh;
}

/** Two-seat inflatable dinghy-slide raft with sculpted bumper tubes, splash rail & grab handles. */
function dinghy(accent: Material): Mesh {
  const ring = (z0: number, z1: number, rad0: number, rad1: number, mat: Material) =>
    mapMesh(cylinder(0, 0, z0, z1, rad0, rad1, 14, mat, { capTop: false }), ([x, y, z]) => [
      x * 1.65,
      y * 0.88 * (x > 0 ? 1 - x * 1.05 : 1),
      z,
    ]);
  return [
    ...ring(-0.035, 0.008, 0.098, 0.155, rubber),
    ...ring(0.008, 0.04, 0.155, 0.168, accent),
    ...ring(0.04, 0.078, 0.168, 0.145, accent),
    ...ring(0.078, 0.088, 0.145, 0.12, white),
    ...ring(0.088, 0.032, 0.12, 0.102, accent),
    // Waterproof inflatable floor & twin contoured cushioned bolsters
    ...box([-0.165, -0.078, 0.012], [0.15, 0.078, 0.032], rubber),
    ...box([-0.1, -0.075, 0.032], [-0.045, 0.075, 0.062], steel),
    ...box([0.025, -0.072, 0.032], [0.075, 0.072, 0.062], steel),
    // Side grab loops & bow painter line
    ...beam([-0.06, -0.145, 0.084], [0.06, -0.145, 0.084], 0.012, white),
    ...beam([-0.06, 0.145, 0.084], [0.06, 0.145, 0.084], 0.012, white),
    ...beam([0.17, -0.062, 0.088], [0.238, 0, 0.098], 0.014, white),
    ...beam([0.238, 0, 0.098], [0.17, 0.062, 0.088], 0.014, white),
  ];
}

/** Iconic retro yellow submarine with panoramic nose dome, portholes, conning tower & propeller. */
function submarine(accent: Material): Mesh {
  return [
    // Tapered streamlined pressure hull along X axis
    ...xCylinder(-0.22, -0.13, 0, 0.055, 0.042, 0.105, 12, accent),
    ...xCylinder(-0.13, 0.14, 0, 0.055, 0.105, 0.105, 12, accent),
    ...xCylinder(0.14, 0.225, 0, 0.055, 0.105, 0.055, 12, accent),
    // Panoramic curved glass nose observation dome + glowing front spotlight
    ...xCylinder(0.215, 0.265, 0, 0.055, 0.058, 0.018, 10, glass),
    ...xCylinder(0.2, 0.24, 0, 0.005, 0.016, 0.016, 8, HEADLAMP_MAT),
    // Brass-rimmed side observation portholes along hull
    ...box([-0.095, -0.108, 0.042], [-0.045, 0.108, 0.08], glass),
    ...box([-0.02, -0.108, 0.042], [0.03, 0.108, 0.08], glass),
    ...box([0.055, -0.108, 0.042], [0.105, 0.108, 0.08], glass),
    // Crisp red waterline stripe along the yellow pressure hull waist
    ...box([-0.135, -0.108, 0.045], [0.145, 0.108, 0.064], red),
    // Twin forward diving planes
    ...box([0.08, -0.165, 0.048], [0.13, 0.165, 0.062], steel),
    // Rear cruciform tail fins & brass shrouded propeller
    ...box([-0.245, -0.012, 0.0], [-0.185, 0.012, 0.125], accent),
    ...box([-0.245, -0.095, 0.048], [-0.195, 0.095, 0.064], steel),
    ...xCylinder(-0.262, -0.222, 0, 0.055, 0.042, 0.042, 8, brass),
    // Sculpted conning tower (sail) + top hatch + tall brass/steel periscope
    ...cylinder(0.01, 0, 0.135, 0.225, 0.052, 0.044, 10, accent),
    ...cylinder(0.01, 0, 0.222, 0.236, 0.048, 0.042, 10, steel),
    ...cylinder(0.025, 0, 0.23, 0.315, 0.014, 0.012, 8, steel),
    ...box([0.02, -0.014, 0.3], [0.062, 0.014, 0.322], brass),
  ];
}

/** Scenic glass-and-brass lift cab or streamlined suspended European aerial tramway cabin. */
function cabinVehicle(style: 'lift' | 'hanging', accent: Material): Mesh {
  if (style === 'lift') {
    return [
      // Heavy steel floor deck & ornate red dado base
      ...box([-0.185, -0.155, 0], [0.185, 0.155, 0.036], steel),
      ...box([-0.175, -0.145, 0.036], [0.175, 0.145, 0.095], accent),
      // Panoramic wrap-around glass observation windows with brass corner mullions
      ...box([-0.165, -0.138, 0.095], [0.165, 0.138, 0.235], glass),
      ...box([-0.178, -0.15, 0.09], [-0.152, -0.124, 0.24], brass),
      ...box([0.152, -0.15, 0.09], [0.178, -0.124, 0.24], brass),
      ...box([-0.178, 0.124, 0.09], [-0.152, 0.15, 0.24], brass),
      ...box([0.152, 0.124, 0.09], [0.178, 0.15, 0.24], brass),
      // Domed pavilion cab roof with brass cornice & overhead hoist yoke
      ...box([-0.19, -0.16, 0.235], [0.19, 0.16, 0.265], accent),
      ...box([-0.15, -0.12, 0.265], [0.15, 0.12, 0.295], brass),
      ...beam([-0.12, 0, 0.29], [0, 0, 0.35], 0.022, steel),
      ...beam([0.12, 0, 0.29], [0, 0, 0.35], 0.022, steel),
    ];
  }

  // Hanging Tramway: streamlined retro suspended cable-tram fuselage + overhead bogie carriage
  const section = (x: number, w: number, z0: number, z1: number): Vec3[] => [
    [x, -w * 0.85, z0],
    [x, -w, (z0 + z1) * 0.45],
    [x, -w * 0.9, z1],
    [x, w * 0.9, z1],
    [x, w, (z0 + z1) * 0.45],
    [x, w * 0.85, z0],
    [x, -w * 0.85, z0],
  ];
  return [
    ...loftStations(
      [
        section(-0.22, 0.092, 0.065, 0.245),
        section(-0.17, 0.118, 0.052, 0.265),
        section(0.17, 0.118, 0.052, 0.265),
        section(0.22, 0.092, 0.065, 0.245),
      ],
      accent,
      { capStart: white, capEnd: white },
    ),
    // Crisp white belt stripe & wrap-around panoramic tram windows
    ...box([-0.195, -0.122, 0.118], [0.195, 0.122, 0.145], white),
    ...box([-0.185, -0.122, 0.148], [0.185, 0.122, 0.232], glass),
    // Glowing brass front headlight
    ...box([0.215, -0.026, 0.098], [0.234, 0.026, 0.132], HEADLAMP_MAT),
    // Roof ventilation pod + twin curved suspension hanger arms + overhead beam bogie carriage
    ...box([-0.12, -0.055, 0.262], [0.12, 0.055, 0.285], white),
    ...beam([-0.08, 0, 0.265], [-0.08, 0, 0.42], 0.028, steel),
    ...beam([0.08, 0, 0.265], [0.08, 0, 0.42], 0.028, steel),
    ...box([-0.14, -0.085, 0.39], [0.14, 0.085, 0.455], iron),
    ...box([-0.12, -0.092, 0.415], [0.12, 0.092, 0.445], brass),
  ];
}

/** Charming retro bubble-canopy helicopter car with bumblebee stripes, twin rotors & skids. */
function helicopter(accent: Material): Mesh {
  return [
    // Rounded teardrop yellow fuselage with black bumblebee racing bands
    ...xCylinder(-0.14, -0.06, 0, 0.155, 0.048, 0.088, 10, accent),
    ...xCylinder(-0.06, 0.1, 0, 0.155, 0.088, 0.088, 10, accent),
    ...xCylinder(-0.05, -0.015, 0, 0.155, 0.092, 0.092, 10, iron, {
      capStart: false,
      capEnd: false,
    }),
    ...xCylinder(0.015, 0.048, 0, 0.155, 0.092, 0.092, 10, iron, {
      capStart: false,
      capEnd: false,
    }),
    // Wide panoramic curved bubble cockpit glass canopy
    ...xCylinder(0.085, 0.185, 0, 0.16, 0.088, 0.042, 10, glass),
    ...xCylinder(0.175, 0.205, 0, 0.15, 0.042, 0.018, 8, accent),
    // Tapered rear tail boom + vertical stabilizer fin + spinning tail rotor
    ...xCylinder(-0.31, -0.12, 0, 0.185, 0.018, 0.042, 8, accent),
    ...box([-0.33, -0.012, 0.165], [-0.27, 0.012, 0.265], accent),
    ...box([-0.315, -0.014, 0.235], [-0.28, 0.014, 0.258], iron),
    ...beam([-0.31, 0.028, 0.185], [-0.31, 0.028, 0.275], 0.014, steel),
    // Main rotor mast, hub & wide twin-blade overhead rotor with bright tips
    ...cylinder(0.0, 0, 0.232, 0.318, 0.02, 0.016, 8, steel),
    ...cylinder(0.0, 0, 0.31, 0.332, 0.032, 0.026, 8, iron),
    ...beam([-0.28, -0.06, 0.322], [0.28, 0.06, 0.322], 0.032, iron, 0.012),
    ...beam([-0.06, -0.26, 0.322], [0.06, 0.26, 0.322], 0.024, steel, 0.01),
    // Tubular steel landing skids + angled strut legs
    ...beam([-0.15, -0.092, 0.068], [0.16, -0.092, 0.068], 0.018, steel),
    ...beam([-0.15, 0.092, 0.068], [0.16, 0.092, 0.068], 0.018, steel),
    ...beam([-0.06, -0.06, 0.125], [-0.06, -0.092, 0.068], 0.015, steel),
    ...beam([-0.06, 0.06, 0.125], [-0.06, 0.092, 0.068], 0.015, steel),
    ...beam([0.07, -0.06, 0.125], [0.07, -0.092, 0.068], 0.015, steel),
    ...beam([0.07, 0.06, 0.125], [0.07, 0.092, 0.068], 0.015, steel),
  ];
}

/** Sculpted miniature-golf player swinging a steel putter at a bright white golf ball. */
function golfer(accent: Material): Mesh {
  return [
    // Two standing legs with shoes
    ...cylinder(-0.015, -0.022, 0.042, 0.115, 0.016, 0.018, 7, iron),
    ...cylinder(-0.015, 0.022, 0.042, 0.115, 0.016, 0.018, 7, iron),
    ...box([-0.026, -0.034, 0.038], [0.015, -0.008, 0.056], white),
    ...box([-0.026, 0.008, 0.038], [0.015, 0.034, 0.056], white),
    // Crisp polo shirt torso + neck + sculpted head + sporty cap visor
    ...cylinder(-0.01, 0, 0.112, 0.195, 0.028, 0.034, 8, accent),
    ...cylinder(0.0, 0, 0.194, 0.244, 0.024, 0.026, 8, skin),
    ...cylinder(-0.004, 0, 0.236, 0.258, 0.028, 0.02, 8, red),
    ...box([0.01, -0.022, 0.236], [0.044, 0.022, 0.246], red),
    // Arms gripping golf putter + steel putter shaft & clubhead + bright white golf ball
    ...beam([0.0, -0.034, 0.175], [0.045, -0.015, 0.135], 0.015, skin),
    ...beam([0.0, 0.034, 0.175], [0.045, 0.015, 0.135], 0.015, skin),
    ...beam([0.045, 0, 0.14], [0.088, -0.052, 0.048], 0.01, steel),
    ...box([0.078, -0.072, 0.044], [0.105, -0.032, 0.06], steel),
    ...cylinder(0.118, -0.05, 0.042, 0.066, 0.014, 0.014, 6, white),
  ];
}

/** Iconic vintage antique touring roadster with brass radiator grille, fenders, headlamps & spare tire. */
function vintageCar(accent: Material): Mesh {
  const mesh: Mesh = [
    // Low vintage chassis frame & timber side running boards
    ...box([-0.19, -0.086, 0.062], [0.18, 0.086, 0.088], iron),
    ...box([-0.12, -0.114, 0.068], [0.11, 0.114, 0.084], wood),
    // Long sculpted vintage engine hood + gleaming vertical brass radiator grille & cap
    ...box([0.04, -0.072, 0.086], [0.185, 0.072, 0.162], accent),
    ...box([0.178, -0.062, 0.086], [0.2, 0.062, 0.168], brass),
    ...cylinder(0.19, 0, 0.166, 0.184, 0.012, 0.008, 6, brass),
    // Twin round brass headlamps with glowing lenses + front chrome bumper
    ...xCylinder(0.178, 0.215, -0.074, 0.125, 0.02, 0.02, 8, brass),
    ...xCylinder(0.212, 0.222, -0.074, 0.125, 0.016, 0.016, 8, HEADLAMP_MAT),
    ...xCylinder(0.178, 0.215, 0.074, 0.125, 0.02, 0.02, 8, brass),
    ...xCylinder(0.212, 0.222, 0.074, 0.125, 0.016, 0.016, 8, HEADLAMP_MAT),
    ...box([0.205, -0.105, 0.065], [0.224, 0.105, 0.086], steel),
    // Sculpted open touring body tub + tufted leather seat + folded convertible top
    ...box([-0.195, -0.094, 0.086], [0.045, 0.094, 0.156], accent),
    ...box([-0.165, -0.076, 0.105], [0.015, 0.076, 0.142], timber),
    ...box([-0.175, -0.082, 0.14], [-0.115, 0.082, 0.195], wood),
    ...box([-0.208, -0.098, 0.155], [-0.155, 0.098, 0.202], white),
    // Brass-framed raked glass windshield
    ...box([0.026, -0.084, 0.156], [0.046, 0.084, 0.22], glass),
    ...beam([0.036, -0.086, 0.156], [0.036, -0.086, 0.224], 0.012, brass),
    ...beam([0.036, 0.086, 0.156], [0.036, 0.086, 0.224], 0.012, brass),
    ...beam([0.036, -0.088, 0.224], [0.036, 0.088, 0.224], 0.012, brass),
    // Sweeping front & rear fenders over wheel arches
    ...box([0.085, -0.118, 0.115], [0.195, -0.075, 0.132], iron),
    ...box([0.085, 0.075, 0.115], [0.195, 0.118, 0.132], iron),
    ...box([-0.2, -0.118, 0.115], [-0.085, -0.075, 0.132], iron),
    ...box([-0.2, 0.075, 0.115], [-0.085, 0.118, 0.132], iron),
    // Rear-mounted spare wheel
    ...xCylinder(-0.228, -0.198, 0, 0.12, 0.042, 0.042, 10, rubber),
    ...xCylinder(-0.232, -0.196, 0, 0.12, 0.02, 0.02, 8, brass),
    // Two riders enjoying the vintage roadster
    ...seatedPassenger(-0.07, -0.04, 0.138, white, skin, red, 0.78),
    ...seatedPassenger(-0.07, 0.04, 0.138, amber, skin, wood, 0.78),
  ];

  // Four spoked vintage wheels with brass hubcaps
  for (const wx of [-0.14, 0.14]) {
    for (const wy of [-0.104, 0.104]) {
      mesh.push(...axleWheel(wx, wy, 0.074, 0.044, 0.022, rubber, brass, white));
    }
  }
  return mesh;
}

/** Gothic haunted ghost-train carriage with ribbed roof, wrought-iron cresting & glowing lanterns. */
function ghostCar(accent: Material): Mesh {
  const mesh: Mesh = [
    // Iron chassis + sculpted purple gothic carriage body
    ...box([-0.19, -0.095, 0.055], [0.18, 0.095, 0.088], iron),
    ...box([-0.185, -0.098, 0.088], [0.145, 0.098, 0.182], accent),
    // Tapered gothic nose cowl + golden crest emblem
    ...box([0.13, -0.078, 0.088], [0.2, 0.078, 0.155], accent),
    ...box([0.192, -0.028, 0.108], [0.21, 0.028, 0.148], brass),
    // Dark recessed gothic side window panels & iron mullions
    ...box([-0.15, -0.092, 0.175], [0.06, 0.092, 0.255], glass),
    ...box([-0.168, -0.098, 0.17], [-0.142, -0.076, 0.265], iron),
    ...box([-0.168, 0.076, 0.17], [-0.142, 0.098, 0.265], iron),
    ...box([0.042, -0.098, 0.17], [0.068, -0.076, 0.265], iron),
    ...box([0.042, 0.076, 0.17], [0.068, 0.098, 0.265], iron),
    // Ornate curved gothic hearse/canopy roof with spiked iron cresting
    ...box([-0.192, -0.11, 0.255], [0.085, 0.11, 0.285], iron),
    ...box([-0.165, -0.082, 0.282], [0.055, 0.082, 0.308], accent),
    ...box([-0.17, -0.014, 0.305], [0.06, 0.014, 0.326], brass),
    // Twin glowing warm amber carriage lanterns hung on front brass brackets
    ...beam([0.075, -0.095, 0.185], [0.115, -0.118, 0.205], 0.01, brass),
    ...beam([0.075, 0.095, 0.185], [0.115, 0.118, 0.205], 0.01, brass),
    ...box([0.098, -0.135, 0.168], [0.132, -0.102, 0.212], LANTERN_GLOW_MAT),
    ...box([0.098, 0.102, 0.168], [0.132, 0.135, 0.212], LANTERN_GLOW_MAT),
    ...box([0.095, -0.138, 0.21], [0.135, -0.099, 0.222], iron),
    ...box([0.095, 0.099, 0.21], [0.135, 0.138, 0.222], iron),
  ];

  for (const wx of [-0.13, 0.12]) {
    for (const wy of [-0.104, 0.104]) {
      mesh.push(...axleWheel(wx, wy, 0.072, 0.044, 0.022, iron, brass, steel));
    }
  }
  return mesh;
}

/** Rugged 4x4 safari/quarry truck with massive off-road tires, roll cage, lightbar & spare tire. */
function quarryTruck(accent: Material): Mesh {
  const mesh: Mesh = [
    // Heavy lifted steel chassis + front tubular bull-bar bumper
    ...box([-0.21, -0.102, 0.085], [0.2, 0.102, 0.115], iron),
    ...box([0.2, -0.12, 0.088], [0.23, 0.12, 0.128], steel),
    ...beam([0.22, -0.095, 0.128], [0.22, -0.095, 0.175], 0.014, steel),
    ...beam([0.22, 0.095, 0.128], [0.22, 0.095, 0.175], 0.014, steel),
    ...beam([0.22, -0.098, 0.172], [0.22, 0.098, 0.172], 0.014, steel),
    // Bold sculpted hood, radiator grille & glowing headlamps
    ...box([0.055, -0.105, 0.115], [0.205, 0.105, 0.188], accent),
    ...box([0.198, -0.072, 0.125], [0.214, 0.072, 0.178], iron),
    ...box([0.202, -0.096, 0.14], [0.218, -0.068, 0.17], HEADLAMP_MAT),
    ...box([0.202, 0.068, 0.14], [0.218, 0.096, 0.17], HEADLAMP_MAT),
    // Cab body + framed glass windshield + roof + amber off-road lightbar
    ...box([-0.045, -0.105, 0.115], [0.062, 0.105, 0.192], accent),
    ...box([-0.038, -0.096, 0.188], [0.055, 0.096, 0.258], glass),
    ...box([-0.048, -0.106, 0.252], [0.06, 0.106, 0.278], white),
    ...box([0.032, -0.065, 0.276], [0.056, -0.025, 0.3], HEADLAMP_MAT),
    ...box([0.032, 0.025, 0.276], [0.056, 0.065, 0.3], HEADLAMP_MAT),
    // Open rear cargo/safari bed with slatted sides, roll cage & bench seats
    ...box([-0.215, -0.108, 0.115], [-0.045, 0.108, 0.186], accent),
    ...box([-0.198, -0.088, 0.128], [-0.055, 0.088, 0.172], timber),
    // Tubular steel roll cage over rear bed
    ...beam([-0.2, -0.098, 0.185], [-0.2, -0.098, 0.272], 0.015, steel),
    ...beam([-0.2, 0.098, 0.185], [-0.2, 0.098, 0.272], 0.015, steel),
    ...beam([-0.2, -0.1, 0.272], [-0.2, 0.1, 0.272], 0.015, steel),
    ...beam([-0.2, -0.098, 0.272], [-0.042, -0.098, 0.268], 0.015, steel),
    ...beam([-0.2, 0.098, 0.272], [-0.042, 0.098, 0.268], 0.015, steel),
    // Chunky rear spare tire mounted on tailgate
    ...xCylinder(-0.248, -0.21, 0, 0.165, 0.052, 0.052, 10, rubber),
    ...xCylinder(-0.252, -0.208, 0, 0.165, 0.024, 0.024, 8, steel),
    // Two safari passengers riding in the open rear roll cage
    ...seatedPassenger(-0.125, -0.042, 0.168, amber, skin, wood, 0.8),
    ...seatedPassenger(-0.125, 0.042, 0.168, blue, skin, iron, 0.8),
  ];

  // Four massive chunky off-road tires
  for (const wx of [-0.14, 0.14]) {
    for (const wy of [-0.118, 0.118]) {
      mesh.push(...axleWheel(wx, wy, 0.095, 0.06, 0.036, rubber, steel));
    }
  }
  return mesh;
}

/** Streamlined elevated monorail pedal cycle with fairing shell, windshield, handlebars & riders. */
function pedalCycle(accent: Material): Mesh {
  return [
    // Beam-straddling under-bogie + streamlined fiberglass side-by-side cycle pod
    ...box([-0.14, -0.068, 0.075], [0.14, 0.068, 0.115], iron),
    ...box([-0.18, -0.095, 0.112], [0.17, 0.095, 0.168], accent),
    // Tapered aerodynamic nose cone & glowing headlamp
    ...xCylinder(0.15, 0.225, 0, 0.142, 0.068, 0.03, 10, accent),
    ...xCylinder(0.215, 0.232, 0, 0.142, 0.022, 0.022, 8, HEADLAMP_MAT),
    // Crisp white racing stripe + swept clear windshield + steel handlebars
    ...box([-0.185, -0.098, 0.148], [0.172, 0.098, 0.164], white),
    ...box([0.095, -0.075, 0.165], [0.145, 0.075, 0.222], glass),
    ...beam([0.085, 0, 0.158], [0.075, 0, 0.228], 0.015, steel),
    ...yCylinder(0.075, -0.085, 0.085, 0.228, 0.01, 0.01, 6, steel),
    // Rear backrest roll hoop & two seated cyclists
    ...box([-0.17, -0.082, 0.165], [-0.135, 0.082, 0.215], steel),
    ...seatedPassenger(-0.04, -0.042, 0.16, white, skin, red, 0.8),
    ...seatedPassenger(-0.04, 0.042, 0.16, amber, skin, blue, 0.8),
    // Twin rail-riding wheels visible under bogie
    ...axleWheel(-0.11, -0.078, 0.095, 0.032, 0.018, rubber, steel),
    ...axleWheel(-0.11, 0.078, 0.095, 0.032, 0.018, rubber, steel),
    ...axleWheel(0.11, -0.078, 0.095, 0.032, 0.018, rubber, steel),
    ...axleWheel(0.11, 0.078, 0.095, 0.032, 0.018, rubber, steel),
  ];
}

function vehicle(style: Style, accent: Material, variant: number): Mesh {
  if (style === 'dock' || style === 'channel') return boat(style, accent, variant);
  if (style === 'submarine') return submarine(accent);
  if (style === 'lift' || style === 'hanging') return cabinVehicle(style, accent);
  if (style === 'helicopter') return helicopter(accent);
  if (style === 'golf') return golfer(accent);
  if (style === 'truck') return quarryTruck(accent);
  if (style === 'ghost') return ghostCar(accent);
  if (style === 'cycle') return pedalCycle(accent);
  return vintageCar(accent);
}

export const DISTRICT_STYLES: readonly TransportStyle[] = DISTRICT_RIDES.map(
  ({ ride, family, style, paint: color }) => {
    const accent = color === 'green' ? greenPaint : paint(color, { finish: 'paint' });
    return {
      style: family,
      pieces: PIECES.filter((piece) =>
        RIDE_CATALOG[ride].trackRules?.allowedPieces?.includes(piece.id),
      ),
      variants: style === 'dock' ? 6 : undefined,
      track: (piece) => routeTrack(style, piece, accent),
      car: (heading, pitch, variant = 0) =>
        orientVehicle(
          family === 'spiral-creek-dinghies' ? dinghy(accent) : vehicle(style, accent, variant),
          heading,
          style === 'lift' ? 'flat' : pitch,
        ),
    };
  },
);
