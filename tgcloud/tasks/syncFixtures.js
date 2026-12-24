import { fetch, kv } from 'sdk';
import { API_FOOTBALL, API_FOOTBALL_APPROVED, API_FOOTBALL_KEY, apiFootballAudit, collectApiFootball } from '../lib/apiFootball.js';
import { importApiFootballFixture } from '../lib/fixtureSync.js';
import { getDatabase } from '../lib/storage.js';

export default async function (input = {}, ctx) {
  const now = Date.now();
  if (ctx?.task?.schedule) return { status: 'disabled' };
  const mode = input.mode ?? 'audit';
  if (!['audit', 'stage', 'publish'].includes(mode)) throw new Error('Choose audit, stage or publish');
  const approved = mode === 'publish' ? await kv.get(API_FOOTBALL_APPROVED, { consistent: true }) : [];
  if (mode === 'publish' && (!Array.isArray(approved) || approved.length === 0)) {
    return { mode, issue: 'no_verified_competitions' };
  }
  const key = await kv.get(API_FOOTBALL_KEY, { consistent: true });
  const db = mode === 'audit' ? null : getDatabase();
  const tracked = mode === 'publish' && !input.fixtureIds?.length ? await db.all(
    `SELECT m.provider_fixture_id AS id FROM prediction_matches m
      WHERE m.provider = :provider AND (m.fixture_state NOT IN ('canceled', 'finished')
        OR (m.fixture_state = 'finished' AND m.regulation_home_goals IS NULL))
        AND EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id)`,
    { ':provider': API_FOOTBALL },
  ) : [];
  const snapshot = await collectApiFootball(fetch, key, { ...input, trackedIds: tracked.map(row => row.id) }, now);
  const report = { mode, ...apiFootballAudit(snapshot, now) };
  if (!db) return report;
  let imported = 0;
  let settled = 0;
  const fixtures = snapshot.fixtures
    .filter(fixture => mode === 'stage' || approved.includes(fixture.competition))
    .sort((a, b) => Number(a.state === 'scheduled') - Number(b.state === 'scheduled'));
  for (let offset = 0; offset < fixtures.length; offset += 6) {
    const batch = fixtures.slice(offset, offset + 6);
    const results = await Promise.allSettled(batch.map(fixture => importApiFootballFixture(db, fixture, now, mode === 'publish')));
    results.forEach((result, index) => {
      const fixture = batch[index];
      const issue = result.status === 'fulfilled' ? result.value.issue : 'fixture_import_failed';
      if (issue) report.gaps.push({ competition: fixture.competition, fixtureId: fixture.id, issue });
      if (result.status === 'fulfilled') {
        imported += Number(result.value.imported);
        settled += Number(result.value.settled);
      }
    });
  }
  if (ctx?.task?.schedule) console.info('API-Football sync', { imported, settled, gaps: report.gaps });
  return { ...report, imported, settled };
}
