import { request, type TestInfo } from '@playwright/test';
import type { SiteSettings } from '@pih/pihemr-e2e/src/site';
import { NO_STORAGE_STATE, type LabFeatures } from './site';

// Which specs apply to a site is not a list kept per site: the specs ask the server what it has. The features of a site are appframework
// configuration (the extensions the lab pages offer) and the modules that plug into pihapps, and the server reports them:
//   GET <context>/module/appframework/enabled_extensions.json?extensionPointId=<point>   the extensions of a point that the user may use
//   GET <context>/ws/rest/v1/pihapps/config                                               404 when pihapps is not installed
// A probe that cannot tell (a login redirect, a server error) throws: a spec that skips because the probe failed would hide a broken run.

const PATIENT_GROUP_ACTIONS = 'org.openmrs.module.pihapps.labOrderList.patientGroupActions';
const RESULT_EDITORS = 'org.openmrs.module.pihapps.labResults.resultEditors';

interface ExtensionInfo {
  id: string;
  extensionParams?: { jsFunction?: string };
}

export async function probeFeatures(site: SiteSettings): Promise<LabFeatures> {
  const authorization = 'Basic ' + Buffer.from(`${site.api.username}:${site.api.password}`).toString('base64');
  // One request per context, so that no session cookie is carried from one request to the next: once a REST call has opened a session (without a
  // location), the appframework servlet answers the next request with a redirect to the login page. The Basic header alone is accepted.
  const get = async (path: string) => {
    const api = await request.newContext({
      baseURL: site.api.baseUrl + '/',
      extraHTTPHeaders: { Authorization: authorization },
      storageState: NO_STORAGE_STATE,
      maxRedirects: 0, // a bad login answers with a redirect to the login page, which must not be mistaken for "no extensions"
    });
    try {
      const res = await api.get(path);
      return { status: res.status(), body: await res.json().catch(() => undefined) };
    } finally {
      await api.dispose();
    }
  };
  const config = await get('ws/rest/v1/pihapps/config');
  if (config.status === 404) {
    return { pihapps: false, labIdAction: false, resultEditors: false, rwandaListActions: false };
  }
  if (config.status !== 200) {
    throw new Error(`Cannot tell whether pihapps is installed on ${site.api.baseUrl}: GET pihapps/config answered HTTP ${config.status} (credentials?)`);
  }
  const extensions = async (point: string): Promise<ExtensionInfo[]> => {
    const res = await get(`module/appframework/enabled_extensions.json?extensionPointId=${encodeURIComponent(point)}`);
    if (res.status !== 200 || !Array.isArray(res.body)) {
      throw new Error(`Cannot read the extensions of ${point} on ${site.api.baseUrl}: HTTP ${res.status}, not a JSON list`);
    }
    return res.body as ExtensionInfo[];
  };
  const actions = await extensions(PATIENT_GROUP_ACTIONS);
  const editors = await extensions(RESULT_EDITORS);
  return {
    pihapps: true,
    labIdAction: actions.some((e) => e.id.endsWith('.lab.enterResults') || e.extensionParams?.jsFunction === 'pihappsLabEnterResults'),
    resultEditors: editors.length > 0,
    rwandaListActions: actions.some((e) => e.id === 'rwandaemr.lab.printResults'),
  };
}

// Skips the running test and says why. The test has to run for the reason to be seen: a test declared as skipped reports no output, in the VS Code
// extension as well as in the terminal (see pihemr's includeSpecs). The reason is also the skip's annotation in the report.
export function skipTest(testInfo: TestInfo, reason: string): void {
  console.log(reason);
  testInfo.skip(true, reason);
}

export const NO_PIHAPPS = 'not run: the pihapps module is not installed on this server';
export const NO_BACTERIOLOGY =
  'not run: no result editor is configured on this server (the bacteriology editor is registered by rwandaemr and its distro, Rwanda only)';
export const NO_RWANDA_LIST_ACTIONS = 'not run: this server does not configure the Rwanda lab order list actions (rwandaemr.lab.printResults)';
