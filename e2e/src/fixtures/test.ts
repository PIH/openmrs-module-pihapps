import { test as pihemrTest, expect } from '@pih/pihemr-e2e';
import type { Page, Locator, BrowserContext } from '@playwright/test';
import type { SiteSettings } from '@pih/pihemr-e2e/src/site';
import { discoverLabSite, discoverSite } from '../discover';
import { NO_PIHAPPS, probeFeatures, skipTest } from '../features';
import { Rest, basic } from '../rest';
import { buildInstance, NO_STORAGE_STATE, TEST_USERS, type Creds, type Instance, type LabFeatures, type LabSiteSettings, type PihappsWorkerOptions } from '../site';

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
  // The site's settings: pihemr's `siteConfig.getSite()`, or, when the config says `pihappsConfig: { discoverSite: true }`, what the server says.
  site: SiteSettings;
  // The lab settings of the server under test, read from it (discover.ts); none when pihapps is not installed (every test skips).
  lab: LabSiteSettings;
  // What the server has (appframework extensions, modules), probed once per worker.
  features: LabFeatures;
  // The lab settings, the site's settings and what the server has, in the one object the specs read.
  inst: Instance;
  // Auto: makes sure the test users and their providers exist, and puts `pihapps.labs.requireResultValidation` at the value the server had when the run
  // started, before the worker's first test and after its last (the tests that need it the other way set it themselves, see `withValidation`).
  labSetup: void;
}

// What `lab` is on a server without pihapps: the tests skip before they read it
const NO_LAB_SITE = {} as LabSiteSettings;

// The `test` of the pihapps specs. It extends pihemr's, so it brings `site` (the site's settings) and `api` (REST as the harness user) from the
// config repo's `use: { siteConfig: { getSite } }`. The lab settings are not configured: they are read from the server.
export const test = pihemrTest.extend<Fixtures, WorkerFixtures & PihappsWorkerOptions>({
  pihappsConfig: [{}, { option: true, scope: 'worker' }],

  site: [
    async ({ siteConfig, pihappsConfig }, use) => {
      await use(pihappsConfig.discoverSite ? await discoverSite() : siteConfig.getSite());
    },
    { scope: 'worker', timeout: 120_000 },
  ],

  lab: [async ({ site, features }, use) => use(features.pihapps ? await discoverLabSite(site) : NO_LAB_SITE), { scope: 'worker', timeout: 300_000 }],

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
        await ensureUsers(rest);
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

const VALIDATE_PRIVILEGE = 'Task: pihapps.labs.validateResults';
const ROLE_TECH = 'E2E Lab Tech';
const ROLE_VALIDATOR = 'E2E Lab Validator';

// Makes the role exist with exactly these privileges (by uuid), and returns its uuid. A module upgrade adds privileges, so an existing role is brought up to date.
async function ensureRole(rest: Rest, name: string, description: string, privileges: string[]): Promise<string> {
  const existing = (await rest.getAll('role?v=custom:(uuid,name,privileges:(uuid))')).find((r: any) => r.name === name);
  if (!existing) {
    return (await rest.post('role', { name, description, privileges })).uuid;
  }
  const have = new Set<string>((existing.privileges ?? []).map((p: any) => p.uuid));
  if (have.size !== privileges.length || privileges.some((p) => !have.has(p))) {
    await rest.post('role/' + existing.uuid, { privileges });
  }
  return existing.uuid;
}

// Creates the test users and their providers when missing, gives them the roles below, and a provider for admin. Idempotent.
//   tech and clinician (one user): every privilege of the server except validating results, so that what a page offers does not depend on a site's roles
//   validators: the same, and the privilege that validates results
async function ensureUsers(rest: Rest) {
  // Listing the privileges and giving them to a role needs a harness user that has them all (a superuser)
  const listed = await rest.call('GET', 'privilege?v=custom:(uuid,name)&limit=1');
  if (listed.status >= 300) {
    throw new Error(
      `The harness user (${rest.inst.users.admin.username}) cannot list the privileges of ${rest.inst.baseURL} (HTTP ${listed.status}), so it cannot create the test roles and users. ` +
        'Run as a superuser (E2E_USER_ADMIN_USERNAME / E2E_USER_ADMIN_PASSWORD), or create e2e_labtech, e2e_validator and e2e_validator2 by hand (see README.md, "Users").',
    );
  }
  const privileges: { uuid: string; name: string }[] = await rest.getAll('privilege?v=custom:(uuid,name)');
  const validate = privileges.find((p) => p.name === VALIDATE_PRIVILEGE);
  if (!validate) {
    throw new Error(`The server has no privilege "${VALIDATE_PRIVILEGE}": the pihapps module is not fully started`);
  }
  const tech = await ensureRole(rest, ROLE_TECH, 'e2e tests: every privilege but validating lab results', privileges.filter((p) => p !== validate).map((p) => p.uuid));
  const validator = await ensureRole(rest, ROLE_VALIDATOR, 'e2e tests: validating lab results', [validate.uuid]);
  const wanted = [
    { creds: TEST_USERS.tech, roles: [tech] },
    { creds: TEST_USERS.validator, roles: [tech, validator] },
    { creds: TEST_USERS.validator2, roles: [tech, validator] },
  ];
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
  for (const { creds, roles } of wanted) {
    const existing = (await rest.get('user?username=' + creds.username + '&v=custom:(uuid,username,person:(uuid),roles:(uuid))')).results.find(
      (x: any) => x.username === creds.username,
    );
    let person = existing?.person?.uuid;
    let user = existing?.uuid;
    if (!existing) {
      // Person names may only hold letters: e2e_validator2 becomes "Test Validator"
      const family = creds.username.replace(/^e2e_/, '').replace(/[^a-z]/gi, '');
      const response = await rest.call('POST', 'user', {
        username: creds.username,
        password: creds.password,
        roles,
        person: { names: [{ givenName: 'Test', familyName: family.charAt(0).toUpperCase() + family.slice(1) }], gender: 'F' },
      });
      if (response.status >= 300) {
        // A user can be given only the privileges the creating user has: a harness user that is not a superuser cannot create a user with these roles.
        throw new Error(
          `Cannot create the test user ${creds.username}: HTTP ${response.status} ${JSON.stringify(response.body).slice(0, 400)}\n` +
            `Create it by hand on the server with the roles "${ROLE_TECH}"${roles.length > 1 ? ` and "${ROLE_VALIDATOR}"` : ''} and the password ${creds.password}, ` +
            'or run as a harness user that has every privilege.',
        );
      }
      user = response.body.uuid;
      person = (await rest.get('user/' + user + '?v=custom:(person:(uuid))')).person.uuid;
    } else {
      // A user left by an earlier version of the specs, or by hand, keeps what the roles give it today
      const have = new Set<string>((existing.roles ?? []).map((r: any) => r.uuid));
      if (have.size !== roles.length || roles.some((r) => !have.has(r))) {
        await rest.post('user/' + user, { roles });
      }
    }
    await ensureProvider(user, person, creds.username);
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
