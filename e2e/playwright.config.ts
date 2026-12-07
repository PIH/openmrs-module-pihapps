import { defineConfig } from '@playwright/test';
import type { PihemrWorkerOptions } from '@pih/pihemr-e2e/src/site';
import * as dotenv from 'dotenv';
import * as path from 'path';
import type { PihappsWorkerOptions } from './src/site';

dotenv.config({ path: path.resolve(__dirname, '.env') });

// For running the specs from the pihapps module itself, against the server in .env (see README.md, "Running"). A distribution runs them from
// its own suite (specs/shared/pihapps.spec.ts, see README.md, "Running from a distribution") and does not use this config.

// A slow server needs longer timeouts: E2E_TIMEOUT_FACTOR multiplies the test and expect timeouts.
const factor = Number(process.env.E2E_TIMEOUT_FACTOR ?? 1);

export default defineConfig<{}, PihemrWorkerOptions & PihappsWorkerOptions>({
  testDir: './specs',
  timeout: 240_000 * factor,
  expect: { timeout: 15_000 * factor },
  // The specs share one setting of the server (pihapps.labs.requireResultValidation): includeSpecs() keeps them in order in one worker
  fullyParallel: true,
  workers: 1,
  retries: 0,
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }], ['list']],
  use: {
    // The site is what the server at E2E_BASE_URL says (src/discover.ts), read when a worker first needs it: listing the tests needs no .env and no server
    pihappsConfig: { discoverSite: true },
    trace: 'on',
    screenshot: 'on',
    video: 'retain-on-failure',
    actionTimeout: 20_000 * factor,
    navigationTimeout: 60_000 * factor,
  },
  projects: [{ name: 'chromium' }],
});
