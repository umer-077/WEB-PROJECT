import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(cmd, args, cwd) {
  console.log(`\n▶ ${cmd} ${args.join(' ')} (in ${path.relative(rootDir, cwd) || '.'})`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
}

function ensureEnv(appDir) {
  const envPath = path.join(appDir, '.env');
  const examplePath = path.join(appDir, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    fs.copyFileSync(examplePath, envPath);
    console.log(`Created ${path.relative(rootDir, envPath)} from .env.example`);
  }
}

console.log('=== Brew House Cafe System — One-Command Setup ===');

// 1. Ensure .env files exist
ensureEnv(path.join(rootDir, 'backend'));
ensureEnv(path.join(rootDir, 'customer_app'));
ensureEnv(path.join(rootDir, 'manager_app'));

// 2. Install packages for root + all three apps
run(npmCmd, ['install'], rootDir);
run(npmCmd, ['install'], path.join(rootDir, 'backend'));
run(npmCmd, ['install'], path.join(rootDir, 'customer_app'));
run(npmCmd, ['install'], path.join(rootDir, 'manager_app'));

// 3. Import MySQL schema + seed SQL, then run MongoDB + MySQL seed script
run(npmCmd, ['run', 'db:init'], path.join(rootDir, 'backend'));
run(npmCmd, ['run', 'seed'], path.join(rootDir, 'backend'));

console.log('\n✅ Setup complete! Run `npm run dev` from cafesystem/ to start backend, customer_app, and manager_app.');
