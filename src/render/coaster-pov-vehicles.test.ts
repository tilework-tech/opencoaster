import { describe, expect, it } from 'vitest';
import { POV_NEAR_PLANE } from './coaster-pov';
import {
  colorHifiCar,
  getHifiCarModel,
  hifiCockpitEyeClearance,
  type HifiCarArchetype,
  type HifiCarVariant,
} from './coaster-pov-vehicles';
import { getTrackKitModel, type TrackKitPart } from './coaster-pov-track-kit';
import { getInstancedFoliageArchetypes } from './coaster-pov-foliage';

const ARCHES: HifiCarArchetype[] = ['steel-otsr', 'steel-lap', 'wood'];
const VARIANTS: HifiCarVariant[] = ['lead', 'trailing', 'cockpit'];

describe('hand-built Coaster Cam trains', () => {
  it('bakes finite, unit-normal, occlusion-shaded models within each LOD budget', () => {
    for (const arch of ARCHES) {
      for (const variant of VARIANTS) {
        const tris = [0, 1, 2].map((lod) => {
          const m = getHifiCarModel(arch, variant, lod as 0 | 1 | 2);
          for (let v = 0; v < m.vertexCount; v++) {
            expect(Number.isFinite(m.pos[v * 3]!)).toBe(true);
            const n = Math.hypot(m.nrm[v * 3]!, m.nrm[v * 3 + 1]!, m.nrm[v * 3 + 2]!);
            expect(n).toBeGreaterThan(0.98);
            expect(n).toBeLessThan(1.02);
            expect(m.ao[v]).toBeGreaterThanOrEqual(0);
            expect(m.ao[v]).toBeLessThanOrEqual(1);
          }
          // Crevices (under seats, inside wheel forks) must be darker than open panels
          let min = 1;
          let max = 0;
          for (const a of m.ao) {
            min = Math.min(min, a);
            max = Math.max(max, a);
          }
          expect(max - min, `${arch} ${variant} AO range`).toBeGreaterThan(0.4);
          return m.index.length / 3;
        });
        // Detail falls off with distance: the far LOD stays cheap for the Canvas2D fallback
        expect(tris[0]!).toBeGreaterThan(tris[1]!);
        expect(tris[1]!).toBeGreaterThan(tris[2]!);
        expect(tris[2]!, `${arch} ${variant} LOD2`).toBeLessThan(3000);
        expect(tris[0]!, `${arch} ${variant} LOD0`).toBeLessThan(90_000);
      }
    }
  }, 120_000);

  it('keeps every cockpit clear of the near plane around the seated eye', () => {
    for (const arch of ARCHES) {
      for (const lod of [0, 2] as const) {
        expect(hifiCockpitEyeClearance(arch, lod)).toBeGreaterThan(POV_NEAR_PLANE + 0.045);
      }
    }
  }, 60_000);

  it('colours liveries from paint slots without touching fixed materials', () => {
    const red = colorHifiCar('steel-otsr', 'trailing', 1, [0.8, 0.1, 0.1]);
    const blue = colorHifiCar('steel-otsr', 'trailing', 1, [0.1, 0.2, 0.8]);
    let differ = 0;
    let same = 0;
    for (let v = 0; v < red.vertexCount; v++) {
      const o = v * 10;
      if (Math.abs(red.vertices[o + 6]! - blue.vertices[o + 6]!) > 0.05) differ++;
      else same++;
    }
    // Painted shell changes with the livery; tyres, seats and steelwork do not
    expect(differ).toBeGreaterThan(200);
    expect(same).toBeGreaterThan(200);
  }, 60_000);
});

describe('instanced track hardware', () => {
  it('bakes every kit part with bolts and bevels inside a small triangle budget', () => {
    const parts: TrackKitPart[] = [
      'steel-tie',
      'column-base',
      'column-cap',
      'column-splice',
      'grating',
      'wood-footing',
      'wood-joint',
    ];
    for (const part of parts) {
      const m = getTrackKitModel(part);
      expect(m.vertexCount, part).toBeGreaterThan(20);
      expect(m.index.length / 3, part).toBeLessThan(6000);
      for (const x of m.pos) expect(Number.isFinite(x)).toBe(true);
    }
  }, 60_000);
});

describe('grown Coaster Cam trees', () => {
  it('grows branching skeletons with leaf clusters that fit 16-bit indices', () => {
    const arch = getInstancedFoliageArchetypes();
    for (const kind of [
      'conifer',
      'oak',
      'birch',
      'autumn',
      'blossom',
      'redwood',
      'palm',
    ] as const) {
      const a = arch.get(kind)!;
      // Real wood: trunks plus limbs, far more than a single trunk tube
      expect(a.lod0Opaque.triangleCount, kind).toBeGreaterThan(1500);
      expect(a.lod0Opaque.vertexCount, kind).toBeLessThan(65_536);
      expect(a.lod0Leaves.vertexCount, kind).toBeLessThan(65_536);
      // Distant LOD stays an order of magnitude lighter
      const near = a.lod0Opaque.triangleCount + a.lod0Leaves.triangleCount;
      const far = a.lod1Opaque.triangleCount + a.lod1Leaves.triangleCount;
      expect(far, kind).toBeLessThan(near / 3);
      expect(far, kind).toBeLessThan(1500);
    }
  });
});
