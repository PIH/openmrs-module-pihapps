import * as dotenv from 'dotenv';
import * as path from 'path';
import type { SiteSettings } from '@pih/pihemr-e2e/src/site';
import type { Creds, LabSiteSettings, TestUser } from '../src/site';

// The sites that the specs can be run against from the pihapps module itself (see README.md, "Running"): `E2E_SITE` in `.env` names one, and
// `E2E_BASE_URL` its server. This file is not part of the package that a distribution imports: a distribution describes its own site in its own repo
// (core/lab-site.ts) and includes the specs with `includeSpecs()`. The entries here are the same data, so that the specs can also be run from here, and
// so that Rwanda, which has no suite of its own, has a place for its settings.
//
// Run only against test instances with synthetic data: the tests create patients, orders and users, and change pihapps.labs.requireResultValidation
// while they run.

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const DEFAULT_URL = 'http://localhost:8080/openmrs';

const PASSWORD = 'E2eTest123';
const u = (username: string, ...roles: string[]): TestUser => ({ username, password: PASSWORD, roles });
const creds = (user: TestUser): Creds => ({ username: user.username, password: user.password });

interface SiteEntry {
  // What pihemr's SiteSettings holds. The server and the harness user come from `.env`, see `apiSettings`.
  site: Omit<SiteSettings, 'api'>;
  lab: LabSiteSettings;
}

const apiSettings = (): SiteSettings['api'] => ({
  baseUrl: (process.env.E2E_BASE_URL ?? DEFAULT_URL).replace(/\/+$/, ''),
  username: process.env.E2E_USER_ADMIN_USERNAME ?? 'admin',
  password: process.env.E2E_USER_ADMIN_PASSWORD ?? 'Admin123',
});

const labTech = u('e2e_labtech', 'Application Role: labTech', 'Privilege Level: Full');
const validator2 = u('e2e_validator2', 'System Developer');

const SIERRA_LEONE: SiteEntry = {
  site: {
    patientIdentifier: { typeUuid: 'c09a1d24-7162-11eb-8aa6-0242ac110002', sourceUuid: '809b23e3-7162-11eb-8aa6-0242ac110002' },
    visitLocationUuid: '2bcb9215-8cd6-11eb-b7be-0242ac110002', // the lab specs do not use visits
    sessionLocationUuid: '2bcb9215-8cd6-11eb-b7be-0242ac110002',
  },
  lab: {
    validationDefault: false,
    testUsers: [labTech, validator2],
    users: {
      tech: creds(labTech),
      // No Sierra Leone role has "Task: pihapps.labs.validateResults": only admin (superuser) can validate
      validator: 'admin',
      validator2: creds(validator2),
      clinician: creds(labTech),
      noPriv: creds(labTech),
    },
    techHasValidatePrivilege: false,
    orderEncounterType: 'b3a0e3ad-b80c-4f3f-9626-ace1ced7e2dd',
    orderEncounterRole: 'c458d78e-8374-4767-ad58-9f8fe276e01c',
    specimenEncounterType: '39C09928-0CAB-4DBA-8E48-39C631FA4286',
    careSetting: '6f0c9a92-6f24-11e3-af88-005056821db0',
    orderType: '52a447d3-a64a-11e3-9aeb-50e549534c5e',
    // No `orderer`: the harness looks up the provider of the harness user, which every server has (a provider uuid of one server is unknown to another)
    labIdConcept: '162086AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    orderNumberConcept: '393dec41-2fb5-428f-acfa-36ea85da6666',
    numeric: { uuid: '3ccc7158-26fe-102b-80cb-0017a47871b2', name: /Hemoglobin|HGB/i, normal: '13', abnormal: '25', critical: '5', invalid: '-1', minimum: '0' },
    numeric2: { uuid: '3cd69a98-26fe-102b-80cb-0017a47871b2', name: /Hematocrit|HCT/i, normal: '40' },
    panel: {
      uuid: '68da7da7-5b09-4689-921a-fc1e5402033f',
      name: /CHEM8/i,
      members: [
        { uuid: '3cd76b58-26fe-102b-80cb-0017a47871b2', value: '145', value2: '147' }, // sodium
        { uuid: '3cd76ce8-26fe-102b-80cb-0017a47871b2', value: '4.1', value2: '4.5' }, // potassium
      ],
    },
    panelMemberAlone: '3ccc7158-26fe-102b-80cb-0017a47871b2', // Hemoglobin, a CHEM8+ member
  },
};

