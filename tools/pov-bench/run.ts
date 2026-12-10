/**
 * Coaster Cam frame-time benchmark runner. Opens `pov-bench.html` on a running Vite dev server
 * in headless Chromium (SwiftShader WebGL2; GPU disabled for Canvas2D), rides one full circuit per park and renderer, and
 * prints median / p95 / p99 frame time.
 *
 *   pnpm exec tsx tools/pov-bench/run.ts --base http://127.0.0.1:5199 \
 *     --parks trailer-tropical,trailer-zoo,stress --renderers webgl2,canvas2d \
 *     --frames 240 --repeat 2 --out .local/pov-bench/main.json --stills 0,80,160
 *
 * `--stills` writes PNGs of those frame indices next to `--out` (one extra run per park and
 * renderer, untimed) for before/after parity checks.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from '@playwright/test';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const base = arg('base', 'http://127.0.0.1:5199');
const parks = arg('parks', 'trailer-tropical,trailer-zoo,stress').split(',');
const renderers = arg('renderers', 'webgl2,canvas2d').split(',');
const frames = Number(arg('frames', '240'));
const repeat = Number(arg('repeat', '2'));
const lighting = arg('lighting', 'day');
const out = arg('out', '.local/pov-bench/result.json');
const stills = arg('stills', '').split(',').filter(Boolean).map(Number);

function pct(sorted: number[], p: number): number {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

interface Row {
  park: string;
  renderer: string;
  median: number;
  p95: number;
  p99: number;
  mean: number;
  frames: number;
  stats: unknown;
}

async function main(): Promise<void> {
  // WebGL2 runs on SwiftShader. Canvas2D is the fallback for browsers without WebGL2, so it
  // runs with the GPU disabled (software canvas and compositing), as such a browser would.
  const browsers = {
    webgl2: await chromium.launch({
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    }),
    canvas2d: await chromium.launch({ args: ['--disable-gpu'] }),
  };
  const rows: Row[] = [];
  mkdirSync(dirname(out), { recursive: true });
  for (const park of parks) {
    for (const renderer of renderers) {
      const all: number[] = [];
      let stats: unknown = null;
      const runs = repeat + (stills.length > 0 ? 1 : 0);
      for (let r = 0; r < runs; r++) {
        const browser = renderer === 'canvas2d' ? browsers.canvas2d : browsers.webgl2;
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        page.on('pageerror', (e) => console.error(`[${park}/${renderer}] ${e.message}`));
        const q = `park=${park}&renderer=${renderer}&lighting=${lighting}&frames=${frames}`;
        await page.goto(`${base}/pov-bench.html?${q}`);
        await page.waitForFunction(
          () =>
            (window as unknown as { __ready?: boolean; __error?: string }).__ready ||
            (window as unknown as { __error?: string }).__error,
          null,
          { timeout: 600_000 },
        );
        const err = await page.evaluate(() => (window as unknown as { __error?: string }).__error);
        if (err) throw new Error(`${park}/${renderer}: ${err}`);
        const captureStills = stills.length > 0 && r === runs - 1;
        const res = await page.evaluate(
          (s) =>
            (
              window as unknown as {
                __bench: {
                  run: (o: { stills: number[] }) => Promise<{
                    ms: number[];
                    images: Record<string, string>;
                    stats: unknown;
                  }>;
                };
              }
            ).__bench.run({ stills: s }),
          captureStills ? stills : [],
        );
        if (captureStills) {
          for (const [i, url] of Object.entries(res.images)) {
            const file = join(dirname(out), `${park}-${renderer}-${lighting}-f${i}.png`);
            writeFileSync(file, Buffer.from(url.split(',')[1]!, 'base64'));
          }
        } else {
          all.push(...res.ms);
          stats = res.stats;
        }
        await page.close();
      }
      if (all.length === 0) {
        console.log(`${park.padEnd(26)} ${renderer.padEnd(9)} stills only`);
        continue;
      }
      const sorted = [...all].sort((a, b) => a - b);
      const row: Row = {
        park,
        renderer,
        median: pct(sorted, 50),
        p95: pct(sorted, 95),
        p99: pct(sorted, 99),
        mean: all.reduce((a, b) => a + b, 0) / Math.max(1, all.length),
        frames: all.length,
        stats,
      };
      rows.push(row);
      console.log(
        `${park.padEnd(26)} ${renderer.padEnd(9)} median ${row.median.toFixed(1)}  p95 ${row.p95.toFixed(1)}  p99 ${row.p99.toFixed(1)}  (n=${row.frames})`,
      );
      writeFileSync(out, JSON.stringify(rows, null, 2));
    }
  }
  await browsers.webgl2.close();
  await browsers.canvas2d.close();
}

void main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
