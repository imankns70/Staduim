import { RequestError, requireId } from './auth.js';
import { DAY, tehranDayStart, tehranWeekStart } from './tehranTime.js';

const roundAndMatch = 'prediction_rounds r JOIN prediction_matches m ON m.match_id = r.match_id';
const databaseClock = `WITH clock AS MATERIALIZED (
  SELECT CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS current_ms
)`;
const closesAt = `LEAST(r.deadline_at, m.scheduled_kickoff_at, COALESCE(m.actual_kickoff_at, r.deadline_at))`;
const accepting = `r.status = 'published' AND m.fixture_state = 'scheduled' AND NOT m.has_started
  AND r.published_at <= clock.current_ms AND clock.current_ms < (${closesAt})`;
const predictionFields = `p.prediction_id AS receipt, p.home_goals AS "homeGoals",
  p.away_goals AS "awayGoals", p.submitted_at AS "submittedAt"`;

function playerPrediction({ receipt, homeGoals, awayGoals, submittedAt }) {
  return receipt === null ? null : { receipt, homeGoals, awayGoals, submittedAt };
}

export async function publishPredictionRound(db, matchId, deadlineAt, now = Date.now()) {
  requireId(matchId);
  const match = await db.get('SELECT scheduled_kickoff_at FROM prediction_matches WHERE match_id = :match', { ':match': matchId });
  if (!match) throw new RequestError('NOT_FOUND', 'Prediction match not found');
  const scheduledKickoffAt = match.scheduled_kickoff_at;
  if (!Number.isSafeInteger(deadlineAt) || deadlineAt <= now || deadlineAt > scheduledKickoffAt) {
    throw new RequestError('INVALID_INPUT', 'Choose a future deadline at or before scheduled kickoff');
  }
  const stored = await db.get(
    `INSERT INTO prediction_rounds (match_id, status, scheduled_kickoff_at, deadline_at, week_start, published_at)
     SELECT match_id, 'published', scheduled_kickoff_at, :deadline, :week, :now
     FROM prediction_matches
     WHERE match_id = :match AND scheduled_kickoff_at = :kickoff AND provider IS NULL
       AND (actual_kickoff_at IS NULL OR :now < actual_kickoff_at)
     RETURNING round_id AS "roundId"`,
    { ':match': matchId, ':deadline': deadlineAt, ':week': tehranWeekStart(scheduledKickoffAt),
      ':now': now, ':kickoff': scheduledKickoffAt },
  );
  if (!stored) throw new RequestError('INVALID_INPUT', 'Match timing changed or the match already started');
  return stored;
}

export async function listPredictions(db, userId) {
  const rows = await db.all(
    `${databaseClock}
     SELECT r.round_id AS "roundId", m.match_id AS "matchId", m.home_team AS "homeTeam", m.away_team AS "awayTeam",
       m.scheduled_kickoff_at AS "scheduledKickoffAt", r.deadline_at AS "deadlineAt", m.competition,
       (${closesAt}) AS "closesAt", r.week_start AS "weekStart", ${predictionFields}
     FROM ${roundAndMatch}
     CROSS JOIN clock
     LEFT JOIN predictions p ON p.round_id = r.round_id AND p.user_id = :user
     WHERE ${accepting}
     ORDER BY m.scheduled_kickoff_at, r.round_id`,
    { ':user': userId },
  );
  return {
    matches: rows.map(({ receipt, homeGoals, awayGoals, submittedAt, ...round }) => ({
      ...round, prediction: playerPrediction({ receipt, homeGoals, awayGoals, submittedAt }),
    })),
  };
}

