import { RequestError, requireAdmin, requireId } from '../tgcloud/lib/auth.js';
import managePredictionMatch from '../tgcloud/lib/application/managePredictionMatch.js';
import { settlePredictionRound } from '../tgcloud/lib/predictionResults.js';
import { tehranWeekStart } from '../tgcloud/lib/tehranTime.js';
import { databaseClock } from './lease.js';

async function publishFixture(db, input) {
  const matchId = requireId(input.matchId);
  const scope = { ':match': matchId };
  const fixture = await db.get(`SELECT scheduled_kickoff_at FROM prediction_matches
    WHERE match_id = :match AND provider = 'varzesh3'`, scope);
  if (!fixture?.scheduled_kickoff_at) throw new RequestError('NOT_FOUND', 'Fixture not found');
  const kickoff = fixture.scheduled_kickoff_at;
  const deadline = input.deadlineAt ?? kickoff;
  if (!Number.isSafeInteger(deadline) || deadline > kickoff) throw new RequestError('INVALID_INPUT', 'Invalid deadline');
  const [, , result] = await db.transaction([
    { sql: 'SELECT match_id FROM prediction_matches WHERE match_id = :match FOR UPDATE', bindings: scope },
    {
      sql: `WITH clock AS MATERIALIZED (SELECT ` + databaseClock + ` AS current_ms)
        INSERT INTO prediction_rounds (match_id, status, scheduled_kickoff_at, deadline_at, week_start, published_at)
        SELECT m.match_id, 'published', :kickoff, :deadline, :week, clock.current_ms
        FROM prediction_matches m JOIN worker_fixture_observations o ON o.match_id = m.match_id CROSS JOIN clock
        WHERE m.match_id = :match AND m.provider = 'varzesh3' AND m.region IS NOT NULL AND m.fixture_state = 'scheduled'
          AND m.scheduled_kickoff_at = :kickoff AND :deadline > clock.current_ms AND NOT m.has_started
          AND m.actual_kickoff_at IS NULL AND o.missing_since IS NULL AND o.issue IS NULL
          AND o.last_seen_at >= clock.current_ms - 900000
          AND NOT EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id)
          AND NOT EXISTS (
            SELECT 1 FROM prediction_matches other JOIN prediction_rounds r ON r.match_id = other.match_id
            WHERE other.match_id <> m.match_id AND other.scheduled_kickoff_at = m.scheduled_kickoff_at
              AND other.home_team = m.home_team AND other.away_team = m.away_team AND r.status <> 'voided'
          )`,
      bindings: { ...scope, ':kickoff': kickoff, ':deadline': deadline, ':week': tehranWeekStart(kickoff) },
    },
    { sql: 'SELECT round_id AS "roundId", deadline_at AS "deadlineAt" FROM prediction_rounds WHERE match_id = :match ORDER BY round_id LIMIT 1', bindings: scope },
  ]);
  if (result.rows[0]?.deadlineAt !== deadline) {
    throw new RequestError('INVALID_INPUT', 'Fixture needs a fresh verified schedule before publication');
  }
  return result.rows[0];
}

export async function adminPredictions(db, input, ctx) {
  await requireAdmin(db, ctx);
  switch (input.action) {
    case 'manage_match': return managePredictionMatch(db, input.match ?? {});
    case 'settle': return settlePredictionRound(db, input.result ?? {});
    case 'publish_fixture': return publishFixture(db, input);
    case 'publishable':
      return db.all(`SELECT m.match_id AS "matchId", m.home_team AS home, m.away_team AS away,
        m.scheduled_kickoff_at AS "kickoffAt" FROM prediction_matches m
        JOIN worker_fixture_observations o ON o.match_id = m.match_id
        WHERE m.region IS NOT NULL AND m.fixture_state = 'scheduled' AND NOT m.has_started
          AND m.actual_kickoff_at IS NULL AND o.missing_since IS NULL AND o.issue IS NULL
          AND m.scheduled_kickoff_at > ` + databaseClock + ` AND o.last_seen_at >= ` + databaseClock + ` - 900000
          AND NOT EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id)
        ORDER BY m.scheduled_kickoff_at LIMIT 100`);
    case 'recent_shadow':
      return db.all(`SELECT r.round_id AS "roundId", m.home_team AS home, m.away_team AS away, s.reason,
        s.home_goals AS "homeGoals", s.away_goals AS "awayGoals"
        FROM worker_shadow_reviews s JOIN prediction_rounds r ON r.round_id = s.round_id
        JOIN prediction_matches m ON m.match_id = r.match_id
        ORDER BY (s.disposition = 'review') DESC, s.evaluated_at DESC LIMIT 50`);
    case 'fixtures':
      return db.all(`SELECT m.match_id AS "matchId", m.provider_fixture_id AS "fixtureId",
        m.home_team AS home, m.away_team AS away, m.region, m.fixture_state AS state,
        m.scheduled_kickoff_at AS "kickoffAt", o.last_seen_at AS "lastSeenAt", o.missing_since AS "missingSince",
        o.issue, o.detail_evidence AS "detailEvidence", r.round_id AS "roundId"
        FROM worker_fixture_observations o JOIN prediction_matches m ON m.match_id = o.match_id
        LEFT JOIN prediction_rounds r ON r.match_id = m.match_id
        WHERE m.match_id > :after ORDER BY m.match_id LIMIT 100`,
      { ':after': input.after == null ? 0 : requireId(input.after) });
    case 'shadow':
      return db.all(`SELECT round_id AS "roundId", disposition, reason, home_goals AS "homeGoals",
        away_goals AS "awayGoals", observed_at AS "observedAt", evaluated_at AS "evaluatedAt"
        FROM worker_shadow_reviews WHERE round_id > :after ORDER BY round_id LIMIT 100`,
      { ':after': input.after == null ? 0 : requireId(input.after) });
    case 'shadow_scores':
      return db.all(`SELECT s.prediction_id AS "predictionId", p.user_id AS "userId", s.proposed_score AS "proposedScore"
        FROM worker_shadow_scores s JOIN predictions p ON p.prediction_id = s.prediction_id
        WHERE s.round_id = :round AND s.prediction_id > :after ORDER BY s.prediction_id LIMIT 100`,
      { ':round': requireId(input.roundId), ':after': input.after == null ? 0 : requireId(input.after) });
    default: throw new RequestError('INVALID_INPUT', 'Unknown action');
  }
}
