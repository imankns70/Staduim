import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { DAY, tehranDayStart } from '../tgcloud/lib/tehranTime.js';

const stagingOrigin = 'https://stadium-staging.cafegharardad.ir';
const assetPath = /^\/assets\/[\w-][\w.-]*$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const releaseId = process.env.VITE_RELEASE_ID;
const staging = process.argv[2] === 'staging';
// Both release targets deploy the same Cloudflare Worker. Production is a
// manually approved release to the primary hostname, not a separate Worker.
const envArgs = ['--env', 'staging'];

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

function deploymentVersions() {
  const { versions } = JSON.parse(wrangler(['deployments', 'status', '--json'], { capture: true }));
  if (!Array.isArray(versions) || !versions.length ||
      versions.some(item => !uuid.test(item.version_id) || !Number.isFinite(item.percentage))) {
    throw new Error('Cannot identify the active Worker deployment.');
  }
  return versions;
}

function activeVersion() {
  const versions = deploymentVersions();
  const [active] = versions;
  if (versions.length !== 1 || active.percentage !== 100) {
    throw new Error('Expected one active Worker version at 100%.');
  }
  return active.version_id;
}

function isReleaseDeployment(previous, candidate) {
  const versions = deploymentVersions();
  return versions.some(item => item.version_id === candidate) &&
    versions.every(item => item.version_id === previous || item.version_id === candidate);
}

function get(origin, path, version) {
  return fetch(origin + path, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
    ...(version && { headers: { 'Cloudflare-Workers-Version-Overrides': 'stadium-staging="' + version + '"' } }),
  });
}

async function manifest(origin, version) {
  const response = await get(origin, '/release.json', version);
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

async function waitForVersionOverride(origin, version, deadline = Date.now() + 90_000) {
  while (Date.now() < deadline) {
    try {
      const health = await get(origin, '/healthz', version);
      await health.body?.cancel();
      if (health.ok && health.headers.get('X-Stadium-Worker-Version') === version &&
          (await manifest(origin, version))?.id === releaseId) return;
    } catch { /* Wait until this edge has the candidate in its active deployment. */ }
    await wait(1000);
  }
  throw new Error('The candidate version did not become available through Version Overrides.');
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
  const user = JSON.stringify({ id: randomInt(2 ** 47, 2 ** 48 - 1), first_name: 'Release Test' });
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  return async (action, input = {}, version) => {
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
}

async function waitForPlayerVersion(player, version, deadline) {
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await player('daily_quiz', {}, version);
    } catch (error) {
      if (error.message !== 'Staging player check did not reach the new Worker.') throw error;
      lastError = error;
      await wait(1000);
    }
  }
  throw lastError ?? new Error('The staging player endpoint did not reach the candidate Worker version.');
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

async function finishRound(player, { attempt, item }, version, daily) {
  const { runId, deadlineAt } = attempt;
  const resumed = daily?.attempt;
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
  // Health endpoints execute Worker code, so their version header proves that
  // Version Overrides selected the candidate.
  for (const path of ['/healthz', '/readyz']) {
    const response = await get(origin, path, version);
    if (!response.ok || response.headers.get('X-Stadium-Worker-Version') !== version ||
        (await response.json()).ok !== true) throw new Error('Release check failed: ' + path);
  }

  // Static assets normally bypass Worker code. Their responses therefore do
  // not carry X-Stadium-Worker-Version; verify the candidate HTML by its
  // content-hashed entrypoint, then request assets with the same version
  // override so Cloudflare selects the matching version's asset manifest.
  const page = await get(origin, '/', version);
  if (!page.ok) throw new Error('Release start page returned HTTP ' + page.status + '.');
  const html = await page.text();
  const entrypoints = assetLinks(html);
  const currentEntrypoint = entrypoints.find(path => assets.current.includes(path) && path.endsWith('.js'));
  if (!currentEntrypoint) {
    throw new Error('Release start page does not reference a current JavaScript asset. Found: ' +
      (entrypoints.join(', ') || 'no asset paths'));
  }

  await Promise.all([...new Set([...assets.current, ...assets.retained])].map(async path => {
    const response = await get(origin, path, version);
    const contentType = response.headers.get('Content-Type');
    await response.body?.cancel();
    if (!response.ok || !contentType || contentType.includes('text/html')) {
      throw new Error('Release asset check failed for candidate ' + path + ' (HTTP ' + response.status + ').');
    }
  }));
}

async function main() {
  const target = process.argv[2];
  if (!['staging', 'production'].includes(target)) throw new Error('Expected staging or production.');
  if (!/^[0-9a-f]{40}$/.test(releaseId)) throw new Error('Expected the commit SHA in VITE_RELEASE_ID.');
  const origin = staging ? stagingOrigin : process.env.RELEASE_ORIGIN;
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://') ||
      (!staging && origin === stagingOrigin)) throw new Error('Set an HTTPS origin for this environment.');
  if (!process.env.DATABASE_URL?.trim()) throw new Error('Set the environment migration database secret.');
  const player = staging ? stagingPlayer() : null;
  const previous = activeVersion();
  const assets = await prepareAssets(origin);

  const temporary = await mkdtemp(join(tmpdir(), 'stadium-release-'));
  const output = join(temporary, 'wrangler.jsonl');
  try {
    wrangler(['versions', 'upload', '--keep-vars'], { WRANGLER_OUTPUT_FILE_PATH: output });
    const events = (await readFile(output, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    const version = events.find(record => record.type === 'version-upload')?.version_id;
    if (!uuid.test(version)) throw new Error('Cannot identify the uploaded Worker version.');

    command('scripts/neonAdmin.js', staging ? [] : ['--online'], {
      CLOUDFLARE_API_TOKEN: '', RELEASE_SMOKE_BOT_TOKEN: '',
    });
    if (activeVersion() !== previous) throw new Error('The active Worker changed during release preparation.');
    try {
      // Add the candidate at 0% first. The smoke-test round is then opened on
      // the previous 100% version, giving it a fresh deadline for the cross-version check.
      wrangler(['versions', 'deploy', previous + '@100%', version + '@0%', '--yes']);
      const round = player ? await startRound(player) : null;
      const overrideDeadline = round
        ? Math.min(Date.now() + 90_000, round.attempt.deadlineAt - 12_000)
        : Date.now() + 90_000;
      await waitForVersionOverride(origin, version, overrideDeadline);
      if (round) {
        const daily = await waitForPlayerVersion(player, version, overrideDeadline);
        await finishRound(player, round, version, daily);
      }

      // Promote only after the version-specific application smoke test succeeds.
      wrangler(['versions', 'deploy', version + '@100%', '--yes']);
      await waitForRelease(origin, version);
      await smoke(origin, assets, version);
    } catch (error) {
      // Roll back only while the active deployment contains this candidate and
      // no unrelated version. This also cleans up a failed 100%/0% test split.
      if (isReleaseDeployment(previous, version)) {
        wrangler(['rollback', previous, '--message', 'Stadium release check failed']);
        console.error('Restored the previous Worker version.');
      }
      throw error;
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
