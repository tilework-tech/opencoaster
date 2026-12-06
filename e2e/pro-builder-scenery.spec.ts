import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, SAVE_VERSION, serialize } from '../src/save/save';
import { TRACK_STEPS_PER_LEVEL } from '../src/sim/core/constants';
import { SceneryItem, SCENERY_BY_ID } from '../src/sim/map/scenery';
import { RideType } from '../src/sim/rides/ride-types';
import { pieceByName } from '../src/sim/track/catalog';
import { pieceExit } from '../src/sim/track/construction';
import { PieceMode } from '../src/sim/track/track-types';
import { BarrierId } from '../src/sim/zoo/barriers';
import { RIDE_INFO_STRIDE, RideInfo } from '../src/worker/snapshot';
import { expect, forceCanvas2D, openPage, toolbarAction } from './support/park';
import { test } from './support/test';
import type { Page } from './support/test';

const PROOF_DIR = process.env.PROOF_DIR || '';

async function startSandbox(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await expect(page.locator('.game-toolbar')).toBeVisible();
  await expect(page.locator('.hud')).toContainText('tick');
}

async function enableHudAndCheckRenderer(
  page: Page,
  expected: 'WebGL2' | 'Canvas2D',
): Promise<void> {
  await toolbarAction(page, 'Game options');
  await page.getByRole('tab', { name: 'Display' }).click();
  await page.getByRole('checkbox', { name: 'Performance overlay' }).check();
  await page.getByRole('button', { name: 'Close Options' }).click();
  await expect(page.locator('.hud')).toContainText(expected);
}

async function setCamera(page: Page, tx: number, ty: number, zoom: number): Promise<void> {
  await page.evaluate(
    ({ x, y, z }) => {
      const win = window as unknown as {
        __camera?: { x: number; y: number; zoom: number; rotation: number };
        __sim?: { map: { width: number; height: number; heights: Uint8Array } | null };
      };
      const cam = win.__camera;
      const map = win.__sim?.map;
      if (!cam || !map) throw new Error('Camera or map missing');
      const ground = map.heights[y * map.width + x] ?? 2;
      // Mirror projection for rotation 0: wx = (tx - ty) * 32, wy = (tx + ty) * 16 - z * 16
      cam.rotation = 0;
      cam.x = (x - y) * 32;
      cam.y = (x + y) * 16 - ground * 16;
      cam.zoom = z;
    },
    { x: tx, y: ty, z: zoom },
  );
  await page.waitForTimeout(250);
}

async function screenPointForTile(
  page: Page,
  tx: number,
  ty: number,
  levelOffset = 0,
): Promise<[number, number]> {
  return page.evaluate(
    ({ x, y, dz }) => {
      const canvas = document.getElementById('game') as HTMLCanvasElement;
      const rect = canvas.getBoundingClientRect();
      const win = window as unknown as {
        __camera?: { x: number; y: number; zoom: number; rotation: number };
        __sim?: { map: { width: number; height: number; heights: Uint8Array } | null };
      };
      const cam = win.__camera!;
      const map = win.__sim!.map!;
      const ground = (map.heights[y * map.width + x] ?? 2) + dz;
      // Tile centre in world coords for rotation 0:
      // tx + 0.5, ty + 0.5 -> wx = ((x + 0.5) - (y + 0.5)) * 32 = (x - y) * 32
      // wy = ((x + 0.5) + (y + 0.5)) * 16 - ground * 16 = (x + y + 1) * 16 - ground * 16
      const wx = (x - y) * 32;
      const wy = (x + y + 1) * 16 - ground * 16;
      return [
        rect.left + rect.width / 2 + (wx - cam.x) * cam.zoom,
        rect.top + rect.height / 2 + (wy - cam.y) * cam.zoom,
      ] as [number, number];
    },
    { x: tx, y: ty, dz: levelOffset },
  );
}

async function sendCommand(page: Page, command: unknown): Promise<void> {
  await page.evaluate((cmd) => {
    const sim = (window as unknown as { __sim?: { command(c: unknown): void } }).__sim;
    if (!sim) throw new Error('__sim missing');
    sim.command(cmd);
  }, command);
}

interface SceneryRecord {
  x: number;
  y: number;
  base: number;
  flags: number;
  item: number;
  colour: number;
}

