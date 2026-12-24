import { RequestError, requireId } from './auth.js';
import { DAY, TEHRAN_OFFSET_MS, tehranDayStart, tehranWeekStart } from './tehranTime.js';
import { predictionOnTime, predictionScore } from './predictionResults.js';

const roundAndMatch = 'prediction_rounds r JOIN prediction_matches m ON m.match_id = r.match_id';
const databaseClock = `WITH clock AS MATERIALIZED (
  SELECT CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT) AS current_ms
)`;
export const closesAt = `LEAST(r.deadline_at, m.scheduled_kickoff_at, COALESCE(m.actual_kickoff_at, r.deadline_at))`;
// Use the transaction clock for the rolling window, including a submission waiting on a lock.
const withinWeek = `m.scheduled_kickoff_at < clock.current_ms - ((clock.current_ms + ${TEHRAN_OFFSET_MS}) % ${DAY}) + ${7 * DAY}`;
export const accepting = `r.status = 'published' AND m.fixture_state = 'scheduled' AND NOT m.has_started
  AND r.published_at <= clock.current_ms AND clock.current_ms < (${closesAt}) AND ${withinWeek}`;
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

const identityFields = `o.competition_id AS "leagueId", o.home_id AS "homeId", o.away_id AS "awayId",
  m.home_team AS "homeTeam", m.away_team AS "awayTeam", m.competition`;
const identityJoin = 'LEFT JOIN worker_fixture_observations o ON o.match_id = m.match_id';

function favoriteKeys(row, saved) {
  const team = (id, name) => {
    const fallback = 'name:' + name.trim().normalize('NFC');
    return id && !saved.has(fallback) ? 'team:' + id : fallback;
  };
  return {
    leagueKey: row.leagueId ? 'league:' + row.leagueId : 'competition:' + (row.competition || 'football'),
    homeKey: team(row.homeId, row.homeTeam), awayKey: team(row.awayId, row.awayTeam),
  };
}

async function favorites(db, userId) {
  return (await db.all('SELECT favorite_key FROM prediction_favorites WHERE user_id = :user',
    { ':user': userId })).map(row => row.favorite_key);
}

export async function setFavorite(db, userId, { roundId, key, enabled }) {
  if (typeof enabled !== 'boolean' || typeof key !== 'string') throw new RequestError('INVALID_INPUT', 'Invalid favorite');
  const row = await db.get(`SELECT ${identityFields} FROM ${roundAndMatch} ${identityJoin}
    WHERE r.round_id = :round AND r.status <> 'draft'`, { ':round': requireId(roundId) });
  if (!row || !Object.values(favoriteKeys(row, new Set(await favorites(db, userId)))).includes(key)) {
    throw new RequestError('INVALID_INPUT', 'Unknown league or team');
  }
  await db.run(enabled
    ? 'INSERT INTO prediction_favorites (user_id, favorite_key) VALUES (:user, :key) ON CONFLICT DO NOTHING'
    : 'DELETE FROM prediction_favorites WHERE user_id = :user AND favorite_key = :key',
  { ':user': userId, ':key': key });
  return { key, enabled };
}

export async function predictionSchedule(db, userId, { day = tehranDayStart(), region = 'all' }, calendar = false) {
  if (!Number.isSafeInteger(day) || day < 0 || !Number.isFinite(new Date(day).getTime()) ||
      day !== tehranDayStart(day) || !['all', 'iran_football', 'europe_football'].includes(region)) {
    throw new RequestError('INVALID_INPUT', 'Choose a Tehran date and a region');
  }
  const rows = await db.all(`${databaseClock}
    SELECT r.round_id AS "roundId", ${identityFields}, l.name AS "leagueName", l.logo AS "leagueLogo",
      l.category AS "leagueCategory", l.country AS "leagueCountry",
      m.region, m.scheduled_kickoff_at AS "scheduledKickoffAt", (${closesAt}) AS "closesAt",
      m.home_logo AS "homeLogo", m.away_logo AS "awayLogo",
      CASE WHEN m.fixture_state = 'in_play' THEN m.live_home_goals ELSE v.home_goals END AS "scoreHome",
      CASE WHEN m.fixture_state = 'in_play' THEN m.live_away_goals ELSE v.away_goals END AS "scoreAway",
      CASE WHEN p.prediction_id IS NOT NULL AND v.outcome = 'confirmed'
        THEN CASE WHEN ${predictionOnTime} THEN ${predictionScore} ELSE 0 END END AS points,
      CASE WHEN m.fixture_state IN ('postponed', 'canceled', 'in_play', 'unconfirmed', 'held') THEN m.fixture_state
        WHEN NOT (${accepting}) THEN 'closed' WHEN p.prediction_id IS NOT NULL THEN 'submitted'
        ELSE 'open' END AS status, ${predictionFields}
    FROM ${roundAndMatch} CROSS JOIN clock
    ${identityJoin}
    LEFT JOIN prediction_leagues l ON l.league_id = o.competition_id
    LEFT JOIN predictions p ON p.round_id = r.round_id AND p.user_id = :user
    LEFT JOIN prediction_results v ON v.round_id = r.round_id AND v.revision = (
      SELECT MAX(latest.revision) FROM prediction_results latest WHERE latest.round_id = r.round_id
    )
    WHERE (r.published_at <= clock.current_ms OR (r.published_at IS NULL AND m.provider IS NOT NULL))
      AND r.status IN ('published', 'closed', 'voided')
      AND (${withinWeek} OR p.prediction_id IS NOT NULL)
      AND m.scheduled_kickoff_at >= :day AND m.scheduled_kickoff_at < :end
      AND (:region = 'all' OR m.region = :region)
    ORDER BY m.scheduled_kickoff_at, r.round_id`,
  { ':day': calendar ? day - DAY : day, ':end': day + (calendar ? 7 : 1) * DAY, ':region': region, ':user': userId });
  const saved = new Set(await favorites(db, userId));
  return { day, favorites: [...saved], matches: rows.map(({ receipt, homeGoals, awayGoals, submittedAt, ...round }) => ({
    ...round, ...favoriteKeys(round, saved), prediction: playerPrediction({ receipt, homeGoals, awayGoals, submittedAt }),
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
