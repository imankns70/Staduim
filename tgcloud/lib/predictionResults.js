import { RequestError, requireId } from './auth.js';
import { PREDICTION_POINTS } from './scoring.js';
import { DAY, WEEK } from './tehranTime.js';

const latestResult = `WITH latest_result AS (
  SELECT * FROM prediction_results v WHERE v.round_id = :round AND v.revision = :revision
    AND NOT EXISTS (SELECT 1 FROM prediction_results newer WHERE newer.round_id = v.round_id AND newer.revision > v.revision)
)`;
const eventKey = revision => `'prediction:' || p.prediction_id || ':' || ${revision}`;
export const predictionOnTime = `p.submitted_at < r.deadline_at
  AND p.submitted_at < m.scheduled_kickoff_at
  AND p.submitted_at < COALESCE(v.actual_kickoff_at, r.scheduled_kickoff_at)
  AND p.submitted_at < COALESCE(m.actual_kickoff_at, r.scheduled_kickoff_at)`;
export const predictionScore = `CASE WHEN p.home_goals = v.home_goals AND p.away_goals = v.away_goals
  THEN ${PREDICTION_POINTS.exact}
  WHEN (p.home_goals > p.away_goals) = (v.home_goals > v.away_goals)
    AND (p.home_goals < p.away_goals) = (v.home_goals < v.away_goals) THEN ${PREDICTION_POINTS.correctOutcome}
  ELSE 0 END`;

function resultInput(input) {
  const { action, roundId, revision } = input;
  requireId(roundId);
  requireId(revision);
  const reason = typeof input.reason === 'string' ? input.reason.trim() || null : null;
  if ((action === 'void_round' || revision > 1) && !reason) {
    throw new RequestError('INVALID_INPUT', 'Provide a reason for a correction or void');
  }
  if (action === 'void_round') {
    return { roundId, revision, outcome: 'voided', homeGoals: null, awayGoals: null,
      actualKickoffAt: null, source: null, reason };
  }
  if (action !== 'confirm_result') throw new RequestError('INVALID_INPUT', 'Unknown result action');
  const { homeGoals, awayGoals, actualKickoffAt = null } = input;
  const source = typeof input.source === 'string' ? input.source.trim() : '';
  if (![homeGoals, awayGoals].every(goals => Number.isSafeInteger(goals) && goals >= 0) ||
      (actualKickoffAt !== null && (!Number.isSafeInteger(actualKickoffAt) || actualKickoffAt <= 0)) ||
      !/^https?:\/\/[^\s]+$/i.test(source)) {
    throw new RequestError('INVALID_INPUT', 'Provide the finished score and its source');
  }
  return { roundId, revision, outcome: 'confirmed', homeGoals, awayGoals, actualKickoffAt, source, reason };
}

