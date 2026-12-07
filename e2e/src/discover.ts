import type { SiteSettings } from '@pih/pihemr-e2e/src/site';
import { RestClient, must } from './rest';
import type { LabSiteSettings, NumericTest } from './site';

// The specs need to know what the server they run against has: the lab order type and encounter types, the concepts to order and enter results for, the
// patient identifier. None of it is configured per site: it is read from the server, which says it in the pihapps configuration
// (GET ws/rest/v1/pihapps/config, the global properties resolved to metadata) and in the concepts (their reference ranges).
//
//   discoverSite()     the server and harness user from the environment, and the identifier and session location found on the server. For running the specs
//                      from the pihapps module; a distribution describes its site itself (pihemr's `siteConfig: { getSite }`).
//   discoverLabSite()  what the lab specs need beyond that: see LabSiteSettings.
//
// A missing setting throws, saying what is missing: a server without a lab order type has not been set up for the lab features, and every test would fail in
// a confusing way.

const DEFAULT_URL = 'http://localhost:8080/openmrs';

const RANGE_REP = 'hiNormal,hiAbsolute,hiCritical,lowNormal,lowAbsolute,lowCritical';

// pihapps is not installed: the specs skip, saying so (features.ts), and need nothing else from the site
const NOT_INSTALLED = '';

export async function discoverSite(env: NodeJS.ProcessEnv = process.env): Promise<SiteSettings> {
  const api = {
    baseUrl: (env.E2E_BASE_URL ?? DEFAULT_URL).replace(/\/+$/, ''),
    username: env.E2E_USER_ADMIN_USERNAME ?? 'admin',
    password: env.E2E_USER_ADMIN_PASSWORD ?? 'Admin123',
  };
  // Nothing here creates a patient, so the client needs no more of the site than the server
  const client = new RestClient(api.baseUrl, api, { api } as SiteSettings);
  const config = await client.call('GET', 'pihapps/config?v=custom:(primaryIdentifierType:(uuid,name))');
  if (config.status === 404) {
    return { api, patientIdentifier: { typeUuid: NOT_INSTALLED, sourceUuid: NOT_INSTALLED }, visitLocationUuid: NOT_INSTALLED, sessionLocationUuid: NOT_INSTALLED };
  }
  const identifierType = must(config, `GET pihapps/config on ${api.baseUrl} (credentials?)`).primaryIdentifierType;
  if (!identifierType?.uuid) {
    throw new Error(`${api.baseUrl} has no primary patient identifier type (emrapi.primaryIdentifierType): the specs cannot create patients`);
  }
  const sources: any[] = await client.getAll('idgen/identifiersource?v=custom:(uuid,name,retired,identifierType:(uuid))');
  const source = sources.find((s) => !s.retired && s.identifierType?.uuid === identifierType.uuid);
  if (!source) {
    throw new Error(`${api.baseUrl} has no idgen identifier source for the identifier type ${identifierType.name} (${identifierType.uuid}): the specs cannot create patients`);
  }
  const locations: any[] = (await client.get('location?tag=' + encodeURIComponent('Login Location') + '&v=custom:(uuid,name)&limit=1')).results;
  if (!locations.length) {
    throw new Error(`${api.baseUrl} has no location tagged "Login Location": the specs have nowhere to log in at`);
  }
  // The lab specs do not use visits, so the visit location is the session location
  return {
    api,
    patientIdentifier: { typeUuid: identifierType.uuid, sourceUuid: source.uuid },
    visitLocationUuid: locations[0].uuid,
    sessionLocationUuid: locations[0].uuid,
  };
}

// ---- the lab metadata ----

interface Range {
  lowAbsolute: number | null;
  lowCritical: number | null;
  lowNormal: number | null;
  hiNormal: number | null;
  hiCritical: number | null;
  hiAbsolute: number | null;
}

interface ConceptInfo {
  uuid: string;
  display: string;
  datatype: { name: string };
  allowDecimal: boolean;
  setMembers: { uuid: string }[];
}

const CONFIG_REP =
  'custom:(labOrderConfig:(requireResultValidation,labTestOrderType:(uuid),labOrderEncounterType:(uuid),labOrderEncounterRole:(uuid),defaultCareSetting:(uuid),' +
  'specimenCollectionEncounterType:(uuid),labIdentifierConcept:(uuid),testOrderNumberQuestion:(uuid),availableLabTestsByCategory:(category:(uuid),labTests:(uuid))))';

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * `n` different values inside the normal range, as strings. With decimals each has a decimal part (so that it is not mistaken for another number on a page);
 * without, they are whole numbers. Null when the range has no room for them.
 */