export async function predictionSchedule(db, userId, { day = tehranDayStart(), region = 'all' }) {
  if (!Number.isSafeInteger(day) || day < 0 || !Number.isFinite(new Date(day).getTime()) ||
      day !== tehranDayStart(day) || !['all', 'iran_football', 'europe_football'].includes(region)) {
    throw new RequestError('INVALID_INPUT', 'Choose a Tehran date and a region');
  }
  const rows = await db.all(`${databaseClock}
    SELECT r.round_id AS "roundId", m.home_team AS "homeTeam", m.away_team AS "awayTeam",
      m.region, m.competition, m.scheduled_kickoff_at AS "scheduledKickoffAt", (${closesAt}) AS "closesAt",
      CASE WHEN m.fixture_state IN ('postponed', 'canceled', 'in_play', 'unconfirmed', 'held') THEN m.fixture_state
        WHEN NOT (${accepting}) THEN 'closed' WHEN p.prediction_id IS NOT NULL THEN 'submitted'
        ELSE 'open' END AS status, ${predictionFields}
    FROM ${roundAndMatch} CROSS JOIN clock
    LEFT JOIN predictions p ON p.round_id = r.round_id AND p.user_id = :user
    WHERE (r.published_at <= clock.current_ms OR (r.published_at IS NULL AND m.provider IS NOT NULL))
      AND r.status IN ('published', 'closed', 'voided')
      AND m.scheduled_kickoff_at >= :day AND m.scheduled_kickoff_at < :end
      AND (:region = 'all' OR m.region = :region)
    ORDER BY m.scheduled_kickoff_at, r.round_id`,
  { ':day': day, ':end': day + DAY, ':region': region, ':user': userId });
  return { day, matches: rows.map(({ receipt, homeGoals, awayGoals, submittedAt, ...round }) => ({
    ...round, prediction: playerPrediction({ receipt, homeGoals, awayGoals, submittedAt }),
  })) };
}

export async function submitPrediction(db, userId, { roundId, homeGoals, awayGoals }) {
  requireId(roundId);
  if (![homeGoals, awayGoals].every(goals => Number.isSafeInteger(goals) && goals >= 0)) {
    throw new RequestError('INVALID_INPUT', 'Provide two non-negative integer goal counts');
  }
  const scope = { ':user': userId, ':round': roundId };
  // Sample the database clock after waiting for both a competing submission and
  // any update to the round status or the match's actual kickoff.
  const [, , , , inserted, saved] = await db.transaction([
    { sql: 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED' },
    { sql: 'SELECT user_id FROM users WHERE user_id = :user FOR UPDATE', bindings: { ':user': userId } },
    {
      sql: `SELECT m.match_id FROM ${roundAndMatch} WHERE r.round_id = :round FOR SHARE OF m`,
      bindings: { ':round': roundId },
    },
    {
      sql: 'SELECT round_id FROM prediction_rounds WHERE round_id = :round FOR SHARE',
      bindings: { ':round': roundId },
    },
    {
      sql: `${databaseClock}
        INSERT INTO predictions (user_id, round_id, home_goals, away_goals, submitted_at)
        SELECT :user, r.round_id, :home, :away, clock.current_ms FROM ${roundAndMatch}
        CROSS JOIN clock
        WHERE r.round_id = :round AND ${accepting}
        ON CONFLICT (user_id, round_id) DO NOTHING`,
      bindings: { ...scope, ':home': homeGoals, ':away': awayGoals },
    },
    {
      sql: `SELECT ${predictionFields}, r.week_start AS "weekStart"
        FROM predictions p JOIN prediction_rounds r ON r.round_id = p.round_id
        WHERE p.user_id = :user AND p.round_id = :round`,
      bindings: scope,
    },
  ]);
  const prediction = saved.rows[0];
  if (!prediction) throw new RequestError('CONTEST_CLOSED', 'Round is not accepting predictions');
  if (prediction.homeGoals !== homeGoals || prediction.awayGoals !== awayGoals) {
    throw new RequestError('ALREADY_SUBMITTED', 'Different goals are already registered');
  }
  return { ...playerPrediction(prediction), roundId, weekStart: prediction.weekStart, alreadySubmitted: !inserted.rowsAffected };
}
