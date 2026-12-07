# pihapps end-to-end tests

Preliminary Playwright suite for the pihapps lab features: results entry, optional result validation, the Lab ID
page, and the result editor/renderer plug-in points (with Rwanda's bacteriology editor). The specs live here and
run two ways, as pihemr's form specs do:

- **From this module**, against a running server that uses pihapps (Sierra Leone, Rwanda, Haiti, Liberia, ...): see
  *Running from the module*.
- **From a distribution's own suite** (zl-emr, pihsl-emr, ...): the distribution includes the specs with one line: see
  *Running from a distribution*.

Nothing describes the server to the specs: they read the metadata they order and enter results with (the lab order type
and encounter types, the tests and their reference ranges, the patient identifier) from the server itself. See *What
the specs read from the server*.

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
| `src/site.ts` | The types of what the specs read as `inst` (`LabSiteSettings`, `Instance`) and the test users. Loads no Playwright code, so a distribution's config can import it |
| `src/discover.ts` | `discoverLabSite()`, which reads the lab metadata from the server, and `discoverSite()`, which describes the server for runs from this module |
| `src/features.ts` | The probes (what the server has) and `skipTest()`, which skips and prints the reason |
| `src/fixtures/test.ts` | `test` (extends pihemr's, from `@pih/pihemr-e2e`) and `withValidation(on)`; creates the test users and restores the validation default |
| `src/rest.ts`, `src/pages.ts` | REST helpers (patients, orders, specimen collection, stored obs and events), page helpers |
| `src/include-specs.ts` | `includeSpecs()`, which registers the specs in the file that calls it |
| `playwright.config.ts`, `specs/pihapps.spec.ts` | The run from this module |
| `run-matrix.sh` | Runs a site with the "Enter results by Lab ID" action configured, then removed (needs a restart each time) |

Case H (migration at startup) is not automated.

## What the specs read from the server

Once per worker, before its first test, `discoverLabSite()` asks the server (as the harness user):

| What | Where it comes from |
|---|---|
| Lab order type, order and specimen collection encounter types, order encounter role, care setting, Lab ID and order number concepts | `GET ws/rest/v1/pihapps/config` (`labOrderConfig`: the pihapps global properties, resolved) |
| `pihapps.labs.requireResultValidation` at the start of the run | the same; the specs put it back after every test that changes it |
| Two numeric tests of one category, and the values to enter (normal, abnormal, critical, invalid, the minimum) | the lab tests the server offers for ordering (`availableLabTestsByCategory`), and each one's reference range from `conceptreferencerange` for a patient like the ones the specs create (female, born 1990-05-05) |
| A panel of numeric tests | the same tests: a concept set with two numeric members that have normal ranges, one of which can also be ordered on its own |
| Patient identifier type and idgen source, session location (runs from this module) | `pihapps/config`'s primary identifier type, `idgen/identifiersource`, the first location tagged Login Location |

The tests are chosen in the order the server lists them, so a run uses the same ones every time, and the choice is printed at the
start (`[discover] ...`). A server where nothing qualifies (no category with two numeric tests that have reference
ranges, no panel of them) fails the run, saying what is missing. A setting the lab features need and the server lacks (no lab
order type) fails it too.

The users are the same on every server (see *Users*). Cases a server cannot run for its own reasons (a database that
blocks) are named in `E2E_SKIP` (`E2E_SKIP=B6`).

## What applies to a server

The specs also ask the server whether it **has a feature**, once per worker:

| Feature | How the specs find out | What skips without it |
|---|---|---|
| pihapps installed | `GET ws/rest/v1/pihapps/config` answers 404 | every spec |
| "Enter results by Lab ID" action | appframework `enabled_extensions.json` of the lab order list's patient actions | the test takes the page by URL instead (B cases) |
| Result editors (bacteriology) | appframework extensions of the result editors point | section F |
| Rwanda list actions | the `rwandaemr.lab.printResults` patient action | section G |

A probe that cannot tell (wrong credentials, a server error) fails the run instead of skipping. A skipped test prints
the reason, in the terminal and in the VS Code Testing panel.

The specs change one setting of the whole server, so they never run at the same time: `includeSpecs()` keeps them in
order in one worker, whatever `fullyParallel` and `--workers` say. Specs in other files of a distribution's suite still
run in parallel on the other workers.

## Prerequisites

- Node.js 20 or later, then in this directory:

  ```
  npm ci
  npx playwright install chromium
  ```

- A running server, built with the pihapps (and, for Rwanda, rwandaemr) version under test, and the harness user
  (`admin`, password `Admin123` or `E2E_USER_ADMIN_PASSWORD`). It has to be able to create the test users and their roles
  (a superuser can): otherwise create them by hand (see *Users*). For example:
  - **Sierra Leone**: the pihsl-emr distribution with the `partnersinhealth/pihsl-emr-seed-sierraleone` seed, e.g.
    with `pihx` (openmrs-contrib-distro-tools). Config `sierraLeone,sierraLeone-kgh,sierraLeone-kgh-ci`.
  - **Haiti**: the zl-emr distribution with the `partnersinhealth/zl-emr-seed-haiti` seed, as in zl-emr's
    smoke-test workflow.
  - **Liberia**: the pihliberia-emr distribution with the `partnersinhealth/pihliberia-emr-seed-liberia` seed, config `liberia,liberia-harper,liberia-harper-jjd-ci`.
  - **Rwanda**: there is no seed image yet. The suite was run against the Butaro configuration of
    openmrs-distro-rwandaemr on a metadata-only database. On builds from rwandaemr `RHIP-INTEGRATION`, logins can
    fail after a restart unless Anonymous has the `Get Global Properties` privilege (a known rwandaemr issue).
    The bacteriology concepts must be loaded and the exams added to `laboratorymanagement.currentLabRequestFormConceptIDs`.
    Its patient identifier type needs an idgen source (the specs create patients).
- The metadata the tests use (lab order type, encounter types, lab tests with reference ranges, a panel) is the server's own, see *What the specs read from the server*.

## Running from the module

Copy `example.env` to `.env` and name the server:

```
E2E_BASE_URL=http://localhost:8080/openmrs
```

```
npx playwright test
npx playwright test -g "B3"       # tests whose name matches
npx playwright test --ui          # interactive UI mode
```

| Variable | Meaning | Default |
|---|---|---|
| `E2E_BASE_URL` | Server URL | `http://localhost:8080/openmrs` |
| `E2E_USER_ADMIN_USERNAME`, `E2E_USER_ADMIN_PASSWORD` | The harness user | `admin`, `Admin123` |
| `E2E_SKIP` | Cases not to run on this server, comma separated (`B6`) | none |
| `E2E_TIMEOUT_FACTOR` | Multiplies the test, expect and action timeouts (slow server) | 1 |

The run goes to one server at a time.

### Lab ID action on and off

The "Enter results by Lab ID" patient action is appframework configuration, read at startup. `run-matrix.sh` adds or
removes it in the server's `openmrs_config/appframework` directory, restarts the server, and runs the suite each way:

```
E2E_APPFRAMEWORK_DIR=/path/to/openmrs_config/appframework \
  E2E_RESTART_CMD='docker restart my-openmrs' ./run-matrix.sh
```

The reports go to `playwright-report-labid-on` and `playwright-report-labid-off`. The directory is restored at the end.
The specs ask the server whether the action is configured, so they follow the change.

## Running from a distribution

In the distribution's `e2e/` (zl-emr and pihsl-emr do this):

1. Depend on the package (`"@pih/pihapps-e2e": "^1.2.0-pre.1"`, or `"file:<path to this module's e2e>"` to use a checkout, see "Publishing") and map
   pihemr's package to the distribution's own copy in `tsconfig.json` `paths`, next to `@playwright/test`:
   `"@pih/pihemr-e2e": ["./node_modules/@pih/pihemr-e2e"]` and `"@pih/pihemr-e2e/*": ["./node_modules/@pih/pihemr-e2e/*"]`.
2. In `playwright.config.ts` add `PihappsWorkerOptions` to the config's type. The distribution's own `siteConfig: { getSite }` (server,
   harness user, identifier, session location) is what the specs use; the lab data is read from the server, so there is
   nothing else to describe (a `core/lab-site.ts` from an earlier version can be deleted).
3. Add `e2e/specs/shared/pihapps.spec.ts`:

   ```ts
   import { includeSpecs } from '@pih/pihapps-e2e/src/include-specs';
   includeSpecs();   // or includeSpecs({ except: ['f-bacteriology'] })
   ```

Run only the lab specs with `npx playwright test specs/shared/pihapps.spec.ts`. The harness user of the distribution's
`.env` creates the test users, so it has to be able to give them their roles (a superuser can).

## Publishing

`@pih/pihapps-e2e` is published to npm by `.github/workflows/publish-e2e.yml` (in the module's root). The package is **compiled**: Playwright does not compile
TypeScript that is under `node_modules`, so a package that holds `.ts` would not load there. `npm run build` writes it to `dist/`:

| In the published package | What |
|---|---|
| `src/**/*.js`, `*.d.ts` | The compiled code, laid out like `src/` here, so `@pih/pihapps-e2e/src/include-specs` keeps working with the distributions' `moduleResolution: node`. The specs are `src/specs/*.spec.js`; `includeSpecs()` takes either form. |
| `source/**/*.ts` | The original sources. The source maps point here, so that a click on a test in the VS Code extension opens its `.ts` file. |
| `package.json`, `README.md` | Written by `scripts/make-dist-package.mjs` (the version is `PIHAPPS_E2E_VERSION`, else the one in this directory's `package.json`, which stays `0.0.0`). |

When it publishes:

- **A push to `main` that changes `e2e/`:** `<module version>-pre.<run number>` (for example `1.2.0-pre.42`), under the npm tag `latest`: the builds are rolling, so there is no separate `next`.
- **A module release** ("Release" finished): the version of the newest `pihapps-X.Y.Z` tag, under `latest`.
- **By hand** (Actions → *Publish e2e package* → Run workflow): the tag you give, as a release. A version that is already on npm is skipped.

A range of pre-releases only matches the module version it names, so a distribution raises its range when the module moves to the next version (e.g. `1.3.0-pre.1`).

**Once, before the workflow can publish** (it uses npm trusted publishing, so no token is stored):

1. Someone with rights on the `@pih` scope publishes a first version by hand, because npmjs.com offers a trusted publisher only for a package that exists:
   `PIHAPPS_E2E_VERSION=1.2.0-pre.1 npm run build`, then `npm publish ./dist --access public` from this directory (after `npm login`).
2. On npmjs.com, *@pih/pihapps-e2e → Settings → Trusted publisher*: GitHub Actions, organization `PIH`, repository `openmrs-module-pihapps`, workflow `publish-e2e.yml`.

To try the compiled package before publishing: `npm run build`, `npm pack ./dist`, and install the `.tgz` in a copy of a distribution's `e2e/` (not `npm pack dist`, which means
the package named "dist" on npm).

## Results

```
npx playwright show-report                       # or playwright-report-labid-on / -off
npx playwright show-trace test-results/<test>/trace.zip
```

Every test records a trace and screenshots; the report links to them. The trace viewer steps through each action with
the page before and after, the network calls and the console.

## Users

The same on every server. The first run creates these when missing (password `E2eTest123`), each with a provider, and every run
brings their roles up to date (a module upgrade adds privileges). The roles are made of the server's own privileges, so
no role of a site is needed:

| User | Roles | Used as |
|---|---|---|
| `e2e_labtech` | `E2E Lab Tech`: every privilege except `Task: pihapps.labs.validateResults` | the lab tech who enters results, and the clinician who views them; the user without the validate privilege (E7) |
| `e2e_validator`, `e2e_validator2` | `E2E Lab Tech` and `E2E Lab Validator` (`Task: pihapps.labs.validateResults`) | validators; two of them for the stale page cases, and the one who enters results to show that whoever entered cannot validate (E1) |

`admin` (the harness user) is used for what needs no particular user, such as ordering and returning results by REST.
