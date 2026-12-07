import { WATER_RIDES } from '../../../src/render/ride-modules/water';
import { CAR_PITCH_DEGREES } from '../../../src/render/coaster-art';
import { beam, box, cylinder, loft, material, polygon, quad, rotateY, rotateZ } from '../mesh';
import type { Material, Mesh, Vec3 } from '../mesh';
import { ramp } from '../palette';
import { carRiderMesh } from './coaster/cars';
import { toLevels } from './coaster/frames';
import { LOG_FLUME_MODEL } from './log-flume';
import { RIVER_RAPIDS_MODEL } from './river-rapids';
import { seatedPassenger } from './transport-track';
import { waterTrackMesh } from './water-track';
import type { RideModel } from './ride-model';

type Rgb3 = readonly [number, number, number];

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function cedarBarkMat(): Material {
  return material(ramp('wood'), {
    finish: 'wood',
    rgbShader: (p, normal, ndotl) => {
      const furrow =
        Math.sin(p[0] * 46 + Math.sin(p[1] * 32) * 1.4) * 0.5 +
        Math.cos(p[2] * 70 + p[0] * 18) * 0.25;
      const t = Math.max(0, Math.min(1, furrow * 0.5 + 0.5));
      const base: Rgb3 = [126, 72, 42];
      const dark: Rgb3 = [78, 42, 26];
      const warm: Rgb3 = [164, 102, 58];
      const mix: Rgb3 =
        t < 0.5
          ? [
              dark[0] + (base[0] - dark[0]) * (t * 2),
              dark[1] + (base[1] - dark[1]) * (t * 2),
              dark[2] + (base[2] - dark[2]) * (t * 2),
            ]
          : [
              base[0] + (warm[0] - base[0]) * ((t - 0.5) * 2),
              base[1] + (warm[1] - base[1]) * ((t - 0.5) * 2),
              base[2] + (warm[2] - base[2]) * ((t - 0.5) * 2),
            ];
      const wetSpec = Math.pow(Math.max(0, ndotl), 3.6) * 26 + Math.max(0, normal[2]) * 8;
      return [
        clamp255(mix[0] + wetSpec),
        clamp255(mix[1] + wetSpec * 0.88),
        clamp255(mix[2] + wetSpec * 0.72),
      ];
    },
  });
}

function sapwoodMat(): Material {
  return material(ramp('timber'), {
    finish: 'wood',
    rgbShader: (p, normal, ndotl) => {
      const ring = Math.sin(Math.hypot(p[1] * 48, (p[2] - 0.12) * 48)) * 0.5 + 0.5;
      const spec = Math.pow(Math.max(0, ndotl), 3.5) * 18 + Math.max(0, normal[2]) * 6;
      return [
        clamp255(198 - ring * 26 + spec),
        clamp255(152 - ring * 24 + spec * 0.88),
        clamp255(98 - ring * 18 + spec * 0.65),
      ];
    },
  });
}

function wetPaintMat(rampName: string, rgb: Rgb3, gloss = 0.65): Material {
  return material(ramp(rampName), {
    finish: 'paint',
    rgbShader: (_p, normal, ndotl) => {
      const spec = Math.pow(Math.max(0, ndotl), 2.8) * gloss * 48 + Math.max(0, normal[2]) * 12;
      return [
        clamp255(rgb[0] + spec * 1.05),
        clamp255(rgb[1] + spec * 0.98),
        clamp255(rgb[2] + spec * 0.88),
      ];
    },
  });
}

function metalMat(rampName: string, rgb: Rgb3, sheen = 0.75): Material {
  return material(ramp(rampName), {
    finish: 'metal',
    rgbShader: (_p, normal, ndotl) => {
      const glint = Math.pow(Math.max(0, ndotl), 2.4) * sheen * 56 + Math.max(0, normal[2]) * 12;
      return [
        clamp255(rgb[0] + glint),
        clamp255(rgb[1] + glint * 0.96),
        clamp255(rgb[2] + glint * 0.88),
      ];
    },
  });
}

