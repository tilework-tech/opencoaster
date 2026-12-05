import { mazeWalkerSpriteKey } from '../../../../src/render/world-art';
import { beam, box, cylinder, rotateMesh } from '../../mesh';
import type { Mesh } from '../../mesh';
import type { SpriteDef } from '../../output';
import { renderWorldMesh as renderMesh } from '../../raster';
import { personMesh } from '../people';
import type { RideModel } from '../rides';
import { M, archCurve, dome, foliageMaterial, post } from './parts';

const SIZE = 5;
const FOLIAGE_BODY = foliageMaterial(11);
const FOLIAGE_CROWN = foliageMaterial(23);

/** Sculpted stone topiary urn & tiered clipped boxwood finial (kept <= 0.182 to satisfy <= 0.5 GH). */
function topiaryUrn(x: number, y: number): Mesh {
  return [
    // Carved stepped stone pedestal
    ...box([x - 0.12, y - 0.12, 0.02], [x + 0.12, y + 0.12, 0.055], M.stoneDark),
    ...box([x - 0.095, y - 0.095, 0.055], [x + 0.095, y + 0.095, 0.082], M.stone),
    // Fluted classical stone urn bowl
    ...cylinder(x, y, 0.082, 0.115, 0.065, 0.095, 8, M.ivory),
    ...cylinder(x, y, 0.11, 0.124, 0.102, 0.1, 8, M.stone),
    // Tiered clipped leafy topiary sphere & bud finial
    ...dome(x, y, 0.132, 0.072, 0.044, 3, 8, FOLIAGE_BODY, {
      startAngle: -Math.PI / 3,
      endAngle: Math.PI / 2,
    }),
    ...dome(x, y, 0.16, 0.036, 0.014, 2, 6, FOLIAGE_CROWN, {
      startAngle: -Math.PI / 4,
      endAngle: Math.PI / 2,
    }),
  ];
}

/** Lush multi-layered low sculpted topiary hedge bank hugging a stone curb edge (z <= 0.145). */
function topiaryHedgeBank(x0: number, y0: number, x1: number, y1: number, seed: number): Mesh {
  const out: Mesh = [];
  const dx = x1 - x0;
  const dy = y1 - y0;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const steps = Math.max(2, Math.round(Math.hypot(dx, dy) / 0.22));
  const halfW = 0.085;

  // Stone edging curb beneath the hedge bank
  if (horizontal) {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    out.push(...box([minX, y0 - halfW - 0.03, 0.02], [maxX, y0 + halfW + 0.03, 0.052], M.stone));
  } else {
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    out.push(...box([x0 - halfW - 0.03, minY, 0.02], [x0 + halfW + 0.03, maxY, 0.052], M.stone));
  }

  // Multi-layered clipped leafy hedge volume with stepped organic crown tufts
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const cx = x0 + dx * t;
    const cy = y0 + dy * t;
    const puff = ((i * 7 + seed) % 3) * 0.011;
    const rx = horizontal ? Math.abs(dx) / (steps * 1.85) : halfW;
    const ry = horizontal ? halfW : Math.abs(dy) / (steps * 1.85);
    out.push(
      ...box([cx - rx, cy - ry, 0.048], [cx + rx, cy + ry, 0.118 + puff], FOLIAGE_BODY),
      ...box(
        [cx - rx * 0.78, cy - ry * 0.78, 0.115 + puff],
        [cx + rx * 0.78, cy + ry * 0.78, 0.142 + puff],
        FOLIAGE_CROWN,
      ),
    );
  }
  return out;
}

/**
 * Hedge Maze, 5 x 5: botanical stone-curbed garden walkways, lush multi-layered sculpted topiary
 * hedge banks along the outer borders, corner stone topiary urns/finials, arched wrought-iron &
 * timber entry portal, and central sundial courtyard medallion.
 *
 * Cells 12 ([0,0]) and 13 ([1,0]) remain clean walkable garden stone tiles because custom maze
 * sizes repeat those two cells across their entire floor. Total height stays <= 0.184 (<= 0.5 GH).
 */