export async function settlePredictionRound(db, input, now = Date.now(), imported = null) {
  const desired = resultInput(input);
  const { roundId, revision, outcome, homeGoals, awayGoals, actualKickoffAt, source, reason } = desired;
  const scope = { ':round': roundId, ':revision': revision };
  // The round lock orders a new revision against submissions and other results.
  // Each statement following the lock sees the previous writer's committed state.
  const [, round, inserted, , , , saved] = await db.transaction([
    { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' },
    { sql: 'SELECT round_id FROM prediction_rounds WHERE round_id = :round FOR UPDATE', bindings: { ':round': roundId } },
    {
      sql: `INSERT INTO prediction_results (round_id, revision, outcome, home_goals, away_goals,
          actual_kickoff_at, source_url, reason, recorded_at, imported_from, counts_for_week)
        SELECT r.round_id, :revision, :outcome, :home, :away, :actual, :source, :reason, :now, :provider,
          CASE WHEN :outcome = 'confirmed' AND (
            m.region IS NOT NULL OR m.provider = 'varzesh3' OR :now < r.week_start + :resultWindow OR EXISTS (
              SELECT 1 FROM prediction_results previous WHERE previous.round_id = r.round_id AND previous.counts_for_week = 1
            )
          ) THEN 1 ELSE 0 END
        FROM prediction_rounds r JOIN prediction_matches m ON m.match_id = r.match_id
        WHERE r.round_id = :round AND r.status IN ('published', 'closed')
          AND (r.published_at <= :now OR (r.published_at IS NULL AND m.provider IS NOT NULL))
          AND (CAST(:observed AS BIGINT) IS NULL OR (m.provider = :provider AND m.provider_observed_at = :observed))
          AND (${imported?.guard?.sql ?? 'TRUE'})
          AND (:outcome = 'voided' OR (CAST(:observed AS BIGINT) IS NOT NULL AND m.fixture_state = 'finished')
            OR (:now >= LEAST(r.deadline_at, COALESCE(CAST(:actual AS BIGINT), m.actual_kickoff_at, r.deadline_at))
              AND :now >= COALESCE(CAST(:actual AS BIGINT), m.actual_kickoff_at, r.scheduled_kickoff_at)))
          AND :revision = 1 + COALESCE((SELECT MAX(v.revision) FROM prediction_results v WHERE v.round_id = r.round_id), 0)
        ON CONFLICT (round_id, revision) DO NOTHING`,
      bindings: { ...scope, ...imported?.guard?.bindings, ':outcome': outcome, ':home': homeGoals, ':away': awayGoals,
        ':provider': imported?.provider ?? null, ':observed': imported?.observedAt ?? null,
        ':actual': actualKickoffAt, ':source': source, ':reason': reason, ':now': now, ':resultWindow': WEEK + DAY },
    },
    {
      sql: `${latestResult}
        UPDATE prediction_rounds SET status = CASE WHEN v.outcome = 'voided' THEN 'voided' ELSE 'closed' END
        FROM latest_result v WHERE prediction_rounds.round_id = v.round_id`,
      bindings: scope,
    },
    {
      sql: `${latestResult}
        UPDATE score_ledger SET voided = 1, void_reason = v.reason, voided_at = v.recorded_at
        FROM latest_result v WHERE score_ledger.source = 'prediction' AND score_ledger.voided = 0
          AND EXISTS (
            SELECT 1 FROM predictions p JOIN prediction_results old ON old.round_id = p.round_id
            WHERE p.round_id = v.round_id AND old.revision < v.revision AND score_ledger.event_key = ${eventKey('old.revision')}
          )`,
      bindings: scope,
    },
    {
      sql: `${latestResult}
        INSERT INTO score_ledger (user_id, source, event_type, event_key, raw_score, counted_score,
          period_start, period_end, effective_at, law_version, created_at)
        SELECT p.user_id, 'prediction', 'result', ${eventKey('v.revision')},
          ${predictionScore}, 0, r.week_start, r.week_start + :week, r.scheduled_kickoff_at, 1, v.recorded_at
        FROM latest_result v JOIN prediction_rounds r ON r.round_id = v.round_id
        JOIN prediction_matches m ON m.match_id = r.match_id
        JOIN predictions p ON p.round_id = v.round_id
        WHERE v.outcome = 'confirmed' AND v.counts_for_week = 1
          AND ${predictionOnTime}
        ON CONFLICT (event_key) DO NOTHING`,
      bindings: { ...scope, ':week': WEEK },
    },
    {
      sql: `SELECT round_id AS "roundId", revision, outcome, home_goals AS "homeGoals", away_goals AS "awayGoals",
          actual_kickoff_at AS "actualKickoffAt", source_url AS source, reason, counts_for_week AS "countsForWeek"
        FROM prediction_results WHERE round_id = :round AND revision = :revision`,
      bindings: scope,
    },
  ]);
  if (!round.rows.length) throw new RequestError('NOT_FOUND', 'Prediction round not found');
  const result = saved.rows[0];
  if (!result) throw new RequestError('INVALID_INPUT', 'Round is not ready for this result revision');
  if (Object.entries(desired).some(([field, value]) => result[field] !== value)) {
    throw new RequestError('ALREADY_SUBMITTED', 'This revision already has a different result');
  }
  return { ...result, countsForWeek: result.countsForWeek === 1, alreadyRecorded: !inserted.rowsAffected };
}

export async function getPredictionResult(db, userId, roundId, now = Date.now(), championship = false) {
  const result = await db.get(
    `SELECT r.week_start AS "weekStart", r.status AS "roundStatus", m.home_team AS "homeTeam", m.away_team AS "awayTeam",
      p.prediction_id AS receipt, p.home_goals AS "homeGoals", p.away_goals AS "awayGoals", p.submitted_at AS "submittedAt",
      v.outcome, v.revision, v.home_goals AS "resultHomeGoals", v.away_goals AS "resultAwayGoals",
      v.source_url AS source, v.reason, v.counts_for_week AS "countsForWeek", sl.raw_score AS points,
      CASE WHEN p.prediction_id IS NOT NULL AND NOT (${predictionOnTime}) THEN 1 ELSE 0 END AS late,
      CASE WHEN v.outcome = 'confirmed' AND (${predictionOnTime}) THEN ${predictionScore} ELSE 0 END AS "validPoints",
      m.region
    FROM prediction_rounds r JOIN prediction_matches m ON m.match_id = r.match_id
    LEFT JOIN predictions p ON p.round_id = r.round_id AND p.user_id = :user
    LEFT JOIN prediction_results v ON v.round_id = r.round_id AND v.revision = (
      SELECT MAX(latest.revision) FROM prediction_results latest WHERE latest.round_id = r.round_id
    )
    LEFT JOIN score_ledger sl ON sl.event_key = ${eventKey('v.revision')} AND sl.source = 'prediction' AND sl.voided = 0
    WHERE r.round_id = :round AND r.status <> 'draft'
      AND (r.published_at <= :now OR (r.published_at IS NULL AND m.provider IS NOT NULL))`,
    { ':round': roundId, ':user': userId, ':now': now },
  );
  if (!result) throw new RequestError('NOT_FOUND', 'Prediction round not found');
  const { weekStart, homeTeam, awayTeam, receipt, homeGoals, awayGoals, submittedAt, outcome, revision,
    resultHomeGoals, resultAwayGoals, source, reason, points, countsForWeek } = result;
  const awarded = championship ? result.validPoints : result.late === 1 ? 0 : points ?? 0;
  return {
    roundId, weekStart, homeTeam, awayTeam,
    status: outcome ?? (result.roundStatus === 'voided' ? 'voided' :
      !championship && result.region === null && now >= weekStart + WEEK + DAY ? 'expired' : 'pending'),
    prediction: receipt === null ? null : { receipt, homeGoals, awayGoals, submittedAt },
    result: outcome ? { revision, homeGoals: resultHomeGoals, awayGoals: resultAwayGoals, source, reason, countsForWeek: countsForWeek === 1 } : null,
    points: receipt !== null && outcome ? awarded : null,
    pointsReason: receipt === null || !outcome ? null : outcome === 'voided' ? 'voided' :
      result.late === 1 ? 'late' : !championship && countsForWeek !== 1 ? 'expired' :
      awarded === PREDICTION_POINTS.exact ? 'exact' : awarded === PREDICTION_POINTS.correctOutcome ? 'outcome' : 'incorrect',
  };
}
