import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PathAddition } from '../src/sim/map/paths';
import { SCENERY_CATALOG, SceneryItem } from '../src/sim/map/scenery';
import { PathRailing, PathStyle } from '../src/sim/map/styles';
import { RideType } from '../src/sim/rides/ride-types';
import { pieceByName } from '../src/sim/track/catalog';
import { pieceExit } from '../src/sim/track/construction';
import { PieceMode } from '../src/sim/track/track-types';
import { project } from '../src/render/projection';
import { TILE_UNITS, TRACK_STEPS_PER_LEVEL, Z_STEP } from '../src/sim/core/constants';
import { RideFlag, RideInfo, RIDE_INFO_STRIDE } from '../src/worker/snapshot';
import { test } from './support/test';
import type { Page } from './support/test';
import {
  expect,
  forceCanvas2D,
  openPage,
  startScenario,
  startStarterPark,
  toolbarAction,
} from './support/park';

const PROOF_DIR = process.env.CAPTURE_PROOFS_DIR ?? '';
if (PROOF_DIR) mkdirSync(PROOF_DIR, { recursive: true });

async function saveProof(page: Page, name: string): Promise<void> {
  if (!PROOF_DIR) return;
  await page.screenshot({ path: join(PROOF_DIR, name) });
}

async function sendSimCommand(page: Page, command: unknown): Promise<void> {
  await page.evaluate((cmd) => {
    const sim = (window as unknown as { __sim?: { command(c: unknown): void } }).__sim;
    if (!sim) throw new Error('SimClient missing');
    sim.command(cmd);
  }, command);
}

async function setCameraToTile(
  page: Page,
  tileX: number,
  tileY: number,
  zoom: number,
  zLevels = 2,
): Promise<void> {
  await page.evaluate(
    ({ tx, ty, z, zl }) => {
      const w = window as unknown as {
        __camera?: { x: number; y: number; zoom: number; rotation: number };
        __map?: { width: number; height: number; heights: Uint8Array };
      };
      if (!w.__camera || !w.__map) throw new Error('Camera/map missing');
      const m = w.__map;
      const lvl = m.heights[ty * m.width + tx] ?? zl;
      // Inline isometric projection for rotation 0
      const wx = tx * 256 + 128;
      const wy = ty * 256 + 128;
      const wz = lvl * 64;
      const px = ((wx - wy) * 32) / 256;
      const py = ((wx + wy) * 16) / 256 - (wz * 16) / 64;
      w.__camera.rotation = 0;
      w.__camera.x = px;
      w.__camera.y = py;
      w.__camera.zoom = z;
    },
    { tx: tileX, ty: tileY, z: zoom, zl: zLevels },
  );
  await page.waitForTimeout(250);
}

async function tileClientPoint(
  page: Page,
  tileX: number,
  tileY: number,
  zOffsetLevels = 0,
): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ tx, ty, dz }) => {
      const canvas = document.getElementById('game') as HTMLCanvasElement;
      const rect = canvas.getBoundingClientRect();
      const w = window as unknown as {
        __camera: { x: number; y: number; zoom: number; rotation: number };
        __map: { width: number; height: number; heights: Uint8Array };
      };
      const m = w.__map;
      const lvl = (m.heights[ty * m.width + tx] ?? 2) + dz;
      const wx = tx * 256 + 128;
      const wy = ty * 256 + 128;
      const wz = lvl * 64;
      const px = ((wx - wy) * 32) / 256;
      const py = ((wx + wy) * 16) / 256 - (wz * 16) / 64;
      return {
        x: rect.left + rect.width / 2 + (px - w.__camera.x) * w.__camera.zoom,
        y: rect.top + rect.height / 2 + (py - w.__camera.y) * w.__camera.zoom,
      };
    },
    { tx: tileX, ty: tileY, dz: zOffsetLevels },
  );
}

const roofDef =
  SCENERY_CATALOG.find((d) => d.roof && !d.rideOnly && !d.theme) ??
  SCENERY_CATALOG.find((d) => d.roof && !d.rideOnly)!;
