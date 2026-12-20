#!/usr/bin/env node
// Runs the node:test suite over test/*.test.mjs. Node >= 22.15 is required:
// the tests use node:sqlite without a flag (22.13) and module.registerHooks
// (22.15). An older shell default fails here with a clear message instead of
// a missing export. Refuses to pass when no test file exists.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 15)) {
  console.error(`run-tests: Node ${process.versions.node} is below 22.15; run \`nvm use\` first.`);
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tests = readdirSync(join(root, 'test'))
  .filter((f) => f.endsWith('.test.mjs'))
  .map((f) => join('test', f));
if (tests.length === 0) {
  console.error('run-tests: no *.test.mjs files under test/; refusing to pass an empty suite.');
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--test', ...tests],
  { cwd: root, stdio: 'inherit' },
);
process.exit(result.status ?? 1);
