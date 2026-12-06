import sharp from 'sharp';
import { expect, test } from './support/test';
import { forceCanvas2D, openPage } from './support/park';

interface SimSnapshot {
  guests: { count: number; data: Int32Array };
  guestIds: Int32Array;
}

interface SimHandle {
  latest: SimSnapshot | null;
  map: { width: number; height: number } | null;
  command(cmd: unknown): void;
  setSpeed(speed: number): void;
  setPaused(paused: boolean): void;
}

interface CameraHandle {
  x: number;
  y: number;
  zoom: number;
  rotation: 0 | 1 | 2 | 3;
}

interface GuestSample {
  id: number;
  tint: number;
  x: number;
  y: number;
  z: number;
  heading: number;
}

interface ColorStats {
  count: number;
  r: number;
  g: number;
  b: number;
  lum: number;
}

const TINT_RULES: Record<
  number,
  { name: string; match: (r: number, g: number, b: number) => boolean }
> = {
  0: { name: 'red', match: (r, g, b) => r > 120 && r - g > 55 && r - b > 45 },
  1: { name: 'yellow', match: (r, g, b) => r > 140 && g > 110 && r - b > 80 && g - b > 60 },
  2: { name: 'green', match: (r, g, b) => g > 90 && g - r > 25 && g - b > 20 },
  4: { name: 'purple', match: (r, g, b) => b > 105 && b - g > 25 && r - g > 12 },
};

async function measureMatchingPixels(
  png: Buffer,
  match: (r: number, g: number, b: number) => boolean,
): Promise<ColorStats> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let i = 0; i < info.width * info.height; i++) {
    const off = i * 4;
    const pr = data[off]!;
    const pg = data[off + 1]!;
    const pb = data[off + 2]!;
    if (!match(pr, pg, pb)) continue;
    r += pr;
    g += pg;
    b += pb;
    count++;
  }
  if (count === 0) return { count: 0, r: 0, g: 0, b: 0, lum: 0 };
  const avgR = r / count;
  const avgG = g / count;
  const avgB = b / count;
  return {
    count,
    r: avgR,
    g: avgG,
    b: avgB,
    lum: 0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB,
  };
}