function normalValues(range: Range, allowDecimal: boolean, n: number): string[] | null {
  const lo = range.lowNormal;
  const hi = range.hiNormal;
  if (lo == null || hi == null || !(lo < hi)) {
    return null;
  }
  const values: number[] = [];
  for (let i = 0; i < n; i++) {
    const fraction = n === 1 ? 0.43 : 0.17 + (i * 0.66) / (n - 1);
    let v = lo + (hi - lo) * fraction;
    if (allowDecimal) {
      v = round2(v);
      if (Number.isInteger(v)) {
        v = round2(v + 0.01);
      }
    } else {
      v = Math.round(v);
    }
    if (v >= lo && v <= hi && !values.includes(v)) {
      values.push(v);
    }
  }
  return values.length === n ? values.map(String) : null;
}

/** The values to test a numeric field with, from its ranges; null when the ranges do not leave room for them (or are missing). */
function planNumeric(uuid: string, range: Range, allowDecimal: boolean): NumericTest | null {
  const { lowAbsolute: la, lowCritical: lc, lowNormal: ln, hiNormal: hn, hiCritical: hc, hiAbsolute: ha } = range;
  // Decimals: the values must not be mistaken for other text on a page, which a whole number can be
  if (!allowDecimal || la == null || lc == null || ln == null || hn == null || !(la < lc && lc < ln && ln < hn)) {
    return null;
  }
  const upper = [hc, ha].filter((x): x is number => x != null);
  if ((hc != null && !(hn < hc)) || (ha != null && !(hn < ha)) || (hc != null && ha != null && !(hc <= ha))) {
    return null;
  }
  const values = normalValues(range, true, 6);
  if (!values) {
    return null;
  }
  const critical = round2((la + lc) / 2);
  const abnormal = upper.length ? round2((hn + Math.min(...upper)) / 2) : round2(hn + Math.max(1, Math.abs(hn) * 0.1));
  if (!(critical >= la && critical < lc) || !(abnormal > hn && (hc == null || abnormal <= hc) && (ha == null || abnormal <= ha))) {
    return null;
  }
  return { uuid, values, normal: values[0], abnormal: String(abnormal), critical: String(critical), invalid: String(la - 1), minimum: String(la) };
}

// Runs fn over the items a few at a time (a server answers these in parallel, and there can be hundreds)
async function inChunks<T, R>(items: T[], fn: (item: T) => Promise<R>, size = 8): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

/**
 * Reads what the lab specs need from the server: the metadata of the pihapps configuration, and tests to order with values that suit their reference ranges.
 * The tests are chosen from the lab tests the server offers for ordering (the lab order entry categories), in the order it lists them, so a run chooses the
 * same ones every time: the first category with two numeric tests that have full ranges, and the first panel of numeric tests.
 *
 * `skip` is the E2E_SKIP setting: ids of the cases not to run (`B6`).
 */