const CEDAR_BARK = cedarBarkMat();
const CEDAR_SAPWOOD = sapwoodMat();
const CEDAR_GUNWALE = wetPaintMat('wood', [156, 98, 56], 0.35);
const WROUGHT_IRON = metalMat('gloom', [46, 50, 62], 0.5);
const BRASS_RIVET = metalMat('yellow', [220, 178, 66], 0.85);
const CHROME_RAIL = metalMat('steel', [192, 206, 222], 0.9);
const LEATHER_CUSHION = wetPaintMat('red', [176, 48, 46], 0.45);
const WET_RUBBER = wetPaintMat('gloom', [44, 48, 58], 0.55);
const RAFT_YELLOW = wetPaintMat('yellow', [242, 198, 52], 0.72);
const RAFT_ORANGE = wetPaintMat('orange', [236, 118, 42], 0.72);
const RAFT_RED = wetPaintMat('red', [214, 52, 48], 0.72);
const RAFT_DECK = wetPaintMat('blue', [52, 116, 168], 0.5);
const RAFT_SEAT = wetPaintMat('steel', [86, 102, 122], 0.38);
const ROPE_WHITE = wetPaintMat('white', [244, 238, 224], 0.3);
const VEST_ORANGE = wetPaintMat('orange', [238, 124, 44], 0.45);
const VEST_BLUE = wetPaintMat('blue', [54, 132, 212], 0.45);
const VEST_RED = wetPaintMat('red', [214, 58, 56], 0.45);
const VEST_GREEN = wetPaintMat('green', [54, 158, 92], 0.45);
const VEST_YELLOW = wetPaintMat('yellow', [238, 194, 54], 0.45);
const VEST_TEAL = wetPaintMat('foam', [56, 172, 178], 0.45);
const SKIN_LIGHT = wetPaintMat('skin', [238, 188, 152], 0.15);
const SKIN_WARM = wetPaintMat('animal-chestnut', [176, 122, 86], 0.15);
const HAIR_DARK = wetPaintMat('gloom', [42, 34, 38], 0.2);
const HAIR_BROWN = wetPaintMat('wood', [118, 68, 40], 0.2);

/**
 * Sculpted hollowed-out cedar log boat with carved organic bark texture, cut-log growth-ring
 * stern, upturned carved bow prow, hammered wrought-iron binding hoops with brass rivets,
 * warm sapwood interior, tufted leather seats, chrome grab handles, and lively riders.
 */
function sculptedLogBoat(passengers: number, pitch: number): Mesh {
  const section = (x: number, w: number, bottom: number, top: number): Vec3[] => [
    [x, -w * 0.58, bottom],
    [x, -w * 0.94, bottom + 0.032],
    [x, -w * 1.04, (bottom + top) * 0.54],
    [x, -w * 0.92, top],
    [x, -w * 0.66, top + 0.006],
    [x, -w * 0.56, bottom + 0.036],
    [x, w * 0.56, bottom + 0.036],
    [x, w * 0.66, top + 0.006],
    [x, w * 0.92, top],
    [x, w * 1.04, (bottom + top) * 0.54],
    [x, w * 0.94, bottom + 0.032],
    [x, w * 0.58, bottom],
    [x, -w * 0.58, bottom],
  ];

  const stern = section(-0.245, 0.082, 0.072, 0.172);
  const aft = section(-0.155, 0.122, 0.068, 0.17);
  const mid = section(0.02, 0.126, 0.068, 0.17);
  const bow = section(0.155, 0.114, 0.074, 0.178);
  const prow = section(0.255, 0.042, 0.098, 0.214);

  const mesh: Mesh = [
    ...loft(stern, aft, CEDAR_BARK),
    ...loft(aft, mid, CEDAR_BARK),
    ...loft(mid, bow, CEDAR_BARK),
    ...loft(bow, prow, CEDAR_BARK),
    // Cut-log concentric sapwood stern face & upturned carved prow nose
    ...polygon(stern.slice(0, -1).reverse(), CEDAR_SAPWOOD),
    ...polygon(prow.slice(0, -1), CEDAR_GUNWALE),
    // Smooth hollowed sapwood inner floor deck
    ...box([-0.175, -0.076, 0.096], [0.165, 0.076, 0.114], CEDAR_SAPWOOD),
  ];

  // Carved warm timber gunwale lips hugging both hollowed rims
  for (const [from, to] of [
    [stern, aft],
    [aft, mid],
    [mid, bow],
    [bow, prow],
  ] as const) {
    for (const edge of [3, 8]) {
      mesh.push(...beam(from[edge]!, to[edge]!, 0.02, CEDAR_GUNWALE));
    }
  }

  // Twin forged wrought-iron binding hoops with gleaming brass corner rivets + rubber bow bumper
  for (const bx of [-0.165, 0.165]) {
    mesh.push(
      ...beam([bx, -0.106, 0.174], [bx, 0.106, 0.174], 0.018, WROUGHT_IRON),
      ...beam([bx, -0.126, 0.12], [bx, -0.106, 0.174], 0.018, WROUGHT_IRON),
      ...beam([bx, 0.126, 0.12], [bx, 0.106, 0.174], 0.018, WROUGHT_IRON),
      ...box([bx - 0.01, -0.116, 0.152], [bx + 0.01, -0.102, 0.168], BRASS_RIVET),
      ...box([bx - 0.01, 0.102, 0.152], [bx + 0.01, 0.116, 0.168], BRASS_RIVET),
    );
  }
  mesh.push(...box([0.232, -0.044, 0.136], [0.268, 0.044, 0.202], WET_RUBBER));

  // Four tufted crimson leather seats + gleaming chrome front grab handles + riders
  const raised = pitch <= -2;
  for (let seat = 0; seat < 4; seat++) {
    const x = -0.135 + seat * 0.088;
    mesh.push(
      ...box([x - 0.024, -0.072, 0.11], [x + 0.024, 0.072, 0.132], CEDAR_GUNWALE),
      ...box([x - 0.02, -0.066, 0.13], [x + 0.02, 0.066, 0.146], LEATHER_CUSHION),
      ...beam([x + 0.038, -0.068, 0.164], [x + 0.038, 0.068, 0.164], 0.012, CHROME_RAIL),
    );
    if (seat < passengers) {
      mesh.push(...carRiderMesh(x, 0, 0.14, seat, raised));
    }
  }

  return mesh;
}

