import { PHYSICAL_Z, beam, box, cylinder, mapMesh, polygon, quad, rotateZ } from '../../mesh';
import type { Material, Mesh, Vec3 } from '../../mesh';
import { ellipsoid, glow, line, paint, square, turn } from './landmark-mesh';
import { arch, flower, lantern, leaf, steppingBase } from './park-mesh';

// Shared architectural & natural materials with rich surface finishes.
const granite = { ...paint('stone'), finish: 'masonry' } as const;
const darkStone = { ...paint('stone', -1), finish: 'masonry' } as const;
const mortar = paint('stone', -2);
const limestone = { ...paint('animal-ivory'), finish: 'masonry' } as const;
const marble = { ...paint('white', 1), finish: 'masonry' } as const;
const marbleTrim = { ...paint('white', -1), finish: 'masonry' } as const;
const travertine = { ...paint('paving'), finish: 'masonry' } as const;
const gravel = paint('paving', 1);
const brick = { ...paint('brick'), finish: 'masonry' } as const;
const brickDark = { ...paint('brick', -1), finish: 'masonry' } as const;
const basalt = { ...paint('animal-slate', -2), finish: 'masonry' } as const;
const slateRock = { ...paint('animal-slate', -1), finish: 'masonry' } as const;
const ashRock = { ...paint('asphalt'), finish: 'masonry' } as const;

const redwood = { ...paint('brick', -1), finish: 'wood' } as const;
const redwoodHi = { ...paint('animal-chestnut', 1), finish: 'wood' } as const;
const barkDark = { ...paint('wood', -2), finish: 'wood' } as const;
const oak = { ...paint('wood', -1), finish: 'wood' } as const;
const timber = { ...paint('timber'), finish: 'wood' } as const;
const soil = paint('dirt', -1);

const deepPine = paint('green', -1);
const pine = paint('green');
const brightLeaf = paint('grass', 1);
const moss = paint('grass');

const cobalt = paint('blue', 1);
const slateBlue = paint('blue', -1);
const crimson = paint('red', 1);
const lacquer = paint('red', -1);
const pink = paint('pink', 1);
const purple = paint('purple', 1);
const gold = { ...paint('yellow', 1), finish: 'metal' } as const;
const bronze = { ...paint('orange', -1), finish: 'metal' } as const;
const copper = { ...paint('signal', -1), finish: 'metal' } as const;
const verdigris = { ...paint('green', -1), finish: 'metal' } as const;
const iron = { ...paint('steel', -2), finish: 'metal' } as const;
const darkIron = { ...paint('animal-slate', -2), finish: 'metal' } as const;
const whitePaint = paint('white', 1);
const cream = paint('animal-ivory', 1);
const shadow = paint('gloom');

const glass = { ...paint('signal'), finish: 'glass' } as const;
const paleGlass = { ...paint('foam', 1), finish: 'glass' } as const;
const turquoise = paint('signal', 1);
const deepWater = paint('blue');
const foam = paint('foam', 1);
const bone = paint('animal-ivory', 1);
const oldBone = paint('animal-gold');
const clockGlow = glow('yellow');
const lanternGlow = glow('yellow');

function fitHeight(mesh: Mesh, height: number): Mesh {
  const top = Math.max(...mesh.flatMap((tri) => tri.v.map((p) => p[2])));
  const scale = (height - 0.12) / (top * PHYSICAL_Z);
  return mapMesh(mesh, ([x, y, z]) => [x, y, z * scale]);
}

function clampXY(mesh: Mesh, minX: number, maxX: number, minY: number, maxY: number): Mesh {
  return mapMesh(mesh, ([x, y, z]) => [
    Math.max(minX, Math.min(maxX, x)),
    Math.max(minY, Math.min(maxY, y)),
    Math.max(0, z),
  ]);
}

/** Compact faceted organic tuft (18 tris vs 84 for a full ellipsoid) for lush multi-whorl foliage. */
function foliageTuft(
  [x, y, z]: Vec3,
  [rx, ry, rz]: Vec3,
  topMat: Material,
  underMat: Material,
  segs = 6,
): Mesh {
  const ring: Vec3[] = Array.from({ length: segs }, (_, i) => {
    const a = (i / segs) * Math.PI * 2;
    const jit = i % 2 === 0 ? 1.06 : 0.92;
    return [x + Math.cos(a) * rx * jit, y + Math.sin(a) * ry * jit, z];
  });
  const top: Vec3 = [x, y, z + rz];
  const bot: Vec3 = [x, y, z - rz * 0.62];
  const out: Mesh = [];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    out.push(
      { v: [ring[i]!, ring[j]!, top], material: topMat },
      { v: [ring[j]!, ring[i]!, bot], material: underMat },
    );
  }
  return out;
}

/** 1. Ancient Giant Sequoia (2600, 2×2, height 7) — colossal redwood dwarfing ordinary trees. */
function giantSequoia(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Broad mossy forest mound filling the 2×2 footprint
  out.push(
    ...cylinder(cx, cy, 0, 0.08, 0.94, 0.86, 12, soil),
    ...cylinder(cx, cy, 0.06, 0.14, 0.88, 0.72, 12, moss),
  );

  // Mossy boulders nestled among the roots
  const rootRocks: readonly (readonly [number, number, number, number])[] = [
    [cx - 0.68, cy + 0.52, 0.17, 0.12],
    [cx + 0.72, cy + 0.44, 0.19, 0.14],
    [cx - 0.58, cy - 0.62, 0.16, 0.11],
    [cx + 0.64, cy - 0.54, 0.15, 0.11],
  ];
  for (const [rx, ry, rw, rh] of rootRocks) {
    out.push(...foliageTuft([rx, ry, 0.09], [rw, rw * 0.85, rh], darkStone, basalt, 6));
  }

  // Colossal tapering cinnamon-bark redwood trunk with warm bark ridges
  out.push(
    ...turn(
      cx,
      cy,
      [
        [0.05, 0.5, barkDark],
        [0.34, 0.4, redwood],
        [0.85, 0.33, redwoodHi],
        [1.45, 0.27, redwood],
        [2.05, 0.19, redwoodHi],
        [2.52, 0.09, redwood],
      ],
      10,
    ),
  );

  // 8 dramatic flared cinnamon buttress roots sweeping outward into the forest floor
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.22;
    const reach = i % 2 === 0 ? 0.85 : 0.75;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const rootTop: Vec3 = [cx + cos * 0.34, cy + sin * 0.34, 0.66 + (i % 2) * 0.12];
    const rootMid: Vec3 = [cx + cos * (reach * 0.68), cy + sin * (reach * 0.68), 0.25];
    const rootFoot: Vec3 = [cx + cos * reach, cy + sin * reach, 0.05];
    out.push(
      ...beam(rootTop, rootMid, 0.15, i % 2 === 0 ? redwood : redwoodHi, 0.19),
      ...beam(rootMid, rootFoot, 0.12, barkDark, 0.13),
      // Vertical bark furrow ribs running high up the trunk
      ...beam(
        [cx + cos * 0.35, cy + sin * 0.35, 0.45],
        [cx + cos * 0.26, cy + sin * 0.26, 1.52],
        0.055,
        i % 2 === 0 ? barkDark : redwoodHi,
      ),
    );
  }

  // Towering multi-tiered whorls of lush evergreen boughs + visible heavy branches
  const tiers: readonly (readonly [z: number, r: number, count: number, phase: number])[] = [
    [1.1, 0.88, 8, 0.1],
    [1.42, 0.84, 8, 0.48],
    [1.74, 0.76, 7, 0.25],
    [2.03, 0.65, 7, 0.65],
    [2.29, 0.52, 6, 0.18],
    [2.51, 0.38, 5, 0.55],
  ];
  for (const [tz, tr, count, phase] of tiers) {
    // Central interior foliage core so there are no hollow gaps between boughs
    out.push(...foliageTuft([cx, cy, tz + 0.04], [tr * 0.6, tr * 0.6, 0.2], pine, deepPine, 7));
    for (let i = 0; i < count; i++) {
      const a = phase + (i / count) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const boughLen = tr * (0.86 + ((i * 7) % 3) * 0.08);
      // Heavy cinnamon limb reaching out from trunk
      out.push(
        ...beam(
          [cx + cos * 0.15, cy + sin * 0.15, tz - 0.04],
          [cx + cos * (boughLen * 0.72), cy + sin * (boughLen * 0.72), tz - 0.09],
          0.055,
          redwood,
        ),
      );
      // Layered drooping redwood needle pads with rich top/bottom lighting contrast
      const bx = cx + cos * (boughLen * 0.68);
      const by = cy + sin * (boughLen * 0.68);
      const padR = 0.21 + tr * 0.16;
      out.push(
        ...foliageTuft(
          [bx, by, tz + 0.01],
          [padR, padR * 0.92, 0.15],
          i % 3 === 0 ? brightLeaf : pine,
          deepPine,
          6,
        ),
      );
    }
  }

  // Proud rounded ancient redwood crown apex
  out.push(
    ...foliageTuft([cx, cy, 2.68], [0.29, 0.29, 0.2], pine, deepPine, 7),
    ...foliageTuft([cx, cy, 2.81], [0.17, 0.17, 0.15], brightLeaf, pine, 6),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 7);
}

