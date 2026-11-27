import {validateCloudDrafts, defaultRepoRoot} from './lib/cloud-drafts.mjs';

const result = validateCloudDrafts(defaultRepoRoot());
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
