import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { NEON_CONFIG_KEY, neonSqlUrl } from '../tgcloud/lib/neon.js';
import { API_FOOTBALL_KEY } from '../tgcloud/lib/apiFootball.js';

const project = new URL('../', import.meta.url);
const savedTelegramToken = async () => {
  try {
    return JSON.parse(await readFile(new URL('.tgcloud/credentials', project), 'utf8')).token;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return '';
  }
};
const token = process.env.TGCLOUD_TOKEN || await savedTelegramToken();
if (!token) throw new Error('Telegram CLI is not linked. Enable Serverless and run npm run tgcloud -- login first.');
const connection = process.env.NEON_APP_DATABASE_URL?.trim() ||
  (await readFile(new URL('.neon/app-database-url', project), 'utf8')).trim();
const target = neonSqlUrl(connection);
const footballKey = process.env.API_FOOTBALL_KEY?.trim();
if (new URL(connection).username !== 'stadium_app') {
  throw new Error('Use the limited stadium_app connection for the Telegram runtime.');
}

const parent = await realpath(tmpdir());
const staging = await mkdtemp(join(parent, 'stadium-neon-bootstrap-'));
try {
  const tasks = join(staging, 'tgcloud', 'tasks');
  await mkdir(tasks, { recursive: true });
  await writeFile(join(staging, 'tgcloud.jsonc'), '{}');
  // CLI run sends this temporary task for a single invocation. It is never deployed.
  await writeFile(join(tasks, 'configureNeon.js'), `
    import { fetch, kv } from 'sdk';
    export default async function () {
      const connection = ${JSON.stringify(connection)};
      const test = await fetch(${JSON.stringify(target)}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': connection },
        body: JSON.stringify({ query: 'SELECT COUNT(*) FROM connection_probes', params: [] }),
      });
      if (!test.ok) throw new Error('Neon connection or schema check failed');
      await kv.set(${JSON.stringify(NEON_CONFIG_KEY)}, connection);
      ${footballKey ? `await kv.set(${JSON.stringify(API_FOOTBALL_KEY)}, ${JSON.stringify(footballKey)});` : ''}
      return 'STADIUM_NEON_CONFIGURED';
    }
  `, { encoding: 'utf8', mode: 0o600 });
  const cli = fileURLToPath(new URL('node_modules/@tgcloud/cli/bin/tgcloud.js', project));
  const result = spawnSync(process.execPath, [cli, 'run', 'tasks/configureNeon'], {
    cwd: staging,
    env: {
      ...process.env, TGCLOUD_TOKEN: token, TGCLOUD_DEBUG: '0',
      TG_CLOUD_API_URL: 'https://cloud.telegram.org', TGCLOUD_BETA: '0',
    },
    encoding: 'utf8',
    timeout: 30000,
  });
  if (result.status !== 0 || !result.stdout?.includes('STADIUM_NEON_CONFIGURED')) {
    throw new Error('Telegram could not configure Neon. Verify Serverless access, CLI login and the app database role.');
  }
  console.log('Neon configured and tested from Telegram Serverless.');
  if (footballKey) console.log('API-Football key saved in Telegram Serverless KV.');
} finally {
  const resolved = await realpath(staging);
  if (relative(parent, resolved) !== basename(staging)) throw new Error('Unexpected temporary directory');
  await rm(resolved, { recursive: true, force: true });
}