/** 2. Grand Marble Tiered Fountain (2601, 3×3, height 4) — sweeping plaza centerpiece. */
function grandMarbleFountain(): Mesh {
  const cx = 1.0;
  const cy = 1.0;
  const out: Mesh = [];

  // Sweeping octagonal stepped plaza apron filling 3×3
  out.push(
    ...cylinder(cx, cy, 0, 0.07, 1.47, 1.45, 16, travertine),
    ...cylinder(cx, cy, 0.07, 0.13, 1.39, 1.37, 16, limestone),
  );

  // 8 corner plaza bollards with brass finials + ornamental floral accents around the outer apron
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = cx + Math.cos(a) * 1.32;
    const py = cy + Math.sin(a) * 1.32;
    out.push(
      ...box([px - 0.085, py - 0.085, 0.07], [px + 0.085, py + 0.085, 0.3], marble),
      ...box([px - 0.1, py - 0.1, 0.28], [px + 0.1, py + 0.1, 0.33], marbleTrim),
      ...ellipsoid([px, py, 0.37], [0.055, 0.055, 0.055], gold, 6),
    );
  }

  // Outer carved white-marble basin wall + gleaming turquoise pool + raised molded rim curb
  out.push(
    ...turn(
      cx,
      cy,
      [
        [0.12, 1.24, marbleTrim],
        [0.18, 1.2, marble],
        [0.34, 1.18, marble],
        [0.4, 1.24, marble],
      ],
      16,
    ),
    // Vibrant open turquoise water surface sitting inside the raised rim
    ...cylinder(cx, cy, 0.39, 0.415, 1.14, 1.14, 16, deepWater),
    ...cylinder(cx, cy, 0.415, 0.425, 1.07, 1.07, 16, turquoise),
    ...cylinder(cx, cy, 0.425, 0.432, 0.9, 0.9, 16, foam),
  );
  // Sculpted raised white-marble coping rim around the outer pool so the water gleams inside!
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2;
    const a1 = ((i + 1) / 16) * Math.PI * 2;
    out.push(
      ...beam(
        [cx + Math.cos(a0) * 1.19, cy + Math.sin(a0) * 1.19, 0.435],
        [cx + Math.cos(a1) * 1.19, cy + Math.sin(a1) * 1.19, 0.435],
        0.1,
        marble,
        0.075,
      ),
    );
  }

  // Tier 1 sculpted fluted lower basin + vibrant turquoise pool
  out.push(
    ...turn(
      cx,
      cy,
      [
        [0.4, 0.54, marbleTrim],
        [0.56, 0.42, marble],
        [0.65, 0.78, marble],
        [0.73, 0.82, marble],
      ],
      14,
    ),
    ...cylinder(cx, cy, 0.73, 0.755, 0.74, 0.74, 14, deepWater),
    ...cylinder(cx, cy, 0.755, 0.765, 0.69, 0.69, 14, turquoise),
  );
  for (let i = 0; i < 14; i++) {
    const a0 = (i / 14) * Math.PI * 2;
    const a1 = ((i + 1) / 14) * Math.PI * 2;
    out.push(
      ...beam(
        [cx + Math.cos(a0) * 0.78, cy + Math.sin(a0) * 0.78, 0.76],
        [cx + Math.cos(a1) * 0.78, cy + Math.sin(a1) * 0.78, 0.76],
        0.07,
        marble,
        0.06,
      ),
    );
  }

  // Tier 2 middle carved marble bowl + turquoise pool
  out.push(
    ...turn(
      cx,
      cy,
      [
        [0.75, 0.34, marbleTrim],
        [0.95, 0.24, marble],
        [1.04, 0.51, marble],
        [1.11, 0.54, marble],
      ],
      12,
    ),
    ...cylinder(cx, cy, 1.11, 1.135, 0.46, 0.46, 12, turquoise),
  );

  // Tier 3 upper bowl + golden crown finial
  out.push(
    ...turn(
      cx,
      cy,
      [
        [1.1, 0.2, marbleTrim],
        [1.26, 0.14, marble],
        [1.33, 0.29, marble],
        [1.38, 0.3, marbleTrim],
        [1.41, 0.14, gold],
        [1.51, 0.08, gold],
        [1.58, 0.12, gold],
        [1.66, 0.02, gold],
      ],
      10,
    ),
  );

  // 8 leaping parabolic outer turquoise water jets + 8 spilling white-foam cascades
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // Outer jet leaping from basin rim into Tier 1
    out.push(
      ...line(
        [
          [cx + cos * 1.12, cy + sin * 1.12, 0.4],
          [cx + cos * 0.96, cy + sin * 0.96, 0.86],
          [cx + cos * 0.78, cy + sin * 0.78, 0.94],
          [cx + cos * 0.62, cy + sin * 0.62, 0.75],
        ],
        0.042,
        i % 2 === 0 ? foam : turquoise,
      ),
    );
    // Spilling foam curtain from Tier 2 into Tier 1 and Tier 1 into pool
    out.push(
      ...beam(
        [cx + cos * 0.5, cy + sin * 0.5, 1.12],
        [cx + cos * 0.62, cy + sin * 0.62, 0.74],
        0.048,
        foam,
      ),
      ...beam(
        [cx + cos * 0.79, cy + sin * 0.79, 0.75],
        [cx + cos * 0.94, cy + sin * 0.94, 0.39],
        0.056,
        foam,
      ),
    );
    // High crown spray plumes around the golden finial
    if (i % 2 === 0) {
      out.push(
        ...line(
          [
            [cx + cos * 0.12, cy + sin * 0.12, 1.38],
            [cx + cos * 0.24, cy + sin * 0.24, 1.56],
            [cx + cos * 0.36, cy + sin * 0.36, 1.14],
          ],
          0.036,
          foam,
        ),
      );
    }
  }

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 2.47), 4);
}

