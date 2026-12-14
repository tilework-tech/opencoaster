import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '../e2e', testMatch: /zz-live-tunnel/, workers: 1, timeout: 600_000,
  use: { baseURL: process.env.LIVE_URL ?? 'https://opencoaster.noriagentic.com', viewport: { width: 1280, height: 720 },
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
});
