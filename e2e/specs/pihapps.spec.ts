// Takes the lab specs of this module (src/specs) into the run from the module itself. A distribution has the same one-line file in its own suite:
//   import { includeSpecs } from '@pih/pihapps-e2e/src/include-specs';
// To leave some out: includeSpecs({ except: ['<spec name>'] }); to run only some: includeSpecs({ only: ['<spec name>'] }).
import { includeSpecs } from '../src/include-specs';

includeSpecs();
