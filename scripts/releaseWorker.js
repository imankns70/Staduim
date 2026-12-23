import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { DAY, tehranDayStart } from '../tgcloud/lib/tehranTime.js';
import { createNeonDatabase } from '../tgcloud/lib/neon.js';

const stagingOrigin = 'https://stadium-staging.cafegharardad.ir';
const assetPath = /^\/assets\/[\w-][\w.-]*$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const releaseId = process.env.VITE_RELEASE_ID;
const staging = process.argv[2] === 'staging';
const envArgs = staging ? ['--env', 'staging'] : [];

function command(script, args, { capture = false, ...extraEnv } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, ...extraEnv }, encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
  if (result.status !== 0) throw new Error('Command failed: ' + args[0]);
  return result.stdout;
}

function wrangler(args, options) {
  return command('node_modules/wrangler/bin/wrangler.js', [...args, ...envArgs], {
    ...options, DATABASE_URL: '', RELEASE_SMOKE_BOT_TOKEN: '',
  });
}

function activeVersion() {
  const { versions } = JSON.parse(wrangler(['deployments', 'status', '--json'], { capture: true }));
  const [active] = versions;
  if (versions.length !== 1 || active.percentage !== 100 || !uuid.test(active.version_id)) {
    throw new Error('Expected one active Worker version at 100%.');
  }
  return active.version_id;
}

function get(origin, path) {
  return fetch(origin + path, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(6000) });
}

async function manifest(origin) {
  const response = await get(origin, '/release.json');
  // The initial release can return the old SPA HTML for this path.
  if (response.status === 404 || (response.ok && response.headers.get('Content-Type')?.includes('text/html'))) {
    return null;
  }
  if (!response.ok) throw new Error('Cannot read the deployed release manifest.');
  const release = await response.json();
  if (typeof release.id !== 'string' || !Array.isArray(release.assets) || !release.assets.length ||
      release.assets.some(path => typeof path !== 'string' || !assetPath.test(path))) {
    throw new Error('Invalid deployed release manifest.');
  }
  return release;
}

function assetLinks(text) {
  return text.match(/\/assets\/[\w-][\w.-]*\.[\w]+/g) ?? [];
}

async function prepareAssets(origin) {
  const current = (await readdir('dist/assets')).map(filename => '/assets/' + filename);
  if (!current.length || current.some(path => !assetPath.test(path))) throw new Error('Unexpected Vite asset paths.');
  const previous = await manifest(origin);
  const retained = new Set(previous?.assets);
  if (!previous) {
    const page = await get(origin, '/');
    if (!page.ok) throw new Error('Cannot load the previous release HTML.');
    for (const path of assetLinks(await page.text())) retained.add(path);
    if (!retained.size) throw new Error('Cannot identify the previous release entrypoints.');
  }
  for (const path of retained) {
    if (current.includes(path)) continue;
    const response = await get(origin, path);
    if (!response.ok || response.headers.get('Content-Type')?.includes('text/html')) {
      throw new Error('Cannot retain previous asset: ' + path);
    }
    const contents = Buffer.from(await response.arrayBuffer());
    await writeFile('dist' + path, contents);
    if (!previous && /\.(css|js)$/.test(path)) {
      for (const linked of assetLinks(contents.toString('utf8'))) retained.add(linked);
    }
  }
  await writeFile('dist/release.json', JSON.stringify({ id: releaseId, assets: current }));
  return { current, retained };
}

async function waitForRelease(origin, version, deadline = Date.now() + 60_000) {
  while (Date.now() < deadline) {
    try {
      const health = await get(origin, '/healthz');
      await health.body?.cancel();
      if (health.ok && health.headers.get('X-Stadium-Worker-Version') === version &&
          (await manifest(origin))?.id === releaseId) return;
    } catch { /* Wait for the deployment to propagate. */ }
    await wait(1000);
  }
  throw new Error('The new release did not become visible.');
}

function stagingPlayer() {
  const token = process.env.RELEASE_SMOKE_BOT_TOKEN;
  if (!token) throw new Error('Set RELEASE_SMOKE_BOT_TOKEN to the staging bot token.');
  // Use a separate synthetic account for each staging release.
  const userId = randomInt(2 ** 47, 2 ** 48 - 1);
  const user = JSON.stringify({ id: userId, first_name: 'Release Test' });
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  const player = async (action, input = {}, version) => {
    const auth_date = String(Math.floor(Date.now() / 1000));
    const hash = createHmac('sha256', key).update('auth_date=' + auth_date + '\nuser=' + user).digest('hex');
    const signed = new URLSearchParams({ auth_date, user, hash }).toString();
    const response = await fetch(stagingOrigin + '/api/player', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
      headers: {
        'Content-Type': 'application/json', 'X-Telegram-Init-Data': signed,
        ...(version && { 'Cloudflare-Workers-Version-Overrides': 'stadium-staging="' + version + '"' }),
      },
      body: JSON.stringify({ action, ...input }),
    });
    if (!response.ok) throw new Error('Staging player check failed: ' + action + ' (HTTP ' + response.status + ')');
    if (version && response.headers.get('X-Stadium-Worker-Version') !== version) {
      throw new Error('Staging player check did not reach the new Worker.');
    }
    return response.json();
  };
  return { player, userId };
}