const rwandaUsers = { tech: u('e2e_labtech', 'System Developer'), validator: u('e2e_validator', 'System Developer') };

const RWANDA: SiteEntry = {
  site: {
    patientIdentifier: {
      typeUuid: 'b9e6d544-a1f7-4db6-a107-1f56c511d145',
      // The idgen source that issues that identifier type on the Rwanda server (GET idgen/identifiersource). Not known to this repo: set it in .env.
      sourceUuid: process.env.E2E_PATIENT_IDENTIFIER_SOURCE_UUID ?? '',
    },
    visitLocationUuid: '320a7c98-78f3-4e6b-9f0c-1a520eef44c1', // the lab specs do not use visits
    sessionLocationUuid: '320a7c98-78f3-4e6b-9f0c-1a520eef44c1',
  },
  lab: {
    validationDefault: true,
    testUsers: [rwandaUsers.tech, rwandaUsers.validator],
    users: {
      tech: creds(rwandaUsers.tech),
      validator: creds(rwandaUsers.validator),
      validator2: 'admin',
      clinician: 'admin',
    },
    techHasValidatePrivilege: true, // both Rwanda test users are System Developer
    orderEncounterType: '4d912ae2-26fe-102b-80cb-0017a47871b2',
    orderEncounterRole: '240b26f9-dd88-4172-823d-4a8bfeb7841f',
    specimenEncounterType: '082e1261-cbd6-48a1-9300-51f0ab9ef489',
    orderType: '52a447d3-a64a-11e3-9aeb-50e549534c5e',
    orderer: '50a86e5b-b3ae-4620-ae8f-d8af500f97e6',
    labIdConcept: '162086AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    orderNumberConcept: '393dec41-2fb5-428f-acfa-36ea85da6666',
    // SERUM CREATININE: normal 10-120, critical <1 or >1000, absolute 0-2000
    numeric: { uuid: '3cd4374e-26fe-102b-80cb-0017a47871b2', name: /CREATININE/i, normal: '80', abnormal: '150', critical: '0.5', invalid: '-1', minimum: '0' },
    numeric2: { uuid: '3cd76ce8-26fe-102b-80cb-0017a47871b2', name: /POTASSIUM/i, normal: '4' },
    panel: {
      uuid: '3cd6a0e2-26fe-102b-80cb-0017a47871b2',
      name: /COMPLETE BLOOD COUNT/i,
      members: [
        { uuid: '3cd2a906-26fe-102b-80cb-0017a47871b2', value: '6', value2: '7' }, // WBC
        { uuid: '3cd69a98-26fe-102b-80cb-0017a47871b2', value: '40', value2: '42' }, // HCT
      ],
    },
    panelMemberAlone: '3ccc7158-26fe-102b-80cb-0017a47871b2', // HEMOGLOBIN, a CBC member
    knownIssues: {
      B6:
        'Environment: on the Rwanda copy one encounter with 101 orders keeps a database transaction open for many minutes (billing of each order) ' +
        'and blocks every login meanwhile; tested on Sierra Leone and Haiti',
    },
  },
};

