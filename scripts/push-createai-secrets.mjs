// Copies only the CREATEAI_* values from .env into the Supabase project's
// Edge Function secrets. Nothing else from .env is uploaded.
//
// Usage: npm run backend:secrets   (after `npx supabase login` and `npx supabase link`)
// Extra arguments are passed to `supabase secrets set`, e.g. `npm run backend:secrets -- --yes`.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const lines = readFileSync('.env', 'utf8').split('\n');
const secrets = lines
  .map((line) => line.trim())
  .filter((line) => /^CREATEAI_[A-Z_]+=.+/.test(line));

if (!secrets.some((line) => line.startsWith('CREATEAI_ACCESS_TOKEN='))) {
  console.error('CREATEAI_ACCESS_TOKEN is empty in .env. Paste your CreateAI token there first.');
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'ghosty-secrets-'));
const file = join(dir, 'createai.env');
try {
  writeFileSync(file, `${secrets.join('\n')}\n`, { mode: 0o600 });
  console.log(`Setting ${secrets.map((line) => line.split('=')[0]).join(', ')} on the linked Supabase project…`);
  const result = spawnSync('npx', ['supabase', 'secrets', 'set', '--env-file', file, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
