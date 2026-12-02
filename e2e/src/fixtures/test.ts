import { test as pihemrTest, expect } from '@pih/pihemr-e2e';
import type { Page, Locator, BrowserContext } from '@playwright/test';
import { NO_PIHAPPS, probeFeatures, skipTest } from '../features';
import { Rest, basic } from '../rest';
import { buildInstance, NO_STORAGE_STATE, type Creds, type Instance, type LabFeatures, type LabSiteSettings, type PihappsWorkerOptions } from '../site';

export interface Session {
  page: Page;
  context: BrowserContext;
  errors: string[];
  user: Creds;
}

interface Fixtures {
  // Skips every test of a server without pihapps (and says so).
  requirePihapps: void;
  rest: Rest;
  as: (user: Creds, opts?: { locale?: string; initScript?: () => void }) => Promise<Page>;
  shot: (page: Page | Locator, name: string) => Promise<void>;
}

interface WorkerFixtures {
  // The lab settings of the site under test, from `getLabSite`.
  lab: LabSiteSettings;
  // What the server has (appframework extensions, modules), probed once per worker.
  features: LabFeatures;
  // The lab settings, the site's settings and what the server has, in the one object the specs read.
  inst: Instance;
  // Auto: makes sure the site's test users and their providers exist, and puts `pihapps.labs.requireResultValidation` at the site's default before the
  // worker's first test and after its last (the tests that need it the other way set it themselves, see `withValidation`).
  labSetup: void;
}

// The `test` of the pihapps specs. It extends pihemr's, so it brings `site` (the site's settings) and `api` (REST as the harness user) from the
// config repo's `use: { siteConfig: { getSite } }`; the lab settings come from `use: { pihappsConfig: { getLabSite } }`.
export const test = pihemrTest.extend<Fixtures, WorkerFixtures & PihappsWorkerOptions>({
  pihappsConfig: [
    {
      getLabSite: () => {
        throw new Error(
          'The lab settings are not set: add `use: { pihappsConfig: { getLabSite } }` to playwright.config.ts (getLabSite returns the LabSiteSettings; see e2e/README.md of the pihapps module)',
        );
      },
    },
    { option: true, scope: 'worker' },
  ],

  lab: [async ({ pihappsConfig }, use) => use(pihappsConfig.getLabSite()), { scope: 'worker' }],

  features: [async ({ site }, use) => use(await probeFeatures(site)), { scope: 'worker' }],

  inst: [async ({ site, lab, features }, use) => use(buildInstance(site, lab, features)), { scope: 'worker' }],

  labSetup: [
    async ({ inst, site, features }, use) => {
      if (!features.pihapps) {
        await use();
        return;
      }
      const rest = new Rest(inst, site);
      try {
        await checkSite(rest, inst);
        await ensureUsers(rest, inst);
        await rest.setValidation(inst.validationDefault);
      } finally {
        await rest.dispose();
      }
      await use();
      const after = new Rest(inst, site);
      try {
        await after.setValidation(inst.validationDefault);
        console.log(`[teardown] requireResultValidation=${inst.validationDefault}`);
      } catch (e) {
        console.log(`[teardown] COULD NOT RESTORE requireResultValidation: ${e}`);
      } finally {
        await after.dispose();
      }
    },
    { scope: 'worker', auto: true, timeout: 120_000 },
  ],

  requirePihapps: [
    async ({ features }, use, testInfo) => {
      if (!features.pihapps) {
        skipTest(testInfo, NO_PIHAPPS);
      }
      await use();
    },
    { auto: true },
  ],

  rest: async ({ inst, site }, use) => {
    const rest = new Rest(inst, site);
    await use(rest);
    await rest.dispose();
  },

  as: async ({ browser, inst }, use, testInfo) => {
    const sessions: Session[] = [];
    await use(async (user, opts = {}) => {
      const context = await browser.newContext({
        baseURL: inst.baseURL + '/',
        viewport: { width: 1400, height: 1000 },
        extraHTTPHeaders: { Authorization: basic(user) },
        storageState: NO_STORAGE_STATE,
      });
      if (opts.initScript) {
        await context.addInitScript(opts.initScript);
      }
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') {
          errors.push('console: ' + m.text());
        }
      });
      page.on('response', (r) => {
        if (r.status() >= 400 && !/favicon/.test(r.url())) {
          errors.push('HTTP ' + r.status() + ' ' + r.request().method() + ' ' + r.url());
        }
      });
      const body: any = { sessionLocation: inst.sessionLocation };
      body.locale = opts.locale ?? 'en';
      const r = await page.request.post(inst.baseURL + '/ws/rest/v1/session', { data: body });
      expect(r.status(), 'session for ' + user.username).toBeLessThan(300);
      sessions.push({ page, context, errors, user });
      return page;
    });
    for (const s of sessions) {
      if (s.errors.length) {
        await testInfo.attach('browser-errors-' + s.user.username + '.txt', { body: s.errors.join('\n'), contentType: 'text/plain' });
      }
      await s.context.close();
    }
  },

  shot: async ({}, use, testInfo) => {
    let n = 0;
    await use(async (target, name) => {
      n++;
      const label = String(n).padStart(2, '0') + '-' + name.replace(/[^a-zA-Z0-9_-]+/g, '-');
      const isPage = 'goto' in target;
      const body = isPage ? await (target as Page).screenshot({ fullPage: true }) : await (target as Locator).screenshot();
      await testInfo.attach(label + '.png', { body, contentType: 'image/png' });
    });
  },
});

