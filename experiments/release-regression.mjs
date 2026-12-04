/** Offline release regressions: no npm credentials or registry writes required. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { it } from 'node:test';
import { publishPackage } from '../scripts/publish-to-npm.mjs';

const packageJson = {
  name: '@link-assistant/speech-to-text',
  version: '0.2.0',
};
const spec = `${packageJson.name}@${packageJson.version}`;
const found = (version) => ({ status: 0, stdout: JSON.stringify(version) });
const missing = {
  status: 1,
  stdout: JSON.stringify({ error: { code: 'E404' } }),
};

function release(responses, env = {}) {
  const calls = [];
  const outputs = {};
  return {
    calls,
    outputs,
    publish: () =>
      publishPackage({
        packageJson,
        env,
        log: () => {},
        wait: () => Promise.resolve(),
        output: (key, value) => {
          outputs[key] = value;
        },
        run: (args, actualEnv) => {
          calls.push(args);
          assert.equal(actualEnv, env);
          assert.ok(responses.length, `Unexpected npm command: ${args}`);
          return responses.shift();
        },
      }),
  };
}

for (const job of ['release', 'instant-release']) {
  it(
    `${job} reaches publishing when the version step has no outputs`,
    { timeout: 5000 },
    () => {
      const workflow = readFileSync(
        process.env.RELEASE_WORKFLOW_FILE ||
          new URL('../.github/workflows/release.yml', import.meta.url),
        'utf8'
      );
      const jobSource = workflow
        .split(`\n  ${job}:\n`)[1]
        .split(/\n {2}[\w-]+:\n/)[0];
      const publishStep = jobSource
        .split('      - name: Publish to npm\n')[1]
        .split('      - name:')[0];
      // On a rerun with no changesets, the version step is skipped and its outputs
      // are empty. A gate on those outputs silently skips an unpublished version.
      assert.doesNotMatch(publishStep, /\n {8}if:/);
      assert.match(
        publishStep,
        /NODE_AUTH_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}/
      );
      assert.match(jobSource, /node-version: '22\.x'/);
      assert.match(publishStep, /publish-to-npm\.mjs --should-pull/);
    }
  );
}

it(
  'publishes the declared version without changesets using a bootstrap token',
  { timeout: 5000 },
  async () => {
    const test = release([missing, { status: 0 }, found('0.2.0')], {
      NODE_AUTH_TOKEN: 'test-token',
    });
    await test.publish();
    assert.equal(test.calls[0][1], spec);
    assert.deepEqual(test.calls[1].slice(0, 3), [
      'publish',
      '--access',
      'public',
    ]);
    assert.equal(test.calls[2][1], spec);
    assert.equal(test.outputs.published, 'true');
    assert.equal(test.outputs.published_version, '0.2.0');
  }
);

it(
  'skips npm publish for an existing version and allows GitHub release recovery',
  { timeout: 5000 },
  async () => {
    const test = release([found('0.2.0')]);
    await test.publish();
    assert.equal(test.calls.length, 1);
    assert.equal(test.outputs.published, 'true');
    assert.equal(test.outputs.already_published, 'true');
  }
);

it(
  'uses OIDC without a token after the package exists',
  { timeout: 5000 },
  async () => {
    const test = release([
      missing,
      found('0.1.0'),
      { status: 0 },
      found('0.2.0'),
    ]);
    await test.publish();
    assert.equal(test.calls[1][1], packageJson.name);
    assert.equal(test.outputs.published, 'true');
  }
);

it(
  'fails with bootstrap instructions when the package and token are absent',
  { timeout: 5000 },
  async () => {
    const test = release([missing, missing]);
    await assert.rejects(test.publish, /First publish.*NPM_TOKEN.*bypass 2FA/);
    assert.equal(test.calls.length, 2);
    assert.equal(test.outputs.published, 'false');
  }
);

for (const code of ['E401', 'E403', 'E500', 'ETIMEDOUT']) {
  it(
    `fails on ${code} instead of treating it as an unpublished version`,
    { timeout: 5000 },
    async () => {
      const test = release([
        {
          status: 1,
          stdout: JSON.stringify({ error: { code } }),
          stderr: code,
        },
      ]);
      await assert.rejects(test.publish, /registry lookup failed/);
      assert.equal(test.calls.length, 1);
      assert.equal(test.outputs.published, 'false');
    }
  );
}

it(
  'does not report success when npm publish fails',
  { timeout: 5000 },
  async () => {
    const test = release(
      [missing, ...Array(3).fill({ status: 1, stderr: 'ENEEDAUTH' })],
      {
        NODE_AUTH_TOKEN: 'test-token',
      }
    );
    await assert.rejects(test.publish, /npm publish failed.*ENEEDAUTH/);
    assert.equal(test.outputs.published, 'false');
  }
);

it(
  'does not report success when npm exits zero without publishing',
  { timeout: 5000 },
  async () => {
    const test = release([missing, { status: 0 }, missing], {
      NODE_AUTH_TOKEN: 'test-token',
    });
    await assert.rejects(test.publish, /missing from the registry/);
    assert.equal(test.outputs.published, 'false');
  }
);

it(
  'CLI pulls the committed version before recovering without a .changeset directory',
  { timeout: 10000 },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'speech-release-'));
    try {
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ ...packageJson, version: '0.1.9' })
      );
      writeFileSync(
        join(dir, 'git'),
        `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync('git-calls.json', JSON.stringify(process.argv.slice(2)));
fs.writeFileSync('package.json', JSON.stringify(${JSON.stringify(packageJson)}));
`,
        { mode: 0o755 }
      );
      // Stub only npm: execute the real entry point, argument handling and output writer.
      writeFileSync(
        join(dir, 'npm'),
        `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync('npm-calls.jsonl', JSON.stringify(args) + '\\n');
if (args[0] === 'publish') {
  fs.writeFileSync('published', 'yes');
} else if (fs.existsSync('published')) {
  console.log(JSON.stringify('0.2.0'));
} else {
  console.log(JSON.stringify({ error: { code: 'E404' } }));
  process.exitCode = 1;
}
`,
        { mode: 0o755 }
      );
      const output = join(dir, 'github-output');
      const result = spawnSync(
        process.execPath,
        [
          fileURLToPath(
            new URL('../scripts/publish-to-npm.mjs', import.meta.url)
          ),
          '--should-pull',
        ],
        {
          cwd: dir,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${dir}${delimiter}${process.env.PATH}`,
            NODE_AUTH_TOKEN: 'test-token',
            GITHUB_OUTPUT: output,
          },
        }
      );
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(
        JSON.parse(readFileSync(join(dir, 'git-calls.json'), 'utf8')),
        ['pull', '--ff-only', 'origin', 'main']
      );
      const calls = readFileSync(join(dir, 'npm-calls.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.deepEqual(
        calls.map((args) => args[0]),
        ['view', 'publish', 'view']
      );
      assert.equal(calls[0][1], spec);
      assert.match(
        readFileSync(output, 'utf8'),
        /published=false\npublished_version=0.2.0\npublished=true\n/
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);