/** 3. Royal Castle Gatehouse (2602, 3×1, height 6, directional) — open pass-through archway. */
function royalCastleGatehouse(): Mesh {
  const out: Mesh = [];

  // Twin crenellated flanking towers at x = -0.02 and x = 2.02 (leaving wide open archway at x = 0.48..1.52)
  for (const tx of [-0.02, 2.02]) {
    // Battered stone base & main tower shaft
    out.push(
      ...box([tx - 0.44, -0.44, 0], [tx + 0.44, 0.44, 0.16], mortar),
      ...square(tx, 0, 0.14, 0.42, 0.42, 0.36, darkStone),
      ...box([tx - 0.36, -0.36, 0.4], [tx + 0.36, 0.36, 1.66], granite),
      // Limestone stringcourses & corner quoins
      ...box([tx - 0.38, -0.38, 0.92], [tx + 0.38, 0.38, 0.98], limestone),
      ...box([tx - 0.41, -0.41, 1.54], [tx + 0.41, 0.41, 1.66], limestone),
      ...box([tx - 0.42, -0.42, 1.66], [tx + 0.42, 0.42, 1.78], granite),
    );

    // Arrow-slit embrasures on front (+y) and outer sides
    for (const sz of [0.56, 1.14]) {
      out.push(
        ...box([tx - 0.045, 0.35, sz], [tx + 0.045, 0.39, sz + 0.26], shadow),
        ...box([tx - 0.09, 0.34, sz + 0.1], [tx + 0.09, 0.385, sz + 0.15], shadow),
        ...box([tx - 0.045, -0.39, sz], [tx + 0.045, -0.35, sz + 0.26], shadow),
      );
    }

    // Battlement merlons around the tower crown
    for (const mx of [-0.32, 0, 0.32]) {
      for (const my of [-0.32, 0.32]) {
        out.push(
          ...box([tx + mx - 0.09, my - 0.09, 1.78], [tx + mx + 0.09, my + 0.09, 1.94], granite),
        );
      }
    }
    for (const mx of [-0.32, 0.32]) {
      out.push(...box([tx + mx - 0.09, -0.09, 1.78], [tx + mx + 0.09, 0.09, 1.94], granite));
    }

    // Steep conical slate-blue turret roof + gilded finial spire
    out.push(
      ...turn(
        tx,
        0,
        [
          [1.82, 0.36, slateBlue],
          [2.05, 0.25, cobalt],
          [2.32, 0.11, slateBlue],
          [2.48, 0.02, gold],
        ],
        10,
      ),
      ...cylinder(tx, 0, 2.44, 2.66, 0.03, 0.015, 6, gold),
      // Flowing pennant flying from spire (+x/+y directional detail)
      ...polygon(
        [
          [tx, 0, 2.64],
          [tx + 0.34, 0.1, 2.58],
          [tx + 0.22, 0.06, 2.52],
          [tx + 0.32, 0.09, 2.46],
          [tx, 0, 2.48],
        ],
        cobalt,
      ),
    );

    // Long royal cobalt banner with gold trim hanging on the +y front facade (directional!)
    out.push(
      ...beam([tx - 0.18, 0.4, 1.48], [tx + 0.18, 0.4, 1.48], 0.036, gold),
      ...polygon(
        [
          [tx - 0.15, 0.4, 1.47],
          [tx + 0.15, 0.4, 1.47],
          [tx + 0.15, 0.42, 0.72],
          [tx, 0.43, 0.56],
          [tx - 0.15, 0.42, 0.72],
        ],
        cobalt,
      ),
      ...box([tx - 0.04, 0.415, 0.86], [tx + 0.04, 0.435, 1.34], gold),
      ...box([tx - 0.1, 0.415, 1.14], [tx + 0.1, 0.435, 1.21], gold),
    );
  }

  // Wide central open archway bridge spanning x = 0.34..1.66 (clear passage y ∈ [-0.44, +0.44], z < 1.16)
  out.push(
    // Stone inner jamb plinths hugging the towers so the central tile x = 0.5..1.5 stays wide open
    ...box([0.34, -0.34, 0], [0.49, 0.34, 0.88], darkStone),
    ...box([1.51, -0.34, 0], [1.66, 0.34, 0.88], darkStone),
    // Bold carved stone voussoir arch spanning the open passage
    ...arch(1.0, 0, 0.72, 0.52, 0.18, 0.66, granite, limestone),
    // Upper gatehouse bridge wall above the arch
    ...box([0.36, -0.32, 1.24], [1.64, 0.32, 1.72], granite),
    ...box([0.36, -0.36, 1.64], [1.64, 0.36, 1.74], limestone),
  );

  // Crenellated parapet merlons across the central bridge
  for (const bx of [0.54, 0.84, 1.16, 1.46]) {
    for (const by of [-0.28, 0.28]) {
      out.push(...box([bx - 0.09, by - 0.07, 1.74], [bx + 0.09, by + 0.07, 1.9], granite));
    }
  }

  // Raised wrought-iron portcullis grid with spiked teeth hanging in upper arch throat
  for (const px of [0.62, 0.77, 0.92, 1.08, 1.23, 1.38]) {
    out.push(
      ...beam([px, 0.04, 0.88], [px, 0.04, 1.26], 0.032, darkIron),
      // Pointed iron portcullis tooth
      ...polygon(
        [
          [px - 0.032, 0.04, 0.9],
          [px + 0.032, 0.04, 0.9],
          [px, 0.04, 0.76],
        ],
        iron,
      ),
    );
  }
  for (const pz of [0.96, 1.14]) {
    out.push(...beam([0.52, 0.04, pz], [1.48, 0.04, pz], 0.032, darkIron));
  }

  // Royal heraldic shield & gold crown crest centered on the +y bridge facade
  out.push(
    ...polygon(
      [
        [0.82, 0.36, 1.62],
        [1.18, 0.36, 1.62],
        [1.16, 0.37, 1.42],
        [1.0, 0.38, 1.3],
        [0.84, 0.37, 1.42],
      ],
      cobalt,
    ),
    ...box([0.95, 0.37, 1.37], [1.05, 0.39, 1.59], gold),
    ...box([0.86, 0.37, 1.47], [1.14, 0.39, 1.54], gold),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 0.47), 6);
}

/** 4. Triumphal Park Arch (2603, 3×1, height 5, directional) — neoclassical victory arch. */
function triumphalParkArch(): Mesh {
  const out: Mesh = [];

  // Massive stepped limestone & travertine flanking piers leaving wide open passage at x = 0.54..1.46
  for (const [x0, x1] of [
    [-0.44, 0.52],
    [1.48, 2.44],
  ] as const) {
    const mid = (x0 + x1) / 2;
    out.push(
      ...box([x0, -0.43, 0], [x1, 0.43, 0.14], travertine),
      ...box([x0 + 0.04, -0.39, 0.14], [x1 - 0.04, 0.39, 0.28], limestone),
      ...box([x0 + 0.07, -0.34, 0.28], [x1 - 0.07, 0.34, 1.36], limestone),
      // Molded impost band at arch springing height
      ...box([x0 + 0.02, -0.39, 0.86], [x1 - 0.02, 0.39, 0.95], marble),
    );

    // Paired fluted engaged pilasters on front (+y) and back (-y) faces
    for (const side of [-1, 1]) {
      for (const dx of [-0.3, 0.3]) {
        const px = mid + dx;
        const py = side * 0.35;
        out.push(
          ...cylinder(px, py, 0.26, 1.32, 0.085, 0.074, 8, marble),
          ...box([px - 0.11, py - 0.08, 0.24], [px + 0.11, py + 0.08, 0.33], travertine),
          ...box([px - 0.11, py - 0.08, 1.28], [px + 0.11, py + 0.08, 1.37], gold),
        );
      }
      // Sculpted recessed blind niche with gilded relief medallion between pilasters
      out.push(
        ...box([mid - 0.16, side * 0.33, 0.42], [mid + 0.16, side * 0.36, 0.84], darkStone),
        ...ellipsoid([mid, side * 0.36, 1.12], [0.13, 0.035, 0.13], gold, 9),
      );
    }
  }

  // Grand central vaulted stone arch spanning x = 0.52..1.48 with gilded keystone
  out.push(
    ...arch(1.0, 0, 0.86, 0.48, 0.19, 0.68, limestone, marble),
    ...box([0.92, -0.39, 1.31], [1.08, 0.39, 1.54], gold),
    // Spandrel infill walls above the arch curves
    ...box([0.46, -0.32, 1.18], [0.68, 0.32, 1.44], limestone),
    ...box([1.32, -0.32, 1.18], [1.54, 0.32, 1.44], limestone),
  );

  // Projecting classical entablature, frieze, and cornice across all 3 tiles
  out.push(
    ...box([-0.42, -0.4, 1.36], [2.42, 0.4, 1.48], marble),
    ...box([-0.38, -0.37, 1.48], [2.38, 0.37, 1.62], travertine),
    ...box([-0.45, -0.44, 1.62], [2.45, 0.44, 1.71], marble),
  );

  // Carved gilded frieze medallions along the +y front entablature
  for (let i = 0; i < 7; i++) {
    const fx = -0.2 + i * 0.4;
    out.push(...ellipsoid([fx, 0.39, 1.55], [0.07, 0.028, 0.055], gold, 7));
  }

  // Stepped classical attic story + front gilded victory tablet (+y directional)
  out.push(
    ...box([-0.24, -0.32, 1.71], [2.24, 0.32, 1.96], limestone),
    ...box([-0.28, -0.35, 1.95], [2.28, 0.35, 2.02], marble),
    ...box([0.36, 0.31, 1.76], [1.64, 0.35, 1.92], travertine),
    ...box([0.44, 0.34, 1.8], [1.56, 0.365, 1.88], gold),
  );

  // Crowning gilded roof medallions & bronze-and-gold victory crest at the summit
  for (const ax of [-0.08, 2.08]) {
    out.push(
      ...box([ax - 0.12, -0.12, 2.02], [ax + 0.12, 0.12, 2.1], travertine),
      ...ellipsoid([ax, 0, 2.2], [0.1, 0.1, 0.11], gold, 8),
    );
  }
  out.push(
    ...box([0.66, -0.2, 2.02], [1.34, 0.2, 2.14], marble),
    ...cylinder(1.0, 0.03, 2.14, 2.34, 0.16, 0.12, 8, bronze),
    ...ellipsoid([1.0, 0.05, 2.42], [0.18, 0.1, 0.13], gold, 8),
    // Sweeping gilded victory wings angled toward +y front
    ...polygon(
      [
        [0.96, 0.05, 2.36],
        [0.56, 0.18, 2.52],
        [0.68, 0.12, 2.28],
      ],
      gold,
    ),
    ...polygon(
      [
        [1.04, 0.05, 2.36],
        [1.44, 0.18, 2.52],
        [1.32, 0.12, 2.28],
      ],
      gold,
    ),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 0.47), 5);
}

