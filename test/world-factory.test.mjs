import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOL = path.join(ROOT, 'tooling', 'world-factory.mjs');
const WORK = path.join(ROOT, 'AaduHuli', 'build', 'world-factory-test');
const SOURCE = path.join(ROOT, 'worlds', 'ah', 'malekadu');

async function cli(command, ...args) {
  return exec(process.execPath, [
    TOOL,
    command,
    '--game', 'ah',
    '--world', 'malekadu',
    '--source', SOURCE,
    ...args,
  ], { cwd: ROOT });
}

test('World Factory builds reproducibly and verify recomputes identity and output hashes', async () => {
  const one = path.join(WORK, 'one');
  const two = path.join(WORK, 'two');
  await rm(WORK, { recursive: true, force: true });
  await cli('build', '--output', one);
  await cli('build', '--output', two);

  const reportOne = JSON.parse(await readFile(path.join(one, 'report.json'), 'utf8'));
  const reportTwo = JSON.parse(await readFile(path.join(two, 'report.json'), 'utf8'));
  assert.equal(reportOne.buildId, reportTwo.buildId);
  assert.equal(
    await readFile(path.join(one, 'world.json'), 'utf8'),
    await readFile(path.join(two, 'world.json'), 'utf8'),
  );
  await cli('verify', '--report', path.join(one, 'report.json'));
  await exec(process.execPath, [
    TOOL,
    'verify',
    '--report', path.join(one, 'report.json'),
  ], { cwd: ROOT });

  reportTwo.identity.sourceAssets[0].sha256 = 'f'.repeat(64);
  await writeFile(path.join(two, 'report.json'), `${JSON.stringify(reportTwo)}\n`);
  await assert.rejects(
    cli('verify', '--report', path.join(two, 'report.json')),
    /stored identity hash mismatch/,
  );

  const worldPath = path.join(one, 'world.json');
  await writeFile(worldPath, `${await readFile(worldPath, 'utf8')} `);
  await assert.rejects(cli('verify', '--report', path.join(one, 'report.json')), /hash mismatch/);
});

test('World Factory rejects malicious local manifests and has no generate verb', async () => {
  const fixtures = path.join(ROOT, 'tooling', 'fixtures', 'world-factory');
  for (const name of ['traversal', 'rules-override', 'unknown-field', 'malformed-json']) {
    await assert.rejects(
      cli('inspect', '--source', path.join(fixtures, name), '--output', path.join(WORK, name)),
      /invalid|unsafe|unknown|traversal|rules/i,
      name,
    );
  }
  await assert.rejects(
    cli('generate', '--output', path.join(WORK, 'generate')),
    /inspect\|build\|verify/,
  );
});