export async function discoverLabSite(site: SiteSettings, skip: string | undefined = process.env.E2E_SKIP): Promise<LabSiteSettings> {
  const client = new RestClient(site.api.baseUrl, site.api, site);
  const where = ` (${site.api.baseUrl})`;
  const config = must(await client.call('GET', 'pihapps/config?v=' + CONFIG_REP), 'GET pihapps/config').labOrderConfig;
  const required = (property: string, global: string): string => {
    const uuid = config[property]?.uuid;
    if (!uuid) {
      throw new Error(`The server has no ${property}${where}: set the global property ${global}, which the lab features need`);
    }
    return uuid;
  };
  const settings = {
    orderType: required('labTestOrderType', 'pihapps.labs.labOrderType'),
    orderEncounterType: required('labOrderEncounterType', 'pihapps.labs.labOrderEncounterType'),
    orderEncounterRole: required('labOrderEncounterRole', 'pihapps.labs.labOrderEncounterRole'),
    careSetting: required('defaultCareSetting', 'a care setting named Outpatient'),
    specimenEncounterType: required('specimenCollectionEncounterType', 'pihapps.labs.specimenCollectionEncounterType'),
    labIdConcept: required('labIdentifierConcept', 'pihapps.labs.labIdentifierConcept'),
    orderNumberConcept: required('testOrderNumberQuestion', 'pihapps.labs.testOrderNumberConcept'),
  };
  const categories: { category: { uuid: string }; labTests: { uuid: string }[] }[] = config.availableLabTestsByCategory ?? [];
  const testUuids = categories.flatMap((c) => c.labTests.map((t) => t.uuid));
  if (!testUuids.length) {
    throw new Error(`The server offers no lab tests for ordering${where}: check pihapps.labs.labOrderablesConceptSet and the enabled tests`);
  }

  // Reference ranges depend on the patient (sex, age): ask for those of a patient like the ones the specs create
  const probe = await client.createPatient('Probe');
  const concepts = new Map<string, ConceptInfo>();
  const ranges = new Map<string, Range | null>();
  const conceptInfo = async (uuid: string): Promise<ConceptInfo> => {
    if (!concepts.has(uuid)) {
      concepts.set(uuid, await client.get(`concept/${uuid}?v=custom:(uuid,display,datatype:(name),allowDecimal,setMembers:(uuid))`));
    }
    return concepts.get(uuid)!;
  };
  const rangeOf = async (uuid: string): Promise<Range | null> => {
    if (!ranges.has(uuid)) {
      const found = (await client.get(`conceptreferencerange?patient=${probe.uuid}&concept=${uuid}&v=custom:(${RANGE_REP})`)).results;
      ranges.set(uuid, found.length ? found[0] : null);
    }
    return ranges.get(uuid)!;
  };
  const isNumeric = (c: ConceptInfo): boolean => c.datatype?.name === 'Numeric';
  await inChunks(testUuids, conceptInfo);

  // Two numeric tests of one category: the first with ranges to test flags with, the second with a normal value
  let numeric: NumericTest | undefined;
  let numeric2: { uuid: string; normal: string } | undefined;
  for (const { labTests } of categories) {
    const found: { uuid: string; range: Range; allowDecimal: boolean }[] = [];
    const numerics = labTests.map((t) => concepts.get(t.uuid)!).filter(isNumeric);
    await inChunks(numerics, (c) => rangeOf(c.uuid));
    for (const c of numerics) {
      const range = ranges.get(c.uuid);
      if (range) {
        found.push({ uuid: c.uuid, range, allowDecimal: c.allowDecimal });
      }
    }
    const first = found.map((f) => ({ f, plan: planNumeric(f.uuid, f.range, f.allowDecimal) })).find((x) => x.plan);
    const second = first && found.find((f) => f.uuid !== first.f.uuid && normalValues(f.range, f.allowDecimal, 1));
    if (first && second) {
      numeric = first.plan!;
      numeric2 = { uuid: second.uuid, normal: normalValues(second.range, second.allowDecimal, 1)![0] };
      break;
    }
  }
  if (!numeric || !numeric2) {
    throw new Error(
      `No category of the lab tests offered${where} has two numeric tests with reference ranges for the specs to use: one with decimals and normal, critical and ` +
        `absolute ranges (lowAbsolute < lowCritical < lowNormal < hiNormal), one with a normal range. The ranges are those of a female patient born 1990-05-05.`,
    );
  }

  // A panel of numeric tests, two of which have normal ranges and one of which can also be ordered on its own
  let panel: LabSiteSettings['panel'] | undefined;
  let panelMemberAloneValue = '';
  const orderable = new Set(testUuids);
  for (const uuid of testUuids) {
    const set = concepts.get(uuid)!;
    if (isNumeric(set) || set.setMembers.length < 2) {
      continue;
    }
    const members = (await inChunks(set.setMembers, (m) => conceptInfo(m.uuid))).filter(isNumeric);
    await inChunks(members, (m) => rangeOf(m.uuid));
    const usable = members.filter((m) => ranges.get(m.uuid) && normalValues(ranges.get(m.uuid)!, m.allowDecimal, 2));
    const m2 = usable.find((m) => orderable.has(m.uuid) && usable.some((x) => x.uuid !== m.uuid));
    const m1 = m2 && usable.find((m) => m.uuid !== m2.uuid);
    const alone = m2 && normalValues(ranges.get(m2.uuid)!, m2.allowDecimal, 3);
    if (m1 && m2 && alone) {
      const own = normalValues(ranges.get(m1.uuid)!, m1.allowDecimal, 2)!;
      panel = {
        uuid,
        members: [
          { uuid: m1.uuid, value: own[0], value2: own[1] },
          { uuid: m2.uuid, value: alone[0], value2: alone[1] },
        ],
      };
      panelMemberAloneValue = alone[2];
      break;
    }
  }
  if (!panel) {
    throw new Error(
      `No panel among the lab tests offered${where} has two numeric members with normal ranges, one of which can be ordered on its own: the specs use one ` +
        'to check that results stay in their panel group',
    );
  }

  const knownIssues: Record<string, string> = {};
  for (const id of (skip ?? '').split(/[\s,]+/).filter(Boolean)) {
    knownIssues[id] = `not run: ${id} is in E2E_SKIP`;
  }
  console.log(
    `[discover] ${site.api.baseUrl}: numeric ${concepts.get(numeric.uuid)!.display}, ${concepts.get(numeric2.uuid)!.display}; panel ${concepts.get(panel.uuid)!.display} ` +
      `(${panel.members.map((m) => concepts.get(m.uuid)!.display).join(', ')})`,
  );
  return {
    validationDefault: !!config.requireResultValidation,
    ...settings,
    numeric,
    numeric2,
    panel,
    panelMemberAlone: panel.members[1].uuid,
    panelMemberAloneValue,
    knownIssues,
  };
}
