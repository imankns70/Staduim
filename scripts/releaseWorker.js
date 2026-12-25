import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { DAY, tehranDayStart } from '../tgcloud/lib/tehranTime.js';

const productionOrigin = 'https://stadium.cafegharardad.ir';
const assetPath = /^\/assets\/[\w-][\w.-]*$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const releaseId = process.env.VITE_RELEASE_ID;
const envArgs = ['--env', 'production'];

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
    ...(version && { headers: { 'Cloudflare-Workers-Version-Overrides': 'stadium-production="' + version + '"' } }),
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
  if (target !== 'production') throw new Error('Expected production.');
  if (!/^[0-9a-f]{40}$/.test(releaseId)) throw new Error('Expected the commit SHA in VITE_RELEASE_ID.');
  const origin = process.env.RELEASE_ORIGIN || productionOrigin;
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://') ||
      origin !== productionOrigin) throw new Error('Set an HTTPS origin for this environment.');
  if (!process.env.DATABASE_URL?.trim()) throw new Error('Set the environment migration database secret.');
  const previous = activeVersion();
  const assets = await prepareAssets(origin);

  const temporary = await mkdtemp(join(tmpdir(), 'stadium-release-'));
  const output = join(temporary, 'wrangler.jsonl');
  try {
    wrangler(['versions', 'upload', '--keep-vars'], { WRANGLER_OUTPUT_FILE_PATH: output });
    const events = (await readFile(output, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    const version = events.find(record => record.type === 'version-upload')?.version_id;
    if (!uuid.test(version)) throw new Error('Cannot identify the uploaded Worker version.');

    command('scripts/neonAdmin.js', ['--online'], {
      CLOUDFLARE_API_TOKEN: '', RELEASE_SMOKE_BOT_TOKEN: '',
    });
    if (activeVersion() !== previous) throw new Error('The active Worker changed during release preparation.');
    try {
      // Add the candidate at 0% first and verify it through version overrides.
      wrangler(['versions', 'deploy', previous + '@100%', version + '@0%', '--yes']);
      await waitForVersionOverride(origin, version);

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
