import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// CI runs the production build before smoke and can serve its generated sprite assets.
const builtSprites =
  process.env.CI &&
  existsSync(new URL('./dist/index.html', import.meta.url)) &&
  existsSync(new URL('./public/sprites/manifest.json', import.meta.url));

export default defineConfig({
  testDir: './smoke',
  outputDir: './.local/playwright-results',
  reporter: 'list',
  timeout: 90_000,
  workers: 1,
  trace: 'retain-on-failure',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: `corepack pnpm ${builtSprites ? 'exec vite' : 'dev'} --host 127.0.0.1 --port 4173 --strictPort`,
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
