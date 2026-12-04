#!/usr/bin/env node

/** Publish the version in package.json, including recovery after a failed release. */
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { makeConfig } from 'lino-arguments';

const REGISTRY = 'https://registry.npmjs.org';

function runNpm(args, env) {
  const result = spawnSync('npm', args, { encoding: 'utf8', env });
  if (result.error) {
    throw result.error;
  }
  return result;
}

function setOutput(key, value) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}

function registryVersion(run, spec, env) {
  const result = run(
    ['view', spec, 'version', '--json', '--registry', REGISTRY],
    env
  );
  if (result.status === 0) {
    return JSON.parse(result.stdout);
  }
  // Only E404 means absent. Authentication, network and registry errors must fail.
  let code;
  try {
    code = JSON.parse(result.stdout).error?.code;
  } catch {
    // Some npm versions write JSON errors to stderr instead.
    try {
      code = JSON.parse(result.stderr).error?.code;
    } catch {
      // Preserve the original npm diagnostic below.
    }
  }
  if (code === 'E404') {
    return null;
  }
  throw new Error(`npm registry lookup failed for ${spec}: ${result.stderr}`);
}

export async function publishPackage({
  packageJson,
  run = runNpm,
  env = process.env,
  output = setOutput,
  log = console.log,
  wait = sleep,
}) {
  const { name, version } = packageJson;
  const spec = `${name}@${version}`;
  output('published', 'false');

  if (registryVersion(run, spec, env) === version) {
    log(`${spec} is already published; skipping npm publish.`);
    output('published_version', version);
    output('already_published', 'true');
    output('published', 'true');
    return;
  }

  if (!env.NODE_AUTH_TOKEN && registryVersion(run, name, env) === null) {
    throw new Error(
      `First publish of ${name} requires a granular NPM_TOKEN repository secret ` +
        'with publish access to the @link-assistant scope and bypass 2FA enabled. ' +
        'After publishing, configure trusted publishing for release.yml and remove the secret. ' +
        'See docs/releases.md.'
    );
  }

  log(`Publishing ${spec}...`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = run(
      ['publish', '--access', 'public', '--registry', REGISTRY],
      env
    );
    if (result.status === 0) {
      break;
    }
    if (attempt === 3) {
      throw new Error(`npm publish failed for ${spec}: ${result.stderr}`);
    }
    log(`Publish attempt ${attempt} failed; retrying in 10 seconds.`);
    await wait(10000);
  }
  // Do not report a green release unless npm confirms this exact version exists.
  if (registryVersion(run, spec, env) !== version) {
    throw new Error(
      `npm publish completed but ${spec} is missing from the registry.`
    );
  }
  output('published_version', version);
  output('published', 'true');
  log(`Published ${spec}.`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const { shouldPull } = makeConfig({
      yargs: ({ yargs, getenv }) =>
        yargs.option('should-pull', {
          type: 'boolean',
          default: getenv('SHOULD_PULL', false),
          describe: 'Pull latest changes before publishing',
        }),
    });
    if (shouldPull) {
      const result = spawnSync('git', ['pull', '--ff-only', 'origin', 'main'], {
        stdio: 'inherit',
      });
      if (result.error || result.status !== 0) {
        throw new Error('Unable to pull the release commit from main.');
      }
    }
    await publishPackage({
      packageJson: JSON.parse(readFileSync('package.json', 'utf8')),
    });
  } catch (error) {
    console.error(`::error::${error.message}`);
    if (process.env.DEBUG) {
      console.error(error.stack);
    }
    process.exitCode = 1;
  }
}
