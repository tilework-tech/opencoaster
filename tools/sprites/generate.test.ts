import { ANIMAL_PRESENTATIONS } from '../../src/sim/zoo/animal-presentation';
import { categoryForSprite } from '../art/categories';
import { SCENERY_CATALOG } from '../../src/sim/map/scenery';
import { FLOWER_BED_LIFT_PX } from './models/flower-bed';
import { describe, expect, it } from 'vitest';
import { RIDE_CATALOG, RideType } from '../../src/sim/rides/ride-types';
import {
  facilitySpriteKey,
  RIDE_HUT_SPRITE_BOUNDS,
  placedSceneryKey,
  rideSpriteName,
  sceneryDrawZ,
  scenerySpriteSlope,
} from '../../src/render/world-art';
import { COASTER_FAMILIES, TRACK_ARTS, artPieces } from '../../src/render/coaster-art';
import { forEachSpriteGroup, rideFitScale } from './generate';
import { alignFrames } from './output';
import type { SpriteDef } from './output';
import { SPRITE_PIXEL_SCALE, TRANSPARENT } from './raster';
import { TRANSPORT_STYLES } from './models/transport';
import { PALETTE, ramp, worldRamp } from './palette';
import { TERRAIN_MATERIALS } from '../../src/sim/map/styles';
import { TERRAIN_TEXTURE_SIZE, terrainTexture } from './models/terrain';
import { waterTexture } from './models/water';
import { SHIP_SWING_DEGREES } from './models/flat-rides';
import { terrainMeshTriangles } from '../../src/render/terrain-geometry';
import { Z_STEP } from '../../src/sim/core/constants';

const sprites = new Map<string, SpriteDef>();
forEachSpriteGroup((group) => {
  for (const sprite of group) {
    if (!sprite.key.startsWith('animals/')) {
      for (const frame of sprite.frames) {
        frame.heights = undefined;
        frame.rgba = undefined;
      }
    }
    sprites.set(sprite.key, sprite);
  }
});