export function hedgeMazeFloor(): Mesh {
  const mesh: Mesh = [];
  const half = SIZE / 2;

  // 1. Cut flagstone & warm pea-gravel walkway tiles with subtle stone pathway curb borders
  for (let ix = 0; ix < SIZE; ix++) {
    for (let iy = 0; iy < SIZE; iy++) {
      const x0 = ix - half;
      const y0 = iy - half;
      const cx = x0 + 0.5;
      const cy = y0 + 0.5;
      const even = (ix + iy) % 2 === 0;

      // Full tile gravel/flagstone bed
      mesh.push(...box([x0, y0, 0], [x0 + 1, y0 + 1, 0.022], even ? M.paving : M.stone));

      // Cut stone perimeter pathway curbs framing each garden tile
      const curb = 0.055;
      const curbMat = even ? M.stoneDark : M.paving;
      mesh.push(
        ...box([x0, y0, 0.02], [x0 + 1, y0 + curb, 0.036], curbMat),
        ...box([x0, y0 + 1 - curb, 0.02], [x0 + 1, y0 + 1, 0.036], curbMat),
        ...box([x0, y0 + curb, 0.02], [x0 + curb, y0 + 1 - curb, 0.036], curbMat),
        ...box([x0 + 1 - curb, y0 + curb, 0.02], [x0 + 1, y0 + 1 - curb, 0.036], curbMat),
      );

      // Central stepping-stone paver diamond inset in each walkway cell
      mesh.push(
        ...box(
          [cx - 0.24, cy - 0.24, 0.022],
          [cx + 0.24, cy + 0.24, 0.032],
          even ? M.ivory : M.paving,
        ),
        ...box(
          [cx - 0.14, cy - 0.14, 0.03],
          [cx + 0.14, cy + 0.14, 0.038],
          even ? M.paving : M.stone,
        ),
      );

      // Tiny clipped mossy corner stone accents (staying strictly low & out of walker paths)
      const isCustomRepeatCell = (ix === 2 && iy === 2) || (ix === 3 && iy === 2);
      if (!isCustomRepeatCell) {
        mesh.push(
          ...box([x0 + 0.03, y0 + 0.03, 0.034], [x0 + 0.11, y0 + 0.11, 0.068], FOLIAGE_BODY),
        );
      }
    }
  }

  // 2. Central 5x5 garden courtyard compass-rose paving medallion on tile (0,0) (low relief z <= 0.055)
  mesh.push(
    ...cylinder(0, 0, 0.024, 0.044, 0.34, 0.32, 12, M.stone),
    ...cylinder(0, 0, 0.044, 0.054, 0.22, 0.2, 8, M.ivory),
    ...cylinder(0, 0, 0.054, 0.068, 0.08, 0.06, 8, M.gold),
  );

  // 3. Lush multi-layered sculpted topiary hedge banks lining the outer garden apron
  // (leaving openings centered on the front +y entry portal and side/back gateways)
  const edge = half - 0.12;
  // Front (+y) flanking topiary banks around the arched entry portal
  mesh.push(
    ...topiaryHedgeBank(-edge + 0.14, edge, -0.44, edge, 1),
    ...topiaryHedgeBank(0.44, edge, edge - 0.14, edge, 2),
    // Back (-y) topiary hedge banks
    ...topiaryHedgeBank(-edge + 0.14, -edge, -0.32, -edge, 3),
    ...topiaryHedgeBank(0.32, -edge, edge - 0.14, -edge, 4),
    // Left (-x) & Right (+x) perimeter topiary banks
    ...topiaryHedgeBank(-edge, -edge + 0.14, -edge, -0.32, 5),
    ...topiaryHedgeBank(-edge, 0.32, -edge, edge - 0.14, 6),
    ...topiaryHedgeBank(edge, -edge + 0.14, edge, -0.32, 7),
    ...topiaryHedgeBank(edge, 0.32, edge, edge - 0.14, 8),
  );

  // Interior sculpted low topiary border accents framing the middle garden lanes (leaving tiles 12 & 13 clean!)
  mesh.push(
    ...topiaryHedgeBank(-1.42, 1.38, -0.62, 1.38, 9),
    ...topiaryHedgeBank(0.62, 1.38, 1.42, 1.38, 10),
    ...topiaryHedgeBank(-1.42, -1.38, -0.62, -1.38, 11),
    ...topiaryHedgeBank(0.62, -1.38, 1.42, -1.38, 12),
    ...topiaryHedgeBank(-1.38, -0.42, -1.38, 0.42, 13),
    ...topiaryHedgeBank(1.38, -0.42, 1.38, 0.42, 14),
  );

  // 4. Four sculpted corner topiary urns/finials
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      mesh.push(...topiaryUrn(sx * (half - 0.16), sy * (half - 0.16)));
    }
  }

  // 5. Arched wrought-iron & carved-timber maze entry portal on front (+y) edge (z <= 0.183)
  const py = half - 0.1;
  mesh.push(
    // Stone entry threshold step
    ...box([-0.46, py - 0.1, 0.02], [0.46, py + 0.08, 0.044], M.ivory),
    // Twin stone & timber flanking gate piers
    ...[-0.36, 0.36].flatMap((px) => [
      ...box([px - 0.08, py - 0.08, 0.03], [px + 0.08, py + 0.08, 0.13], M.stone),
      ...box([px - 0.095, py - 0.095, 0.125], [px + 0.095, py + 0.095, 0.148], M.ivory),
      ...post(px, py, 0.145, 0.178, 0.022, M.darkWood),
    ]),
    // Sculpted wrought-iron & timber low entry portal arch spanning the entrance piers
    ...archCurve(0, py, 0.118, 0.36, 0.044, 0.02, 'x', 8, M.gloom, 0.028),
    ...beam([-0.36, py, 0.136], [0.36, py, 0.136], 0.015, M.wood),
    // Gilded central crest finial on the arch crown
    ...box([-0.04, py - 0.025, 0.154], [0.04, py + 0.025, 0.176], M.gold),
  );

  return mesh;
}

export const model: RideModel = {
  key: 'rides/hedge-maze',
  frames: 1,
  build: () => hedgeMazeFloor(),
};

/** Walking guests drawn along the maze route: four headings, four views, a four-step walk cycle. */
export function hedgeMazeWalkerSprites(): SpriteDef[] {
  const out: SpriteDef[] = [];
  for (let heading = 0; heading < 4; heading++)
    for (let view = 0; view < 4; view++)
      out.push({
        key: mazeWalkerSpriteKey((heading + view) & 3, view),
        frames: Array.from({ length: 4 }, (_, step) =>
          renderMesh(rotateMesh(personMesh(heading, (heading + view) & 3, step), view)),
        ),
        footprint: { width: 1, height: 1 },
      });
  return out;
}