for (const renderer of ['WebGL2', 'Canvas2D'] as const) {
  test(`individual guests keep stable garment color across camera rotations and turns (${renderer})`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await openPage(browser, false);
    if (renderer === 'Canvas2D') await forceCanvas2D(page);

    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    await page.getByRole('button', { name: 'Sandbox' }).click();
    await page.waitForFunction(() => {
      const sim = (window as unknown as { __sim?: SimHandle }).__sim;
      return Boolean(sim?.latest && sim?.map);
    });

    // Build an open tarmac plaza and a 1-tile straight corridor, then spawn guests.
    await page.evaluate(() => {
      const sim = (window as unknown as { __sim: SimHandle }).__sim;
      const map = sim.map!;
      const cx = Math.floor(map.width / 2);
      const cy = Math.floor(map.height / 2);
      for (let dx = -2; dx <= 7; dx++) {
        for (let dy = -6; dy <= 5; dy++) {
          sim.command({ type: 'placePath', x: cx + dx, y: cy + dy, style: 0, queue: false });
        }
      }
      for (let dx = -8; dx <= -4; dx++) {
        sim.command({ type: 'placePath', x: cx + dx, y: cy - 4, style: 0, queue: false });
      }
      sim.command({ type: 'spawnGuests', count: 40 });
      sim.setSpeed(4);
    });

    await page.waitForFunction(() => {
      const sim = (window as unknown as { __sim?: SimHandle }).__sim;
      return (sim?.latest?.guests.count ?? 0) >= 40;
    });

    const setup = await page.evaluate(() => {
      const sim = (window as unknown as { __sim: SimHandle }).__sim;
      const s = sim.latest!;
      const map = sim.map!;
      const cx = Math.floor(map.width / 2);
      const cy = Math.floor(map.height / 2);

      const byTint = new Map<number, number[]>();
      for (let i = 0; i < s.guests.count; i++) {
        const tint = s.guests.data[i * 4 + 3]! & 0xff;
        const list = byTint.get(tint) ?? [];
        list.push(s.guestIds[i]!);
        byTint.set(tint, list);
      }

      const crowdIds: { tint: number; id: number }[] = [];
      for (const tint of [0, 1, 2, 3, 4, 5]) {
        const id = byTint.get(tint)?.shift();
        if (id !== undefined) {
          sim.command({
            type: 'setPersonPosition',
            person: 'guest',
            personId: id,
            x: cx - 8,
            y: cy - 4,
          });
          crowdIds.push({ tint, id });
        }
      }

      const spots = [
        { tint: 0, x: cx + 1, y: cy - 4 },
        { tint: 1, x: cx + 5, y: cy - 4 },
        { tint: 2, x: cx + 1, y: cy + 2 },
        { tint: 4, x: cx + 5, y: cy + 2 },
      ];
      const isolatedIds: { tint: number; id: number }[] = [];
      for (const spot of spots) {
        const id = byTint.get(spot.tint)?.shift();
        if (id !== undefined) {
          sim.command({
            type: 'setPersonPosition',
            person: 'guest',
            personId: id,
            x: spot.x,
            y: spot.y,
          });
          isolatedIds.push({ tint: spot.tint, id });
        }
      }
      return { crowdIds, isolatedIds, mapW: map.width, mapH: map.height };
    });

    expect(setup.crowdIds.length).toBeGreaterThanOrEqual(4);
    expect(setup.isolatedIds.length).toBe(4);

    // Let guests take a few steps so they have active walking headings, then pause.
    await page.waitForTimeout(300);
    await page.evaluate(() => (window as unknown as { __sim: SimHandle }).__sim.setPaused(true));
    await page.waitForTimeout(150);

    const readGuests = async (ids: { tint: number; id: number }[]): Promise<GuestSample[]> =>
      page.evaluate((entries) => {
        const s = (window as unknown as { __sim: SimHandle }).__sim.latest!;
        return entries.map((entry) => {
          const idx = s.guestIds.indexOf(entry.id);
          const o = idx * 4;
          const word = s.guests.data[o + 3]!;
          return {
            id: entry.id,
            tint: word & 0xff,
            x: s.guests.data[o]!,
            y: s.guests.data[o + 1]!,
            z: s.guests.data[o + 2]!,
            heading: (word >>> 16) & 0xff,
          };
        });
      }, ids);

    const focusAt = async (wx: number, wy: number, wz: number, rot: 0 | 1 | 2 | 3) => {
      await page.evaluate(
        ({ wx: x, wy: y, wz: z, mapW, mapH, rot: r }) => {
          const cam = (window as unknown as { __camera: CameraHandle }).__camera;
          const tx = x / 256;
          const ty = y / 256;
          const tz = z / 64;
          let rx: number;
          let ry: number;
          if (r === 0) {
            rx = tx;
            ry = ty;
          } else if (r === 1) {
            rx = mapH - ty;
            ry = tx;
          } else if (r === 2) {
            rx = mapW - tx;
            ry = mapH - ty;
          } else {
            rx = ty;
            ry = mapW - tx;
          }
          cam.rotation = r;
          cam.x = (rx - ry) * 32;
          cam.y = (rx + ry) * 16 - tz * 16;
          cam.zoom = 3.0;
        },
        { wx, wy, wz, mapW: setup.mapW, mapH: setup.mapH, rot },
      );
      await page.evaluate(
        () =>
          new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      await page.waitForTimeout(40);
    };

    const pausedCrowd = await readGuests(setup.crowdIds);
    const pausedIsolated = await readGuests(setup.isolatedIds);

    // 1. Shared-tile lockstep walking guests must separate cleanly without Z-fighting into one color.
    const crowdRef = pausedCrowd[0]!;
    for (const rot of [0, 1, 2, 3] as const) {
      await focusAt(crowdRef.x, crowdRef.y, crowdRef.z, rot);
      const buf = await page.screenshot({
        clip: { x: 640 - 80, y: 400 - 82, width: 160, height: 140 },
      });
      let visibleTints = 0;
      for (const tint of [0, 1, 2, 4]) {
        const stats = await measureMatchingPixels(buf, TINT_RULES[tint]!.match);
        if (stats.count >= 20) visibleTints++;
      }
      expect(
        visibleTints,
        `${renderer} rot ${rot}: stacked shared-tile guests must separate so distinct shirts stay visible`,
      ).toBeGreaterThanOrEqual(3);
    }

    // 2. Each isolated guest must keep a stable garment hue & luminance across all 4 camera rotations.
    for (const guest of pausedIsolated) {
      const rule = TINT_RULES[guest.tint]!;
      const lums: number[] = [];
      for (const rot of [0, 1, 2, 3] as const) {
        await focusAt(guest.x, guest.y, guest.z, rot);
        const buf = await page.screenshot({
          clip: { x: 640 - 54, y: 400 - 68, width: 108, height: 108 },
        });
        const stats = await measureMatchingPixels(buf, rule.match);
        expect(
          stats.count,
          `${renderer} guest ${guest.id} (${rule.name}) rot ${rot} matching garment pixels`,
        ).toBeGreaterThanOrEqual(25);
        lums.push(stats.lum);
      }
      const spread = Math.max(...lums) - Math.min(...lums);
      expect(
        spread,
        `${renderer} guest ${guest.id} (${rule.name}) luminance spread across rotations`,
      ).toBeLessThan(20);
    }

    // 3. Unpause and let guests walk & turn: verify persistent tints never mutate and rendered
    // garment colors remain stable after walking/turning.
    await page.evaluate(() => (window as unknown as { __sim: SimHandle }).__sim.setPaused(false));
    await page.waitForTimeout(1200);
    await page.evaluate(() => (window as unknown as { __sim: SimHandle }).__sim.setPaused(true));
    await page.waitForTimeout(120);

    const movedIsolated = await readGuests(setup.isolatedIds);
    for (let i = 0; i < movedIsolated.length; i++) {
      const before = pausedIsolated[i]!;
      const after = movedIsolated[i]!;
      expect(after.tint, `${renderer} guest ${after.id} persistent tint`).toBe(before.tint);
      const rule = TINT_RULES[after.tint]!;
      await focusAt(after.x, after.y, after.z, 0);
      const buf = await page.screenshot({
        clip: { x: 640 - 54, y: 400 - 68, width: 108, height: 108 },
      });
      const stats = await measureMatchingPixels(buf, rule.match);
      expect(
        stats.count,
        `${renderer} guest ${after.id} (${rule.name}) after walking/turning`,
      ).toBeGreaterThanOrEqual(25);
    }

    expect(errors, `${renderer} console/page errors`).toEqual([]);
  });
}
