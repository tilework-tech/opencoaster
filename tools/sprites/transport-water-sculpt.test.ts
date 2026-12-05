import { describe, expect, it } from 'vitest';
import { pieceByName } from '../../src/sim/track/catalog';
import {
  GO_KARTS_STYLE,
  goKartsSupportBaseMesh,
  goKartsSupportSegmentMesh,
} from './models/go-karts';
import { LOG_FLUME_MODEL } from './models/log-flume';
import { RIVER_RAPIDS_MODEL } from './models/river-rapids';
import { MINIATURE_RAILWAY_STYLE } from './models/miniature-railway';
import { MONORAIL_STYLE } from './models/monorail';
import { CHAIRLIFT_STYLE } from './models/chairlift';
import { DISTRICT_STYLES } from './models/district-attractions';
import { miniGolfBall, miniGolfTrack } from './models/mini-golf';
import { waterCarMesh, waterTrackMesh } from './models/water-track';
import { renderWorldMesh, TRANSPARENT } from './raster';

const opaqueCount = (pixels: Uint8Array): number => {
  let count = 0;
  for (let i = 0; i < pixels.length; i++) if (pixels[i] !== TRANSPARENT) count++;
  return count;
};

describe('sculpted transport, water, go-karts, and district tracked rides', () => {
  it('sculpts rich multi-part silhouettes for Log Flume and River Rapids within 1x1 bounds', () => {
    for (const model of [LOG_FLUME_MODEL, RIVER_RAPIDS_MODEL]) {
      expect(model.frames, model.key).toBe(4);
      const rendered = new Set<string>();
      for (let frame = 0; frame < model.frames; frame++) {
        const mesh = model.build(frame);
        expect(mesh.length, `${model.key} frame ${frame} triangle count`).toBeGreaterThan(200);
        for (const tri of mesh) {
          for (const [x, y] of tri.v) {
            expect(Math.abs(x), `${model.key} x bound`).toBeLessThanOrEqual(0.5);
            expect(Math.abs(y), `${model.key} y bound`).toBeLessThanOrEqual(0.5);
          }
        }
        const sprite = renderWorldMesh(mesh);
        expect(opaqueCount(sprite.pixels), `${model.key} opaque pixels`).toBeGreaterThan(400);
        rendered.add(Buffer.from(sprite.pixels).toString('base64'));
      }
      expect(rendered.size, `${model.key} distinct animated frames`).toBe(4);
    }
  });

  it('sculpts tracked Go-Karts asphalt pieces, checkered station gantry, bridge supports, and 6 distinct racing karts', () => {
    const station = pieceByName('station')!;
    const flat = pieceByName('flat')!;
    const turn = pieceByName('smallRight')!;
    const slope = pieceByName('up25')!;
    expect(GO_KARTS_STYLE.track(station).length).toBeGreaterThan(250);
    expect(GO_KARTS_STYLE.track(flat).length).toBeGreaterThan(150);
    expect(GO_KARTS_STYLE.track(turn).length).toBeGreaterThan(250);
    expect(GO_KARTS_STYLE.track(slope).length).toBeGreaterThan(150);
    expect(goKartsSupportSegmentMesh(1).length).toBeGreaterThan(40);
    expect(goKartsSupportBaseMesh().length).toBeGreaterThan(20);
    const seenLiveries = new Set<string>();
    for (let v = 0; v < 6; v++) {
      const kart = GO_KARTS_STYLE.car(0, 'flat', v);
      expect(kart.length, `go-kart livery ${v} tris`).toBeGreaterThan(200);
      const sprite = renderWorldMesh(kart);
      expect(opaqueCount(sprite.pixels), `go-kart livery ${v} pixels`).toBeGreaterThan(110);
      seenLiveries.add(Buffer.from(sprite.pixels).toString('base64'));
    }
    expect(seenLiveries.size).toBe(6);
  });

  it('sculpts detailed Miniature Railway, Monorail, and Chairlift vehicles and tracks', () => {
    const flat = pieceByName('flat')!;
    const turn = pieceByName('smallRight')!;
    for (const style of [MINIATURE_RAILWAY_STYLE, MONORAIL_STYLE, CHAIRLIFT_STYLE]) {
      expect(style.track(flat).length, `${style.style} flat track tris`).toBeGreaterThan(80);
      expect(style.track(turn).length, `${style.style} turn track tris`).toBeGreaterThan(100);
      const car = style.car(0, 'flat');
      expect(car.length, `${style.style} car tris`).toBeGreaterThan(150);
      const sprite = renderWorldMesh(car);
      expect(opaqueCount(sprite.pixels), `${style.style} car opaque pixels`).toBeGreaterThan(120);
    }
  });

  it('keeps the Monorail car straddling on top of the beamway above z = 0', () => {
    const car = MONORAIL_STYLE.car(0, 'flat');
    const maxZ = Math.max(...car.flatMap((t) => t.v.map((p) => p[2])));
    const minZ = Math.min(...car.flatMap((t) => t.v.map((p) => p[2])));
    expect(maxZ).toBeGreaterThan(0.7);
    expect(minZ).toBeGreaterThan(-0.3);
  });

  it('sculpts water track variants (flat, lift catwalk, splash, brakes) and occupied water boats', () => {
    const flat = pieceByName('flat')!;
    const base = renderWorldMesh(waterTrackMesh(flat, false, false, ''));
    const lift = renderWorldMesh(waterTrackMesh(flat, false, true, ''));
    const splash = renderWorldMesh(waterTrackMesh(flat, true, false, ''));
    const brake = renderWorldMesh(waterTrackMesh(flat, false, false, '+brake'));
    const block = renderWorldMesh(waterTrackMesh(flat, false, false, '+block'));

    expect(Buffer.from(lift.pixels).equals(Buffer.from(base.pixels))).toBe(false);
    expect(Buffer.from(splash.pixels).equals(Buffer.from(base.pixels))).toBe(false);
    expect(Buffer.from(brake.pixels).equals(Buffer.from(base.pixels))).toBe(false);
    expect(Buffer.from(block.pixels).equals(Buffer.from(brake.pixels))).toBe(false);

    const log0 = renderWorldMesh(waterCarMesh('log-flume', 0, 0, 0));
    const log4 = renderWorldMesh(waterCarMesh('log-flume', 0, 0, 4));
    expect(Buffer.from(log4.pixels).equals(Buffer.from(log0.pixels))).toBe(false);
    expect(opaqueCount(log4.pixels)).toBeGreaterThan(180);

    const raft0 = renderWorldMesh(waterCarMesh('river-rapids', 0, 0, 0));
    const raft7 = renderWorldMesh(waterCarMesh('river-rapids', 0, 0, 7));
    expect(Buffer.from(raft7.pixels).equals(Buffer.from(raft0.pixels))).toBe(false);
    expect(opaqueCount(raft7.pixels)).toBeGreaterThan(220);
  });

  it('sculpts all 13 district tracked attractions and 6 distinct Harbor Boat Hire variants', () => {
    expect(DISTRICT_STYLES).toHaveLength(13);
    for (const style of DISTRICT_STYLES) {
      const variants = style.variants ?? 1;
      const seen = new Set<string>();
      for (let v = 0; v < variants; v++) {
        const mesh = style.car(0, 'flat', v);
        expect(mesh.length, `${style.style} v${v} triangles`).toBeGreaterThan(100);
        const sprite = renderWorldMesh(mesh);
        expect(opaqueCount(sprite.pixels), `${style.style} v${v} pixels`).toBeGreaterThan(90);
        seen.add(Buffer.from(sprite.pixels).toString('base64'));
      }
      expect(seen.size, `${style.style} distinct variants`).toBe(variants);
    }
  });

  it('sculpts all 5 distinct Pocket Putt golf holes (A–E) and the visible white golf ball', () => {
    const holeNames = ['puttingGreen', 'golfHoleB', 'golfHoleC', 'golfHoleD', 'golfHoleE'] as const;
    const seen = new Set<string>();
    for (const name of holeNames) {
      const piece = pieceByName(name)!;
      const mesh = miniGolfTrack(piece);
      expect(mesh.length, `${name} triangles`).toBeGreaterThan(80);
      const sprite = renderWorldMesh(mesh);
      expect(opaqueCount(sprite.pixels), `${name} opaque pixels`).toBeGreaterThan(220);
      seen.add(Buffer.from(sprite.pixels).toString('base64'));
    }
    expect(seen.size).toBe(5);

    const ballMesh = miniGolfBall();
    expect(ballMesh.length).toBeGreaterThan(40);
    const ballSprite = renderWorldMesh(ballMesh);
    expect(opaqueCount(ballSprite.pixels)).toBeGreaterThan(15);
  });
});
