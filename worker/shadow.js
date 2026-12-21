import { predictionOnTime, predictionScore } from '../tgcloud/lib/predictionResults.js';
import { databaseClock, ownsLease } from './lease.js';

export async function evaluateShadow(db, policies, lease) {
  const observation = await db.get('SELECT ' + databaseClock + ' AS evaluated_at WHERE ' + ownsLease, lease);
  if (!observation) return;
  const bindings = { ...lease, ':now': observation.evaluated_at,
    ':regulation': JSON.stringify([...policies].filter(([, p]) => p.regulationOnly).map(([id]) => id)),
    ':stability': 5 * 60000,
  };
  await db.transaction([
    {
      sql: `WITH selected AS (
        SELECT r.round_id, o.home_goals, o.away_goals, o.last_seen_at,
          CASE WHEN o.issue IS NOT NULL THEN o.issue
            WHEN o.missing_since IS NOT NULL THEN 'missing_from_feed'
            WHEN m.fixture_state <> 'finished' AND o.last_seen_at < CAST(:now AS BIGINT) - 900000 THEN 'stale_feed'
            WHEN m.fixture_state <> 'finished' THEN 'awaiting_final'
            WHEN m.provider_status <> '7' THEN 'uncertain_final'
            WHEN o.home_goals IS NULL OR o.away_goals IS NULL THEN 'missing_final_score'
            WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(CAST(:regulation AS JSONB)) allowed(id)
              WHERE CAST(allowed.id AS BIGINT) = o.competition_id) THEN 'regulation_result_unverified'
            WHEN o.last_seen_at - o.candidate_since < :stability THEN 'awaiting_second_observation'
            ELSE 'stable_regulation_candidate' END AS reason
        FROM worker_fixture_observations o JOIN prediction_matches m ON m.match_id = o.match_id
        JOIN prediction_rounds r ON r.match_id = m.match_id
        LEFT JOIN worker_shadow_reviews previous ON previous.round_id = r.round_id
        WHERE r.status IN ('published', 'closed')
          AND ` + ownsLease + `
        ORDER BY previous.evaluated_at NULLS FIRST, r.round_id LIMIT 50
      )
      INSERT INTO worker_shadow_reviews (round_id, disposition, reason, home_goals, away_goals, observed_at, evaluated_at)
      SELECT round_id,
        CASE WHEN reason = 'stable_regulation_candidate' THEN 'candidate'
          WHEN reason IN ('awaiting_final', 'awaiting_second_observation') THEN 'pending'
          ELSE 'review' END,
        reason, home_goals, away_goals, last_seen_at, :now FROM selected
      ON CONFLICT (round_id) DO UPDATE SET disposition = EXCLUDED.disposition, reason = EXCLUDED.reason,
        home_goals = EXCLUDED.home_goals, away_goals = EXCLUDED.away_goals, observed_at = EXCLUDED.observed_at,
        evaluated_at = EXCLUDED.evaluated_at`,
      bindings,
    },
    {
      sql: `DELETE FROM worker_shadow_scores proposed USING worker_shadow_reviews review
        WHERE proposed.round_id = review.round_id AND review.evaluated_at = :now AND ` + ownsLease,
      bindings,
    },
    {
      sql: `INSERT INTO worker_shadow_scores (round_id, prediction_id, proposed_score)
        SELECT p.round_id, p.prediction_id, ` + predictionScore + `
        FROM worker_shadow_reviews review JOIN prediction_rounds r ON r.round_id = review.round_id
        JOIN prediction_matches m ON m.match_id = r.match_id JOIN predictions p ON p.round_id = r.round_id
        CROSS JOIN LATERAL (
          SELECT review.home_goals, review.away_goals, m.actual_kickoff_at
        ) v WHERE review.evaluated_at = :now AND review.disposition = 'candidate'
          AND ` + predictionOnTime + ' AND ' + ownsLease,
      bindings,
    },
  ]);
}