const HAITI: SiteEntry = {
  site: {
    patientIdentifier: { typeUuid: 'a541af1e-105c-40bf-b345-ba1fd6a59b85', sourceUuid: '52250ca2-d25f-11e4-8dbf-54ee7513a7ff' },
    visitLocationUuid: '730ad64b-a2cd-40f7-91ac-ecc8fabf9f3e', // the lab specs do not use visits
    sessionLocationUuid: '730ad64b-a2cd-40f7-91ac-ecc8fabf9f3e', // CDI Klinik Eksten Jeneral Laboratwa
  },
  lab: {
    validationDefault: false,
    testUsers: [labTech, validator2],
    users: {
      tech: creds(labTech),
      // As on Sierra Leone, no Haiti role has "Task: pihapps.labs.validateResults": only admin can validate
      validator: 'admin',
      validator2: creds(validator2),
      clinician: 'admin',
    },
    techHasValidatePrivilege: false,
    orderEncounterType: 'b3a0e3ad-b80c-4f3f-9626-ace1ced7e2dd',
    orderEncounterRole: 'c458d78e-8374-4767-ad58-9f8fe276e01c',
    specimenEncounterType: '39C09928-0CAB-4DBA-8E48-39C631FA4286',
    careSetting: '6f0c9a92-6f24-11e3-af88-005056821db0',
    orderType: '52a447d3-a64a-11e3-9aeb-50e549534c5e',
    labIdConcept: '162086AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    orderNumberConcept: '393dec41-2fb5-428f-acfa-36ea85da6666',
    numeric: { uuid: '3ccc7158-26fe-102b-80cb-0017a47871b2', name: /Hemoglobin|HGB/i, normal: '13', abnormal: '25', critical: '5', invalid: '-1', minimum: '0' },
    numeric2: { uuid: '3cd69a98-26fe-102b-80cb-0017a47871b2', name: /Hematocrit|HCT/i, normal: '40' },
    panel: {
      uuid: '3cecf068-26fe-102b-80cb-0017a47871b2',
      name: /Electrolytes/i,
      members: [
        { uuid: '3cd76b58-26fe-102b-80cb-0017a47871b2', value: '145', value2: '147' }, // sodium
        { uuid: '3cd76ce8-26fe-102b-80cb-0017a47871b2', value: '4.1', value2: '4.5' }, // potassium
      ],
    },
    panelMemberAlone: '3cd76ce8-26fe-102b-80cb-0017a47871b2', // Serum potassium, an electrolytes panel member
  },
};

const LIBERIA: SiteEntry = {
  site: {
    patientIdentifier: { typeUuid: '0bc545e0-f401-11e4-b939-0800200c9a66', sourceUuid: '06817a00-f405-11e4-b939-0800200c9a66' }, // Liberia EMR ID
    visitLocationUuid: '5af1ffcd-5178-11ea-a500-645d86728797', // Health Facility; the lab specs do not use visits
    sessionLocationUuid: 'b7cfea60-5179-11ea-a500-645d86728797', // NCD Clinic
  },
  // The lab data is the shared PIH metadata, the same as Haiti's (checked on the Liberia CI server: the encounter types, the order type, the concepts, the
  // Electrolytes panel and the roles exist there). pihliberia-emr keeps its own copy in e2e/core/lab-site.ts.
  lab: HAITI.lab,
};

export const SITES: Record<string, SiteEntry> = { 'sierra-leone': SIERRA_LEONE, rwanda: RWANDA, haiti: HAITI, liberia: LIBERIA };

const entry = (): SiteEntry => {
  const key = process.env.E2E_SITE;
  if (!key || !SITES[key]) {
    throw new Error(`E2E_SITE is ${key ? `"${key}", which is not a site` : 'not set'}: set it in .env (see example.env) to one of ${Object.keys(SITES).join(', ')}`);
  }
  return SITES[key];
};

/** The site `E2E_SITE` names, with the server and the harness user from `.env`. Read when a worker first needs it. */
export const getSite = (): SiteSettings => {
  const { site } = entry();
  if (!site.patientIdentifier.sourceUuid) {
    throw new Error(
      `No idgen identifier source for the patient identifier type of ${process.env.E2E_SITE}: set E2E_PATIENT_IDENTIFIER_SOURCE_UUID in .env ` +
        '(GET idgen/identifiersource on the server lists the sources)',
    );
  }
  return { api: apiSettings(), ...site };
};

export const getLabSite = (): LabSiteSettings => entry().lab;
