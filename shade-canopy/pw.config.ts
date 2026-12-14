import base from '../playwright.config';
export default {
  ...base,
  webServer: undefined,
  testDir: '.',
  testMatch: 'repro.spec.ts',
  use: {
    ...base.use,
    baseURL: 'http://127.0.0.1:5173',
    viewport: { width: 1440, height: 950 },
    launchOptions: { ...base.use.launchOptions, executablePath: '/usr/bin/google-chrome' },
  },
};