export { expect };

// The server of the run must be the site the settings describe: the session location of the site has to exist on it. A run against the wrong
// server (every site defaults to the same local URL) would create data and fail in confusing ways.
async function checkSite(rest: Rest, inst: Instance) {
  const r = await rest.call('GET', 'location/' + inst.sessionLocation + '?v=custom:(uuid)');
  if (r.status !== 200) {
    throw new Error(
      `The server at ${inst.baseURL} does not look like the site in the settings (session location ${inst.sessionLocation} not found). ` +
        'Check E2E_BASE_URL (and E2E_SITE when running from the pihapps module).',
    );
  }
}

// Creates the site's test users and their providers when missing, and a provider for admin. Idempotent.
async function ensureUsers(rest: Rest, inst: Instance) {
  const roles: any[] = (await rest.get('role?v=custom:(uuid,display)&limit=500')).results;
  // A user with more than one provider account cannot open the UI pages, so only add one when the user has none
  const ensureProvider = async (userUuid: string, personUuid: string, identifier: string) => {
    const ps = (await rest.get('provider?user=' + userUuid + '&v=custom:(uuid,retired)')).results;
    if (!ps.some((p: any) => !p.retired)) {
      await rest.post('provider', { person: personUuid, identifier });
    }
  };
  // A site with terms and conditions (pihapps' filter, `terms_and_conditions_enabled`) sends a user who has not accepted them to the terms page instead of any
  // other page: accepting writes the user property termsAndConditionsAcceptedDate.
  const ensureTermsAccepted = async (userUuid: string) => {
    const props = (await rest.get('user/' + userUuid + '?v=custom:(userProperties)')).userProperties ?? {};
    if (!props.termsAndConditionsAcceptedDate) {
      await rest.post('user/' + userUuid, { userProperties: { ...props, termsAndConditionsAcceptedDate: new Date().toISOString() } });
    }
  };
  for (const u of inst.testUsers) {
    const existing = (await rest.get('user?username=' + u.username + '&v=custom:(uuid,username,person:(uuid))')).results.find((x: any) => x.username === u.username);
    let person = existing?.person?.uuid;
    let user = existing?.uuid;
    if (!existing) {
      const roleUuids = u.roles.map((name) => {
        const r = roles.find((x) => x.display === name);
        if (!r) {
          throw new Error('role not found: ' + name);
        }
        return r.uuid;
      });
      // Person names may only hold letters: e2e_validator2 becomes "Test Validator"
      const family = u.username.replace(/^e2e_/, '').replace(/[^a-z]/gi, '');
      const response = await rest.call('POST', 'user', {
        username: u.username,
        password: u.password,
        roles: roleUuids,
        person: { names: [{ givenName: 'Test', familyName: family.charAt(0).toUpperCase() + family.slice(1) }], gender: 'F' },
      });
      if (response.status >= 300) {
        // A user can be given only the privileges the creating user has: a harness user that is not a superuser cannot create a user with these roles.
        throw new Error(
          `Cannot create the test user ${u.username} (roles: ${u.roles.join(', ')}): HTTP ${response.status} ${JSON.stringify(response.body).slice(0, 400)}\n` +
            `Create it by hand on the server with those roles and the password in the lab settings (testUsers), or run as a harness user that has every privilege.`,
        );
      }
      const created = response.body;
      user = created.uuid;
      person = (await rest.get('user/' + created.uuid + '?v=custom:(person:(uuid))')).person.uuid;
    }
    await ensureProvider(user, person, u.username);
    await ensureTermsAccepted(user);
  }
  const admin = (await rest.get('session?v=custom:(user:(uuid,person:(uuid)))')).user;
  await ensureProvider(admin.uuid, admin.person.uuid, 'admin');
}

// Sets pihapps.labs.requireResultValidation for the tests of the enclosing describe, restoring the site's default after them. `requires` names a
// feature of the server (see features.ts) that the describe's tests need: without it the tests skip, and the property is left alone.
export function withValidation(on: boolean, opts: { requires?: { feature: keyof LabFeatures; reason: string } } = {}) {
  const missing = (features: LabFeatures) => !!opts.requires && !features[opts.requires.feature];
  test.beforeEach(async ({ features }, testInfo) => {
    if (opts.requires && missing(features)) {
      skipTest(testInfo, opts.requires.reason);
    }
  });
  test.beforeAll(async ({ inst, site, features }) => {
    if (missing(features) || !features.pihapps) {
      return;
    }
    const rest = new Rest(inst, site);
    await rest.setValidation(on);
    await rest.dispose();
  });
  test.afterAll(async ({ inst, site, features }) => {
    if (missing(features) || !features.pihapps) {
      return;
    }
    const rest = new Rest(inst, site);
    await rest.setValidation(inst.validationDefault);
    await rest.dispose();
  });
}