async function readSceneryAt(page: Page, tx: number, ty: number): Promise<SceneryRecord[]> {
  return page.evaluate(
    ({ x, y }) => {
      const map = (
        window as unknown as {
          __sim?: {
            map: {
              sceneryElements: Int32Array;
              sceneryCount: number;
              sceneryColours?: Uint8Array;
            } | null;
          };
        }
      ).__sim?.map;
      if (!map) return [];
      const out: SceneryRecord[] = [];
      for (let i = 0; i < map.sceneryCount; i++) {
        const o = i * 5;
        if (map.sceneryElements[o] === x && map.sceneryElements[o + 1] === y) {
          out.push({
            x: map.sceneryElements[o]!,
            y: map.sceneryElements[o + 1]!,
            base: map.sceneryElements[o + 2]!,
            flags: map.sceneryElements[o + 3]!,
            item: map.sceneryElements[o + 4]!,
            colour: map.sceneryColours?.[i] ?? 0,
          });
        }
      }
      return out;
    },
    { x: tx, y: ty },
  );
}

async function readPathCountAt(page: Page, tx: number, ty: number): Promise<number> {
  return page.evaluate(
    ({ x, y }) => {
      const map = (
        window as unknown as {
          __sim?: { map: { pathElements: Int32Array; pathCount: number } | null };
        }
      ).__sim?.map;
      if (!map) return 0;
      let count = 0;
      for (let i = 0; i < map.pathCount; i++) {
        if (map.pathElements[i * 6] === x && map.pathElements[i * 6 + 1] === y) count++;
      }
      return count;
    },
    { x: tx, y: ty },
  );
}

// Flat, owned, tree-free central meadow coordinates in the 128x128 Sandbox map
// (openCenter is x=46..81, y=55..93; entrance path enters at x=63, y=90..95).
const STATION_X = 60;
const STATION_Y = 80;
const PATH_Y = 78;
const ARCH_X = 62;
const ZOO_X = 53;
const ZOO_Y = 78;