/** 5. Grand Civic Clock Tower (2604, 2×2, height 7, directional) — brick, limestone & copper spire. */
function grandClockTower(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Broad stepped limestone plaza terrace filling 2×2
  out.push(
    ...steppingBase(cx, cy, 0.92, 0.92, travertine, limestone),
    // Wide brick & limestone base hall
    ...box([cx - 0.62, cy - 0.62, 0.18], [cx + 0.62, cy + 0.62, 0.7], brick),
    ...box([cx - 0.66, cy - 0.66, 0.66], [cx + 0.66, cy + 0.66, 0.75], limestone),
  );

  // Grand arched civic entrance portico & steps on +y front (directional!)
  out.push(
    ...box([cx - 0.32, cy + 0.6, 0.18], [cx + 0.32, cy + 0.82, 0.74], limestone),
    ...box([cx - 0.19, cy + 0.72, 0.2], [cx + 0.19, cy + 0.84, 0.6], shadow),
    ...box([cx - 0.36, cy + 0.58, 0.72], [cx + 0.36, cy + 0.86, 0.8], marble),
    ...box([cx - 0.3, cy + 0.78, 0.06], [cx + 0.3, cy + 0.92, 0.18], travertine),
  );

  // Soaring slender red-brick tower shaft with corner limestone quoins & tall lancet windows
  out.push(
    ...box([cx - 0.46, cy - 0.46, 0.74], [cx + 0.46, cy + 0.46, 1.92], brick),
    ...box([cx - 0.49, cy - 0.49, 1.32], [cx + 0.49, cy + 0.49, 1.38], limestone),
    ...box([cx - 0.52, cy - 0.52, 1.86], [cx + 0.52, cy + 0.52, 1.94], limestone),
  );

  // Corner limestone buttress quoins running from base to belfry
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      out.push(
        ...box(
          [cx + sx * 0.43 - 0.08, cy + sy * 0.43 - 0.08, 0.2],
          [cx + sx * 0.43 + 0.08, cy + sy * 0.43 + 0.08, 2.58],
          limestone,
        ),
        // Corner pinnacle turrets flanking the spire base
        ...square(cx + sx * 0.43, cy + sy * 0.43, 2.58, 2.9, 0.1, 0.02, copper),
        ...ellipsoid([cx + sx * 0.43, cy + sy * 0.43, 2.92], [0.032, 0.032, 0.038], gold, 6),
      );
    }
  }

  // Tall Gothic brick-framed windows on all 4 shaft faces
  for (let side = 0; side < 4; side++) {
    const win = rotateZ(
      [
        ...box([cx - 0.15, cy + 0.45, 0.88], [cx + 0.15, cy + 0.48, 1.24], shadow),
        ...box([cx - 0.15, cy + 0.45, 1.46], [cx + 0.15, cy + 0.48, 1.8], shadow),
        ...beam([cx, cy + 0.475, 0.88], [cx, cy + 0.475, 1.8], 0.034, limestone),
      ],
      (side * Math.PI) / 2,
      cx,
      cy,
    );
    out.push(...win);
  }

  // Illuminated Clock Housing (4 golden-rimmed glowing faces!)
  out.push(
    ...box([cx - 0.49, cy - 0.49, 1.94], [cx + 0.49, cy + 0.49, 2.54], brickDark),
    ...box([cx - 0.53, cy - 0.53, 2.48], [cx + 0.53, cy + 0.53, 2.58], limestone),
  );
  const clockZ = 2.23;
  for (let side = 0; side < 4; side++) {
    const faceMesh: Mesh = [
      // Recessed limestone surround
      ...box(
        [cx - 0.34, cy + 0.48, clockZ - 0.28],
        [cx + 0.34, cy + 0.52, clockZ + 0.28],
        limestone,
      ),
      // Gold circular bezel & glowing illuminated dial (12-sided disc on +y face)
      ...Array.from({ length: 12 }, (_, i) => {
        const a0 = (i / 12) * Math.PI * 2;
        const a1 = ((i + 1) / 12) * Math.PI * 2;
        const p = (a: number, r: number, dy: number): Vec3 => [
          cx + Math.cos(a) * r,
          cy + dy,
          clockZ + Math.sin(a) * r,
        ];
        return [
          ...polygon([[cx, cy + 0.54, clockZ], p(a0, 0.22, 0.54), p(a1, 0.22, 0.54)], clockGlow),
          ...quad(
            [p(a0, 0.21, 0.535), p(a1, 0.21, 0.535), p(a1, 0.265, 0.535), p(a0, 0.265, 0.535)],
            gold,
          ),
        ];
      }).flat(),
      // Bold dark clock hands set at 10:10
      ...beam([cx, cy + 0.555, clockZ], [cx - 0.1, cy + 0.555, clockZ + 0.085], 0.032, shadow),
      ...beam([cx, cy + 0.555, clockZ], [cx + 0.135, cy + 0.555, clockZ + 0.125], 0.026, shadow),
    ];
    out.push(...rotateZ(faceMesh, (side * Math.PI) / 2, cx, cy));
  }

  // Open belfry lantern & sweeping ribbed verdigris-copper spire + golden weathervane
  out.push(
    ...box([cx - 0.33, cy - 0.33, 2.58], [cx + 0.33, cy + 0.33, 2.82], shadow),
    ...square(cx, cy, 2.8, 3.28, 0.4, 0.16, copper),
    ...square(cx, cy, 3.28, 3.76, 0.16, 0.03, verdigris),
    // Gilded spire orb & needle
    ...cylinder(cx, cy, 3.74, 4.06, 0.03, 0.014, 6, gold),
    ...ellipsoid([cx, cy, 3.86], [0.065, 0.065, 0.065], gold, 7),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 7);
}

