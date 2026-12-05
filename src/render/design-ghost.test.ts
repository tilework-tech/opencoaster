import { describe, expect, it } from 'vitest';
import { BUILTIN_DESIGNS } from '../designs/builtin';
import { planDesign } from '../designs/planner';
import { OWNED, Surface } from '../sim/map/tile-map';
import { World } from '../sim/core/world';
import { placePath } from '../sim/map/paths';
import { worldOccupancies } from '../sim/map/occupancy';
import { extractMapData } from '../worker/map-data';
import { Z_STEP } from '../sim/core/constants';
import { designGhostSprites } from './design-ghost';
import { designTrackSiteProblem } from '../app/ride-setup/design-site';
import type { MapData } from './renderer';

const design = BUILTIN_DESIGNS.find(({ name }) => name === 'Acorn Figure-8')!;
const anchor = { x: 20, y: 20, dir: 0, level: 4 };
const plan = planDesign(design, -1, anchor);
const size = 48;
const map: MapData = {
  width: size,
  height: size,
  heights: new Uint8Array(size * size).fill(anchor.level),
  surface: new Uint8Array(size * size),
  slope: new Uint8Array(size * size),
  ownership: new Uint8Array(size * size).fill(OWNED),
};
const buildable = new Uint8Array(size * size).fill(1);

function project(dir: number, level: number, tone: 'ok' | 'refused' = 'ok') {
  return designGhostSprites(
    design.rideType,
    planDesign(design, -1, { ...anchor, dir, level }),
    map,
    0,
    tone,
  );
}

describe('track design placement ghost', () => {
  it('covers the whole footprint, with native station, lift, supports and boarding art', () => {
    const sprites = project(0, 4);
    const rails = sprites.filter((sprite) => sprite.sprite.includes('/cell-'));
    expect(new Set(rails.map(({ x, y }) => `${x},${y}`))).toEqual(
      new Set(plan.tiles.map(([x, y]) => `${x},${y}`)),
    );
    expect(rails).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          x: 20,
          y: 20,
          level: 4,
          sprite: expect.stringContaining('/station/'),
        }),
        expect.objectContaining({
          x: 23,
          y: 20,
          level: 4.5,
          sprite: expect.stringContaining('+chain/'),
        }),
        expect.objectContaining({
          x: 29,
          y: 21,
          level: 9,
          sprite: expect.stringContaining('/smallRight/'),
        }),
      ]),
    );
    expect(sprites).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 4, sprite: expect.stringContaining('-base/view-') }),
        expect.objectContaining({ level: 5, sprite: expect.stringContaining('-cap') }),
        expect.objectContaining({ x: 20, y: 19, sprite: expect.stringContaining('entrance') }),
        expect.objectContaining({ x: 20, y: 21, sprite: expect.stringContaining('exit') }),
      ]),
    );
  });

  it('turns the distant rails and huts and raises the rails while keeping support feet on the terrain', () => {
    const sprites = project(1, 5);
    expect(sprites).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          x: 19,
          y: 29,
          level: 10,
          sprite: expect.stringContaining('/smallRight/view-1/'),
        }),
        expect.objectContaining({ level: 4, sprite: expect.stringContaining('-base/view-') }),
        expect.objectContaining({
          x: 21,
          y: 20,
          level: 4,
          sprite: expect.stringContaining('entrance'),
        }),
        expect.objectContaining({
          x: 19,
          y: 20,
          level: 4,
          sprite: expect.stringContaining('exit'),
        }),
      ]),
    );
    expect(sprites.some(({ x, y }) => x === 29 && y === 21)).toBe(false);
  });

  it('keeps rails past the map edge visible in the refused layout', () => {
    const edgePlan = planDesign(design, -1, { ...anchor, x: size - 2 });
    const sprites = designGhostSprites(design.rideType, edgePlan, map, 0, 'refused');
    expect(designTrackSiteProblem(design.rideType, edgePlan, map, buildable, [])).toMatch(/edge/i);
    expect(sprites.some(({ x, sprite }) => x >= size && sprite.includes('/cell-'))).toBe(true);
    expect(sprites.every(({ tone }) => tone === 'refused')).toBe(true);
  });

  it('checks clearance on distant track and on the entrance tile at their own heights', () => {
    const blocker = {
      tileX: 29,
      tileY: 21,
      base: 9 * Z_STEP,
      clearance: 10 * Z_STEP,
      kind: 'scenery',
      name: 'Tree',
    } as const;
    expect(designTrackSiteProblem(design.rideType, plan, map, buildable, [])).toBeNull();
    expect(designTrackSiteProblem(design.rideType, plan, map, buildable, [blocker])).toMatch(
      /blocked/i,
    );
    const raised = planDesign(design, -1, { ...anchor, level: 6 });
    expect(designTrackSiteProblem(design.rideType, raised, map, buildable, [blocker])).toBeNull();
    expect(
      designTrackSiteProblem(design.rideType, raised, map, buildable, [
        { ...blocker, tileX: 20, tileY: 19, base: 4 * Z_STEP, clearance: 5 * Z_STEP },
      ]),
    ).toMatch(/entrance/i);
  });
  it('refuses to turn a through path into a design entrance', () => {
    const world = new World({ width: size, height: size, seed: 1 });
    world.map.fillFlat(anchor.level);
    world.map.ownership.fill(OWNED);
    for (const x of [19, 20, 21]) expect(placePath(world.map, { x, y: 19 })).toBe(true);
    expect(world.map.surface[world.map.index(20, 19)]).toBe(Surface.Path);
    expect(
      designTrackSiteProblem(
        design.rideType,
        plan,
        extractMapData(world.map),
        buildable,
        worldOccupancies(world),
      ),
    ).toMatch(/cut.*path|path.*cut/i);
  });
});