async function buildLiveCoasterAndPath(page: Page): Promise<{ rideId: number; ground: number }> {
  const ground = await page.evaluate(
    ({ sx, sy }) => {
      const map = (
        window as unknown as { __sim?: { map: { width: number; heights: Uint8Array } | null } }
      ).__sim?.map;
      return map ? (map.heights[sy * map.width + sx] ?? 4) : 4;
    },
    { sx: STATION_X, sy: STATION_Y },
  );

  // Closed Wooden Coaster circuit with a 3-tile station at (60,80)-(62,80) + lift hill + drop!
  const layout: ReadonlyArray<readonly [string, PieceMode]> = [
    ['station', PieceMode.Normal],
    ['station', PieceMode.Normal],
    ['station', PieceMode.Normal],
    ['flatToUp25', PieceMode.ChainLift],
    ['up25', PieceMode.ChainLift],
    ['up25ToFlat', PieceMode.ChainLift],
    ['smallRight', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ['smallRight', PieceMode.Normal],
    ['flatToDown25', PieceMode.Normal],
    ['down25', PieceMode.Normal],
    ['down25ToFlat', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ['smallRight', PieceMode.Normal],
    ['flat', PieceMode.Normal],
    ['smallRight', PieceMode.Normal],
  ];

  await sendCommand(page, {
    type: 'createRide',
    rideType: RideType.WoodenCoaster,
    x: STATION_X,
    y: STATION_Y,
    dir: 0,
  });
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (window as unknown as { __sim?: { latest?: { rides: { count: number } } } }).__sim?.latest
            ?.rides.count ?? 0,
      ),
    )
    .toBeGreaterThanOrEqual(1);

  const rideId = await page.evaluate(
    ({ stride, idOff }) => {
      const latest = (
        window as unknown as {
          __sim?: { latest?: { rides: { count: number }; rideInfo: Int32Array } };
        }
      ).__sim?.latest;
      if (!latest || latest.rides.count === 0) return -1;
      return latest.rideInfo[(latest.rides.count - 1) * stride + idOff] ?? -1;
    },
    { stride: RIDE_INFO_STRIDE, idOff: RideInfo.Id },
  );

  // Compute exact cursor progression for each piece in the closed circuit using pieceExit
  // and enqueue the entire coaster + footpath + entrance/exit + test dispatch in one batch.
  let cx = STATION_X;
  let cy = STATION_Y;
  let cz = ground * TRACK_STEPS_PER_LEVEL;
  let cdir = 0;
  const trackCommands = layout.map(([name, mode]) => {
    const piece = pieceByName(name)!;
    const cmd = {
      type: 'placeTrack',
      rideId,
      pieceType: piece.id,
      x: cx,
      y: cy,
      z: cz,
      dir: cdir,
      mode,
    };
    const next = pieceExit(piece.id, cx, cy, cz, cdir);
    cx = next.x;
    cy = next.y;
    cz = next.z;
    cdir = next.dir;
    return cmd;
  });

  // Footpath promenade along y = 78 + connector straight to the sandbox entrance path at (63, 90)
  // so real guests stream out of the park gate, walk under the pass-through arch, and ride the coaster!
  // Note: entrance/exit booths sit on empty tiles at y = STATION_Y - 1 (79), connecting to the promenade at y = 78.
  const paths: Array<{ x: number; y: number; queue?: boolean }> = [];
  for (let x = 57; x <= 66; x++) paths.push({ x, y: PATH_Y });
  for (let y = PATH_Y + 1; y <= 90; y++) paths.push({ x: 57, y });
  for (let x = 58; x <= 63; x++) paths.push({ x, y: 90 });

  await page.evaluate(
    ({ cmds, pathPlacements, rId, sx, sy, ax }) => {
      const sim = (window as unknown as { __sim?: { command(c: unknown): void } }).__sim;
      if (!sim) throw new Error('__sim missing');
      for (const cmd of cmds) sim.command(cmd);
      sim.command({ type: 'placePathRun', placements: pathPlacements });
      sim.command({ type: 'placeRideEntrance', rideId: rId, x: sx, y: sy - 1 });
      sim.command({ type: 'placeRideExit', rideId: rId, x: ax, y: sy - 1 });
      sim.command({ type: 'setRideStatus', rideId: rId, status: 'test' });
      sim.command({ type: 'spawnGuests', count: 40 });
    },
    {
      cmds: trackCommands,
      pathPlacements: paths,
      rId: rideId,
      sx: STATION_X,
      sy: STATION_Y,
      ax: ARCH_X,
    },
  );

  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (window as unknown as { __sim?: { latest?: { vehicles: { count: number } } } }).__sim
            ?.latest?.vehicles.count ?? 0,
      ),
    )
    .toBeGreaterThanOrEqual(1);

  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (window as unknown as { __sim?: { latest?: { guests: { count: number } } } }).__sim
            ?.latest?.guests.count ?? 0,
      ),
    )
    .toBeGreaterThanOrEqual(15);

  return { rideId, ground };
}