describe('generated sprite catalogue', () => {
  it('bakes every themed wall profile and selects the flat profile at its placed height', () => {
    const walls = SCENERY_CATALOG.filter((item) => item.edgeWall && item.native);
    expect(walls.length).toBeGreaterThan(0);
    for (const wall of walls)
      for (let facing = 0; facing < 4; facing++) {
        const first = 1 << ((facing + 1) & 3);
        const second = 1 << ((facing + 2) & 3);
        for (let camera = 0; camera < 4; camera++) {
          const pose = (mask: number) =>
            sprites.get(placedSceneryKey(wall, 0, 0, facing, mask, camera))?.frames[0];
          const flat = pose(0)!;
          expect(pose(first | second)?.anchor.y).toBe(flat.anchor.y + 16 * SPRITE_PIXEL_SCALE);
          expect(pose(first)?.pixels).not.toEqual(pose(second)?.pixels);
          expect(pose(15 ^ (first | second))).toBe(flat);
          expect(pose(scenerySpriteSlope(wall, 3, first, 4))).toBe(flat);
          expect(sceneryDrawZ(wall, 3, first, 4, camera)).toBe(4 * Z_STEP);
          expect(sceneryDrawZ(wall, 3, first, 5, camera)).toBe(5 * Z_STEP);
        }
      }
  });

  it('generates visible whole-ride previews for every sliced flat ride and animation frame', () => {
    const previews = [...sprites.entries()].filter(([key]) => key.includes('/preview/view-'));
    expect(previews.length).toBeGreaterThan(4);
    for (const [key, preview] of previews) {
      for (const [index, frame] of preview.frames.entries()) {
        let opaque = 0;
        for (let i = 0; i < frame.pixels.length; i++) if (frame.pixels[i] !== TRANSPARENT) opaque++;
        expect(opaque, `${key} frame ${index}`).toBeGreaterThan(100);
      }
    }
  });

  it('renders path additions in four views', () => {
    for (const key of [
      'scenery/shelter',
      'scenery/bench',
      'scenery/bin',
      'scenery/lamp',
      'scenery/bench-broken',
      'scenery/bin-broken',
      'scenery/lamp-broken',
      'litter/trash',
      'litter/vomit',
    ]) {
      const views = [];
      for (let view = 0; view < 4; view++) {
        const sprite = sprites.get(`${key}/view-${view}`);
        expect(sprite, `${key}, view ${view}`).toBeDefined();
        if (key === 'scenery/shelter')
          expect(sprite?.footprint, `${key}, view ${view} footprint`).toEqual({
            width: 1,
            height: 1,
          });
        const frame = sprite?.frames[0];
        const small = key.startsWith('litter/') || /(bin|lamp)/.test(key);
        const minimumWidth = small ? 4 : 15;
        const minimumHeight = key.startsWith('litter/') ? 6 : 8;
        if (key.startsWith('litter/')) {
          expect(frame?.width, `${key}, view ${view} width`).toBeLessThanOrEqual(
            8 * SPRITE_PIXEL_SCALE,
          );
          expect(frame?.height, `${key}, view ${view} height`).toBeLessThanOrEqual(
            6 * SPRITE_PIXEL_SCALE,
          );
          expect(frame?.anchor.y, `${key}, view ${view} ground anchor`).toBeGreaterThan(0);
          expect(frame?.anchor.y, `${key}, view ${view} ground anchor`).toBeLessThanOrEqual(
            frame!.height,
          );
        } else {
          expect(frame?.width, `${key}, view ${view} width`).toBeGreaterThan(
            minimumWidth * SPRITE_PIXEL_SCALE,
          );
          expect(frame?.height, `${key}, view ${view} height`).toBeGreaterThan(
            minimumHeight * SPRITE_PIXEL_SCALE,
          );
        }
        expect(frame?.pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
        views.push(Buffer.from(frame!.pixels).toString('base64'));
      }
      // Lamp posts are rotationally symmetric, so every view legitimately matches.
      if (!key.includes('lamp'))
        expect(new Set(views).size, `${key} distinct camera views`).toBe(4);
    }
  });

  it('generates four broad shrub variants in every camera view', () => {
    const variantFrames: string[] = [];
    for (let variant = 0; variant < 4; variant++)
      for (let view = 0; view < 4; view++) {
        const key = `scenery/shrub/variant-${variant}/view-${view}`;
        const frame = sprites.get(key)?.frames[0];
        expect(frame, key).toBeDefined();
        expect(frame!.width, key).toBeGreaterThanOrEqual(28 * SPRITE_PIXEL_SCALE);
        expect(
          frame!.pixels.filter((pixel) => pixel !== TRANSPARENT).length,
          key,
        ).toBeGreaterThanOrEqual(450 * SPRITE_PIXEL_SCALE * SPRITE_PIXEL_SCALE);
        if (view === 0) variantFrames.push(Buffer.from(frame!.pixels).toString('base64'));
      }
    expect(new Set(variantFrames).size).toBe(4);
  });

  it('anchors every generated directional scenery and path-addition sprite at its ground pivot', () => {
    const directionalScenery = [...sprites.keys()].filter(
      (key) => key.startsWith('scenery/') && /\/view-[0-3]$/.test(key),
    );
    expect(directionalScenery.length).toBeGreaterThan(0);
    for (const key of directionalScenery) {
      const sprite = sprites.get(key)!;
      const frame = sprite.frames[0]!;
      expect(frame.anchor.x, `${key} x`).toBe(frame.width / 2);
      if (key.startsWith('scenery/shrub/')) {
        expect(frame.anchor.y, `${key} bush ground pivot`).toBeGreaterThan(frame.height * 0.55);
        expect(frame.anchor.y, `${key} bush ground pivot`).toBeLessThanOrEqual(frame.height * 0.8);
      } else if (key.includes('/edge-')) {
        expect(frame.anchor.y, `${key} wall ground pivot`).toBeGreaterThan(frame.height * 0.3);
      } else if (
        !key.startsWith('scenery/flower-bed/') &&
        !SCENERY_CATALOG.some((item) => item.native && key.startsWith(`scenery/${item.sprite}/`))
      )
        expect(frame.anchor.y, `${key} ground pivot`).toBeGreaterThan(frame.height * 0.6);
      if (!key.includes('/edge-'))
        expect(frame.anchor.y, `${key} ground pivot`).toBeLessThanOrEqual(
          frame.height + ((frame.pixelScale ?? 1) > 1 ? (frame.pixelScale ?? 1) * 2 : 0),
        );
      if (key.startsWith('scenery/shelter/')) expect(sprite.raw, key).toBe(true);
      else if (!key.startsWith('scenery/park-entrance/')) expect(sprite.raw, key).toBeFalsy();
    }
  });

  it('keeps every flowerbed view inside its tile footprint with only a low flower crown above it', () => {
    const flowerHeightAllowance = 8;
    const corners = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ] as const;
    const projectTriangle = (
      triangle: number[],
      heights: number[],
      center: number,
      view: number,
    ) => {
      const projected = triangle.map((corner) => {
        let [x, y] = corners[corner]!;
        if (view === 1) [x, y] = [-y, x];
        else if (view === 2) [x, y] = [-x, -y];
        else if (view === 3) [x, y] = [y, -x];
        const z = (heights[corner]! - center) * 16;
        return [(x - y) * 32, (x + y) * 16 - z] as const;
      });
      const [[ax, ay], [bx, by], [cx, cy]] = projected as [
        readonly [number, number],
        readonly [number, number],
        readonly [number, number],
      ];
      return {
        ax,
        ay,
        bx,
        by,
        cx,
        cy,
        invDen: 1 / ((by - cy) * (ax - cx) + (cx - bx) * (ay - cy)),
      };
    };
    const contains = (px: number, py: number, tri: ReturnType<typeof projectTriangle>) => {
      const wa =
        ((tri.by - tri.cy) * (px - tri.cx) + (tri.cx - tri.bx) * (py - tri.cy)) * tri.invDen;
      const wb =
        ((tri.cy - tri.ay) * (px - tri.cx) + (tri.ax - tri.cx) * (py - tri.cy)) * tri.invDen;
      const wc = 1 - wa - wb;
      return wa >= -0.02 && wb >= -0.02 && wc >= -0.02;
    };
    for (let slopeMask = 0; slopeMask < 16; slopeMask++) {
      const heights = corners.map((_, corner) => (slopeMask >> corner) & 1);
      for (let view = 0; view < 4; view++) {
        const triangles = terrainMeshTriangles(view);
        const diagonal = triangles[0].filter((corner) => triangles[1].includes(corner));
        const center = diagonal.reduce((sum, corner) => sum + heights[corner]!, 0) / 2;
        const projectedTris = triangles.map((tri) => projectTriangle(tri, heights, center, view));
        for (let variant = 0; variant < 4; variant++) {
          const key =
            slopeMask === 0
              ? `scenery/flower-bed/variant-${variant}/view-${view}`
              : `scenery/flower-bed/slope-${slopeMask}/variant-${variant}/view-${view}`;
          const frame = sprites.get(key)!.frames[0]!;
          const scale = frame.pixelScale ?? 1;
          const maxLift = flowerHeightAllowance + FLOWER_BED_LIFT_PX;
          for (let y = 0; y < frame.height; y++) {
            for (let x = 0; x < frame.width; x++) {
              if (frame.pixels[y * frame.width + x] === TRANSPARENT) continue;
              const px = (x + 0.5 - frame.anchor.x) / scale;
              const py = (y + 0.5 - frame.anchor.y) / scale;
              let belongsToTile = false;
              for (let lift = 0; lift <= maxLift && !belongsToTile; lift++) {
                const groundY = py + lift;
                for (let t = 0; t < projectedTris.length; t++) {
                  if (contains(px, groundY, projectedTris[t]!)) {
                    belongsToTile = true;
                    break;
                  }
                }
              }
              if (!belongsToTile)
                expect(belongsToTile, `${key} opaque pixel (${x},${y}) leaves its tile`).toBe(true);
            }
          }
        }
      }
    }
  });

  it('anchors generated scenery trees at ground level', () => {
    for (const tree of ['tree-palm', 'tree-cactus']) {
      const viewPixels: string[] = [];
      for (let view = 0; view < 4; view++) {
        const key = `trees/${tree}/view-${view}`;
        const sprite = sprites.get(key)!;
        expect(sprite.raw, key).toBe(true);
        const frame = sprite.frames[0]!;
        expect(frame.anchor.x, key).toBe(frame.width / 2);
        expect(frame.anchor.y, key).toBeGreaterThan(frame.height * 0.8);
        viewPixels.push(Buffer.from(frame.pixels).toString('base64'));
      }
      expect(new Set(viewPixels).size, `${tree} distinct camera views`).toBe(4);
    }
  });

  it('renders the shelter canopy wider than its support posts near the top of the sprite', () => {
    const { width, height, pixels } = sprites.get('scenery/shelter/view-0')!.frames[0];
    const widestUpperRow = Math.max(
      ...Array.from(
        { length: Math.ceil(height * 0.45) },
        (_, y) =>
          Array.from(pixels.subarray(y * width, (y + 1) * width)).filter(
            (pixel) => pixel !== TRANSPARENT,
          ).length,
      ),
    );

    expect(widestUpperRow).toBeGreaterThan(width * 0.5);
  });

  it('renders compact four-direction guest and staff walking sprites', () => {
    const guests = sprites.get('people/guest-walk');
    expect(guests?.frames).toHaveLength(8 * 4 * 4);
    for (const frame of guests?.frames ?? []) {
      expect(frame.height).toBeGreaterThanOrEqual(16 * SPRITE_PIXEL_SCALE);
      expect(frame.height).toBeLessThanOrEqual(24 * SPRITE_PIXEL_SCALE);
      expect(frame.width / frame.height).toBeLessThan(0.65);
      expect(frame.pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
    }

    for (let kind = 0; kind < 8; kind++) {
      const facings = [0, 1, 2, 3].map((direction) => guests!.frames[kind * 16 + direction * 4]!);
      expect(
        new Set(facings.map((frame) => Buffer.from(frame.pixels).toString('base64'))).size,
      ).toBe(4);
    }

    const staffSignatures: string[] = [];
    for (let role = 0; role < 4; role++) {
      for (let direction = 0; direction < 4; direction++) {
        const staff = sprites.get(`people/staff/${role}/direction-${direction}`);
        expect(staff, `staff role ${role}, direction ${direction}`).toBeDefined();
        expect(staff?.frames).toHaveLength(4);
        for (const frame of staff?.frames ?? []) {
          expect(frame.height).toBeGreaterThanOrEqual(16 * SPRITE_PIXEL_SCALE);
          expect(frame.height).toBeLessThanOrEqual(24 * SPRITE_PIXEL_SCALE);
          expect(frame.width / frame.height).toBeLessThanOrEqual(0.7);
        }
        expect(
          new Set(staff?.frames.map((frame) => Buffer.from(frame.pixels).toString('base64'))).size,
        ).toBe(4);
        if (direction === 0)
          staffSignatures.push(Buffer.from(staff!.frames[0]!.pixels).toString('base64'));
      }
    }
    expect(new Set(staffSignatures).size).toBe(4);

    for (let direction = 0; direction < 4; direction++) {
      const guestsFacing = guests?.frames.slice(direction * 4, direction * 4 + 4) ?? [];
      expect(
        new Set(guestsFacing.map((frame) => Buffer.from(frame.pixels).toString('base64'))).size,
      ).toBe(4);
    }
  });

  it('has all 16 connection masks and 4 ramp directions for each path style', () => {
    for (const style of ['tarmac', 'crazy-paving', 'dirt', 'queue']) {
      for (let mask = 0; mask < 16; mask++)
        expect(sprites.has(`paths/${style}/connection-${mask.toString(16).padStart(2, '0')}`)).toBe(
          true,
        );
      for (let d = 0; d < 4; d++) expect(sprites.has(`paths/${style}/ramp-${d}`)).toBe(true);
    }
  });

  it('renders the camera-facing queue rails as separate sprites', () => {
    expect(sprites.has('paths/queue/rail-0')).toBe(true);
    expect(sprites.has('paths/queue/rail-1')).toBe(true);
  });

  it('draws every flat path tile on the 64x32 logical diamond centred on the tile', () => {
    for (const [key, sprite] of sprites) {
      if (!key.startsWith('paths/') || key.includes('ramp') || key.startsWith('paths/support/'))
        continue;
      const frame = sprite.frames[0];
      expect(frame.width).toBe(64 * SPRITE_PIXEL_SCALE);
      expect(frame.anchor.x).toBe(32 * SPRITE_PIXEL_SCALE);
    }
  });

  it('joins neighbouring path tiles at connected edge midpoints', () => {
    for (const style of ['tarmac', 'crazy-paving', 'dirt', 'queue']) {
      const sprite = sprites.get(`paths/${style}/connection-0f`)!.frames[0];
      const pixel = (x: number, y: number): number =>
        sprite.pixels[(sprite.anchor.y + y) * sprite.width + sprite.anchor.x + x];
      // Just inside each diamond corner there is surface, not kerb or outline.
      const east = pixel(28 * SPRITE_PIXEL_SCALE, 0);
      const west = pixel(-29 * SPRITE_PIXEL_SCALE, 0);
      expect(east).not.toBe(255);
      expect(west).not.toBe(255);
    }
  });

  it('animates water as a square tile texture over eight looping ripple frames', () => {
    const water = sprites.get('water/surface')!;
    expect(water.frames).toHaveLength(8);
    expect(water.raw).toBe(true);
    const [first, second] = water.frames;
    expect(first.width).toBe(first.height);
    expect(Buffer.from(first.pixels).equals(Buffer.from(second.pixels))).toBe(false);
    expect(waterTexture(8).pixels).toEqual(first.pixels);
  });

  it('keeps the 1-tile water texture velvety and free of repeating white foam sparkles', () => {
    const glints = worldRamp(ramp('foam'));
    for (const frame of sprites.get('water/surface')!.frames) {
      const highlights = frame.pixels.filter((index) => glints.includes(index)).length;
      expect(highlights).toBe(0);
      expect(new Set(frame.pixels).size).toBeGreaterThanOrEqual(4);
    }
  });

  it('renders every flat ride as per-tile slices with an idle and eight operating poses', () => {
    const targetRides = Object.values(RIDE_CATALOG).filter(
      (ride) =>
        ride.id !== RideType.ObservationTower &&
        ride.id !== RideType.LaunchedFreefall &&
        ride.id !== RideType.RotoDrop &&
        ride.id !== RideType.Maze &&
        !ride.usesTrack &&
        (ride.category === 'gentle' || ride.category === 'thrill'),
    );
    expect(targetRides.length).toBe(17);

    for (const ride of targetRides) {
      for (let view = 0; view < 4; view++) {
        const cells = ride.footprint.map((_, cell) =>
          sprites.get(`${rideSpriteName(ride.id)}/view-${view}/cell-${cell}`),
        );
        const present = cells.filter((cell) => cell !== undefined);
        expect(present.length, `${ride.name}, view ${view}`).toBeGreaterThan(0);
        expect(sprites.has(`${rideSpriteName(ride.id)}/view-${view}`)).toBe(false);
        const poses = Array.from({ length: 9 }, (_, frame) =>
          present
            .map((cell) => {
              const aligned = alignFrames(cell!.frames);
              return Buffer.from(aligned[Math.min(frame, aligned.length - 1)].pixels).toString(
                'base64',
              );
            })
            .join('|'),
        );
        for (const cell of present) {
          expect([1, 9, SHIP_SWING_DEGREES.length + 1]).toContain(cell!.frames.length);
          expect(cell!.footprint).toEqual({ width: 1, height: 1 });
          const aligned = alignFrames(cell!.frames);
          expect(aligned[0].anchor.x).toBe(aligned[0].width / 2);
          expect(aligned[0].pixels.length).toBeGreaterThan(0);
        }
        expect(new Set(poses).size, `${ride.name}, view ${view} poses`).toBeGreaterThanOrEqual(8);
        expect(
          poses.slice(1).every((pose) => pose !== poses[0]),
          `${ride.name}, view ${view} idle pose`,
        ).toBe(true);
      }
    }
  }, 15_000);

  it('generates the Observation Tower from four reusable parts in every view', () => {
    for (const part of ['base', 'shaft', 'top', 'cabin'])
      for (let view = 0; view < 4; view++) {
        const key = `rides/flat/observation-tower/parts/${part}/view-${view}`;
        const sprite = sprites.get(key);
        expect(sprite, key).toBeDefined();
        expect(sprite!.frames).toHaveLength(1);
        expect(sprite!.frames[0]!.pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
      }
    expect(sprites.has('rides/flat/observation-tower/view-0/cell-0')).toBe(false);
    expect(sprites.has('rides/flat/observation-tower/preview/view-0')).toBe(false);
  });

  it('generates Launched Freefall and Roto-Drop from modular 3x3 base cells, shaft, crown top, and animated cabin', () => {
    for (const [slug, cabinFrames] of [
      ['launched-freefall', 2],
      ['roto-drop', 9],
    ] as const) {
      for (let view = 0; view < 4; view++) {
        for (let cell = 0; cell < 9; cell++) {
          const baseKey = `rides/flat/${slug}/parts/base/view-${view}/cell-${cell}`;
          const baseSprite = sprites.get(baseKey);
          expect(baseSprite, baseKey).toBeDefined();
          expect(baseSprite!.frames).toHaveLength(1);
        }
        expect(sprites.get(`rides/flat/${slug}/parts/shaft/view-${view}`)?.frames).toHaveLength(1);
        expect(sprites.get(`rides/flat/${slug}/parts/top/view-${view}`)?.frames).toHaveLength(3);
        expect(sprites.get(`rides/flat/${slug}/parts/cabin/view-${view}`)?.frames).toHaveLength(
          cabinFrames,
        );
      }
      expect(sprites.has(`rides/flat/${slug}/view-0/cell-0`)).toBe(false);
      expect(sprites.has(`rides/flat/${slug}/preview/view-0`)).toBe(false);
    }
    for (let view = 0; view < 4; view++) {
      expect(sprites.get(`track/terrace-lift/liftPlatform/view-${view}/cell-0`)).toBeDefined();
      expect(sprites.get(`track/terrace-lift/liftShaft/view-${view}`)).toBeDefined();
      expect(sprites.get(`track/terrace-lift/liftTop/view-${view}`)).toBeDefined();
    }
  });

  it('draws flat rides across their whole footprint', () => {
    const widthOf = (type: RideType): number => {
      const def = RIDE_CATALOG[type];
      const xs: number[] = [];
      def.footprint.forEach((_, cell) => {
        const sprite = sprites.get(`${rideSpriteName(type)}/view-0/cell-${cell}`);
        if (sprite) xs.push(alignFrames(sprite.frames)[0].width);
      });
      return xs.length;
    };
    expect(widthOf(RideType.MerryGoRound)).toBeGreaterThanOrEqual(7);
    expect(widthOf(RideType.SwingingShip)).toBe(5);
    expect(widthOf(RideType.FerrisWheel)).toBe(4);
    expect(widthOf(RideType.Enterprise)).toBeGreaterThanOrEqual(12);
  });

  it('never shrinks a ride and caps how much it enlarges one', () => {
    const slab = (half: number) => [
      {
        material: { ramp: [0, 1, 2, 3, 4] } as never,
        v: [
          [-half, -half, 0],
          [half, -half, 0],
          [half, half, 0],
        ] as never,
      },
    ];
    expect(rideFitScale([slab(0.4)])).toBeGreaterThan(1);
    expect(rideFitScale([slab(0.1)])).toBeCloseTo(1.3);
    expect(rideFitScale([slab(0.5)])).toBe(1);
  });

  it('generates tracked Go-Karts asphalt pieces, bridge supports, and 6-livery racing karts', () => {
    for (const piece of ['station', 'flat', 'smallRight', 'up25']) {
      for (let view = 0; view < 4; view++) {
        const sprite = sprites.get(`track/go-karts/${piece}/view-${view}/cell-0`);
        expect(sprite, `${piece} view-${view}`).toBeDefined();
        expect(sprite!.frames[0]!.pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
      }
    }
    for (const part of [
      'support-column',
      'support-cap1',
      'support-cap2',
      'support-cap3',
      'support-base',
    ]) {
      for (let view = 0; view < 4; view++) {
        const sprite = sprites.get(`track/go-karts/${part}/view-${view}`);
        expect(sprite, `${part} view-${view}`).toBeDefined();
        expect(sprite!.frames[0]!.pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
      }
    }
    for (let variant = 0; variant < 6; variant++) {
      for (let heading = 0; heading < 8; heading++) {
        const sprite = sprites.get(
          `vehicles/go-karts/car/variant-${variant}/flat/heading-${heading}`,
        );
        expect(sprite, `variant-${variant} heading-${heading}`).toBeDefined();
        expect(sprite!.frames[0]!.pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
      }
    }
  });

  it('renders every piece a coaster family can build in four rotations', () => {
    for (const art of TRACK_ARTS)
      for (const piece of artPieces(art))
        for (let view = 0; view < 4; view++) {
          const cells = piece.footprint
            .map((_, index) =>
              sprites.has(`rides/coaster/${art}/track/${piece.name}/view-${view}/cell-${index}`),
            )
            .filter(Boolean);
          expect(cells.length, `${art} ${piece.name} view ${view}`).toBeGreaterThan(0);
        }
  });

  it('generates a complete atlas footprint for suspended banked turns and vertical climbs', () => {
    const pieces = artPieces('suspended');
    for (const name of ['smallRightBanked', 'up90']) {
      const piece = pieces.find((piece) => piece.name === name)!;
      for (let view = 0; view < 4; view++) {
        let visiblePixels = 0;
        for (const [cell] of piece.footprint.entries()) {
          const key = `rides/coaster/suspended/track/${name}/view-${view}/cell-${cell}`;
          const frame = sprites.get(key)?.frames[0];
          expect(frame, key).toBeDefined();
          visiblePixels += frame!.pixels.filter((pixel) => pixel !== TRANSPARENT).length;
        }
        expect(visiblePixels, name).toBeGreaterThan(100);
      }
    }
  });

  it('has support segments, quarter caps and a base for every family in 4 rotations', () => {
    for (const family of COASTER_FAMILIES)
      for (const part of ['column', 'cap1', 'cap2', 'cap3', 'base'])
        for (let view = 0; view < 4; view++)
          expect(sprites.has(`rides/coaster/${family}/support-${part}/view-${view}`)).toBe(true);
  });

  it('keeps every ride entrance and exit compact while retaining all ride-category styles', () => {
    const groups = [
      'rides/flat/stations/gentle',
      'rides/flat/stations/thrill',
      'transport/stations/water',
      'transport/stations/transport',
      ...COASTER_FAMILIES.map((family) => `rides/coaster/${family}/stations`),
    ];
    for (const group of groups)
      for (const part of ['entrance', 'exit'])
        for (let facing = 0; facing < 4; facing++)
          for (let view = 0; view < 4; view++) {
            const key = `${group}/${part}/facing-${facing}/view-${view}`;
            const sprite = sprites.get(key);
            expect(sprite, key).toBeDefined();
            const frame = alignFrames(sprite!.frames)[0];
            const scale = frame.pixelScale ?? 1;
            expect(frame.width / scale, key).toBeGreaterThanOrEqual(40);
            expect(frame.width / 2 / scale, key).toBeLessThanOrEqual(RIDE_HUT_SPRITE_BOUNDS.x);
            expect(frame.anchor.y / scale, key).toBeLessThanOrEqual(RIDE_HUT_SPRITE_BOUNDS.y);
            expect((frame.height - frame.anchor.y) / scale, key).toBeLessThanOrEqual(16);
          }
  });

  it('generates readable walking sprites for staff in four directions', () => {
    for (let direction = 0; direction < 4; direction++) {
      for (let kind = 0; kind < 4; kind++) {
        const staff = sprites.get(`people/staff/${kind}/direction-${direction}`);
        expect(staff?.frames, `staff ${kind}, direction ${direction}`).toHaveLength(4);
        expect(staff!.frames.every((frame) => frame.pixels.some((p) => p !== TRANSPARENT))).toBe(
          true,
        );
        expect(
          Buffer.from(staff!.frames[0].pixels).equals(Buffer.from(staff!.frames[1].pixels)),
        ).toBe(false);
        // Outline-free pre-rendered 3D miniature sprites omit the old 2px border halo.
        expect(staff!.frames[0].height).toBeGreaterThanOrEqual(20 * SPRITE_PIXEL_SCALE - 4);
        const otherDirection = sprites.get(
          `people/staff/${kind}/direction-${(direction + 1) % 4}`,
        )!;
        expect(
          Buffer.from(staff!.frames[0].pixels).equals(Buffer.from(otherDirection.frames[0].pixels)),
        ).toBe(false);
      }
    }
  });

  it('bakes the outfit, hand props and fifth staff uniform used in the park', () => {
    expect(sprites.get('people/guest-shirt')?.frames).toHaveLength(128);
    expect(sprites.get('people/carried/hat')?.frames).toHaveLength(32);
    expect(sprites.get('people/carried/umbrella')?.frames).toHaveLength(16);
    for (const style of ['food', 'fries', 'ice-cream', 'popcorn', 'bowl', 'drink']) {
      const frames = sprites.get(`people/carried/${style}`)!.frames;
      expect(frames).toHaveLength(32);
      expect(frames.every(({ pixels }) => pixels.some((pixel) => pixel !== TRANSPARENT))).toBe(
        true,
      );
    }
    const balloonColors = Array.from({ length: 8 }, (_, tint) => {
      const frames = sprites.get(`people/carried/balloon-${tint}`)!.frames;
      expect(frames).toHaveLength(16);
      return Buffer.from(frames[0].pixels).toString('base64');
    });
    expect(new Set(balloonColors).size).toBe(8);
    for (let view = 0; view < 4; view++)
      expect(sprites.get(`people/staff/4/direction-${view}`)?.frames).toHaveLength(4);
  });

  it('renders the quarry locomotive separately from the ore car and bakes suspended rider poses', () => {
    const lead = 'rides/coaster/quarry/vehicles/car/flat/level/heading-0';
    expect(sprites.get(lead)!.frames[0].pixels).not.toEqual(
      sprites.get(`${lead}/trailing`)!.frames[0].pixels,
    );
    const hanging = sprites.get('people/rider-hanging/down60/left')!.frames;
    const swinging = sprites.get('people/rider-hanging-swing/down60/left')!.frames;
    expect(hanging).toHaveLength(8);
    expect(swinging).toHaveLength(8);
    expect(hanging[0].pixels).not.toEqual(swinging[0].pixels);
  });

  it('keeps the baked riders in the original four coaster car sprites', () => {
    for (const family of ['wood', 'steel', 'junior', 'mouse']) {
      const car = sprites.get(`rides/coaster/${family}/vehicles/car/flat/level/heading-0`);
      expect(car, family).toBeDefined();
      // Outline-free pre-rendered 3D miniature car sprites omit the old 2px border halo.
      expect(car!.frames[0].height, family).toBeGreaterThanOrEqual(19 * SPRITE_PIXEL_SCALE);
    }
  });

  it('has chain, brake and block-brake art for lift- and brake-capable pieces', () => {
    for (const art of TRACK_ARTS)
      for (const variant of ['chain', 'brake', 'block'])
        for (let view = 0; view < 4; view++)
          expect(
            sprites.has(`rides/coaster/${art}/track/flat+${variant}/view-${view}/cell-0`),
          ).toBe(true);
    expect(sprites.get('rides/coaster/wood/track/flat+chain/view-0/cell-0')?.frames).toHaveLength(
      2,
    );
    expect(sprites.has('rides/coaster/wood/track/smallLeft+chain/view-0/cell-0')).toBe(false);
  });

  it('has cars at 8 headings for every pitch and bank class of every family', () => {
    for (const family of COASTER_FAMILIES)
      for (const pitch of ['down90', 'down60', 'down25', 'flat', 'up25', 'up60', 'up90'])
        for (const bank of ['level', 'left', 'right', 'inverted'])
          for (let heading = 0; heading < 8; heading++)
            expect(
              sprites.has(
                `rides/coaster/${family}/vehicles/car/${pitch}/${bank}/heading-${heading}`,
              ),
            ).toBe(true);
  });

  it('generates facilities, park gates and water rides for every camera view', () => {
    for (const facility of [
      'food-stall',
      'drink-stall',
      'burger-stall',
      'information-kiosk',
      'toilets',
      'chips-stall',
      'ice-cream-stall',
      'candyfloss-stall',
      'balloon-stall',
      'pizza-stall',
      'popcorn-stall',
      'hat-stall',
      'souvenir-stall',
    ])
      for (let facing = 0; facing < 4; facing++)
        for (let view = 0; view < 4; view++)
          expect(
            sprites.has(`stalls/${facility}/facing-${facing}/view-${view}`),
            `${facility}, facing ${facing}, view ${view}`,
          ).toBe(true);
    for (let view = 0; view < 4; view++) {
      expect(sprites.has(`scenery/park-entrance/view-${view}`)).toBe(true);
      expect(sprites.has(`transport/log-flume/view-${view}`)).toBe(true);
      expect(sprites.has(`transport/river-rapids/view-${view}`)).toBe(true);
      expect(sprites.has(`rides/water/log-flume/track/flat/view-${view}/cell-0`)).toBe(true);
      expect(sprites.has(`rides/water/river-rapids/track/flat/view-${view}/cell-0`)).toBe(true);
    }
    for (const family of ['log-flume', 'river-rapids'])
      for (let heading = 0; heading < 8; heading++)
        expect(
          sprites.has(`rides/water/${family}/vehicles/car/flat/heading-${heading}/passengers-0`),
        ).toBe(true);
  });

  it('renders every placeable stall and facility with a readable native sprite silhouette', () => {
    const placeables = Object.entries(RIDE_CATALOG).filter(([, definition]) =>
      ['shop', 'stall', 'facility'].includes(definition.category),
    );
    expect(placeables.length).toBeGreaterThan(0);

    for (const [typeText] of placeables) {
      const type = Number(typeText);
      for (let facing = 0; facing < 4; facing++)
        for (let view = 0; view < 4; view++) {
          const key = facilitySpriteKey(type, facing, view);
          const sprite = sprites.get(key);
          expect(sprite, key).toBeDefined();
          for (const [frameIndex, frame] of sprite!.frames.entries()) {
            const opaquePixels = frame.pixels.filter((pixel) => pixel !== TRANSPARENT).length;
            expect(opaquePixels, `${key}, frame ${frameIndex}`).toBeGreaterThanOrEqual(
              900 * SPRITE_PIXEL_SCALE * SPRITE_PIXEL_SCALE,
            );
          }
        }
    }
    for (const facility of [
      'food-stall',
      'drink-stall',
      'burger-stall',
      'information-kiosk',
      'toilets',
      'chips-stall',
      'ice-cream-stall',
      'candyfloss-stall',
      'balloon-stall',
      'pizza-stall',
      'popcorn-stall',
      'hat-stall',
      'souvenir-stall',
    ])
      for (let facing = 0; facing < 4; facing++)
        for (let view = 0; view < 4; view++) {
          const key = `stalls/${facility}/facing-${facing}/view-${view}`;
          const sprite = sprites.get(key);
          expect(sprite, key).toBeDefined();
          for (const [frameIndex, frame] of sprite!.frames.entries()) {
            const opaquePixels = frame.pixels.filter((pixel) => pixel !== TRANSPARENT).length;
            expect(opaquePixels, `${key}, frame ${frameIndex}`).toBeGreaterThanOrEqual(
              900 * SPRITE_PIXEL_SCALE * SPRITE_PIXEL_SCALE,
            );
          }
        }
  });

  it('renders water track geometry and passenger-dependent boat sprites', () => {
    const flat = sprites.get('rides/water/log-flume/track/flat/view-0/cell-0')!.frames[0];
    const climb = sprites.get('rides/water/log-flume/track/up25/view-0/cell-0')!.frames[0];
    const turn = sprites.get('rides/water/log-flume/track/smallRight/view-0/cell-0')!.frames[0];
    const emptyBoat = sprites.get('rides/water/log-flume/vehicles/car/flat/heading-0/passengers-0')!
      .frames[0];
    const loadedBoat = sprites.get(
      'rides/water/log-flume/vehicles/car/flat/heading-0/passengers-2',
    )!.frames[0];
    const fullLogBoat = sprites.get(
      'rides/water/log-flume/vehicles/car/flat/heading-0/passengers-4',
    )!.frames[0];
    const fullRaft = sprites.get(
      'rides/water/river-rapids/vehicles/car/flat/heading-0/passengers-7',
    )!.frames[0];
    const partialRaft = sprites.get(
      'rides/water/river-rapids/vehicles/car/flat/heading-0/passengers-3',
    )!.frames[0];
    expect(Buffer.from(climb.pixels).equals(Buffer.from(flat.pixels))).toBe(false);
    expect(Buffer.from(turn.pixels).equals(Buffer.from(flat.pixels))).toBe(false);
    expect(Buffer.from(loadedBoat.pixels).equals(Buffer.from(emptyBoat.pixels))).toBe(false);
    expect(Buffer.from(fullLogBoat.pixels).equals(Buffer.from(loadedBoat.pixels))).toBe(false);
    expect(Buffer.from(fullRaft.pixels).equals(Buffer.from(partialRaft.pixels))).toBe(false);
    expect(sprites.has('rides/water/log-flume/vehicles/car/flat/heading-0/passengers-0')).toBe(
      true,
    );
    expect(sprites.has('rides/water/log-flume/vehicles/car/flat/heading-0/passengers-2')).toBe(
      true,
    );
  });

  it('renders all palm and cactus views on a single tile with a centred bottom anchor', () => {
    for (const tree of ['tree-palm', 'tree-cactus']) {
      for (let view = 0; view < 4; view++) {
        const key = `trees/${tree}/view-${view}`;
        const sprite = sprites.get(key);
        expect(sprite, key).toBeDefined();
        expect(sprite?.footprint).toEqual({ width: 1, height: 1 });
        const [frame] = alignFrames(sprite!.frames);
        expect(frame.anchor.x).toBe(frame.width / 2);
        expect(frame.anchor.y).toBeGreaterThan(frame.height * 0.8);
        expect(frame.height).toBeGreaterThan(80 * SPRITE_PIXEL_SCALE);
        expect(frame.height).toBeLessThan(160 * SPRITE_PIXEL_SCALE);
        expect(frame.pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
      }
    }
  });

  it('produces varied, fully opaque square terrain textures with distinct material colors', () => {
    const averageColors = new Set<string>();
    for (const { key, color } of TERRAIN_MATERIALS) {
      const pixels = terrainTexture(key, color);
      const size = TERRAIN_TEXTURE_SIZE ** 2;
      expect(pixels).toHaveLength(size * 4);
      const swatches = new Set<string>();
      const sums = [0, 0, 0];
      for (let i = 0; i < pixels.length; i += 4) {
        expect(pixels[i + 3]).toBe(255);
        swatches.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
        for (let channel = 0; channel < 3; channel++) sums[channel] += pixels[i + channel];
      }
      expect(swatches.size).toBeGreaterThan(12);
      expect(terrainTexture(key, color)).toEqual(pixels);
      averageColors.add(sums.map((sum) => Math.round(sum / size)).join(','));
    }
    expect(averageColors.size).toBe(TERRAIN_MATERIALS.length);
  });

  it('generates four shaded, textured rock cliff faces', () => {
    const cliffs = [0, 1, 2, 3].map((direction) => {
      const face = sprites.get(`terrain/rock/cliff-face-${direction}`);
      expect(face?.raw).toBe(true);
      const frame = face?.frames[0];
      expect(frame?.width).toBe(64 * SPRITE_PIXEL_SCALE);
      expect(frame?.height).toBe(16 * SPRITE_PIXEL_SCALE);
      expect(new Set(frame?.pixels ?? []).size).toBeGreaterThan(3);
      let adjacentChanges = 0;
      for (let y = 0; y < frame!.height; y++)
        for (let x = 0; x < frame!.width - 1; x++)
          if (frame!.pixels[y * frame!.width + x] !== frame!.pixels[y * frame!.width + x + 1])
            adjacentChanges++;
      expect(adjacentChanges).toBeGreaterThan(100);
      return Buffer.from(frame?.pixels ?? []).toString('base64');
    });
    expect(new Set(cliffs).size).toBe(4);
    const averageShade = (pixels: string) =>
      Buffer.from(pixels, 'base64').reduce((sum, value) => sum + value, 0) /
      Buffer.from(pixels, 'base64').length;
    expect(averageShade(cliffs[1]!)).toBeGreaterThan(averageShade(cliffs[0]!));
    expect(averageShade(cliffs[3]!)).toBeGreaterThan(averageShade(cliffs[2]!));
  });

  it('generates transport track and vehicle keys matching the runtime family names', () => {
    for (const { style, pieces, variants } of TRANSPORT_STYLES) {
      expect(sprites.has(`track/${style}/${pieces?.[0].name ?? 'flat'}/view-0/cell-0`), style).toBe(
        true,
      );
      for (let i = 0; i < (variants ?? 1); i++)
        expect(
          sprites.has(`vehicles/${style}/car${variants ? `/variant-${i}` : ''}/flat/heading-0`),
          style,
        ).toBe(true);
    }
  });

  it('draws the small turns used by normal transport circuits', () => {
    for (const { style, pieces } of TRANSPORT_STYLES)
      for (const turn of ['smallLeft', 'smallRight'])
        if (!pieces || pieces.some((piece) => piece.name === turn))
          for (let view = 0; view < 4; view++) {
            const keys = [...sprites.keys()].filter((key) =>
              key.startsWith(`track/${style}/${turn}/view-${view}/`),
            );
            expect(keys.length, `${style} ${turn} view ${view} keys`).toBeGreaterThan(0);
            for (const key of keys)
              for (const [frameIndex, frame] of sprites.get(key)!.frames.entries())
                expect(
                  frame.pixels.some((pixel) => pixel !== TRANSPARENT),
                  `${key} frame ${frameIndex}`,
                ).toBe(true);
          }
  });

  it('keeps the water body low contrast underneath the specular ripples', () => {
    const glints = worldRamp(ramp('foam'));
    for (const frame of sprites.get('water/surface')!.frames) {
      const base = [...new Set(frame.pixels)].filter((index) => !glints.includes(index));
      expect(base.length).toBeGreaterThanOrEqual(3);
      expect(base.length).toBeLessThanOrEqual(5);
      for (const a of base)
        for (const b of base) {
          const [r1, g1, b1] = PALETTE[a];
          const [r2, g2, b2] = PALETTE[b];
          expect(Math.hypot(r1 - r2, g1 - g2, b1 - b2)).toBeLessThan(45);
        }
    }
  });
});

it('renders a complete animated pose set with depth for every species, age and direction', () => {
  const minimumFrames = { walk: 8, idle: 4, eat: 5, sleep: 4, stalk: 8, play: 6 };
  expect(categoryForSprite('animals/lion/adult/idle/direction-0')).toEqual({
    name: 'animals',
    lazy: true,
  });
  for (const { spriteKey } of ANIMAL_PRESENTATIONS)
    for (const [pose, minimum] of Object.entries(minimumFrames))
      for (const direction of [0, 1, 2, 3]) {
        const key = (age: string) => `animals/${spriteKey}/${age}/${pose}/direction-${direction}`;
        for (const age of ['adult', 'juvenile']) {
          const frames = sprites.get(key(age))?.frames ?? [];
          expect(frames.length, key(age)).toBeGreaterThanOrEqual(minimum);
          const images = new Set<string>();
          for (const { width, height, anchor, pixels, heights } of frames) {
            expect(heights?.length).toBe(pixels.length);
            expect(pixels.some((pixel) => pixel !== TRANSPARENT)).toBe(true);
            expect(
              pixels.every((pixel, i) => (pixel !== TRANSPARENT) === Number.isFinite(heights![i])),
            ).toBe(true);
            images.add(`${width}:${height}:${anchor.y}:${Buffer.from(pixels).toString('base64')}`);
          }
          expect(images.size, key(age)).toBeGreaterThanOrEqual(pose === 'sleep' ? 2 : 3);
        }
        const top = (age: string) =>
          sprites
            .get(key(age))!
            .frames[0]!.heights!.reduce(
              (max, value) => (Number.isFinite(value) ? Math.max(max, value) : max),
              0,
            );
        expect(top('juvenile'), key('juvenile')).toBeLessThan(top('adult'));
      }
});