/** 6. Crystal Botanical Conservatory (2605, 3×2, height 5, directional) — Victorian glasshouse with palms inside. */
function crystalConservatory(): Mesh {
  const cx = 1.0;
  const cy = 0.5;
  const out: Mesh = [];

  // Dressed limestone & brick dwarf-wall foundation filling 3×2
  out.push(
    ...box([-0.44, -0.43, 0], [2.44, 1.43, 0.1], travertine),
    ...box([-0.4, -0.39, 0.1], [2.4, 1.39, 0.28], limestone),
    ...box([-0.36, -0.35, 0.26], [2.36, 1.35, 0.3], soil),
  );

  // Lush interior tropical palms & bright floral beds visible through the open glass arches!
  const palms: readonly (readonly [x: number, y: number, h: number, s: number])[] = [
    [1.0, 0.5, 1.36, 0.62],
    [0.14, 0.48, 0.94, 0.46],
    [1.86, 0.48, 0.94, 0.46],
  ];
  for (const [px, py, ph, ps] of palms) {
    out.push(...cylinder(px, py, 0.28, ph, 0.07, 0.045, 7, oak));
    for (let f = 0; f < 6; f++) {
      const a = (f / 6) * Math.PI * 2 + 0.3;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      out.push(
        ...leaf(
          [px, py, ph],
          [px + cos * ps * 0.55, py + sin * ps * 0.55, ph + 0.18],
          [px + cos * ps, py + sin * ps, ph - 0.1],
          0.11,
          pine,
          brightLeaf,
        ),
      );
    }
  }
  // Tropical blooms & interior foliage mounds
  for (const [bx, by, mat] of [
    [0.52, 0.84, pink],
    [1.48, 0.84, gold],
    [0.52, 0.18, crimson],
    [1.48, 0.18, purple],
    [1.0, 0.92, pink],
  ] as const) {
    out.push(
      ...ellipsoid([bx, by, 0.38], [0.22, 0.18, 0.14], pine, 7),
      ...flower(bx, by, 0.51, 0.085, mat, gold),
    );
  }

  // Left & right Victorian barrel-vaulted glass wings with dark wrought-iron ribs
  for (const wx of [0.16, 1.84]) {
    // Low glazed perimeter walls with open arched bays so palms shine through
    for (const dx of [-0.52, -0.18, 0.18, 0.52]) {
      for (const side of [-1, 1]) {
        out.push(
          ...beam(
            [wx + dx, cy + side * 0.74, 0.28],
            [wx + dx, cy + side * 0.74, 0.92],
            0.04,
            darkIron,
          ),
        );
      }
    }
    // Thin translucent-feeling pale glass backing panels on rear & upper eaves
    out.push(
      ...box([wx - 0.52, cy - 0.74, 0.28], [wx + 0.52, cy - 0.7, 0.9], glass),
      ...beam([wx - 0.54, cy + 0.74, 0.91], [wx + 0.54, cy + 0.74, 0.91], 0.045, darkIron),
      ...beam([wx - 0.54, cy - 0.74, 0.91], [wx + 0.54, cy - 0.74, 0.91], 0.045, darkIron),
    );
    // Barrel-vaulted glass roof arches spanning across y
    const wingX = [wx - 0.52, wx - 0.18, wx + 0.18, wx + 0.52];
    const vaultProfile = (x: number): Vec3[] =>
      Array.from({ length: 7 }, (_, i) => {
        const a = (i / 6) * Math.PI;
        return [x, cy - Math.cos(a) * 0.74, 0.91 + Math.sin(a) * 0.48];
      });
    for (const x of wingX) {
      out.push(...line(vaultProfile(x), 0.036, darkIron));
    }
    for (let i = 0; i < wingX.length - 1; i++) {
      const a = vaultProfile(wingX[i]!);
      const b = vaultProfile(wingX[i + 1]!);
      for (let j = 0; j < a.length - 1; j++) {
        // Leave front lower glass bay slightly lighter/alternating so interior greenery pops
        out.push(
          ...quad([a[j]!, a[j + 1]!, b[j + 1]!, b[j]!], (i + j) % 2 === 0 ? paleGlass : glass),
        );
      }
    }
    // Wrought-iron ridge cresting along each wing
    out.push(...beam([wx - 0.54, cy, 1.42], [wx + 0.54, cy, 1.42], 0.04, gold));
  }

  // Soaring central Victorian domed pavilion at (1.0, 0.5)
  out.push(
    // Octagonal iron drum piers around central bay
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * 0.78;
      const py = cy + Math.sin(a) * 0.78;
      return beam([px, py, 0.28], [px, py, 1.24], 0.048, darkIron);
    }).flat(),
    ...cylinder(cx, cy, 1.2, 1.28, 0.82, 0.82, 12, darkIron),
    // Sweeping glass dome
    ...turn(
      cx,
      cy,
      [
        [1.26, 0.79, paleGlass],
        [1.52, 0.71, glass],
        [1.76, 0.52, paleGlass],
        [1.92, 0.24, glass],
        [1.98, 0.16, darkIron],
      ],
      12,
    ),
    // Central cupola lantern & gilded finial
    ...cylinder(cx, cy, 1.98, 2.16, 0.17, 0.15, 8, paleGlass),
    ...cylinder(cx, cy, 2.15, 2.28, 0.19, 0.03, 8, darkIron),
    ...cylinder(cx, cy, 2.26, 2.4, 0.025, 0.012, 6, gold),
  );
  // Curved wrought-iron meridian ribs curving up the central dome
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const pt = (r: number, z: number): Vec3 => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    out.push(
      ...line(
        [pt(0.8, 1.26), pt(0.73, 1.52), pt(0.54, 1.76), pt(0.25, 1.92), pt(0.17, 1.99)],
        0.03,
        darkIron,
      ),
    );
  }

  // Projecting Victorian arched entrance porch & steps on +y front (directional!)
  out.push(
    ...box([cx - 0.34, 1.24, 0], [cx + 0.34, 1.46, 0.14], travertine),
    ...beam([cx - 0.28, 1.38, 0.14], [cx - 0.28, 1.38, 0.94], 0.05, darkIron),
    ...beam([cx + 0.28, 1.38, 0.14], [cx + 0.28, 1.38, 0.94], 0.05, darkIron),
    ...arch(cx, 1.34, 0.76, 0.27, 0.08, 0.18, darkIron, gold),
    // Ornamental bronze urns flanking the conservatory entrance
    ...cylinder(cx - 0.44, 1.38, 0.1, 0.32, 0.07, 0.095, 7, bronze),
    ...cylinder(cx + 0.44, 1.38, 0.1, 0.32, 0.07, 0.095, 7, bronze),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 1.47), 5);
}

/** 7. Volcanic Waterfall Peak (2606, 3×3, height 7, directional) — jagged mountain & turquoise falls. */
function volcanicWaterfallPeak(): Mesh {
  const out: Mesh = [];

  // Rocky base plateau & turquoise volcanic lagoon on the +y front half (directional!)
  out.push(
    ...cylinder(1.0, 1.0, 0, 0.12, 1.46, 1.4, 14, basalt),
    // Sparkling rocky base lagoon on the front-right/front-center
    ...cylinder(1.05, 1.68, 0.08, 0.17, 0.78, 0.74, 12, deepWater),
    ...cylinder(1.05, 1.68, 0.17, 0.19, 0.66, 0.66, 12, turquoise),
  );

  // Sculpted jagged volcanic peak builder: faceted irregular basalt mountain spire
  const crag = (
    px: number,
    py: number,
    z0: number,
    h: number,
    rx: number,
    ry: number,
    matA: Material,
    matB: Material,
    seed: number,
  ): Mesh => {
    const segs = 7;
    const rings: Vec3[][] = [
      [0, 1.0],
      [0.34, 0.78],
      [0.68, 0.46],
      [0.89, 0.2],
    ].map(([t, s], lvl) =>
      Array.from({ length: segs }, (_, i): Vec3 => {
        const a = ((i + lvl * 0.28 + seed * 0.13) / segs) * Math.PI * 2;
        const jit = 0.84 + (((i * 11 + lvl * 7 + seed) % 5) / 5) * 0.3;
        return [px + Math.cos(a) * rx * s * jit, py + Math.sin(a) * ry * s * jit, z0 + h * t];
      }),
    );
    const apex: Vec3 = [px + Math.sin(seed) * rx * 0.08, py + Math.cos(seed) * ry * 0.08, z0 + h];
    const m: Mesh = [];
    for (let l = 0; l < rings.length - 1; l++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        m.push(
          ...quad(
            [rings[l]![i]!, rings[l]![j]!, rings[l + 1]![j]!, rings[l + 1]![i]!],
            (i + l) % 3 === 0 ? matB : matA,
          ),
        );
      }
    }
    const topRing = rings[rings.length - 1]!;
    for (let i = 0; i < segs; i++) {
      m.push({ v: [topRing[i]!, topRing[(i + 1) % segs]!, apex], material: i % 2 ? matA : matB });
    }
    return m;
  };

  // Towering central basalt mountain peak + dramatic flanking ridges
  out.push(
    ...crag(0.88, 0.42, 0.06, 2.86, 0.98, 0.88, basalt, slateRock, 1),
    ...crag(1.76, 0.56, 0.06, 2.18, 0.7, 0.72, slateRock, ashRock, 3),
    ...crag(0.14, 0.76, 0.06, 1.88, 0.64, 0.68, basalt, ashRock, 5),
    ...crag(1.94, 1.38, 0.06, 1.18, 0.52, 0.56, slateRock, basalt, 7),
    ...crag(0.08, 1.56, 0.06, 1.06, 0.52, 0.52, ashRock, basalt, 9),
    // Mid-cliff rock shelf splitting the waterfall into two dramatic plunging tiers
    ...crag(1.04, 1.16, 0.08, 0.96, 0.56, 0.42, slateRock, basalt, 11),
  );

  // Upper caldera pool notch + cascading multi-tier frothy turquoise waterfall!
  const waterSheet = (
    topY: number,
    topZ: number,
    botY: number,
    botZ: number,
    halfW: number,
    mat: Material,
  ): Mesh =>
    quad(
      [
        [1.05 - halfW, topY, topZ],
        [1.05 + halfW, topY, topZ],
        [1.05 + halfW * 1.18, botY, botZ],
        [1.05 - halfW * 1.18, botY, botZ],
      ],
      mat,
    );

  out.push(
    // Upper mountain spring pool
    ...cylinder(1.04, 0.92, 1.62, 1.72, 0.28, 0.26, 9, turquoise),
    // Upper plunge from caldera notch onto mid-cliff ledge
    ...waterSheet(1.05, 1.7, 1.34, 0.98, 0.22, turquoise),
    ...waterSheet(1.07, 1.71, 1.36, 0.99, 0.09, foam),
    // Mid-ledge frothy pool & splash
    ...ellipsoid([1.05, 1.36, 0.98], [0.28, 0.14, 0.12], foam, 8),
    // Main lower waterfall roaring into the rocky lagoon
    ...waterSheet(1.38, 0.96, 1.64, 0.19, 0.29, turquoise),
    ...waterSheet(1.4, 0.97, 1.67, 0.2, 0.14, foam),
    // Secondary side ribbon cascade
    ...quad(
      [
        [1.36, 1.18, 1.12],
        [1.5, 1.24, 1.08],
        [1.56, 1.56, 0.2],
        [1.4, 1.52, 0.2],
      ],
      turquoise,
    ),
    // Frothy splash plumes at the base of the falls
    ...ellipsoid([1.05, 1.66, 0.24], [0.36, 0.22, 0.14], foam, 9),
    ...ellipsoid([0.84, 1.78, 0.22], [0.18, 0.14, 0.09], foam, 7),
    ...ellipsoid([1.28, 1.74, 0.22], [0.2, 0.14, 0.09], foam, 7),
  );

  // Shore boulders & emerald alpine moss/ferns clinging to the volcanic shoulders
  const shoreRocks: readonly (readonly [number, number, number, number])[] = [
    [0.44, 2.08, 0.26, 0.24],
    [1.68, 2.04, 0.28, 0.26],
    [0.98, 2.32, 0.24, 0.18],
    [0.34, 1.72, 0.22, 0.22],
    [1.76, 1.68, 0.24, 0.24],
  ];
  for (const [rx, ry, rw, rh] of shoreRocks) {
    out.push(...ellipsoid([rx, ry, 0.12], [rw, rw * 0.85, rh], basalt, 7));
  }
  const mossPads: readonly (readonly [number, number, number, number])[] = [
    [0.24, 1.05, 0.98, 0.26],
    [1.66, 0.95, 1.14, 0.28],
    [0.52, 0.86, 1.48, 0.22],
    [0.46, 2.08, 0.31, 0.18],
    [1.68, 2.04, 0.34, 0.2],
  ];
  for (const [mx, my, mz, mr] of mossPads) {
    out.push(
      ...ellipsoid([mx, my, mz], [mr, mr * 0.85, 0.12], pine, 7),
      ...ellipsoid([mx, my, mz + 0.06], [mr * 0.65, mr * 0.6, 0.09], brightLeaf, 6),
    );
  }

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 2.47), 7);
}