/**
 * Plump circular multi-passenger inflatable white-water pontoon raft with rounded wet-rubber
 * torus bumper, 8 bright segmented buoyancy panels, woven perimeter grab-rope with cleats,
 * gleaming stainless-steel central grab-ring hub, and colorful life-vested riders facing inward.
 */
function sculptedRapidsRaft(angle: number, passengers: number): Mesh {
  const z = 0.104;
  const mesh: Mesh = [
    // Lower dark wet-rubber waterline bumper tube hugging the rushing rapids
    ...cylinder(0, 0, z - 0.012, z + 0.036, 0.156, 0.184, 18, WET_RUBBER, { capBottom: true }),
    ...cylinder(0, 0, z + 0.036, z + 0.062, 0.184, 0.188, 18, WET_RUBBER, { capTop: false }),
    // Recessed non-slip teal-blue floor deck + contoured inner seating ring
    ...cylinder(0, 0, z + 0.042, z + 0.058, 0.136, 0.136, 16, RAFT_DECK),
    ...cylinder(0, 0, z + 0.058, z + 0.088, 0.138, 0.126, 16, RAFT_SEAT),
  ];

  // Eight plump bright segmented buoyancy pontoon chambers wrapping OVER the outer upper shoulder
  const panelColors: readonly Material[] = [
    RAFT_YELLOW,
    RAFT_ORANGE,
    RAFT_YELLOW,
    RAFT_RED,
    RAFT_YELLOW,
    RAFT_ORANGE,
    RAFT_YELLOW,
    RAFT_RED,
  ];
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const a0 = angle + (i / segs) * Math.PI * 2;
    const a1 = angle + ((i + 1) / segs) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const col = panelColors[i]!;
    // Outer upper curved pontoon flank (visible from isometric side view!)
    mesh.push(
      ...quad(
        [
          [c0 * 0.188, s0 * 0.188, z + 0.058],
          [c1 * 0.188, s1 * 0.188, z + 0.058],
          [c1 * 0.18, s1 * 0.18, z + 0.094],
          [c0 * 0.18, s0 * 0.18, z + 0.094],
        ],
        col,
      ),
      // Top rounded crown of inflatable buoyancy chamber
      ...quad(
        [
          [c0 * 0.18, s0 * 0.18, z + 0.094],
          [c1 * 0.18, s1 * 0.18, z + 0.094],
          [c1 * 0.146, s1 * 0.146, z + 0.112],
          [c0 * 0.146, s0 * 0.146, z + 0.112],
        ],
        col,
      ),
      // Inner lip sloping down to the cushioned seating ring
      ...quad(
        [
          [c0 * 0.146, s0 * 0.146, z + 0.112],
          [c1 * 0.146, s1 * 0.146, z + 0.112],
          [c1 * 0.124, s1 * 0.124, z + 0.094],
          [c0 * 0.124, s0 * 0.124, z + 0.094],
        ],
        col,
      ),
      // Crisp dark vulcanized rubber seam rib between pontoon chambers
      ...beam(
        [c0 * 0.186, s0 * 0.186, z + 0.064],
        [c0 * 0.146, s0 * 0.146, z + 0.114],
        0.009,
        WET_RUBBER,
      ),
      // Crisp white woven perimeter grab-rope hugging outer bumper
      ...beam(
        [c0 * 0.194, s0 * 0.194, z + 0.072],
        [c1 * 0.194, s1 * 0.194, z + 0.072],
        0.012,
        ROPE_WHITE,
      ),
    );
    // Molded bumper cleat anchoring the perimeter grab-rope
    const cx = Math.cos(am) * 0.192;
    const cy = Math.sin(am) * 0.192;
    mesh.push(
      ...box([cx - 0.014, cy - 0.014, z + 0.06], [cx + 0.014, cy + 0.014, z + 0.088], WET_RUBBER),
    );
  }

  // Gleaming stainless-steel central grab-ring wheel & raised safety-yellow dome hub
  mesh.push(
    ...cylinder(0, 0, z + 0.056, z + 0.15, 0.026, 0.022, 10, CHROME_RAIL),
    ...cylinder(0, 0, z + 0.144, z + 0.164, 0.038, 0.03, 12, RAFT_YELLOW),
  );
  const ringSegs = 12;
  for (let k = 0; k < ringSegs; k++) {
    const a0 = (k / ringSegs) * Math.PI * 2;
    const a1 = ((k + 1) / ringSegs) * Math.PI * 2;
    mesh.push(
      ...beam(
        [Math.cos(a0) * 0.062, Math.sin(a0) * 0.062, z + 0.148],
        [Math.cos(a1) * 0.062, Math.sin(a1) * 0.062, z + 0.148],
        0.014,
        CHROME_RAIL,
      ),
    );
    if (k % 3 === 0) {
      mesh.push(
        ...beam(
          [0, 0, z + 0.14],
          [Math.cos(a0) * 0.06, Math.sin(a0) * 0.06, z + 0.148],
          0.012,
          CHROME_RAIL,
        ),
      );
    }
  }

  // Up to 7 life-vested riders seated around the pontoon facing inward toward the grab ring
  const vests: readonly Material[] = [
    VEST_ORANGE,
    VEST_BLUE,
    VEST_RED,
    VEST_GREEN,
    VEST_YELLOW,
    VEST_TEAL,
    VEST_ORANGE,
  ];
  const skins: readonly Material[] = [SKIN_LIGHT, SKIN_WARM];
  const hairs: readonly Material[] = [HAIR_DARK, HAIR_BROWN];
  const count = Math.min(7, passengers);
  for (let i = 0; i < count; i++) {
    const a = angle + i * ((Math.PI * 2) / 7);
    const rx = Math.cos(a) * 0.102;
    const ry = Math.sin(a) * 0.102;
    const rider = seatedPassenger(
      0,
      0,
      z + 0.088,
      vests[i % vests.length]!,
      skins[i % skins.length]!,
      hairs[i % hairs.length]!,
      0.98,
    );
    const turned = rotateZ(rider, a + Math.PI, 0, 0);
    for (const tri of turned) {
      mesh.push({
        material: tri.material,
        v: [
          [tri.v[0][0] + rx, tri.v[0][1] + ry, tri.v[0][2]],
          [tri.v[1][0] + rx, tri.v[1][1] + ry, tri.v[1][2]],
          [tri.v[2][0] + rx, tri.v[2][1] + ry, tri.v[2][2]],
        ],
      });
    }
  }

  return mesh;
}