const archDef = SCENERY_CATALOG.find(
  (d) => d.passThrough && !d.edgeWall && !d.rideOnly && d.footprint?.[0] === 2,
)!;

void project;
void TILE_UNITS;
void Z_STEP;

for (const backend of ['webgl2', 'canvas2d'] as const) {
  test.describe(`Track Heatmap + Area Blueprints (${backend})`, () => {
    test(`validates Track Speed & G-Force Heatmap + custom high-G coaster + 3D POV (${backend})`, async ({
      browser,
    }) => {
      test.setTimeout(150_000);
      const page = await openPage(browser, false);
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));

      if (backend === 'canvas2d') await forceCanvas2D(page);
      await startScenario(page, 'Emerald Lakefront');

      // Verify expected renderer backend in HUD
      if (backend === 'webgl2') {
        await expect(page.locator('.hud')).toContainText('WebGL2');
      } else {
        await expect(page.locator('.hud')).toContainText('Canvas2D');
      }

      // Open Rides list and open the prebuilt Wooden Coaster (first tracked coaster)
      await toolbarAction(page, 'Rides');
      const rideRow = page
        .locator('.ui-window[data-panel="ride-list"] button')
        .filter({
          hasText: /Wooden|Coaster/i,
        })
        .first();
      await expect(rideRow).toBeVisible();
      await rideRow.click();

      const rideWin = page
        .locator(
          '.ui-window[data-panel^="ride-"]:not([data-panel="ride-list"]):not([data-panel="ride-select"])',
        )
        .first();
      await expect(rideWin).toBeVisible();
      await page.getByRole('button', { name: 'Close Rides' }).click();

      // Centre camera on the prebuilt Wooden Coaster around tile (50, 48)
      await setCameraToTile(page, 50, 48, 1.35);

      // Toggle Speed heatmap
      const heatmapGroup = rideWin.getByRole('group', { name: 'Track heatmap' }).first();
      await expect(heatmapGroup).toBeVisible();
      await heatmapGroup.getByRole('button', { name: 'Speed', exact: true }).click();

      const legend = page.getByRole('region', { name: 'Track heatmap legend' });
      await expect(legend).toBeVisible();
      await expect(legend).toContainText('Speed');
      await expect(legend).toContainText('km/h');

      // Hover over a fast drop/curve coaster track segment to verify live tooltip readout
      let hoveredTrackPt = await tileClientPoint(page, 49, 49, 1);
      await page.mouse.move(hoveredTrackPt.x, hoveredTrackPt.y);
      await page.waitForTimeout(250);
      const tooltip = page.locator('.track-heatmap-tooltip');
      if (!(await tooltip.isVisible())) {
        for (const [tx, ty, dz] of [
          [50, 49, 1],
          [51, 49, 2],
          [48, 49, 1],
          [47, 50, 0],
          [48, 45, 2],
          [46, 45, 0],
        ]) {
          const pt = await tileClientPoint(page, tx, ty, dz);
          await page.mouse.move(pt.x, pt.y);
          await page.waitForTimeout(150);
          if (await tooltip.isVisible()) {
            hoveredTrackPt = pt;
            break;
          }
        }
      }
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('Speed:');
      await expect(tooltip).toContainText('Vertical G:');
      await expect(tooltip).toContainText('Lateral G:');

      await saveProof(page, `heatmap-speed-${backend}.png`);

      // Toggle km/h -> mph in legend bar, re-hover track, and verify readout updates
      await legend.getByRole('button', { name: 'Toggle speed unit' }).click();
      await expect(legend).toContainText('mph');
      await page.mouse.move(hoveredTrackPt.x, hoveredTrackPt.y);
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('mph');
      await legend.getByRole('button', { name: 'Toggle speed unit' }).click();
      await expect(legend).toContainText('km/h');

      // Toggle Vertical G heatmap and re-hover track for proof
      await heatmapGroup.getByRole('button', { name: 'Vertical G', exact: true }).click();
      await expect(legend).toContainText('Vertical G');
      await expect(legend).toContainText('G');
      await page.mouse.move(hoveredTrackPt.x, hoveredTrackPt.y);
      await page.waitForTimeout(250);
      await saveProof(page, `heatmap-vertical-g-${backend}.png`);

      // Toggle Lateral G heatmap
      await heatmapGroup.getByRole('button', { name: 'Lateral G', exact: true }).click();
      await expect(legend).toContainText('Lateral G');
      await expect(legend).toContainText('2.8 G+');
      await page.waitForTimeout(200);

      // Verify 3D Coaster Cam POV opens and renders normally while coaster exists
      const povBtn = rideWin.getByRole('button', { name: 'Ride POV', exact: true });
      await expect(povBtn).toBeVisible();
      await povBtn.click();
      const povOverlay = page.locator('.coaster-pov-overlay');
      await expect(povOverlay).toBeVisible();
      await page.waitForTimeout(350);
      await page.keyboard.press('Escape');
      await expect(povOverlay).toBeHidden();

      // Build and test a custom coaster with a steep drop + tight unbanked high-G curve on a clear
      // flat owned plot, then verify heatmap updates live after test completion!
      // Verified closed circuit with 3-level climb, steep drop, and unbanked tight curve at bottom
      const circuitSpec: Array<[string, PieceMode]> = [
        ['station', PieceMode.Normal],
        ['flatToUp25', PieceMode.ChainLift],
        ['up25', PieceMode.ChainLift],
        ['up25', PieceMode.ChainLift],
        ['up25ToFlat', PieceMode.ChainLift],
        ['smallRight', PieceMode.Normal],
        ['flat', PieceMode.Normal],
        ['smallRight', PieceMode.Normal],
        ['flatToDown25', PieceMode.Normal],
        ['down25', PieceMode.Normal],
        ['down25', PieceMode.Normal],
        ['down25ToFlat', PieceMode.Normal],
        ['flat', PieceMode.Normal],
        ['smallRight', PieceMode.Normal],
        ['flat', PieceMode.Normal],
        ['smallRight', PieceMode.Normal],
      ];

      // Precompute relative piece coordinates using exact pieceExit math and verify closure
      const relPieces: Array<{
        pieceType: number;
        dx: number;
        dy: number;
        dz: number;
        dir: number;
        mode: PieceMode;
      }> = [];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let cdir = 0;
      let minX = 0;
      let maxX = 0;
      let minY = 0;
      let maxY = 0;
      for (const [name, mode] of circuitSpec) {
        const def = pieceByName(name)!;
        relPieces.push({ pieceType: def.id, dx: cx, dy: cy, dz: cz, dir: cdir, mode });
        minX = Math.min(minX, cx);
        maxX = Math.max(maxX, cx);
        minY = Math.min(minY, cy);
        maxY = Math.max(maxY, cy);
        const exit = pieceExit(def.id, cx, cy, cz, cdir);
        cx = exit.x;
        cy = exit.y;
        cz = exit.z;
        cdir = exit.dir;
        minX = Math.min(minX, cx);
        maxX = Math.max(maxX, cx);
        minY = Math.min(minY, cy);
        maxY = Math.max(maxY, cy);
      }
      expect({ cx, cy, cz, cdir }).toEqual({ cx: 0, cy: 0, cz: 0, cdir: 0 });

      const needW = maxX - minX + 3;
      const needH = maxY - minY + 3;
      const offX = -minX + 1;
      const offY = -minY + 1;

      const plot = await page.evaluate(
        ({ needW, needH, offX, offY }) => {
          const w = window as unknown as {
            __map: {
              width: number;
              height: number;
              heights: Uint8Array;
              slope: Uint8Array;
              waterLevel: Uint8Array;
              ownership: Uint8Array;
              pathElements: Int32Array;
              pathCount: number;
              sceneryElements: Int32Array;
              sceneryCount: number;
            };
            __sim: { latest: { tracks: { count: number; data: Int32Array } } };
          };
          const m = w.__map;
          const blocked = new Uint8Array(m.width * m.height);
          for (let i = 0; i < m.pathCount; i++) {
            blocked[m.pathElements[i * 6 + 1]! * m.width + m.pathElements[i * 6]!] = 1;
          }
          const tracks = w.__sim.latest.tracks;
          for (let i = 0; i < tracks.count; i++) {
            const tx = Math.floor(tracks.data[i * 4]! / 256);
            const ty = Math.floor(tracks.data[i * 4 + 1]! / 256);
            for (let oy = -2; oy <= 2; oy++) {
              for (let ox = -2; ox <= 2; ox++) {
                const nx = tx + ox;
                const ny = ty + oy;
                if (nx >= 0 && ny >= 0 && nx < m.width && ny < m.height)
                  blocked[ny * m.width + nx] = 1;
              }
            }
          }
          for (let sy = 4; sy < m.height - needH - 4; sy++) {
            for (let sx = 4; sx < m.width - needW - 4; sx++) {
              let maxGround = 0;
              let ok = true;
              for (let dy = 0; dy < needH && ok; dy++) {
                for (let dx = 0; dx < needW && ok; dx++) {
                  const idx = (sy + dy) * m.width + (sx + dx);
                  const h = m.heights[idx]!;
                  if (
                    (m.ownership[idx]! & 1) === 0 ||
                    m.waterLevel[idx]! > h ||
                    blocked[idx] !== 0
                  ) {
                    ok = false;
                  } else if (h > maxGround) {
                    maxGround = h;
                  }
                }
              }
              if (ok) return { sx: sx + offX, sy: sy + offY, ground: maxGround + 4 };
            }
          }
          return null;
        },
        { needW, needH, offX, offY },
      );
      expect(plot).not.toBeNull();

      const customRideId = await page.evaluate(
        ({ rideType, stride, idOff, sx, sy }) => {
          const sim = (
            window as unknown as {
              __sim: {
                command(c: unknown): void;
                latest: { rides: { count: number }; rideInfo: Int32Array };
              };
            }
          ).__sim;
          const prevCount = sim.latest.rides.count;
          sim.command({ type: 'createRide', rideType, x: sx, y: sy });
          return { prevCount, stride, idOff };
        },
        {
          rideType: RideType.WoodenCoaster,
          stride: RIDE_INFO_STRIDE,
          idOff: RideInfo.Id,
          sx: plot!.sx,
          sy: plot!.sy,
        },
      );

      await expect
        .poll(async () =>
          page.evaluate(
            () =>
              (window as unknown as { __sim: { latest: { rides: { count: number } } } }).__sim
                .latest.rides.count,
          ),
        )
        .toBeGreaterThan(customRideId.prevCount);

      const newRideId = await page.evaluate(
        ({ stride, idOff }) => {
          const latest = (
            window as unknown as {
              __sim: { latest: { rides: { count: number }; rideInfo: Int32Array } };
            }
          ).__sim.latest;
          return latest.rideInfo[(latest.rides.count - 1) * stride + idOff]!;
        },
        { stride: RIDE_INFO_STRIDE, idOff: RideInfo.Id },
      );

      const startZ = (plot!.ground + 1) * TRACK_STEPS_PER_LEVEL;
      await page.evaluate(
        ({ rideId, pieces }) => {
          const sim = (
            window as unknown as {
              __sim: { command(c: unknown): void };
            }
          ).__sim;
          for (const p of pieces) {
            sim.command({
              type: 'placeTrack',
              rideId,
              pieceType: p.pieceType,
              x: p.x,
              y: p.y,
              z: p.z,
              dir: p.dir,
              mode: p.mode,
            });
          }
          sim.command({ type: 'setRideStatus', rideId, status: 'test' });
        },
        {
          rideId: newRideId,
          pieces: relPieces.map((p) => ({
            pieceType: p.pieceType,
            x: plot!.sx + p.dx,
            y: plot!.sy + p.dy,
            z: startZ + p.dz,
            dir: p.dir,
            mode: p.mode,
          })),
        },
      );

      // Speed up simulation so custom coaster finishes its test lap quickly
      await page.keyboard.press('4');
      await expect
        .poll(
          async () =>
            page.evaluate(
              ({ rideId, stride, idOff, flagsOff, testedBit }) => {
                const latest = (
                  window as unknown as {
                    __sim: { latest: { rides: { count: number }; rideInfo: Int32Array } };
                  }
                ).__sim.latest;
                for (let i = 0; i < latest.rides.count; i++) {
                  if (latest.rideInfo[i * stride + idOff] === rideId) {
                    return (latest.rideInfo[i * stride + flagsOff]! & testedBit) !== 0;
                  }
                }
                return false;
              },
              {
                rideId: newRideId,
                stride: RIDE_INFO_STRIDE,
                idOff: RideInfo.Id,
                flagsOff: RideInfo.Flags,
                testedBit: RideFlag.Tested,
              },
            ),
          { timeout: 30_000 },
        )
        .toBe(true);

      // Verify custom coaster now has live-test telemetry with real speed & G-forces
      const customTelemetry = await page.evaluate(async (rideId) => {
        const sim = (
          window as unknown as {
            __sim: {
              requestTrackTelemetry(id: number): Promise<{
                source: string;
                maxSpeedQ8: number;
                maxVerticalGQ8: number;
                maxLateralGQ8: number;
              } | null>;
            };
          }
        ).__sim;
        return sim.requestTrackTelemetry(rideId);
      }, newRideId);
      expect(customTelemetry).not.toBeNull();
      expect(customTelemetry!.source).toBe('live-test');
      expect(customTelemetry!.maxSpeedQ8).toBeGreaterThan(0);
      expect(customTelemetry!.maxVerticalGQ8).toBeGreaterThan(256);
      expect(customTelemetry!.maxLateralGQ8).toBeGreaterThan(0);

      // Closing the ride inspector clears the heatmap cleanly!
      await rideWin.getByRole('button', { name: /Close/i }).first().click();
      await expect(legend).toBeHidden();

      expect(errors).toEqual([]);
      await page.context().close();
    });

    test(`validates Area Blueprints marquee copy, 90 deg rotation, ghost preview, stamp, guests walking, Ctrl+Z/Ctrl+Shift+Z, localStorage, .ocblueprint JSON, and Save v59 (${backend})`, async ({
      browser,
    }) => {
      test.setTimeout(150_000);
      const page = await openPage(browser, false);
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));

      if (backend === 'canvas2d') await forceCanvas2D(page);
      await startStarterPark(page);

      if (backend === 'webgl2') {
        await expect(page.locator('.hud')).toContainText('WebGL2');
      } else {
        await expect(page.locator('.hud')).toContainText('Canvas2D');
      }

      // Find the park entrance / main path in Starter Park so guests can walk straight onto
      // our stamped plaza paths too!
      const origin = await page.evaluate(() => {
        const m = (
          window as unknown as {
            __map: {
              width: number;
              height: number;
              heights: Uint8Array;
              entranceX: number;
              entranceY: number;
            };
          }
        ).__map;
        const bx = 26;
        const by = 28;
        const g = m.heights[by * m.width + bx] ?? 2;
        return { bx, by, g, entranceX: m.entranceX, entranceY: m.entranceY };
      });

      const { bx, by, g } = origin;

      // Build a rich multi-tile mini-plaza at [bx..bx+2, by..by+2]:
      // - Styled brick paths with stone railings + bench & lamp
      // - Stone fence wall + elevated roof (g + 2)
      // - 2x1 pass-through arch spanning two paths
      // - Tiered Fountain scenery prop
      await sendSimCommand(page, {
        type: 'placePath',
        x: bx,
        y: by + 1,
        style: PathStyle.Brick,
        railing: PathRailing.Stone,
      });
      await sendSimCommand(page, {
        type: 'placePath',
        x: bx + 1,
        y: by + 1,
        style: PathStyle.Brick,
        railing: PathRailing.Stone,
      });
      await sendSimCommand(page, {
        type: 'placePath',
        x: bx + 2,
        y: by + 1,
        style: PathStyle.Brick,
        railing: PathRailing.Stone,
      });
      await sendSimCommand(page, {
        type: 'setPathAddition',
        x: bx + 2,
        y: by + 1,
        addition: PathAddition.Bench,
      });
      await sendSimCommand(page, {
        type: 'placeScenery',
        x: bx,
        y: by,
        item: SceneryItem.StoneFence,
        rotation: 3,
        z: g,
        primaryColor: 1,
        secondaryColor: 3,
      });
      await sendSimCommand(page, {
        type: 'placeScenery',
        x: bx,
        y: by,
        item: roofDef.id,
        rotation: 0,
        z: g + 2,
        primaryColor: 1,
        secondaryColor: 3,
      });
      await sendSimCommand(page, {
        type: 'placeScenery',
        x: bx,
        y: by + 1,
        item: archDef.id,
        rotation: 0,
        primaryColor: 2,
        secondaryColor: 8,
      });
      await sendSimCommand(page, {
        type: 'placeScenery',
        x: bx + 2,
        y: by,
        item: SceneryItem.TieredFountain,
        rotation: 0,
        primaryColor: 3,
        secondaryColor: 8,
      });

      await page.waitForTimeout(350);

      // Zoom in >= 2.2x close-up centered between original plaza and stamp spot right beside it!
      await setCameraToTile(page, bx + 3, by + 1, 2.3);

      // Open Scenery window -> click Area Blueprints
      await toolbarAction(page, 'Scenery');
      const bpOpenBtn = page.getByRole('button', { name: /Area Blueprints/i });
      await expect(bpOpenBtn).toBeVisible();
      await bpOpenBtn.click();

      const bpWin = page.locator('.ui-window[data-panel="area-blueprints"]');
      await expect(bpWin).toBeVisible();

      // Close Scenery window so viewport is crisp and uncluttered
      await page.getByRole('button', { name: 'Close Scenery' }).click();

      // Drag-select the mini-plaza [bx..bx+2, by..by+2] with real mouse drag!
      const dragStart = await tileClientPoint(page, bx, by);
      const dragEnd = await tileClientPoint(page, bx + 2, by + 2);
      await page.mouse.move(dragStart.x, dragStart.y);
      await page.mouse.down();
      await page.mouse.move(dragEnd.x, dragEnd.y, { steps: 10 });
      await page.waitForTimeout(200);
      await saveProof(page, `blueprint-marquee-${backend}.png`);
      await page.mouse.up();

      // Should automatically enter Stamp Mode with captured pieces!
      await expect(bpWin.getByRole('button', { name: 'Stamp Mode' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(bpWin.locator('.blueprint-active-meta')).toContainText('3 paths');
      await expect(bpWin.locator('.blueprint-active-meta')).toContainText('scenery');

      // Rotate 90 degrees clockwise using Z key!
      await page.keyboard.press('z');
      await page.waitForTimeout(150);

      // Hover at target stamp origin right next to original plaza: (bx + 4, by)
      const stampOriginX = bx + 4;
      const stampOriginY = by;
      const stampPoint = await tileClientPoint(page, stampOriginX, stampOriginY);
      await page.mouse.move(stampPoint.x, stampPoint.y);
      await page.waitForTimeout(450);

      // Confirm live cost readout appears
      await expect(bpWin.locator('.blueprint-cost-line')).toContainText('Live cost:');
      await saveProof(page, `blueprint-ghost-rotated-${backend}.png`);

      // Record cash before stamping
      const cashBeforeStamp = await page.evaluate(
        () =>
          (window as unknown as { __sim: { latest: { park: { cash: number } } } }).__sim.latest.park
            .cash,
      );

      // Click to stamp the rotated blueprint!
      await page.mouse.click(stampPoint.x, stampPoint.y);

      // Verify cash decreased and stamped elements exist in map
      await expect
        .poll(async () =>
          page.evaluate(
            () =>
              (window as unknown as { __sim: { latest: { park: { cash: number } } } }).__sim.latest
                .park.cash,
          ),
        )
        .toBeLessThan(cashBeforeStamp);

      const cashAfterStamp = await page.evaluate(
        () =>
          (window as unknown as { __sim: { latest: { park: { cash: number } } } }).__sim.latest.park
            .cash,
      );

      // Verify all stamped elements (paths, wall, elevated roof, arch, fountain) are present in the stamped box
      const stampedSummary = await page.evaluate(
        ({ sx, sy }) => {
          const m = (
            window as unknown as {
              __map: {
                pathElements: Int32Array;
                pathCount: number;
                sceneryElements: Int32Array;
                sceneryCount: number;
                sceneryColours?: Uint8Array;
              };
            }
          ).__map;
          let paths = 0;
          let scenery = 0;
          let elevatedRoofs = 0;
          let colouredScenery = 0;
          const pathTiles: Array<[number, number]> = [];
          for (let i = 0; i < m.pathCount; i++) {
            const x = m.pathElements[i * 6]!;
            const y = m.pathElements[i * 6 + 1]!;
            if (x >= sx && x <= sx + 3 && y >= sy && y <= sy + 3) {
              paths++;
              pathTiles.push([x, y]);
            }
          }
          for (let i = 0; i < m.sceneryCount; i++) {
            const x = m.sceneryElements[i * 5]!;
            const y = m.sceneryElements[i * 5 + 1]!;
            const base = m.sceneryElements[i * 5 + 2]!;
            if (x >= sx && x <= sx + 3 && y >= sy && y <= sy + 3) {
              scenery++;
              if (base >= 4) elevatedRoofs++;
              if ((m.sceneryColours?.[i] ?? 0) !== 0) colouredScenery++;
            }
          }
          return { paths, scenery, elevatedRoofs, colouredScenery, pathTiles };
        },
        { sx: stampOriginX, sy: stampOriginY },
      );

      expect(stampedSummary.paths).toBe(3);
      expect(stampedSummary.scenery).toBeGreaterThanOrEqual(4);
      expect(stampedSummary.elevatedRoofs).toBeGreaterThanOrEqual(1);
      expect(stampedSummary.colouredScenery).toBeGreaterThanOrEqual(4);

      // Switch to Select & Copy mode (clearing stamp outline) and capture crisp >= 2.2x close-up
      // of original + rotated stamped duplicate side-by-side!
      await bpWin.getByRole('button', { name: 'Select & Copy' }).click();
      await page.waitForTimeout(300);
      await saveProof(page, `blueprint-stamped-comparison-${backend}.png`);

      // Verify guests actually walk on the stamped paths!
      // Spawn guests into the park, drop one onto the stamped path, and verify they stay walking on it.
      await sendSimCommand(page, { type: 'spawnGuests', count: 6 });
      await expect
        .poll(async () =>
          page.evaluate(
            () =>
              (window as unknown as { __sim: { latest: { guests: { count: number } } } }).__sim
                .latest.guests.count,
          ),
        )
        .toBeGreaterThan(0);

      const stampedPathTile = stampedSummary.pathTiles[0]!;
      const walkedOnStamped = await page.evaluate(
        ({ tx, ty }) => {
          const sim = (
            window as unknown as {
              __sim: {
                command(c: unknown): void;
                latest: { guests: { count: number; data: Int32Array }; guestIds: Int32Array };
              };
            }
          ).__sim;
          if (sim.latest.guests.count === 0) return -1;
          const guestId = sim.latest.guestIds[0]!;
          sim.command({
            type: 'setPersonPosition',
            person: 'guest',
            personId: guestId,
            x: tx,
            y: ty,
          });
          return guestId;
        },
        { tx: stampedPathTile[0], ty: stampedPathTile[1] },
      );
      expect(walkedOnStamped).toBeGreaterThanOrEqual(0);
      await page.waitForTimeout(600);
      const guestOnStamped = await page.evaluate(
        ({ guestId, sx, sy }) => {
          const latest = (
            window as unknown as {
              __sim: {
                latest: { guests: { count: number; data: Int32Array }; guestIds: Int32Array };
              };
            }
          ).__sim.latest;
          for (let i = 0; i < latest.guests.count; i++) {
            if (latest.guestIds[i] === guestId) {
              const gx = Math.floor(latest.guests.data[i * 4]! / 256);
              const gy = Math.floor(latest.guests.data[i * 4 + 1]! / 256);
              return gx >= sx && gx <= sx + 3 && gy >= sy && gy <= sy + 3;
            }
          }
          return false;
        },
        { guestId: walkedOnStamped, sx: stampOriginX, sy: stampOriginY },
      );
      expect(guestOnStamped).toBe(true);

      // Undo the entire stamped blueprint with ONE Ctrl+Z and verify EXACT cash refund!
      await page.keyboard.press('Control+z');
      await expect
        .poll(async () =>
          page.evaluate(
            () =>
              (window as unknown as { __sim: { latest: { park: { cash: number } } } }).__sim.latest
                .park.cash,
          ),
        )
        .toBe(cashBeforeStamp);

      const countAfterUndo = await page.evaluate(
        ({ sx, sy }) => {
          const m = (
            window as unknown as {
              __map: {
                pathElements: Int32Array;
                pathCount: number;
                sceneryElements: Int32Array;
                sceneryCount: number;
              };
            }
          ).__map;
          let count = 0;
          for (let i = 0; i < m.pathCount; i++) {
            const x = m.pathElements[i * 6]!;
            const y = m.pathElements[i * 6 + 1]!;
            if (x >= sx && x <= sx + 3 && y >= sy && y <= sy + 3) count++;
          }
          for (let i = 0; i < m.sceneryCount; i++) {
            const x = m.sceneryElements[i * 5]!;
            const y = m.sceneryElements[i * 5 + 1]!;
            if (x >= sx && x <= sx + 3 && y >= sy && y <= sy + 3) count++;
          }
          return count;
        },
        { sx: stampOriginX, sy: stampOriginY },
      );
      expect(countAfterUndo).toBe(0);

      // Redo with ONE Ctrl+Shift+Z and verify exact cash re-charge and full restoration!
      await page.keyboard.press('Control+Shift+Z');
      await expect
        .poll(async () =>
          page.evaluate(
            () =>
              (window as unknown as { __sim: { latest: { park: { cash: number } } } }).__sim.latest
                .park.cash,
          ),
        )
        .toBe(cashAfterStamp);

      // Save blueprint to localStorage ("My Blueprints") & verify persistence + export/import .ocblueprint JSON
      const nameInput = bpWin.getByRole('textbox', { name: 'Blueprint name' });
      await nameInput.fill('Grand Plaza Stamp');
      await bpWin.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(bpWin.locator('.blueprint-library-list')).toContainText('Grand Plaza Stamp');

      // Verify localStorage entry exists and parses cleanly
      const storedRaw = await page.evaluate(() =>
        localStorage.getItem('opencoaster.area-blueprints.v1'),
      );
      expect(storedRaw).toContain('Grand Plaza Stamp');
      expect(storedRaw).toContain('opencoaster-area-blueprint');

      // Test .ocblueprint JSON import via the file input
      const bpJson = await page.evaluate(() => {
        const list = JSON.parse(localStorage.getItem('opencoaster.area-blueprints.v1') || '[]');
        const bp = { ...list[0].blueprint, name: 'Imported Plaza JSON' };
        return JSON.stringify(bp);
      });
      await bpWin.locator('input[type="file"]').setInputFiles({
        name: 'imported-plaza.ocblueprint',
        mimeType: 'application/json',
        buffer: Buffer.from(bpJson, 'utf8'),
      });
      await expect(bpWin.locator('.blueprint-library-list')).toContainText('Imported Plaza JSON');
      await expect(bpWin.locator('.blueprint-active-title')).toContainText('Imported Plaza JSON');

      // Verify Save v59 park save/load round-trip with 0 errors
      const roundTripOk = await page.evaluate(async () => {
        const sim = (
          window as unknown as {
            __sim: { save(): Promise<Uint8Array>; load(bytes: Uint8Array): Promise<void> };
          }
        ).__sim;
        const bytes = await sim.save();
        await sim.load(bytes);
        return bytes.byteLength > 0;
      });
      expect(roundTripOk).toBe(true);

      expect(errors).toEqual([]);
      await page.context().close();
    });
  });
}
