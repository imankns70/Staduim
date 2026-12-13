import { RequestError } from './auth.js';
import { API_FOOTBALL, API_FOOTBALL_SOURCE } from './apiFootball.js';
import { settlePredictionRound } from './predictionResults.js';
import { tehranWeekStart } from './tehranTime.js';

const isolation = { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' };
const newSchedule = `EXCLUDED.fixture_state = 'scheduled' AND NOT m.has_started
  AND m.actual_kickoff_at IS NULL AND (m.fixture_state <> 'postponed'
    OR (EXCLUDED.scheduled_kickoff_at IS DISTINCT FROM m.scheduled_kickoff_at AND EXCLUDED.scheduled_kickoff_at > :observed))`;

export async function importApiFootballFixture(db, fixture, observedAt, publish = false) {
  const { id, competition, home, away, kickoff, region, state, status, started, homeGoals, awayGoals } = fixture;
  const scope = { ':provider': API_FOOTBALL, ':id': id };
  const bindings = { ...scope, ':competition': competition, ':home': home, ':away': away, ':kickoff': kickoff,
    ':region': region, ':state': state, ':status': status, ':started': started, ':scoreHome': homeGoals,
    ':scoreAway': awayGoals, ':observed': observedAt, ':publish': publish, ':source': API_FOOTBALL_SOURCE };
  const sameMatch = 'm.provider = :provider AND m.provider_fixture_id = :id';
  const currentObservation = `${sameMatch} AND m.provider_observed_at = :observed`;
  const roundBindings = { ...scope, ':observed': observedAt, ':publish': publish, ':kickoff': kickoff,
    ':week': kickoff === null ? null : tehranWeekStart(kickoff) };

  const [, stored, , , latest] = await db.transaction([
    isolation,
    {
      sql: `INSERT INTO prediction_matches AS m (provider, provider_fixture_id, competition, home_team, away_team,
        region, scheduled_kickoff_at, fixture_state, provider_status, has_started, regulation_home_goals,
        regulation_away_goals, provider_observed_at, schedule_source)
        VALUES (:provider, :id, :competition, :home, :away, :region, :kickoff, :state, :status,
          :started, :scoreHome, :scoreAway, :observed, :source)
        ON CONFLICT (provider, provider_fixture_id) DO UPDATE SET
          competition = EXCLUDED.competition, home_team = EXCLUDED.home_team, away_team = EXCLUDED.away_team,
          scheduled_kickoff_at = CASE WHEN ${newSchedule} OR (m.scheduled_kickoff_at IS NULL
              AND EXCLUDED.scheduled_kickoff_at IS NOT NULL) OR (m.fixture_state = 'unconfirmed'
              AND EXCLUDED.scheduled_kickoff_at IS NOT NULL
              AND EXCLUDED.fixture_state = 'finished' AND NOT EXISTS (
                SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id
              ))
            THEN EXCLUDED.scheduled_kickoff_at ELSE m.scheduled_kickoff_at END,
          fixture_state = CASE
            WHEN EXCLUDED.fixture_state = 'scheduled' AND NOT (${newSchedule}) THEN m.fixture_state
            WHEN m.fixture_state = 'postponed' AND EXCLUDED.fixture_state = 'unconfirmed' THEN 'postponed'
            ELSE EXCLUDED.fixture_state END,
          provider_status = EXCLUDED.provider_status, has_started = m.has_started OR EXCLUDED.has_started,
          regulation_home_goals = COALESCE(EXCLUDED.regulation_home_goals, m.regulation_home_goals),
          regulation_away_goals = COALESCE(EXCLUDED.regulation_away_goals, m.regulation_away_goals),
          provider_observed_at = EXCLUDED.provider_observed_at
        WHERE m.provider_observed_at <= :observed
          AND (m.fixture_state <> 'canceled' OR EXCLUDED.fixture_state = 'canceled')
          AND (m.fixture_state <> 'finished' OR EXCLUDED.fixture_state IN ('finished', 'canceled'))
          AND (CAST(:publish AS BOOLEAN) OR NOT EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id))`,
      bindings,
    },
    {
      sql: `UPDATE prediction_rounds AS r SET scheduled_kickoff_at = m.scheduled_kickoff_at,
          deadline_at = m.scheduled_kickoff_at, week_start = :week
        FROM prediction_matches m WHERE r.match_id = m.match_id AND ${currentObservation}
          AND CAST(:publish AS BOOLEAN) AND m.fixture_state = 'scheduled' AND m.scheduled_kickoff_at = :kickoff
          AND r.status = 'published' AND r.published_at < m.scheduled_kickoff_at
          AND r.scheduled_kickoff_at <> m.scheduled_kickoff_at`,
      bindings: roundBindings,
    },
    {
      sql: `WITH clock AS MATERIALIZED (
          SELECT CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS current_ms
        )
        INSERT INTO prediction_rounds (match_id, status, scheduled_kickoff_at, deadline_at, week_start, published_at)
        SELECT m.match_id, CASE WHEN m.fixture_state = 'scheduled' THEN 'published' ELSE 'closed' END,
          m.scheduled_kickoff_at, m.scheduled_kickoff_at, :week,
          CASE WHEN m.fixture_state = 'scheduled' THEN clock.current_ms ELSE NULL END
        FROM prediction_matches m CROSS JOIN clock WHERE ${currentObservation}
          AND CAST(:publish AS BOOLEAN) AND m.scheduled_kickoff_at = :kickoff
          AND ((m.fixture_state = 'scheduled' AND NOT m.has_started AND m.actual_kickoff_at IS NULL
            AND clock.current_ms < m.scheduled_kickoff_at)
            OR (m.fixture_state = 'finished' AND m.regulation_home_goals IS NOT NULL AND m.regulation_away_goals IS NOT NULL))
          AND NOT EXISTS (SELECT 1 FROM prediction_rounds r WHERE r.match_id = m.match_id)`,
      bindings: roundBindings,
    },
    {
      sql: `SELECT r.round_id AS "roundId", m.actual_kickoff_at AS "actualKickoffAt", m.fixture_state AS state,
          v.revision, v.outcome, v.imported_from AS "importedFrom", v.home_goals AS "homeGoals",
          v.away_goals AS "awayGoals", v.actual_kickoff_at AS "resultKickoffAt"
        FROM prediction_matches m JOIN prediction_rounds r ON r.match_id = m.match_id
        LEFT JOIN prediction_results v ON v.round_id = r.round_id AND v.revision = (
          SELECT MAX(revision) FROM prediction_results WHERE round_id = r.round_id
        )
        WHERE ${currentObservation} AND CAST(:publish AS BOOLEAN)`,
      bindings: { ...scope, ':observed': observedAt, ':publish': publish },
    },
  ]);
  const current = latest.rows[0];
  if (!stored.rowsAffected || !current) {
    return { imported: Boolean(stored.rowsAffected), settled: false };
  }
  const canceled = current.state === 'canceled' && state === 'canceled' && current.outcome !== 'voided';
  const complete = current.state === 'finished' && state === 'finished' && homeGoals !== null && awayGoals !== null;
  const changed = current.outcome !== 'confirmed' || current.homeGoals !== homeGoals ||
    current.awayGoals !== awayGoals || current.resultKickoffAt !== current.actualKickoffAt;
  const canConfirm = !current.revision || current.importedFrom === API_FOOTBALL;
  if (canceled || (canConfirm && complete && changed)) {
    const revision = (current.revision ?? 0) + 1;
    try {
      const result = await settlePredictionRound(db, {
        roundId: current.roundId, revision, action: canceled ? 'void_round' : 'confirm_result',
        homeGoals, awayGoals, actualKickoffAt: current.actualKickoffAt, source: API_FOOTBALL_SOURCE,
        reason: canceled ? 'بازی لغو شد.' : revision > 1 ? 'نتیجه یا زمان شروع بازی به‌روزرسانی شد.' : null,
      }, Date.now(), { provider: API_FOOTBALL, observedAt });
      return { imported: true, settled: !result.alreadyRecorded };
    } catch (error) {
      if (!(error instanceof RequestError) || !['ALREADY_SUBMITTED', 'INVALID_INPUT'].includes(error.code)) throw error;
      return { imported: true, settled: false, issue: 'settlement_pending_retry' };
    }
  }
  return { imported: true, settled: false };
}