function waterVehicleMesh(
  family: 'log-flume' | 'river-rapids',
  heading: number,
  pitch: number,
  passengers = 0,
): Mesh {
  const angle = (heading * Math.PI) / 4;
  if (family === 'log-flume') {
    const mesh = rotateY(
      sculptedLogBoat(passengers, pitch),
      (-CAR_PITCH_DEGREES[pitch + 3]! * Math.PI) / 180,
      0,
      0.09,
    );
    return toLevels(rotateZ(mesh, angle));
  }
  const mesh = rotateY(
    sculptedRapidsRaft(angle, passengers),
    (-CAR_PITCH_DEGREES[pitch + 3]! * Math.PI) / 180,
    0,
    0.09,
  );
  return toLevels(mesh);
}

interface WaterRideModel {
  legacyModel?: RideModel;
  car(heading: number, pitch: number, passengers: number): Mesh;
  track: typeof waterTrackMesh;
}

const builders: Record<(typeof WATER_RIDES)[number]['family'], WaterRideModel> = {
  'log-flume': {
    legacyModel: LOG_FLUME_MODEL,
    car: (heading, pitch, passengers) => waterVehicleMesh('log-flume', heading, pitch, passengers),
    track: waterTrackMesh,
  },
  'river-rapids': {
    legacyModel: RIVER_RAPIDS_MODEL,
    car: (heading, pitch, passengers) =>
      waterVehicleMesh('river-rapids', heading, pitch, passengers),
    track: waterTrackMesh,
  },
};

export const WATER_MODELS = WATER_RIDES.map(({ ride, family }) => ({
  ride,
  family,
  ...builders[family],
}));