/** 8. Colossal Five-Tier Pagoda (2607, 2×2, height 7, directional) — five-story jade & crimson pagoda. */
function colossalPagoda(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Elevated two-tier pale stone terrace + grand entrance staircase on +y front (directional!)
  out.push(
    ...box([cx - 0.94, cy - 0.94, 0], [cx + 0.94, cy + 0.94, 0.12], granite),
    ...box([cx - 0.82, cy - 0.82, 0.12], [cx + 0.82, cy + 0.82, 0.22], limestone),
    // Front ceremonial stairs on +y side
    ...box([cx - 0.34, cy + 0.78, 0.0], [cx + 0.34, cy + 0.96, 0.08], granite),
    ...box([cx - 0.3, cy + 0.72, 0.08], [cx + 0.3, cy + 0.9, 0.16], limestone),
    ...box([cx - 0.26, cy + 0.66, 0.16], [cx + 0.26, cy + 0.84, 0.23], limestone),
    // Twin glowing courtyard stone lanterns flanking the front entrance
    ...lantern(cx - 0.58, cy + 0.84, 0.12, 0.09, granite, lanternGlow),
    ...lantern(cx + 0.58, cy + 0.84, 0.12, 0.09, granite, lanternGlow),
  );

  // Curved upturned jade-tile pagoda roof helper (compact triangles, razor-sharp silhouette)
  const jadeRoof = (z: number, rOut: number, rTop: number, rise: number): Mesh => {
    const m: Mesh = [];
    const corners: readonly (readonly [number, number])[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let f = 0; f < 4; f++) {
      const [x0, y0] = corners[f]!;
      const [x1, y1] = corners[(f + 1) % 4]!;
      const steps = 4;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const pt = (t: number, r: number, dz: number, flare: number): Vec3 => {
          const ux = x0 + (x1 - x0) * t;
          const uy = y0 + (y1 - y0) * t;
          const edgeUpturn = (2 * t - 1) ** 2 * flare;
          return [cx + ux * r, cy + uy * r, z + dz + edgeUpturn];
        };
        const a0 = pt(t0, rOut, 0.02, 0.085);
        const a1 = pt(t1, rOut, 0.02, 0.085);
        const m0 = pt(t0, (rOut + rTop) * 0.5, rise * 0.42, 0.03);
        const m1 = pt(t1, (rOut + rTop) * 0.5, rise * 0.42, 0.03);
        const b0 = pt(t0, rTop, rise, 0);
        const b1 = pt(t1, rTop, rise, 0);
        const roofMat = s % 2 === 0 ? copper : verdigris;
        m.push(...quad([a0, a1, m1, m0], roofMat), ...quad([m0, m1, b1, b0], roofMat));
      }
      // Corner hip ridge & upturned gilded eave horn
      const cOut: Vec3 = [cx + x0 * rOut, cy + y0 * rOut, z + 0.105];
      const cTop: Vec3 = [cx + x0 * rTop, cy + y0 * rTop, z + rise + 0.01];
      m.push(
        ...beam(cOut, cTop, 0.034, gold),
        ...beam(cOut, [cx + x0 * (rOut + 0.06), cy + y0 * (rOut + 0.06), z + 0.155], 0.03, gold),
      );
    }
    return m;
  };

  // Five distinct tapering stories with crimson columns, cream walls, balconies & jade eaves
  const stories: readonly (readonly [
    z: number,
    coreR: number,
    eaveR: number,
    h: number,
    roofH: number,
  ])[] = [
    [0.22, 0.56, 0.9, 0.44, 0.25],
    [0.86, 0.49, 0.8, 0.39, 0.23],
    [1.44, 0.42, 0.7, 0.36, 0.21],
    [1.97, 0.35, 0.6, 0.33, 0.2],
    [2.46, 0.28, 0.5, 0.3, 0.24],
  ];

  stories.forEach(([sz, coreR, eaveR, sh, roofH], idx) => {
    const balconyR = coreR + 0.09;
    out.push(
      // Crimson veranda base & cream plaster core
      ...box(
        [cx - balconyR, cy - balconyR, sz],
        [cx + balconyR, cy + balconyR, sz + 0.05],
        lacquer,
      ),
      ...box([cx - coreR, cy - coreR, sz + 0.04], [cx + coreR, cy + coreR, sz + sh], cream),
      // Upper crimson bracket beam under the eaves
      ...box(
        [cx - coreR - 0.05, cy - coreR - 0.05, sz + sh - 0.06],
        [cx + coreR + 0.05, cy + coreR + 0.05, sz + sh + 0.03],
        crimson,
      ),
    );
    // Corner & mid crimson columns + veranda railing
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        out.push(
          ...beam(
            [cx + sx * (coreR + 0.03), cy + sy * (coreR + 0.03), sz + 0.04],
            [cx + sx * (coreR + 0.03), cy + sy * (coreR + 0.03), sz + sh],
            0.048,
            crimson,
          ),
        );
      }
      // Horizontal balcony rail on all 4 sides
      out.push(
        ...beam(
          [cx - balconyR, cy + sx * balconyR, sz + 0.15],
          [cx + balconyR, cy + sx * balconyR, sz + 0.15],
          0.028,
          crimson,
        ),
        ...beam(
          [cx + sx * balconyR, cy - balconyR, sz + 0.15],
          [cx + sx * balconyR, cy + balconyR, sz + 0.15],
          0.028,
          crimson,
        ),
      );
    }
    // Front (+y) dark sanctuary doorway on ground story, decorative crimson windows above
    if (idx === 0) {
      out.push(
        ...box(
          [cx - 0.17, cy + coreR - 0.01, sz + 0.04],
          [cx + 0.17, cy + coreR + 0.03, sz + sh - 0.05],
          shadow,
        ),
        ...box(
          [cx - 0.21, cy + coreR, sz + sh - 0.1],
          [cx + 0.21, cy + coreR + 0.04, sz + sh - 0.03],
          gold,
        ),
      );
    } else {
      out.push(
        ...box(
          [cx - 0.11, cy + coreR - 0.01, sz + 0.09],
          [cx + 0.11, cy + coreR + 0.025, sz + sh - 0.09],
          lacquer,
        ),
      );
    }
    // Sweeping upturned jade-tile roof
    const topR = idx === stories.length - 1 ? 0.08 : stories[idx + 1]![1] * 0.9;
    out.push(...jadeRoof(sz + sh - 0.02, eaveR, topR, roofH));
  });

  // Gleaming golden finial spire (sorin) with stacked rings rising from the 5th roof
  out.push(
    ...turn(
      cx,
      cy,
      [
        [2.94, 0.14, gold],
        [3.04, 0.09, bronze],
        [3.12, 0.12, gold],
        [3.2, 0.07, bronze],
        [3.28, 0.1, gold],
        [3.38, 0.045, gold],
        [3.52, 0.015, gold],
      ],
      8,
    ),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 7);
}

