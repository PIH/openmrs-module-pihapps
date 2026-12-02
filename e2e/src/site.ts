// Everything a config repo needs to *describe its site* to the pihapps specs, from `playwright.config.ts` and the modules the config imports
// (core/lab-site.ts): the types.
//
// Like pihemr's `site.ts`, this entry loads no Playwright code and has to stay that way: `import type` is erased, so types may come from anywhere,
// but a runtime import of `@playwright/test` here would fail in a config repo before its `tsconfig` option has taken effect.
import type { SiteSettings } from '@pih/pihemr-e2e/src/site';

export interface Creds {
  username: string;
  password: string;
}

// A test user that the harness creates (with a provider) when it does not exist.
export interface TestUser extends Creds {
  roles: string[];
}

export interface NumericTest {
  uuid: string;
  name: RegExp; // as shown on the pages
  normal: string;
  abnormal: string;
  critical: string;
  invalid: string;
  minimum: string; // the absolute minimum, as shown in "Minimum allowed value: X"
}

// A user of a role: its credentials, or 'admin' for the harness user itself (the user of `SiteSettings.api`), for a site where only admin
// has the privilege.
export type RoleUser = Creds | 'admin';

// What the lab specs need to know about a site beyond what pihemr's `SiteSettings` already says (the server and its credentials, the identifier
// the patients get, the session location). It is all data. Whether the site has a feature (the "Enter results by Lab ID" action, the bacteriology
// editor) is not here: the specs ask the server (features.ts).
export interface LabSiteSettings {
  // What the site runs for `pihapps.labs.requireResultValidation`; restored after every test that changes it.
  validationDefault: boolean;
  // Users the harness creates when missing (password and roles); see `users` for what each does.
  testUsers: TestUser[];
  users: {
    tech: RoleUser; // enters results
    validator: RoleUser; // validates
    validator2?: RoleUser; // a second user able to validate (the stale page cases)
    clinician: RoleUser; // views results
    noPriv?: RoleUser; // a lab tech without the validate privilege (E7)
  };
  techHasValidatePrivilege: boolean;
  orderEncounterType: string;
  orderEncounterRole: string;
  specimenEncounterType: string;
  careSetting?: string; // looked up (Outpatient) when absent
  orderType: string;
  orderer?: string; // provider uuid; looked up for admin when absent
  labIdConcept: string;
  orderNumberConcept: string;
  numeric: NumericTest; // a numeric test with normal/critical/absolute ranges
  numeric2: { uuid: string; name: RegExp; normal: string }; // another numeric test in the same category
  panel: { uuid: string; name: RegExp; members: { uuid: string; value: string; value2: string }[] };
  panelMemberAlone: string; // a member of the panel that can be ordered on its own (A5)
  // Cases the site cannot run, by case id (`B6`), with the reason, which the skipped test prints.
  knownIssues?: Record<string, string>;
}

// What the server says it has (probed once per worker, see features.ts).
export interface LabFeatures {
  // The pihapps module is installed (its REST resources answer).
  pihapps: boolean;
  // The "Enter results by Lab ID" patient-row action is configured (appframework extension of the lab order list).
  labIdAction: boolean;
  // A result editor is configured: the bacteriology editor that rwandaemr and its distro plug in.
  resultEditors: boolean;
  // Rwanda's own patient-row actions of the lab order list (rwandaemr.lab.printResults).
  rwandaListActions: boolean;
}

// What a spec reads as `inst`: the lab settings with the users resolved, the site's settings (server, session location, identifier) and what the
// server has.
export interface Instance extends Omit<LabSiteSettings, 'users'> {
  baseURL: string;
  sessionLocation: string;
  orderLocation: string; // where orders are placed: the session location
  identifierType: string;
  identifierSource: string;
  users: {
    admin: Creds;
    tech: Creds;
    validator: Creds;
    validator2?: Creds;
    clinician: Creds;
    noPriv?: Creds;
  };
  hasLabIdAction: boolean;
  hasBacteriology: boolean;
  hasRwandaListActions: boolean;
}

export interface PihappsWorkerOptions {
  pihappsConfig: {
    // Returns the lab settings of the site under test. Called once per worker, when a test first needs them (not when the config loads), so a
    // missing setting fails the test with a message and `playwright test --list` needs none.
    getLabSite: () => LabSiteSettings;
  };
}

export function buildInstance(site: SiteSettings, lab: LabSiteSettings, features: LabFeatures): Instance {
  const admin: Creds = { username: site.api.username, password: site.api.password };
  const resolve = (user: RoleUser): Creds => (user === 'admin' ? admin : user);
  const resolveOptional = (user: RoleUser | undefined): Creds | undefined => (user ? resolve(user) : undefined);
  return {
    ...lab,
    baseURL: site.api.baseUrl,
    sessionLocation: site.sessionLocationUuid,
    orderLocation: site.sessionLocationUuid,
    identifierType: site.patientIdentifier.typeUuid,
    identifierSource: site.patientIdentifier.sourceUuid,
    users: {
      admin,
      tech: resolve(lab.users.tech),
      validator: resolve(lab.users.validator),
      validator2: resolveOptional(lab.users.validator2),
      clinician: resolve(lab.users.clinician),
      noPriv: resolveOptional(lab.users.noPriv),
    },
    hasLabIdAction: features.labIdAction,
    hasBacteriology: features.resultEditors,
    hasRwandaListActions: features.rwandaListActions,
  };
}

// The contexts of these specs log in as the user they name, by the Authorization header. A config's `use.storageState` (a distribution logs in as its harness
// user in its global setup) is also applied to every context made with `request.newContext()` or `browser.newContext()`, and OpenMRS prefers an
// existing session to the header: without this, every call would run as the harness user, and the results of "e2e_labtech" would be its own.
export const NO_STORAGE_STATE = { cookies: [] as never[], origins: [] as never[] };
