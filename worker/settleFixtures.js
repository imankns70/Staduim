import { settlePredictionRound } from '../tgcloud/lib/predictionResults.js';
import { eventsUrl, fixtureFeed } from './fixtures.js';
import { databaseClock, ownsLease } from './lease.js';

// For cups, accept only a complete score progression consistent with the final feed.
// Scopes 2 and 3 include first- and second-half stoppage time (e.g. 90+7).
export function regulationScore(events, fixture) {
  if (!Array.isArray(events) || !events.length || events.some(e => e?.matchId !== fixture.id)) return null;
  let home = 0, away = 0;
  let regulation = { homeGoals: 0, awayGoals: 0 };
  let extra = false;
  for (const { scope, time, matchResult: score } of events) {
    if (!score) continue;
    const { host, guest } = score;
    if (!Number.isSafeInteger(host) || !Number.isSafeInteger(guest) ||
        host < home || guest < away || host + guest !== home + away + 1) return null;
    home = host;
    away = guest;
    if (scope === 2 || scope === 3) {
      if (extra || !/^\d+(?:\+\d+)?$/.test(time) || parseInt(time, 10) > 90) return null;
      regulation = { homeGoals: home, awayGoals: away };
    } else if (Number.isInteger(scope) && scope > 3 && regulation.homeGoals === regulation.awayGoals) {
      extra = true;
    } else return null;
  }
  return home === fixture.home_goals && away === fixture.away_goals ? regulation : null;
}

export async function settleFixtures(db, policies, lease, fetchImpl = fetch) {
  const rows = await db.all(`WITH clock AS MATERIALIZED (SELECT ` + databaseClock + ` AS ms)
    SELECT m.provider_fixture_id AS id, o.competition_id, o.home_goals, o.away_goals, o.last_seen_at,
      r.round_id, v.revision, v.home_goals AS previous_home, v.away_goals AS previous_away, clock.ms
    FROM worker_fixture_observations o JOIN prediction_matches m ON m.match_id = o.match_id
    JOIN prediction_rounds r ON r.match_id = m.match_id CROSS JOIN clock
    LEFT JOIN LATERAL (SELECT * FROM prediction_results WHERE round_id = r.round_id
      ORDER BY revision DESC LIMIT 1) v ON TRUE
    WHERE m.provider = 'varzesh3' AND m.fixture_state = 'finished' AND m.provider_status = '7'
      AND m.scheduled_kickoff_at <= clock.ms AND m.provider_observed_at = o.last_seen_at
      AND o.issue IS NULL AND o.missing_since IS NULL AND o.last_seen_at >= clock.ms - 900000
      AND o.home_goals IS NOT NULL AND o.away_goals IS NOT NULL AND o.last_seen_at - o.candidate_since >= 300000
      AND r.status IN ('published', 'closed')
      AND (v.revision IS NULL OR (v.imported_from = 'varzesh3' AND v.outcome = 'confirmed'
        AND o.candidate_since > v.recorded_at))
      AND ` + ownsLease + ` ORDER BY r.round_id`, lease);
  for (const row of rows) {
    const policy = policies.get(row.competition_id);
    if (!policy) continue;
    let score = { homeGoals: row.home_goals, awayGoals: row.away_goals };
    if (!policy.regulationOnly) {
      try {
        const response = await fetchImpl(eventsUrl(row.id), {
          signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store',
        });
        if (!response.ok) continue;
        score = regulationScore(await response.json(), row);
      } catch { continue; }
    }
    if (!score || (score.homeGoals === row.previous_home && score.awayGoals === row.previous_away)) continue;
    await settlePredictionRound(db, {
      action: 'confirm_result', roundId: row.round_id, revision: (row.revision ?? 0) + 1,
      ...score, source: policy.regulationOnly ? fixtureFeed : eventsUrl(row.id),
      reason: row.revision ? 'Corrected Varzesh3 regulation score' : null,
    }, row.ms, { provider: 'varzesh3', observedAt: row.last_seen_at, guard: { sql: ownsLease, bindings: lease } });
  }
}