/** 9. Grand Bandstand Gazebo (2608, 2×2, height 4) — festive octagonal white-and-gold music pavilion. */
function grandBandstand(): Mesh {
  const cx = 0.5;
  const cy = 0.5;
  const out: Mesh = [];

  // Raised octagonal stone plinth & warm timber performance stage filling 2×2
  out.push(
    ...cylinder(cx, cy, 0, 0.1, 0.95, 0.93, 8, travertine, { phase: Math.PI / 8 }),
    ...cylinder(cx, cy, 0.1, 0.34, 0.87, 0.87, 8, whitePaint, { phase: Math.PI / 8 }),
    ...cylinder(cx, cy, 0.34, 0.38, 0.9, 0.9, 8, gold, { phase: Math.PI / 8 }),
    ...cylinder(cx, cy, 0.38, 0.4, 0.82, 0.82, 8, timber, { phase: Math.PI / 8 }),
  );

  // Central conductor's podium & brass music stand inside the pavilion
  out.push(
    ...cylinder(cx, cy, 0.4, 0.48, 0.24, 0.22, 8, crimson),
    ...cylinder(cx, cy, 0.48, 0.72, 0.025, 0.02, 6, gold),
    ...box([cx - 0.09, cy + 0.02, 0.71], [cx + 0.09, cy + 0.08, 0.79], gold),
  );

  // 8 slender white-and-gold columns, ornate perimeter railing & festive bunting pennants
  const buntColors = [crimson, gold, cobalt, pink] as const;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const a1 = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 0.79;
    const p0x = cx + Math.cos(a0) * r;
    const p0y = cy + Math.sin(a0) * r;
    const p1x = cx + Math.cos(a1) * r;
    const p1y = cy + Math.sin(a1) * r;

    // Fluted white column with gold base & capital
    out.push(
      ...cylinder(p0x, p0y, 0.38, 0.46, 0.068, 0.058, 7, gold),
      ...cylinder(p0x, p0y, 0.46, 1.06, 0.048, 0.044, 7, whitePaint),
      ...cylinder(p0x, p0y, 1.04, 1.12, 0.068, 0.072, 7, gold),
    );

    // Ornate lower railing between columns (leave front-most bay i === 1 open for stairs!)
    if (i === 1) {
      const mx = (p0x + p1x) / 2;
      const my = (p0y + p1y) / 2;
      out.push(
        ...box([mx - 0.24, my - 0.06, 0.08], [mx + 0.24, my + 0.16, 0.2], travertine),
        ...box([mx - 0.22, my - 0.08, 0.2], [mx + 0.22, my + 0.1, 0.34], marble),
      );
    } else {
      out.push(
        ...beam([p0x, p0y, 0.62], [p1x, p1y, 0.62], 0.036, gold),
        ...beam([p0x, p0y, 0.44], [p1x, p1y, 0.44], 0.03, whitePaint),
      );
      for (const t of [0.25, 0.5, 0.75]) {
        const bx = p0x + (p1x - p0x) * t;
        const by = p0y + (p1y - p0y) * t;
        out.push(...beam([bx, by, 0.42], [bx, by, 0.62], 0.022, whitePaint));
      }
    }

    // Upper cornice beam + hanging festive bunting triangles
    out.push(...beam([p0x, p0y, 1.11], [p1x, p1y, 1.11], 0.055, whitePaint));
    for (let b = 0; b < 3; b++) {
      const t0 = 0.08 + b * 0.28;
      const t1 = t0 + 0.26;
      const tm = (t0 + t1) / 2;
      const v0: Vec3 = [p0x + (p1x - p0x) * t0, p0y + (p1y - p0y) * t0, 1.08];
      const v1: Vec3 = [p0x + (p1x - p0x) * t1, p0y + (p1y - p0y) * t1, 1.08];
      const tip: Vec3 = [p0x + (p1x - p0x) * tm, p0y + (p1y - p0y) * tm, 0.94];
      out.push(...polygon([v0, v1, tip], buntColors[(i + b) % buntColors.length]!));
    }
  }

  // Sweeping striped octagonal ogee dome roof (alternating festive crimson & crisp white panels)
  const domeRings: readonly (readonly [z: number, r: number])[] = [
    [1.12, 0.94],
    [1.24, 0.8],
    [1.42, 0.56],
    [1.56, 0.28],
    [1.68, 0.08],
  ];
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const a1 = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8;
    const panelMat = i % 2 === 0 ? crimson : whitePaint;
    const pt = (a: number, r: number, z: number): Vec3 => [
      cx + Math.cos(a) * r,
      cy + Math.sin(a) * r,
      z,
    ];
    for (let k = 0; k < domeRings.length - 1; k++) {
      const [z0, r0] = domeRings[k]!;
      const [z1, r1] = domeRings[k + 1]!;
      out.push(...quad([pt(a0, r0, z0), pt(a1, r0, z0), pt(a1, r1, z1), pt(a0, r1, z1)], panelMat));
    }
    // Gilded dome hip rib
    out.push(
      ...line(
        domeRings.map(([z, r]) => pt(a0, r + 0.015, z)),
        0.032,
        gold,
      ),
    );
  }

  // Golden cupola orb & spire finial
  out.push(
    ...ellipsoid([cx, cy, 1.72], [0.095, 0.095, 0.085], gold, 8),
    ...cylinder(cx, cy, 1.78, 1.98, 0.026, 0.01, 6, gold),
  );

  return fitHeight(clampXY(out, -0.47, 1.47, -0.47, 1.47), 4);
}