async function verifyStagingDatabase(runId, userId) {
  const db = createNeonDatabase((url, init) =>
    fetch(url, { ...init, signal: AbortSignal.timeout(8000), redirect: 'error' }), () => process.env.DATABASE_URL);
  const row = await db.get(`SELECT
    EXISTS (SELECT 1 FROM quiz_runs WHERE run_id = :runId AND user_id = :userId) AS matched,
    current_user = 'stadium_app' AS app_role,
    EXISTS (SELECT 1 FROM pg_class WHERE oid = 'quiz_runs'::regclass AND pg_has_role(relowner, 'USAGE')) AS owner_role`,
  { ':runId': runId, ':userId': userId });
  if (!row.matched) throw new Error('The Neon secret points to a different database from the staging Worker.');
  if (row.app_role) throw new Error('The Neon secret uses stadium_app. Select the database owner role in Neon.');
  if (!row.owner_role) throw new Error('The Neon secret uses a role without ownership access to quiz_runs.');
  console.log('Verified the staging owner connection against the round opened by the previous Worker.');
}

async function startRound(player) {
  const now = Date.now();
  const untilMidnight = tehranDayStart(now) + DAY - now;
  if (untilMidnight < 95_000) await wait(untilMidnight + 2000);
  const daily = await player('daily_quiz');
  const category = daily.categories.find(row => row.contest?.status === 'published' && row.questionCount > 0);
  if (!category) throw new Error('Staging needs a published daily quiz with questions.');
  const { attempt, categories } = await player('quiz_start', {
    contestId: category.contest.contestId, requestKey: randomUUID(),
  });
  const item = categories.find(row => row.contest?.contestId === attempt?.contestId)?.items[0];
  if (!attempt || !item) throw new Error('Staging could not start a smoke-test round.');
  return { attempt, item };
}

async function finishRound(player, { attempt, item }, version) {
  const { runId, deadlineAt } = attempt;
  const { attempt: resumed } = await player('daily_quiz', {}, version);
  if (resumed?.runId !== runId || resumed.deadlineAt !== deadlineAt) {
    throw new Error('Staging changed the active round during publication.');
  }
  const answer = { runId, itemId: item.itemId, option: 'A' };
  await player('quiz_save', answer, version);
  const receipt = await player('quiz_finish', { runId }, version);
  const replay = await player('quiz_result', { runId }, version);
  if (receipt.items?.find(row => row.itemId === item.itemId)?.userAnswer !== answer.option ||
      JSON.stringify(receipt) !== JSON.stringify(replay)) {
    throw new Error('Staging did not return the saved answer in the same round receipt.');
  }
  console.log('The staging round opened before publication and returned its receipt after publication.');
}

async function smoke(origin, assets, version) {
  for (const path of ['/healthz', '/readyz']) {
    const response = await get(origin, path);
    if (!response.ok || response.headers.get('X-Stadium-Worker-Version') !== version ||
        (await response.json()).ok !== true) throw new Error('Release check failed: ' + path);
  }
  const page = await get(origin, '/');
  if (!page.ok || !assetLinks(await page.text()).some(path => assets.current.includes(path) && path.endsWith('.js'))) {
    throw new Error('The start page does not load the current build.');
  }
  await Promise.all([...new Set([...assets.current, ...assets.retained])].map(async path => {
    const response = await get(origin, path);
    const contentType = response.headers.get('Content-Type');
    await response.body?.cancel();
    if (!response.ok || !contentType || contentType.includes('text/html')) {
      throw new Error('Release asset check failed: ' + path);
    }
  }));
}

async function main() {
  const target = process.argv[2];
  if (target !== 'staging') throw new Error('This pilot only supports staging.');
  if (!/^[0-9a-f]{40}$/.test(releaseId)) throw new Error('Expected the commit SHA in VITE_RELEASE_ID.');
  const origin = staging ? stagingOrigin : process.env.RELEASE_ORIGIN;
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://') ||
      (!staging && origin === stagingOrigin)) throw new Error('Set an HTTPS origin for this environment.');
  if (!process.env.DATABASE_URL?.trim()) throw new Error('Set the environment migration database secret.');
  const { player, userId } = stagingPlayer();
  const previous = activeVersion();
  const assets = await prepareAssets(origin);

  const temporary = await mkdtemp(join(tmpdir(), 'stadium-release-'));
  const output = join(temporary, 'wrangler.jsonl');
  try {
    const round = await startRound(player);
    await verifyStagingDatabase(round.attempt.runId, userId);
    wrangler(['versions', 'upload', '--keep-vars'], { WRANGLER_OUTPUT_FILE_PATH: output });
    const events = (await readFile(output, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    const version = events.find(record => record.type === 'version-upload')?.version_id;
    if (!uuid.test(version)) throw new Error('Cannot identify the uploaded Worker version.');

    if (activeVersion() !== previous) throw new Error('The active Worker changed during release preparation.');
    try {
      wrangler(['versions', 'deploy', version + '@100%', '--yes']);
      await waitForRelease(origin, version, round.attempt.deadlineAt - 12_000);
      await finishRound(player, round, version);
      await smoke(origin, assets, version);
    } finally {
      // Only roll back this release. An independent deployment can have happened meanwhile.
      if (activeVersion() === version) {
        wrangler(['rollback', previous, '--message', 'Stadium staging continuity pilot completed']);
        if (activeVersion() !== previous) throw new Error('Could not verify that the previous staging version was restored.');
        console.log('Restored and verified the previous staging Worker version.');
      }
    }
  } finally {
    await rm(output, { force: true });
    await rmdir(temporary);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

