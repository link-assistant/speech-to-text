#!/usr/bin/env node

// Trusted publishing requires npm >=11.5.1 and Node >=22.14.0.
import { execFileSync } from 'node:child_process';

try {
  execFileSync('npm', ['install', '--global', 'npm@11'], { stdio: 'inherit' });
  execFileSync('npm', ['--version'], { stdio: 'inherit' });
} catch (error) {
  console.error('Error updating npm:', error.message);
  process.exitCode = 1;
}