/** 10. Royal Parterre Garden (2609, 3×3, height 2) — manicured palace garden & bronze urn. */
function royalParterreGarden(): Mesh {
  const cx = 1.0;
  const cy = 1.0;
  const out: Mesh = [];

  // Sprawling travertine-bordered cream gravel courtyard filling 3×3
  out.push(
    ...box([-0.46, -0.46, 0], [2.46, 2.46, 0.055], travertine),
    ...box([-0.4, -0.4, 0.045], [2.4, 2.4, 0.085], gravel),
    // Subtle dark paving diamond cross-walks dividing the four parterre quadrants
    ...box([0.74, -0.4, 0.075], [1.26, 2.4, 0.092], limestone),
    ...box([-0.4, 0.74, 0.075], [2.4, 1.26, 0.092], limestone),
    // Central circular limestone medallion plaza
    ...cylinder(cx, cy, 0.07, 0.11, 0.56, 0.54, 16, limestone),
    ...cylinder(cx, cy, 0.11, 0.13, 0.46, 0.46, 16, travertine),
  );

  // Four symmetrical geometric boxwood & floral parterre quadrants
  const quadColors = [pink, gold, purple, crimson] as const;
  let qIdx = 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const qx = cx + sx * 0.86;
      const qy = cy + sy * 0.86;
      const cA = quadColors[qIdx % 4]!;
      const cB = quadColors[(qIdx + 1) % 4]!;
      qIdx++;

      // Soil bed + clipped outer boxwood border frame (4 neat hedge walls)
      out.push(
        ...box([qx - 0.5, qy - 0.5, 0.08], [qx + 0.5, qy + 0.5, 0.12], soil),
        ...box([qx - 0.52, qy - 0.52, 0.08], [qx + 0.52, qy - 0.4, 0.25], deepPine),
        ...box([qx - 0.52, qy + 0.4, 0.08], [qx + 0.52, qy + 0.52, 0.25], deepPine),
        ...box([qx - 0.52, qy - 0.4, 0.08], [qx - 0.4, qy + 0.4, 0.25], pine),
        ...box([qx + 0.4, qy - 0.4, 0.08], [qx + 0.52, qy + 0.4, 0.25], pine),
        // Inner sculpted boxwood scroll cross & bright floral beds
        ...box([qx - 0.2, qy - 0.2, 0.1], [qx + 0.2, qy + 0.2, 0.21], brightLeaf),
        ...box([qx - 0.36, qy - 0.36, 0.11], [qx - 0.16, qy - 0.16, 0.19], cA),
        ...box([qx + 0.16, qy - 0.36, 0.11], [qx + 0.36, qy - 0.16, 0.19], cB),
        ...box([qx - 0.36, qy + 0.16, 0.11], [qx - 0.16, qy + 0.36, 0.19], cB),
        ...box([qx + 0.16, qy + 0.16, 0.11], [qx + 0.36, qy + 0.36, 0.19], cA),
        // Sculpted conical topiary tree in stone planter at the outer corner of each quadrant
        ...cylinder(qx + sx * 0.42, qy + sy * 0.42, 0.08, 0.24, 0.12, 0.14, 8, marble),
        ...cylinder(qx + sx * 0.42, qy + sy * 0.42, 0.24, 0.62, 0.16, 0.03, 8, pine),
        ...ellipsoid([qx + sx * 0.42, qy + sy * 0.42, 0.64], [0.055, 0.055, 0.055], brightLeaf, 6),
        // Inner low ornamental boxwood ball flanking the central plaza
        ...ellipsoid([cx + sx * 0.46, cy + sy * 0.46, 0.22], [0.13, 0.13, 0.13], pine, 7),
      );
    }
  }

  // Grand central marble pedestal & sculpted ornamental bronze urn overflowing with blooms
  out.push(
    ...box([cx - 0.26, cy - 0.26, 0.12], [cx + 0.26, cy + 0.26, 0.22], marbleTrim),
    ...box([cx - 0.2, cy - 0.2, 0.22], [cx + 0.2, cy + 0.2, 0.4], marble),
    ...box([cx - 0.24, cy - 0.24, 0.38], [cx + 0.24, cy + 0.24, 0.44], marbleTrim),
    ...turn(
      cx,
      cy,
      [
        [0.44, 0.14, bronze],
        [0.52, 0.09, bronze],
        [0.64, 0.23, bronze],
        [0.72, 0.19, copper],
        [0.77, 0.24, gold],
      ],
      10,
    ),
    // Overflowing colorful floral bouquet crowning the bronze urn
    ...ellipsoid([cx, cy, 0.8], [0.18, 0.18, 0.09], pine, 7),
    ...flower(cx, cy, 0.87, 0.095, crimson, gold),
    ...flower(cx - 0.12, cy + 0.08, 0.82, 0.07, pink, gold),
    ...flower(cx + 0.12, cy - 0.06, 0.82, 0.07, gold, crimson),
  );

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 2.47), 2);
}

/** 11. Colossal Fossil Ribcage Arch (2610, 3×2, height 5, directional) — towering dinosaur ribcage over paths. */
function fossilRibcageArch(): Mesh {
  const out: Mesh = [];

  // Rugged excavated dark-shale & sandstone embankments on left & right flanks, leaving wide open center corridor (x ∈ [0.34, 1.66])
  const mounds: readonly (readonly [
    x: number,
    y: number,
    rx: number,
    ry: number,
    h: number,
    mat: Material,
  ])[] = [
    [-0.1, 0.0, 0.36, 0.44, 0.56, slateRock],
    [-0.12, 0.65, 0.38, 0.5, 0.68, ashRock],
    [-0.08, 1.15, 0.34, 0.32, 0.46, travertine],
    [2.1, 0.0, 0.36, 0.44, 0.54, ashRock],
    [2.12, 0.65, 0.38, 0.5, 0.66, slateRock],
    [2.08, 1.15, 0.34, 0.32, 0.44, travertine],
  ];
  for (const [mx, my, rx, ry, mh, mat] of mounds) {
    out.push(
      ...foliageTuft([mx, my, mh * 0.34], [rx, ry, mh * 0.66], mat, basalt, 6),
      ...box(
        [mx - rx * 0.82, my - ry * 0.78, 0],
        [mx + rx * 0.82, my + ry * 0.78, mh * 0.32],
        basalt,
      ),
    );
  }

  // 6 colossal pairs of curved ivory dinosaur ribs arching dramatically overhead along y = -0.30..1.25
  const spinePts: Vec3[] = [];
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const ry = -0.32 + t * 1.54;
    // Gently arched spine profile: tallest in the middle, dipping slightly toward tail (-y) and front (+y)
    const apexZ = 1.68 + Math.sin(t * Math.PI) * 0.32;
    const span = 0.96 + Math.sin(t * Math.PI) * 0.16;
    const thick = 0.082 + Math.sin(t * Math.PI) * 0.022;
    spinePts.push([1.0, ry, apexZ]);

    // Massive fossilized dorsal vertebra block + dorsal neural crest fin
    out.push(
      ...foliageTuft([1.0, ry, apexZ], [0.13, 0.11, 0.11], oldBone, oldBone, 6),
      ...polygon(
        [
          [1.0, ry - 0.08, apexZ + 0.05],
          [1.0, ry + 0.08, apexZ + 0.05],
          [1.0, ry + 0.02, apexZ + 0.28],
        ],
        bone,
      ),
    );

    // Sweeping left & right curved ribs erupting from the rocky embankments into the spine
    for (const side of [-1, 1]) {
      const rib: readonly Vec3[] = [
        [1.0 + side * (span * 1.02), ry, 0.22],
        [1.0 + side * (span * 1.12), ry + 0.03, apexZ * 0.44],
        [1.0 + side * (span * 0.88), ry + 0.04, apexZ * 0.78],
        [1.0 + side * (span * 0.44), ry + 0.02, apexZ * 0.97],
        [1.0 + side * 0.06, ry, apexZ],
      ];
      out.push(...line(rib, thick, i % 2 === 0 ? bone : oldBone));
      // Articulated bone knuckles along the rib curve
      out.push(
        ...foliageTuft(rib[2]!, [thick * 0.72, thick * 0.65, thick * 0.72], oldBone, oldBone, 5),
      );
    }
  }

  // Thick fossilized spinal column linking all 6 rib arches overhead
  out.push(...line(spinePts, 0.125, oldBone));

  // Asymmetric excavated prehistoric details (+y front entrance: giant fossilized horn/jaw crest & lush ferns!)
  out.push(
    // Giant curved fossilized brow/jawbone emerging from the +y front-left rock mound
    ...line(
      [
        [0.05, 1.12, 0.36],
        [0.14, 1.32, 0.72],
        [0.32, 1.42, 0.94],
      ],
      0.095,
      bone,
    ),
    ...ellipsoid([-0.02, 1.06, 0.48], [0.22, 0.2, 0.18], oldBone, 7),
    // Tail vertebrae trailing down into the -y rear embankment
    ...line(
      [
        [1.0, -0.32, 1.68],
        [0.86, -0.44, 1.28],
        [0.52, -0.45, 0.78],
        [0.18, -0.42, 0.34],
      ],
      0.095,
      oldBone,
    ),
  );

  // Prehistoric ferns erupting around the excavated rock bases
  for (const [fx, fy, fz] of [
    [-0.18, 1.32, 0.32],
    [2.16, 1.28, 0.32],
    [2.24, 0.14, 0.36],
  ] as const) {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      out.push(
        ...leaf(
          [fx, fy, fz],
          [fx + Math.cos(a) * 0.18, fy + Math.sin(a) * 0.18, fz + 0.16],
          [fx + Math.cos(a) * 0.3, fy + Math.sin(a) * 0.3, fz + 0.02],
          0.07,
          pine,
          brightLeaf,
        ),
      );
    }
  }

  return fitHeight(clampXY(out, -0.47, 2.47, -0.47, 1.47), 5);
}

export const GRAND_MODELS: Readonly<Record<string, () => Mesh>> = {
  'giant-sequoia': giantSequoia,
  'grand-marble-fountain': grandMarbleFountain,
  'royal-castle-gatehouse': royalCastleGatehouse,
  'triumphal-park-arch': triumphalParkArch,
  'grand-clock-tower': grandClockTower,
  'crystal-conservatory': crystalConservatory,
  'volcanic-waterfall-peak': volcanicWaterfallPeak,
  'colossal-pagoda': colossalPagoda,
  'grand-bandstand': grandBandstand,
  'royal-parterre-garden': royalParterreGarden,
  'fossil-ribcage-arch': fossilRibcageArch,
};