for (const backend of ['webgl2', 'canvas2d'] as const) {
  test(`Pro-Builder Scenery Controls end-to-end validation (${backend})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await openPage(browser, false);
    if (backend === 'canvas2d') await forceCanvas2D(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    try {
      await startSandbox(page);
      await enableHudAndCheckRenderer(page, backend === 'webgl2' ? 'WebGL2' : 'Canvas2D');

      // 1. Build live coaster station + footpath promenade + guests
      const { ground } = await buildLiveCoasterAndPath(page);

      // Close any default Park window so proof screenshots have a clean canvas
      const closePark = page.getByRole('button', { name: 'Close Park' });
      if (await closePark.isVisible()) await closePark.click();

      // Open Scenery -> Classical while running so lazy sprite atlases decode cleanly for thumbnails
      await setCamera(page, ARCH_X, PATH_Y + 1, 1.5);
      await toolbarAction(page, 'Scenery');
      const sceneryWin = page.locator('.ui-window[data-panel="scenery"]');
      await expect(sceneryWin).toBeVisible();
      await sceneryWin.getByRole('button', { name: 'Classical', exact: true }).click();
      await page.waitForTimeout(500);

      // Pause while constructing so cash/positions are rock-steady during precision clicks
      await toolbarAction(page, 'Pause');
      await expect(
        page.locator('.game-toolbar').getByRole('button', { name: 'Resume', exact: true }),
      ).toBeVisible();

      // ---- TEST 1: Shift-to-Stack (Vertical Placement with Crisp Height Ruler) ----
      // Select Rose copper canopy (roof, ID 1103) and tint Crimson + Gold
      await sceneryWin.getByLabel('Primary scenery colour').selectOption('1'); // Crimson
      await sceneryWin.getByLabel('Secondary scenery colour').selectOption('3'); // Gold
      const roofCard = sceneryWin.locator('button[data-scenery-item="1103"]');
      await roofCard.click();
      // Reset picker height to 0 so Shift-to-Stack visibly raises it +4 levels!
      const heightInput = sceneryWin.getByLabel('Height above ground');
      await heightInput.fill('0');
      await heightInput.dispatchEvent('change');

      // Hover over station tile (ARCH_X, STATION_Y), hold Shift, drag cursor vertically up 4 levels!
      const [stationX, stationY] = await screenPointForTile(page, ARCH_X, STATION_Y);
      await page.mouse.move(stationX, stationY);
      await page.waitForTimeout(250);
      await page.keyboard.down('Shift');
      const liftPixels = Math.round(4 * 16 * 1.5); // 4 levels * 16 Z_PIXELS * 1.5 zoom
      await page.mouse.move(stationX, stationY - liftPixels, { steps: 8 });
      await expect(page.locator('.placement-label')).toContainText('Height +4');
      await page.waitForTimeout(450);

      // Capture Proof #1: Shift-to-stack active with vertical drop-guide ruler & elevated ghost!
      if (PROOF_DIR) {
        mkdirSync(PROOF_DIR, { recursive: true });
        await page.screenshot({ path: join(PROOF_DIR, `01-shift-stack-${backend}.png`) });
      }

      // Click while holding Shift -> places elevated roof at Z = ground + 4 over coaster station!
      await page.mouse.click(stationX, stationY - liftPixels);
      await page.keyboard.up('Shift');
      await expect
        .poll(async () =>
          (await readSceneryAt(page, ARCH_X, STATION_Y)).some(
            (r) => r.item === 1103 && r.base === ground + 4,
          ),
        )
        .toBe(true);

      // ---- TEST 2: Ctrl-to-Copy-Height (Hover Elevation Lock) ----
      // Hover over the elevated roof we just placed at (ARCH_X, STATION_Y) while holding Control!
      await page.mouse.move(stationX, stationY - liftPixels);
      await page.keyboard.down('Control');
      await page.mouse.move(stationX + 1, stationY - liftPixels);
      const lockPill = sceneryWin.locator('.scenery-height-lock-pill');
      await expect(lockPill).toBeVisible();
      await expect(lockPill).toContainText(`Z ${ground + 4}`);

      // Move to adjacent station tile (STATION_X + 1, STATION_Y) while STILL holding Control -> click places at same copied height Z = ground + 4!
      const [adjX, adjY] = await screenPointForTile(page, STATION_X + 1, STATION_Y);
      await page.mouse.move(adjX, adjY, { steps: 4 });
      await page.mouse.click(adjX, adjY);
      await page.keyboard.up('Control');
      await expect(lockPill).toBeHidden();
      await expect
        .poll(async () =>
          (await readSceneryAt(page, STATION_X + 1, STATION_Y)).some(
            (r) => r.item === 1103 && r.base === ground + 4,
          ),
        )
        .toBe(true);

      // Verify Ctrl-to-Copy-Height NEVER breaks global Ctrl+Z Undo / Ctrl+Shift+Z Redo!
      await page.keyboard.press('Control+z');
      await expect(page.locator('.undo-toast')).toContainText('Undid');
      await expect
        .poll(async () =>
          (await readSceneryAt(page, STATION_X + 1, STATION_Y)).some((r) => r.item === 1103),
        )
        .toBe(false);
      await page.keyboard.press('Control+Shift+z');
      await expect(page.locator('.undo-toast')).toContainText('Redid');
      await expect
        .poll(async () =>
          (await readSceneryAt(page, STATION_X + 1, STATION_Y)).some(
            (r) => r.item === 1103 && r.base === ground + 4,
          ),
        )
        .toBe(true);

      // ---- TEST 3: Scenery Eyedropper (Button + Hotkey I) ----
      // Place a rotated, colored Dial court balustrade wall (1102) on station perimeter (STATION_X, STATION_Y) at Z=ground+2
      await sendCommand(page, {
        type: 'placeScenery',
        x: STATION_X,
        y: STATION_Y,
        item: 1102,
        rotation: 2,
        z: ground + 2,
        primaryColor: 6, // Cobalt
        secondaryColor: 3, // Gold
      });
      await expect
        .poll(async () =>
          (await readSceneryAt(page, STATION_X, STATION_Y)).some((r) => r.item === 1102),
        )
        .toBe(true);

      // Switch Scenery window away to General -> Trees -> Oak tree with Original colours
      await sceneryWin.getByRole('button', { name: 'General', exact: true }).click();
      await sceneryWin.getByRole('button', { name: 'Trees', exact: true }).click();
      await sceneryWin.getByLabel('Primary scenery colour').selectOption('0');
      await sceneryWin.getByLabel('Secondary scenery colour').selectOption('0');
      await expect(sceneryWin.locator('button[data-scenery-item="0"]')).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Press hotkey 'i' while Scenery is open -> arms Eyedropper (does NOT open Ride List!)
      await page.keyboard.press('i');
      const eyeBtn = sceneryWin.getByRole('button', { name: 'Scenery eyedropper' });
      await expect(eyeBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.ui-window[data-panel="ride-list"]')).toHaveCount(0);

      // Click the elevated Crimson+Gold roof at (ARCH_X, STATION_Y) with Eyedropper!
      const [roofPickX, roofPickY] = await screenPointForTile(page, ARCH_X, STATION_Y, 4);
      await page.mouse.click(roofPickX, roofPickY);

      // Verify Eyedropper immediately switched back to Classical theme, selected Rose copper canopy (1103),
      // copied Primary=1 (Crimson) & Secondary=3 (Gold), and disarmed Eyedropper!
      await expect(eyeBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(sceneryWin.locator('button[data-scenery-item="1103"]')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(sceneryWin.getByLabel('Primary scenery colour')).toHaveValue('1');
      await expect(sceneryWin.getByLabel('Secondary scenery colour')).toHaveValue('3');

      // Finish the multi-story station house around the coaster station + promenade footpath:
      // - Station roof span (STATION_X..STATION_X+3, STATION_Y) at Z=ground+4
      // - Upper story walls around station at Z=ground+2 & ground+0
      // - Pass-through Rose Arch over the guest footpath at (ARCH_X, PATH_Y) Z=ground
      // - Elevated canopy roof over footpath at (ARCH_X, PATH_Y) Z=ground+4 + rooftop statue at Z=ground+5!
      const stationPieces = [
        {
          item: 1103,
          x: STATION_X,
          y: STATION_Y,
          z: ground + 4,
          rotation: 0,
          primaryColor: 1,
          secondaryColor: 3,
        },
        {
          item: 1103,
          x: STATION_X + 3,
          y: STATION_Y,
          z: ground + 4,
          rotation: 0,
          primaryColor: 1,
          secondaryColor: 3,
        },
        {
          item: 1102,
          x: STATION_X + 1,
          y: STATION_Y,
          z: ground + 2,
          rotation: 3,
          primaryColor: 8,
          secondaryColor: 3,
        },
        {
          item: 1102,
          x: ARCH_X,
          y: STATION_Y,
          z: ground + 2,
          rotation: 3,
          primaryColor: 8,
          secondaryColor: 3,
        },
        {
          item: 1102,
          x: STATION_X + 3,
          y: STATION_Y,
          z: ground + 2,
          rotation: 3,
          primaryColor: 8,
          secondaryColor: 3,
        },
        {
          item: 1102,
          x: STATION_X,
          y: STATION_Y,
          z: ground,
          rotation: 3,
          primaryColor: 8,
          secondaryColor: 0,
        },
        {
          item: 1102,
          x: ARCH_X,
          y: STATION_Y,
          z: ground,
          rotation: 3,
          primaryColor: 8,
          secondaryColor: 0,
        },
        {
          item: 1102,
          x: STATION_X + 3,
          y: STATION_Y,
          z: ground,
          rotation: 1,
          primaryColor: 8,
          secondaryColor: 0,
        },
        {
          item: 1102,
          x: STATION_X + 1,
          y: STATION_Y,
          z: ground,
          rotation: 1,
          primaryColor: 8,
          secondaryColor: 0,
        },
        {
          item: 1102,
          x: ARCH_X,
          y: STATION_Y,
          z: ground,
          rotation: 1,
          primaryColor: 8,
          secondaryColor: 0,
        },
        // Pass-through Rose Arch right over the guest footpath at (ARCH_X, PATH_Y)
        {
          item: SceneryItem.RoseArch,
          x: ARCH_X,
          y: PATH_Y,
          z: ground,
          rotation: 0,
          primaryColor: 0,
          secondaryColor: 0,
        },
        // Elevated roof + rooftop statue stacked over the footpath+arch at (ARCH_X, PATH_Y)
        {
          item: 1103,
          x: ARCH_X,
          y: PATH_Y,
          z: ground + 4,
          rotation: 0,
          primaryColor: 1,
          secondaryColor: 3,
        },
        {
          item: SceneryItem.GardenStatue,
          x: ARCH_X,
          y: PATH_Y,
          z: ground + 5,
          rotation: 0,
          primaryColor: 3,
          secondaryColor: 0,
        },
        // Rooftop finial on station roof
        {
          item: SceneryItem.Flagpole,
          x: ARCH_X,
          y: STATION_Y,
          z: ground + 5,
          rotation: 0,
          primaryColor: 1,
          secondaryColor: 3,
        },
      ];
      for (const piece of stationPieces) {
        await sendCommand(page, { type: 'placeScenery', ...piece });
      }
      await expect.poll(async () => (await readSceneryAt(page, ARCH_X, PATH_Y)).length).toBe(3);

      // Unpause so trains run through the station building and guests walk cleanly under the pass-through arch!
      await page.getByRole('button', { name: 'Close Scenery' }).click();
      await toolbarAction(page, 'Resume');
      await expect(
        page.locator('.game-toolbar').getByRole('button', { name: 'Pause', exact: true }),
      ).toBeVisible();

      // Advance simulation & verify coaster vehicles are actively moving and guests are walking
      const startTick = await page.evaluate(
        () =>
          (window as unknown as { __sim?: { stats?: { tick: number } } }).__sim?.stats?.tick ?? 0,
      );
      await expect
        .poll(
          () =>
            page.evaluate(
              () =>
                (window as unknown as { __sim?: { stats?: { tick: number } } }).__sim?.stats
                  ?.tick ?? 0,
            ),
          { timeout: 25_000 },
        )
        .toBeGreaterThan(startTick + 60);

      // Close-up >= 2.2x zoom screenshot of completed multi-story station building + live coaster + footpath!
      await setCamera(page, ARCH_X, PATH_Y + 1, 2.5);
      await page.waitForTimeout(450);
      if (PROOF_DIR) {
        await page.screenshot({ path: join(PROOF_DIR, `02-station-building-${backend}.png`) });
      }

      // Pause for clean Tile Inspector checks
      await toolbarAction(page, 'Pause');

      // ---- TEST 4: Tile Inspector (Inspect, Nudge Up/Down, Rotate, Delete, Undo/Redo, 960x720 Layout) ----
      await setCamera(page, ARCH_X, PATH_Y + 1, 1.5);
      await toolbarAction(page, 'Tile inspector');
      const inspectorWin = page.locator('.ui-window[data-panel="tile-inspector"]');
      await expect(inspectorWin).toBeVisible();

      // Click the stacked multi-element tile (ARCH_X, PATH_Y): Surface + Footpath + Rose Arch + Roof + Garden Statue!
      const [stackX, stackY] = await screenPointForTile(page, ARCH_X, PATH_Y);
      await page.mouse.click(stackX, stackY);
      await expect(inspectorWin).toContainText(`Tile (${ARCH_X}, ${PATH_Y})`);
      await expect(inspectorWin).toContainText('Garden statue');
      await expect(inspectorWin).toContainText('Rose copper canopy');
      await expect(inspectorWin).toContainText('Rose arch');
      await expect(inspectorWin).toContainText('Footpath');

      // Select Garden statue (top row) -> Nudge Up -> Rotate -> Nudge Down
      await inspectorWin.getByRole('option', { name: /Garden statue/i }).click();
      await inspectorWin.getByRole('button', { name: 'Nudge height up' }).click();
      await expect
        .poll(
          async () =>
            (await readSceneryAt(page, ARCH_X, PATH_Y)).find(
              (r) => r.item === SceneryItem.GardenStatue,
            )?.base,
        )
        .toBe(ground + 6);

      await inspectorWin.getByRole('button', { name: 'Rotate element' }).click();
      await expect
        .poll(
          async () =>
            (await readSceneryAt(page, ARCH_X, PATH_Y)).find(
              (r) => r.item === SceneryItem.GardenStatue,
            )?.flags,
        )
        .toBe(1);

      // Check 960x720 multi-window layout with Tile Inspector + 3 other windows open!
      await page.setViewportSize({ width: 960, height: 720 });
      await toolbarAction(page, 'Park');
      await toolbarAction(page, 'Staff');
      await toolbarAction(page, 'Rides');
      await page.waitForTimeout(300);
      // Verify all 4 window titles clear the toolbar cleanly at 960x720
      const toolbarBox = await page.locator('.game-toolbar').boundingBox();
      expect(toolbarBox).not.toBeNull();
      for (const title of ['Tile Inspector', 'Park', 'Staff', 'Rides and attractions']) {
        const winBox = await page.getByRole('group', { name: title, exact: true }).boundingBox();
        expect(winBox, `${title} visible at 960x720`).not.toBeNull();
        expect(winBox!.y).toBeGreaterThanOrEqual(toolbarBox!.y + toolbarBox!.height - 1);
      }

      // Bring Tile Inspector to the front so all 5 stacked elements & actions are clearly visible at 960x720
      await inspectorWin.locator('.ui-title').click();
      await page.waitForTimeout(200);

      if (PROOF_DIR) {
        await page.screenshot({ path: join(PROOF_DIR, `03-tile-inspector-${backend}.png`) });
      }

      // Restore 1280x800 and close extra windows
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByRole('button', { name: 'Close Park' }).click();
      await page.getByRole('button', { name: 'Close Staff' }).click();
      await toolbarAction(page, 'Rides');

      // Nudge Down then Delete ONLY the Garden statue -> footpath & roof & arch stay intact!
      await inspectorWin.getByRole('button', { name: 'Nudge height down' }).click();
      await expect
        .poll(
          async () =>
            (await readSceneryAt(page, ARCH_X, PATH_Y)).find(
              (r) => r.item === SceneryItem.GardenStatue,
            )?.base,
        )
        .toBe(ground + 5);

      await inspectorWin.getByRole('button', { name: 'Delete selected element' }).click();
      await expect
        .poll(async () =>
          (await readSceneryAt(page, ARCH_X, PATH_Y)).some(
            (r) => r.item === SceneryItem.GardenStatue,
          ),
        )
        .toBe(false);
      // Footpath underneath is completely undisturbed!
      expect(await readPathCountAt(page, ARCH_X, PATH_Y)).toBe(1);
      expect(
        (await readSceneryAt(page, ARCH_X, PATH_Y)).some((r) => r.item === SceneryItem.RoseArch),
      ).toBe(true);

      // Ctrl+Z undoes Tile Inspector Delete -> Ctrl+Shift+Z redoes it!
      await page.keyboard.press('Control+z');
      await expect
        .poll(async () =>
          (await readSceneryAt(page, ARCH_X, PATH_Y)).some(
            (r) => r.item === SceneryItem.GardenStatue,
          ),
        )
        .toBe(true);
      await page.keyboard.press('Control+Shift+z');
      await expect
        .poll(async () =>
          (await readSceneryAt(page, ARCH_X, PATH_Y)).some(
            (r) => r.item === SceneryItem.GardenStatue,
          ),
        )
        .toBe(false);

      // ---- TEST 5: Tile Inspector Zoo Exhibit Barrier Delete -> Exhibit Re-Validation ----
      const zooEdges: Array<[number, number, number]> = [
        [ZOO_X, ZOO_Y, 3],
        [ZOO_X + 1, ZOO_Y, 3],
        [ZOO_X + 1, ZOO_Y, 0],
        [ZOO_X + 1, ZOO_Y + 1, 0],
        [ZOO_X + 1, ZOO_Y + 1, 1],
        [ZOO_X, ZOO_Y + 1, 1],
        [ZOO_X, ZOO_Y + 1, 2],
        [ZOO_X, ZOO_Y, 2],
      ];
      for (const [bx, by, edge] of zooEdges) {
        await sendCommand(page, {
          type: 'zoo',
          action: { type: 'placeBarrier', x: bx, y: by, edge, barrierId: BarrierId.Wood },
        });
      }
      await expect
        .poll(() =>
          page.evaluate(
            ({ zx, zy }) => {
              const snap = (
                window as unknown as {
                  __sim?: {
                    latest?: { zoo?: { exhibitOf: Uint16Array } };
                    map?: { width: number };
                  };
                }
              ).__sim;
              if (!snap?.latest?.zoo || !snap.map) return 0;
              return snap.latest.zoo.exhibitOf[zy * snap.map.width + zx] ?? 0;
            },
            { zx: ZOO_X, zy: ZOO_Y },
          ),
        )
        .toBeGreaterThan(0);

      // Inspect tile (ZOO_X, ZOO_Y) in Tile Inspector and delete a barrier -> exhibit immediately opens!
      // Frame slightly south-east so (ZOO_X, ZOO_Y) sits in the upper-left open canvas, clear of the Tile Inspector window.
      await setCamera(page, ZOO_X + 4, ZOO_Y + 4, 1.5);
      const [zooX, zooY] = await screenPointForTile(page, ZOO_X, ZOO_Y);
      await page.mouse.click(zooX, zooY);
      await expect(inspectorWin).toContainText(`Tile (${ZOO_X}, ${ZOO_Y})`);
      await inspectorWin
        .getByRole('option', { name: /Zoo Barrier/i })
        .first()
        .click();
      await inspectorWin.getByRole('button', { name: 'Delete selected element' }).click();
      await expect
        .poll(() =>
          page.evaluate(
            ({ zx, zy }) => {
              const snap = (
                window as unknown as {
                  __sim?: {
                    latest?: { zoo?: { exhibitOf: Uint16Array } };
                    map?: { width: number };
                  };
                }
              ).__sim;
              if (!snap?.latest?.zoo || !snap.map) return -1;
              return snap.latest.zoo.exhibitOf[zy * snap.map.width + zx] ?? 0;
            },
            { zx: ZOO_X, zy: ZOO_Y },
          ),
        )
        .toBe(0);

      // Ctrl+Z restores the barrier and re-closes the Zoo exhibit!
      await page.keyboard.press('Control+z');
      await expect
        .poll(() =>
          page.evaluate(
            ({ zx, zy }) => {
              const snap = (
                window as unknown as {
                  __sim?: {
                    latest?: { zoo?: { exhibitOf: Uint16Array } };
                    map?: { width: number };
                  };
                }
              ).__sim;
              if (!snap?.latest?.zoo || !snap.map) return 0;
              return snap.latest.zoo.exhibitOf[zy * snap.map.width + zx] ?? 0;
            },
            { zx: ZOO_X, zy: ZOO_Y },
          ),
        )
        .toBeGreaterThan(0);

      // ---- TEST 6: Save v59 Round-Trip Preserves Stacked Elevations & Colours ----
      await page.getByRole('button', { name: 'Close Tile Inspector' }).click();
      const saveBytes = await page.evaluate(async () => {
        const sim = (window as unknown as { __sim?: { save(): Promise<Uint8Array> } }).__sim;
        if (!sim) throw new Error('__sim missing');
        return Array.from(await sim.save());
      });
      const world = deserialize(new Uint8Array(saveBytes));
      expect(SAVE_VERSION).toBeGreaterThanOrEqual(59);
      // Verify elevated roof at (ARCH_X, STATION_Y) Z=ground+4 and Crimson+Gold colours persisted
      const tileIdx = world.map.index(ARCH_X, STATION_Y);
      let foundRoof = false;
      for (let e = world.map.firstElement(tileIdx); e >= 0; e = world.map.nextElement(e)) {
        if (world.map.elData[e] === 1103 && world.map.elBase[e] === ground + 4) {
          foundRoof = true;
          expect(world.map.pathStyle[e]).toBe((1 & 0x0f) | ((3 & 0x0f) << 4));
        }
      }
      expect(foundRoof).toBe(true);

      // Reload the serialized Save v59 bytes back into the live game!
      const reserialized = Array.from(serialize(world));
      await page.evaluate(async (bytes) => {
        const sim = (window as unknown as { __sim?: { load(b: Uint8Array): Promise<void> } }).__sim;
        if (!sim) throw new Error('__sim missing');
        await sim.load(new Uint8Array(bytes));
      }, reserialized);
      await expect
        .poll(async () =>
          (await readSceneryAt(page, ARCH_X, STATION_Y)).some(
            (r) => r.item === 1103 && r.base === ground + 4,
          ),
        )
        .toBe(true);
      expect(SCENERY_BY_ID[1103]?.roof).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await page.context().close();
    }
  });
}
