// What the lab specs read about the server they run against, and the users they run as. None of it is configured: `discoverLabSite()` (discover.ts) reads the
// metadata from the server (the pihapps configuration, the concepts' reference ranges), and the test users are the same on every server (`TEST_USERS`).
//
// Like pihemr's `site.ts`, this entry loads no Playwright code and has to stay that way: `import type` is erased, so types may come from anywhere,
// but a runtime import of `@playwright/test` here would fail in a config repo before its `tsconfig` option has taken effect.
import type { SiteSettings } from '@pih/pihemr-e2e/src/site';

export interface Creds {
  username: string;
  password: string;
}

// The users the specs log in as, the same on every server: `ensureUsers` (fixtures/test.ts) creates them when missing, and gives them roles made of the
// server's own privileges. `tech` and `clinician` have every privilege except the one that validates results; `validator` and `validator2` have that
// one too (two of them, for the stale page cases).
export const TEST_PASSWORD = 'E2eTest123';
export const TEST_USERS = {
  tech: { username: 'e2e_labtech', password: TEST_PASSWORD },
  validator: { username: 'e2e_validator', password: TEST_PASSWORD },
  validator2: { username: 'e2e_validator2', password: TEST_PASSWORD },
} satisfies Record<string, Creds>;

// A numeric test the specs enter results for, with values chosen from its reference range (for the patients the specs create: the range can depend on
// sex and age).
export interface NumericTest {
  uuid: string;
  // Values inside the normal range, all different and with decimals, so that a value is not mistaken for another text on a page. `normal` is the first.
  values: string[];
  normal: string;
  abnormal: string; // above the normal range, below the critical and absolute limits
  critical: string; // below the critical limit, above the absolute minimum
  invalid: string; // below the absolute minimum
  minimum: string; // the absolute minimum, as shown in "Minimum allowed value: X"
}

// What the lab specs need to know about a server beyond what pihemr's `SiteSettings` says (the server and its credentials, the identifier the patients get,
// the session location). Whether the server has a feature (the "Enter results by Lab ID" action, the bacteriology editor) is not here: the specs ask the
// server (features.ts).
export interface LabSiteSettings {
  // What the server has for `pihapps.labs.requireResultValidation` when the run starts; restored after every test that changes it.
  validationDefault: boolean;
  orderEncounterType: string;
  orderEncounterRole: string;
  specimenEncounterType: string;
  careSetting: string;
  orderType: string;
  labIdConcept: string;
  orderNumberConcept: string;
  numeric: NumericTest; // a numeric test with normal/critical/absolute ranges
  numeric2: { uuid: string; normal: string }; // another numeric test in the same category (the Lab ID page then offers "Mark all")
  // A panel of two or more numeric tests that can be ordered on their own: `members[1]` is the one `panelMemberAlone` names.
  panel: { uuid: string; members: { uuid: string; value: string; value2: string }[] };
  panelMemberAlone: string; // a member of the panel that is ordered on its own as well (A5)
  panelMemberAloneValue: string; // a normal value of that member, different from its two values in the panel
  // Cases not to run, by case id (`B6`), with the reason, which the skipped test prints. From E2E_SKIP (see README.md).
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

// What a spec reads as `inst`: the lab settings, the site's settings (server, session location, identifier), the users and what the server has.
export interface Instance extends LabSiteSettings {
  baseURL: string;
  sessionLocation: string;
  orderLocation: string; // where orders are placed: the session location
  identifierType: string;
  identifierSource: string;
  users: {
    admin: Creds; // the harness user
    tech: Creds; // enters results; cannot validate
    validator: Creds;
    validator2: Creds;
    clinician: Creds; // views results; the same user as `tech`
  };
  hasLabIdAction: boolean;
  hasBacteriology: boolean;
  hasRwandaListActions: boolean;
}

export interface PihappsWorkerOptions {
  pihappsConfig: {
    // Describe the site by asking the server (discoverSite() in discover.ts: the server and harness user from the environment, the identifier and session
    // location from the server) instead of pihemr's `siteConfig: { getSite }`. For running the specs from the pihapps module itself.
    discoverSite?: boolean;
  };
}

export function buildInstance(site: SiteSettings, lab: LabSiteSettings, features: LabFeatures): Instance {
  return {
    ...lab,
    baseURL: site.api.baseUrl,
    sessionLocation: site.sessionLocationUuid,
    orderLocation: site.sessionLocationUuid,
    identifierType: site.patientIdentifier.typeUuid,
    identifierSource: site.patientIdentifier.sourceUuid,
    users: {
      admin: { username: site.api.username, password: site.api.password },
      tech: TEST_USERS.tech,
      validator: TEST_USERS.validator,
      validator2: TEST_USERS.validator2,
      clinician: TEST_USERS.tech,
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
