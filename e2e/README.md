# pihapps end-to-end tests

Preliminary Playwright suite for the pihapps lab features: results entry, optional result validation, the Lab ID
page, and the result editor/renderer plug-in points (with Rwanda's bacteriology editor). The specs live here and
run two ways, as pihemr's form specs do:

- **From this module**, against a running server of a site that uses pihapps (Sierra Leone, Rwanda or Haiti): see
  *Running from the module*.
- **From a distribution's own suite** (zl-emr, pihsl-emr, ...): the distribution includes the specs with one line and
  describes its site in its own repo: see *Running from a distribution*.

Which specs apply to a site is not a list kept per site: each spec asks the server what it has (see *What applies to
a site*) and skips, printing why, when the server lacks it.

**Run it only against test servers with synthetic data.** The tests create patients, orders and users, and switch
the global property `pihapps.labs.requireResultValidation` while they run (the site's default is restored afterwards).
Packaging and publishing this as an npm package (`@pih/pihapps-e2e`) is a later step; until then a distribution links
it with `file:`.

## Layout

| Path | Contents |
|---|---|
| `src/specs/` | The specs, one file per section: A entry (validation off), B Lab ID page, C–E validation on, F bacteriology (Rwanda), G Rwanda configuration, I stale pages, J validation off. `TEST-CASES.md` lists the cases; each test is named after its case id |
| `src/site.ts` | The types a site is described with (`LabSiteSettings`), and what the specs read as `inst`. Loads no Playwright code, so a distribution's config can import it |
| `src/features.ts` | The probes (what the server has) and `skipTest()`, which skips and prints the reason |
| `src/fixtures/test.ts` | `test` (extends pihemr's, from `@pih/pihemr-e2e`) and `withValidation(on)`; creates the test users and restores the validation default |
| `src/rest.ts`, `src/pages.ts` | REST helpers (patients, orders, specimen collection, stored obs and events), page helpers |
| `src/include-specs.ts` | `includeSpecs()`, which registers the specs in the file that calls it |
| `lib/instances.ts` | The sites this module can run against by itself (`sierra-leone`, `haiti`, `liberia`, `rwanda`): server-independent data. Not part of what a distribution imports |
| `playwright.config.ts`, `specs/pihapps.spec.ts` | The run from this module |
| `run-matrix.sh` | Runs a site with the "Enter results by Lab ID" action configured, then removed (needs a restart each time) |

Case H (migration at startup) is not automated.

## What applies to a site

The site's **data** (the metadata the tests order and enter results with, its users) is `LabSiteSettings`; the
site's server, harness user, identifier and session location are pihemr's `SiteSettings`. Whether the site **has a
feature** is asked of the server once per worker:

| Feature | How the specs find out | What skips without it |
|---|---|---|
| pihapps installed | `GET ws/rest/v1/pihapps/config` answers 404 | every spec |
| "Enter results by Lab ID" action | appframework `enabled_extensions.json` of the lab order list's patient actions | the test takes the page by URL instead (B cases) |
| Result editors (bacteriology) | appframework extensions of the result editors point | section F |
| Rwanda list actions | the `rwandaemr.lab.printResults` patient action | section G |

A probe that cannot tell (wrong credentials, a server error) fails the run instead of skipping. Cases a site cannot
run for its own reasons (a database that blocks, a user it lacks) are data: `knownIssues` or a missing user in the
site's `LabSiteSettings`. A skipped test prints the reason, in the terminal and in the VS Code Testing panel.

The specs change one setting of the whole server, so they never run at the same time: `includeSpecs()` keeps them in
order in one worker, whatever `fullyParallel` and `--workers` say. Specs in other files of a distribution's suite still
run in parallel on the other workers.

## Prerequisites

- Node.js 20 or later, then in this directory:

  ```
  npm ci
  npx playwright install chromium
  ```

- A running server for the site, built with the pihapps (and, for Rwanda, rwandaemr) version under test, and the
  harness user (`admin`, password `Admin123` or `E2E_USER_ADMIN_PASSWORD`). It has to be able to create users with the
  roles in `testUsers` (a superuser can): otherwise create those users by hand, with the password in the settings.
  - **Sierra Leone**: the pihsl-emr distribution with the `partnersinhealth/pihsl-emr-seed-sierraleone` seed, e.g.
    with `pihx` (openmrs-contrib-distro-tools). Config `sierraLeone,sierraLeone-kgh,sierraLeone-kgh-ci`.
  - **Haiti**: the zl-emr distribution with the `partnersinhealth/zl-emr-seed-haiti` seed, as in zl-emr's
    smoke-test workflow.
  - **Liberia**: the pihliberia-emr distribution with the `partnersinhealth/pihliberia-emr-seed-liberia` seed, config `liberia,liberia-harper,liberia-harper-jjd-ci`.
  - **Rwanda**: there is no seed image yet. The suite was run against the Butaro configuration of
    openmrs-distro-rwandaemr on a metadata-only database. On builds from rwandaemr `RHIP-INTEGRATION`, logins can
    fail after a restart unless Anonymous has the `Get Global Properties` privilege (a known rwandaemr issue).
    The bacteriology concepts must be loaded and the exams added to `laboratorymanagement.currentLabRequestFormConceptIDs`.
    Set `E2E_PATIENT_IDENTIFIER_SOURCE_UUID` to the idgen source of its patient identifier type.
- The concepts, locations and other metadata the tests use are listed per site in `lib/instances.ts`.

## Running from the module

Copy `example.env` to `.env` and name the site and the server:

```
E2E_SITE=sierra-leone
E2E_BASE_URL=http://localhost:8080/openmrs
```

```
npx playwright test
npx playwright test -g "B3"       # tests whose name matches
npx playwright test --ui          # interactive UI mode
```

| Variable | Meaning | Default |
|---|---|---|
| `E2E_SITE` | The site the server is: `sierra-leone`, `haiti`, `liberia` or `rwanda` | (required) |
| `E2E_BASE_URL` | Server URL | `http://localhost:8080/openmrs` |
| `E2E_USER_ADMIN_USERNAME`, `E2E_USER_ADMIN_PASSWORD` | The harness user | `admin`, `Admin123` |
| `E2E_PATIENT_IDENTIFIER_SOURCE_UUID` | Rwanda only: the idgen source of the patient identifier | |
| `E2E_TIMEOUT_FACTOR` | Multiplies the test, expect and action timeouts (slow server) | 1 |

The run goes to one site at a time. The server of the run has to be that site: the run stops if the site's session
location is not on it.

### Lab ID action on and off

The "Enter results by Lab ID" patient action is appframework configuration, read at startup. `run-matrix.sh` adds or
removes it in the server's `openmrs_config/appframework` directory, restarts the server, and runs the suite each way:

```
E2E_SITE=haiti E2E_APPFRAMEWORK_DIR=/path/to/openmrs_config/appframework \
  E2E_RESTART_CMD='docker restart my-openmrs' ./run-matrix.sh
```

The reports go to `playwright-report-labid-on` and `playwright-report-labid-off`. The directory is restored at the end.
The specs ask the server whether the action is configured, so they follow the change.

## Running from a distribution

In the distribution's `e2e/` (zl-emr and pihsl-emr do this):

1. Depend on the package (`"@pih/pihapps-e2e": "file:<path to this module's e2e>"` until it is published) and map
   pihemr's package to the distribution's own copy in `tsconfig.json` `paths`, next to `@playwright/test`:
   `"@pih/pihemr-e2e": ["./node_modules/@pih/pihemr-e2e"]` and `"@pih/pihemr-e2e/*": ["./node_modules/@pih/pihemr-e2e/*"]`.
2. Describe the site's lab data in `core/lab-site.ts`: `export const getLabSite = (): LabSiteSettings => ({ ... })`, typed from
   `@pih/pihapps-e2e/src/site`. Copy the entry of the site from `lib/instances.ts` here.
3. In `playwright.config.ts` add `pihappsConfig: { getLabSite }` to `use` (next to pihemr's `siteConfig: { getSite }`), and
   `PihappsWorkerOptions` to the config's type.
4. Add `e2e/specs/shared/pihapps.spec.ts`:

   ```ts
   import { includeSpecs } from '@pih/pihapps-e2e/src/include-specs';
   includeSpecs();   // or includeSpecs({ except: ['f-bacteriology'] })
   ```

Run only the lab specs with `npx playwright test specs/shared/pihapps.spec.ts`. The harness user of the distribution's
`.env` creates the test users, so it has to be able to give them their roles (a superuser can).

## Results

```
npx playwright show-report                       # or playwright-report-labid-on / -off
npx playwright show-trace test-results/<test>/trace.zip
```

Every test records a trace and screenshots; the report links to them. The trace viewer steps through each action with
the page before and after, the network calls and the console.

## Users

The first run creates these when missing (password `E2eTest123`), each with a provider:

| Site | Users |
|---|---|
| Sierra Leone, Haiti, Liberia | `e2e_labtech` (labTech), `e2e_validator2` (System Developer, a second validator for the stale page cases) |
| Rwanda | `e2e_labtech`, `e2e_validator` (both System Developer, so separation of duties is what stops self-validation) |

On Sierra Leone, Haiti and Liberia no role has `Task: pihapps.labs.validateResults`, so `admin` validates.
