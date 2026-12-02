import * as fs from 'fs';
import * as path from 'path';
import { test } from '@playwright/test';

export interface IncludeSpecsOptions {
  /** Run only these specs, named by their file without `.spec.ts` (`a-entry-validation-off`). */
  only?: string[];
  /** Run every spec but these. */
  except?: string[];
}

const specsDir = path.join(__dirname, 'specs');

// The spec files are `.spec.ts` when the package is used from its source (a checkout of the pihapps module, linked with `file:`), and `.spec.js`
// (next to `.spec.d.ts` and `.spec.js.map`) in a published package, which holds the compiled output: Playwright does not compile files under
// node_modules.
const SPEC_FILE = /\.spec\.(ts|js)$/;
const isSpecFile = (file: string): boolean => SPEC_FILE.test(file) && !file.endsWith('.d.ts');

const specNames = (): string[] =>
  fs
    .readdirSync(specsDir)
    .filter(isSpecFile)
    .map((file) => file.replace(SPEC_FILE, ''))
    .sort();

const specFile = (name: string): string => {
  const base = path.join(specsDir, name);
  return fs.existsSync(base + '.spec.ts') ? base + '.spec.ts' : base + '.spec.js';
};

/**
 * Registers the pihapps lab specs in the file that calls it. Call it from a `*.spec.ts` file in the config repo's `testDir`: Playwright and the VS Code
 * extension find tests only in the files of the `testDir`, and this is the one file that takes the specs there.
 *
 *   // e2e/specs/shared/pihapps.spec.ts
 *   import { includeSpecs } from '@pih/pihapps-e2e/src/include-specs';
 *   includeSpecs();   // or includeSpecs({ except: ['f-bacteriology'] })
 *
 * Which specs apply to the site is not decided here: a spec asks the server what it has (the "Enter results by Lab ID" action, the bacteriology
 * editor, ...) and skips, saying why, when the server lacks it (see features.ts). A name that matches no spec is an error, so that a renamed or
 * misspelled spec does not drop out of a run unnoticed.
 *
 * The specs change `pihapps.labs.requireResultValidation`, which is one setting of the whole server, so two of them must never run at the same
 * time. All of them are registered from the calling file, and a file's tests run in one worker; `mode: 'default'` keeps them in order there even
 * when the config says `fullyParallel` (specs in other files still run in parallel on the other workers). It is not `serial`: a failure does not
 * skip the tests after it.
 */
export function includeSpecs(options: IncludeSpecsOptions = {}): void {
  test.describe.configure({ mode: 'default', timeout: 240_000 });
  const all = specNames();
  for (const name of [...(options.only ?? []), ...(options.except ?? [])]) {
    if (!all.includes(name)) {
      throw new Error(`includeSpecs: there is no spec "${name}" in @pih/pihapps-e2e. The specs are: ${all.join(', ')}`);
    }
  }
  for (const name of all) {
    if (options.only && !options.only.includes(name)) {
      continue;
    }
    if (options.except?.includes(name)) {
      continue;
    }
    require(specFile(name));
  }
}
